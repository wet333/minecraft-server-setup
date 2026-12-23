import { afterEach, describe, expect, it, vi } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { dep, mod, state } from "./fixtures";
import { vanillaClientsCanJoin } from "./compose";
import { handOut, kitPrint } from "./existing";
import { FRIEND_PATHS, PLATFORMS, friendAddress, friendSteps, hasStarted, inviteMessage, joinSteps, startSteps } from "./guide";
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
    await expect(buildServerKit(friends())).rejects.toThrow(/checksum/);
  });

  it("refuses jars that are not on Modrinth's CDN", async () => {
    stubModrinth({ host: "evil.example.com" });
    await expect(buildServerKit(friends())).rejects.toThrow(/CDN/);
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
  it("warns about an open server only where strangers can reach it", () => {
    const cautions = (listed: boolean) => FRIEND_PATHS.map(({ id }) => friendSteps(id, { ...context(), listed }).some((x) => x.caution));
    expect(cautions(false)).toEqual([false, true, true]);
    expect(cautions(true)).toEqual([false, false, false]);
  });
  it("starts with the list of players when only listed ones can join", () => {
    for (const { id } of FRIEND_PATHS) {
      expect(friendSteps(id, { ...context(), listed: true })[0].title).toBe("Put your friends on the list");
      expect(friendSteps(id, { ...context(), listed: false }).map((x) => x.title)).not.toContain("Put your friends on the list");
    }
  });
  it("adds a tunnel for the voice chat", () => {
    const steps = friendSteps("tunnel", context({ mods: [mod("simple-voice-chat")] }));
    expect(steps.map((x) => x.title)).toContain("Create another tunnel for Simple Voice Chat");
    expect(steps.find((x) => x.code)).toMatchObject({ body: expect.stringContaining("port 24454"), code: expect.stringMatching(/^docker compose exec mc sed .*voice_host=ADDRESS:PORT.*\ndocker compose restart$/) });
  });
  it("gives a NAS commands for the container's console", () => {
    const nas = context({ host: "nas", mods: [mod("simple-voice-chat")] });
    const code = [...joinSteps(nas), ...friendSteps("tunnel", nas)].flatMap((x) => x.code ?? []);
    expect(code).toEqual(["rcon-cli op YourName", expect.stringMatching(/^sed -i/)]);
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
    expect(invite({})).toBe('Join my Minecraft server "Family"!\n\n1. You need Minecraft Java Edition 1.21.1.\n2. In the game, go to Multiplayer > Add Server and enter: [write the address here]');
    expect(invite({ mods: [mod("waystones", { clientSide: "required" })] }, "play.example.com")).toMatch(/2\. Unzip family-player-mods\.zip.*\n3\. .*play\.example\.com$/);
    expect(invite({ mods: [mod("simple-voice-chat")] })).toMatch(/You can also join without it/);
  });
});

describe("buildReadme", () => {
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
