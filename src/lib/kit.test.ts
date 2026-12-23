import { afterEach, describe, expect, it, vi } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { dep, mod, state } from "./fixtures";
import { vanillaClientsCanJoin } from "./compose";
import { handOut, kitPrint } from "./existing";
import { FRIEND_PATHS, PLATFORMS, friendAddress, friendSteps, hasStarted, inviteMessage, joinSteps, startSteps, updateMessage } from "./guide";
import { importCompose } from "./importCompose";
import { buildPlayerInstructions, buildPlayerModsZip, buildReadme, buildServerKit, friendMods, joinContext } from "./kit";
import { clearApiCache } from "./modrinth";

afterEach(() => {
  vi.unstubAllGlobals();
  clearApiCache();
});

const jarBytes = (id: string) => new TextEncoder().encode(`fake jar for ${id}`);
const sha1 = async (data: Uint8Array) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-1", data as BufferSource)), (b) => b.toString(16).padStart(2, "0")).join("");

/** Serves the Modrinth /versions lookup and the CDN jars; `tamper` breaks one file's checksum. */
function stubModrinth(opts: { tamper?: string; host?: string } = {}) {
  const fetchMock = vi.fn(async (input: string) => {
    const url = new URL(input);
    if (url.hostname === "api.modrinth.com") {
      const ids = JSON.parse(url.searchParams.get("ids")!) as string[];
      const hashes = await Promise.all(ids.map((id) => sha1(jarBytes(id))));
      return new Response(JSON.stringify(ids.map((id, i) => ({
        id,
        version_number: "1",
        version_type: "release",
        dependencies: [],
        files: [{
          url: `https://${opts.host ?? "cdn.modrinth.com"}/data/${id}.jar`,
          filename: `${id}.jar`,
          primary: true,
          size: 10,
          hashes: { sha1: hashes[i], sha512: "unused" },
        }],
      }))));
    }
    const id = url.pathname.split("/").pop()!.replace(".jar", "");
    return new Response(id === opts.tamper ? new TextEncoder().encode("corrupted") : jarBytes(id));
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const unzip = async (blob: Blob) => unzipSync(new Uint8Array(await blob.arrayBuffer()));

const friends = () =>
  state({
    serverName: "Friends SMP",
    mods: [mod("xaeros-minimap", { clientSide: "required", requiredDeps: [dep("fabric-api")] }), mod("lithium")],
  });

describe("buildServerKit", () => {
  it("packs the server folder plus a players folder with the jars to paste into Minecraft", async () => {
    stubModrinth();
    const progress: string[] = [];
    const files = await unzip(await buildServerKit(friends(), (p) => progress.push(`${p.done}/${p.total}`)));
    expect(Object.keys(files).sort()).toEqual([
      "friends-smp/README.md",
      "friends-smp/docker-compose.yml",
      "friends-smp/players/HOW-TO-INSTALL.txt",
      "friends-smp/players/mods/fabric-api-v.jar",
      "friends-smp/players/mods/xaeros-minimap-v.jar",
    ]);
    expect(strFromU8(files["friends-smp/players/mods/fabric-api-v.jar"])).toBe("fake jar for fabric-api-v");
    expect(progress).toEqual(["0/2", "1/2", "2/2"]);
  });

  it("leaves the players folder out when plain Minecraft can join", async () => {
    const files = await unzip(await buildServerKit(state({ mods: [mod("lithium")] })));
    expect(Object.keys(files).some((f) => f.includes("/players/"))).toBe(false);
  });

  it("refuses a jar whose checksum does not match", async () => {
    stubModrinth({ tamper: "fabric-api-v" });
    await expect(buildServerKit(friends())).rejects.toThrow(/^The download of .* arrived damaged/);
  });

  it("refuses jars that are not on Modrinth's CDN", async () => {
    stubModrinth({ host: "evil.example.com" });
    await expect(buildServerKit(friends())).rejects.toThrow(/is not stored on Modrinth/);
  });
});

describe("buildPlayerModsZip", () => {
  it("is just the mods folder and the install steps, ready to send", async () => {
    stubModrinth();
    const files = await unzip((await buildPlayerModsZip(friends()))!);
    expect(Object.keys(files).sort()).toEqual(["HOW-TO-INSTALL.txt", "mods/fabric-api-v.jar", "mods/xaeros-minimap-v.jar"]);
  });

  it("returns nothing when players need no mods", async () => {
    expect(await buildPlayerModsZip(state({ mods: [mod("lithium")] }))).toBeNull();
  });
});

describe("buildPlayerInstructions", () => {
  it("names the Fabric version, the folder on each system and every mod", () => {
    const text = buildPlayerInstructions(friends());
    expect(text).toContain("Minecraft 1.21.1 and loader 0.16.10");
    expect(text).toContain("%appdata%\\.minecraft");
    expect(text).toContain("~/Library/Application Support/minecraft");
    expect(text).toContain("- xaeros-minimap 1.0.0  (https://modrinth.com/mod/xaeros-minimap)");
    expect(text).toContain("- fabric-api 1.0.0");
  });
});

describe("mods that friends can join without", () => {
  const voice = () => mod("simple-voice-chat", { title: "Simple Voice Chat" });
  it("go in their folder, and plain Minecraft still works", async () => {
    stubModrinth();
    const s = state({ mods: [voice(), mod("lithium")] });
    const files = await unzip(await buildServerKit(s));
    expect(Object.keys(files).filter((f) => f.includes("/mods/"))).toEqual(["my-server/players/mods/simple-voice-chat-v.jar"]);
    expect(vanillaClientsCanJoin(s)).toBe(true);
    expect(buildPlayerInstructions(s)).toMatch(/You can join with plain Minecraft Java Edition 1\.21\.1: skip to step 4\.\nTo use Simple Voice Chat too/);
    expect(buildReadme(s)).toContain("Nothing to join: plain Minecraft 1.21.1 works.");
  });

  it("are told apart from the ones they need", () => {
    const text = buildPlayerInstructions(state({ mods: [voice(), mod("waystones", { clientSide: "required" })] }));
    expect(text).toMatch(/Mods you need to join:\n- waystones [^]*Recommended \(you can join without them\):\n- Simple Voice Chat/);
  });

  it("stay on the server when someone set that by hand", () => {
    expect(friendMods(state({ mods: [{ ...voice(), sideOverride: "server" }] })).all).toEqual([]);
  });

  it("do not include every mod with the same side data", () => {
    expect(friendMods(state({ mods: [mod("lithium"), mod("fabric-api")] })).all).toEqual([]);
  });
});

describe("kitPrint", () => {
  it("changes with the server's file and with the players' mods only", () => {
    const s = friends();
    const print = kitPrint(s);
    expect(kitPrint({ ...s, tab: "export", guideDone: ["x"] })).toBe(print);
    expect(kitPrint({ ...s, server: { ...s.server, pvp: false } })).not.toBe(print);
    expect(kitPrint({ ...s, mods: s.mods.map((m) => ({ ...m, sideOverride: "both" as const })) })).not.toBe(print);
  });
  it("is the same right after the kit was handed out", () => {
    const s = state({ eulaAccepted: true, server: { ...state().server, pvp: false, hardcore: true } });
    expect(kitPrint(handOut(s, s))).toBe(kitPrint(s));
  });
});

describe("hasStarted", () => {
  it("knows the step that starts the server on every system", () => {
    const context = { zip: "a.zip", folder: "a", port: 25565, storage: "folder" as const, memory: 4 };
    for (const { id } of PLATFORMS) {
      const done = startSteps(id, context).map((x) => `${id}:${x.title}`);
      expect(hasStarted(done)).toBe(true);
      expect(hasStarted(done.slice(0, 1))).toBe(false);
    }
    expect(hasStarted(["update:Start the server"])).toBe(false);
  });
});

describe("the way to friends", () => {
  const context = (over: Parameters<typeof state>[0] = {}) => joinContext(state(over));
  it("shows the address to join, and how to be admin only when nobody is", () => {
    const steps = (over?: Parameters<typeof state>[0]) => joinSteps(context(over)).map((x) => x.code);
    expect(steps()).toEqual([undefined, "localhost", "docker compose exec mc rcon-cli op YourName"]);
    expect(steps({ server: { ...state().server, port: 25570, ops: "Steve" } })).toEqual([undefined, "localhost:25570"]);
  });
  it("closes an open server first where strangers can reach it", () => {
    const first = (listed: boolean) => FRIEND_PATHS.map(({ id }) => friendSteps(id, { ...context(), listed })[0]);
    expect(first(false).map((x) => x.title)).toEqual([expect.stringMatching(/address/), "Let in only people you know", "Let in only people you know"]);
    expect(first(false)[1].code).toBe("docker compose exec mc rcon-cli whitelist on");
    expect(first(true).map((x) => x.title)).toEqual(FRIEND_PATHS.map(() => "Put your friends on the list"));
  });
  it("puts the owner on the list too when it is turned on at the end", () => {
    const list = (listed: boolean) => friendSteps("port", { ...context(), listed }).find((x) => x.title === "Put your friends on the list")!.body;
    expect(list(false)).toMatch(/^For yourself and each friend/);
    expect(list(true)).toMatch(/^Only listed players can join/);
  });
  it("makes the owner admin before they join a server with a list", () => {
    const titles = (listed: boolean) => joinSteps({ ...context(), listed }).map((x) => x.title);
    expect(titles(true).indexOf("Make yourself admin")).toBe(1);
    expect(titles(false).at(-1)).toBe("Make yourself admin");
  });
  it("says what to check at home, for the system that runs the server", () => {
    const help = (host: "windows" | "linux" | null) => friendSteps("wifi", context({ host })).find((x) => x.title === "If they cannot connect")!.body;
    expect(help("windows")).toMatch(/Windows Firewall/);
    expect(help("linux")).not.toMatch(/firewall/i);
  });
  it("adds a tunnel for the voice chat", () => {
    const steps = friendSteps("tunnel", context({ mods: [mod("simple-voice-chat")] }));
    expect(steps.map((x) => x.title)).toContain("Create another tunnel for Simple Voice Chat");
    expect(steps.find((x) => x.code?.includes("voice"))).toMatchObject({ body: expect.stringContaining("port 24454"), code: expect.stringMatching(/^docker compose exec mc sed .*voice_host=ADDRESS:PORT.*\ndocker compose restart$/) });
  });
  it("gives a NAS commands for the container's console", () => {
    const nas = context({ host: "nas", mods: [mod("simple-voice-chat")] });
    const code = [...joinSteps(nas), ...friendSteps("tunnel", nas)].flatMap((x) => x.code ?? []);
    expect(code).toEqual(["rcon-cli op YourName", "rcon-cli whitelist on", "rcon-cli whitelist add NAME", expect.stringMatching(/^sed -i/)]);
  });
  it("explains every system while nobody said which one it is", () => {
    expect(friendSteps("wifi", context({ host: null }))[0].body).toMatch(/`ipconfig` \(Windows\).*en0` \(macOS\).*`hostname -I` \(Linux\).*NAS/);
  });
  it("adds the port where friends connect to the server itself", () => {
    expect(friendAddress("wifi", " 192.168.1.20 ", 25570)).toBe("192.168.1.20:25570");
    expect(friendAddress("port", "1.2.3.4:25570", 25570)).toBe("1.2.3.4:25570");
    expect(friendAddress("wifi", "192.168.1.20", 25565)).toBe("192.168.1.20");
    expect(friendAddress("tunnel", "a.joinmc.link", 25570)).toBe("a.joinmc.link");
    expect(friendAddress("wifi", "", 25570)).toBe("");
  });
  it("writes an invite with only what friends need", () => {
    const invite = (over: Parameters<typeof state>[0], address = "") => inviteMessage({ ...context(over), server: "Family", address, zip: "family-player-mods.zip" });
    expect(invite({})).toBe('Join my Minecraft server "Family"!\n\n1. You need Minecraft Java Edition 1.21.1 on a computer. Bedrock (consoles, phones) does not work. If your launcher starts another version, go to Installations > New installation, choose 1.21.1 and play that one.\n2. In the game, go to Multiplayer > Add Server and enter: [write the address here]');
    expect(invite({ mods: [mod("waystones", { clientSide: "required" })] }, "play.example.com")).toMatch(/2\. Unzip family-player-mods\.zip.*\n3\. .*play\.example\.com$/);
    expect(invite({ mods: [mod("simple-voice-chat")] })).toMatch(/You can also join without it/);
    expect(inviteMessage({ ...context(), server: "my-server", address: "", zip: "" })).toMatch(/^Join my Minecraft server!/);
  });
  it("writes a message for friends who play already", () => {
    const about = (mods: number, version: string | null, needed = true) => updateMessage({ mods, version, needed, server: "Family", zip: "family-player-mods.zip", instructions: "HOW-TO-INSTALL.txt" });
    expect(about(0, null)).toBeNull();
    expect(about(0, "1.21.4", false)).toBe('I updated our Minecraft server "Family". It now runs Minecraft 1.21.4: start that version to join.');
    expect(about(0, "1.21.4")).toMatch(/It now runs Minecraft 1\.21\.4\. Before you join again, install Fabric for that version .* You need no new mods\.$/);
    expect(about(2, null)).toMatch(/Before you join again:\n\n1\. Unzip family-player-mods\.zip.*\n2\. Take the old files out .*\n3\. Copy in the new ones/);
    expect(about(2, "1.21.4")).toMatch(/2\. Install Fabric for Minecraft 1\.21\.4/);
    expect(about(1, null, false)).toMatch(/You can join as before\. If you use the extra mods:/);
  });
});

describe("a file with things that this page cannot see", () => {
  const load = (lines: string[], over: Parameters<typeof state>[0] = {}) => {
    const { patch } = importCompose(["services:", "  mc:", "    image: itzg/minecraft-server", ...lines, ""].join("\n"));
    return state({ ...patch, mcVersion: "1.21.1", loaderVersion: "0.16.10", ...over });
  };
  const env = ["    environment:", "      TYPE: FABRIC", "      VERSION: 1.21.1"];

  it("does not say that players need no mods when it installs others", () => {
    const s = load([...env, "      CURSEFORGE_FILES: jei", "    ports: [25565:25565]"]);
    const voice = { ...s, mods: [mod("simple-voice-chat")] };
    expect(joinSteps(joinContext(s))[0].body).toMatch(/No mod from this kit is needed to join, but check whether those from CURSEFORGE_FILES in your file are\./);
    for (const text of [buildReadme(s), buildReadme(voice), buildPlayerInstructions(voice), inviteMessage({ ...joinContext(voice), server: "Family", address: "", zip: "a.zip" })]) {
      expect(text).not.toMatch(/needs no mods|join with plain|plain Minecraft|Nothing extra|also join without|Without mods:/);
    }
    expect(buildPlayerInstructions(voice)).toMatch(/optional, but the server may need others: ask whoever runs it/);
  });

  it("says that there may be more than the mods in the list", () => {
    const s = load([...env, "      CURSEFORGE_FILES: jei"], { mods: [mod("ores", { clientSide: "required" })] });
    expect(buildPlayerInstructions(s)).toContain("The server may need others too: ask whoever runs it.");
    expect(joinSteps(joinContext(s))[0].body).toContain("Check too whether you need those from CURSEFORGE_FILES in your file.");
  });

  it("names every folder with a part of the world", () => {
    const lines = [...env, "    volumes: [./data:/data, /mnt/ssd/world:/data/world]"];
    const { deployed } = importCompose(["services:", "  mc:", "    image: itzg/minecraft-server", ...lines, ""].join("\n"));
    const text = buildReadme(load(lines, { deployed: { ...deployed!, mods: [] } }));
    expect(text).toMatch(/are in the `data` folder next to docker-compose\.yml and `\/mnt\/ssd\/world`\. To back them up, .*copy all of them/);
    expect(text).toContain("Its files in `/mnt/ssd/world` have to go to the same place there.");
  });

  it("only warns a NAS about a folder next to the file when there is one", () => {
    const nas = (volume: string) => buildReadme(load([...env, `    volumes: ["${volume}:/data"]`], { host: "nas" }));
    expect(nas("./mcdata")).toMatch(/cannot find a folder like \.\/mcdata\..*replace \.\/mcdata in the text/);
    expect(nas("/volume1/docker/mc")).not.toMatch(/cannot find a folder like/);
  });

  it("does not name a port that only another container knows", () => {
    const s = load(env, { mods: [mod("simple-voice-chat")] });
    const c = joinContext(s);
    expect(c.through).toBe(true);
    const steps = [joinSteps(c), joinSteps({ ...c, host: "nas" }), ...FRIEND_PATHS.map(({ id }) => friendSteps(id, c))].flat();
    expect(steps.map((x) => `${x.body} ${x.code ?? ""}`).join("\n")).not.toMatch(/25565/);
    expect(steps.find((x) => x.title === "Open the port on your router")!.body).toMatch(/^Forward the port that your proxy or other container opens for players \(.*\) and 24454\/udp to/);
    expect(joinContext(load([...env, "    ports: [25565:25565]"])).through).toBe(false);
    expect(joinContext(state()).through).toBe(false);
  });

  it("names a volume the way Docker does, or says where the name is", () => {
    const world = (name: string[], volumes: string[]) => {
      const { patch } = importCompose([...name, "services:", "  mc:", "    image: itzg/minecraft-server", ...env, "    volumes: [world:/data]", "volumes:", ...volumes, ""].join("\n"));
      return buildReadme(state({ ...patch, mcVersion: "1.21.1" }));
    };
    expect(world(["name: smp"], ["  world: {}"])).toContain("In Docker Desktop it is called `smp_world`");
    for (const text of [world([], ["  world: {}"]), world(["name: smp"], ["  world: {external: true, name: old-world}"]), world(["name: ${STACK:-smp}"], ["  world: {}"])]) {
      expect(text).toContain("in the volume that docker-compose.yml calls `world`, not in this folder");
    }
  });
});

describe("buildReadme", () => {
  it("says where a world in a volume is, by the name Docker shows, and how to copy it", () => {
    const readme = buildReadme(state({ serverName: "Family", server: { ...state().server, storage: "volume" } }));
    expect(readme).toContain("`family_mc-data`");
    expect(readme).toMatch(/docker compose cp mc:\/data \.\/world-backup/);
  });
  it("explains the pages of the website that its steps name", () => {
    expect(buildReadme(state())).toMatch(/“Server step”, “Mods step” and “Export step” in this file are pages of/);
  });
  it("mentions mods that only the imported file knows", () => {
    const { patch } = importCompose("services:\n  mc:\n    image: itzg/minecraft-server\n    environment:\n      TYPE: FABRIC\n      VERSION: 1.21.1\n      CURSEFORGE_FILES: create\n");
    expect(buildReadme(state(patch))).toMatch(/also installs mods from `CURSEFORGE_FILES`/);
    expect(buildReadme(state())).not.toMatch(/also installs mods/);
  });
  it("points players to their folder and names the port to forward", () => {
    const readme = buildReadme(state({ mods: [mod("waystones", { clientSide: "required" })] }));
    expect(readme).toContain("[waystones](https://modrinth.com/mod/waystones)");
    expect(readme).toContain("`players/` folder");
    expect(readme).toContain("Forward 25565/tcp");
    expect(readme).toContain("### Windows");
  });

  it("starts with the system that the server runs on", () => {
    const at = (host: "nas" | "mac") => buildReadme(state({ host })).match(/^### .*/m)![0];
    expect([at("nas"), at("mac")]).toEqual(["### NAS / Portainer", "### macOS"]);
  });

  it("sizes Docker Desktop's memory from the server's memory setting", () => {
    const readme = buildReadme(state({ server: { ...state().server, memory: 8 } }));
    expect(readme).toContain("set Memory to at least 10 GB");
    expect(readme).toContain("Use Docker Engine, not Docker Desktop");
  });
});
