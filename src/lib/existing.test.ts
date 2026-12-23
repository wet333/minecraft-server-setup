import { describe, expect, it } from "vitest";
import {
  asNewServer, compareVersions, confirmPending, describeServer, forFriends, freeName, friendsToTell, handOut, hasRun, isUpdating, kitPrint, needsUpdate, neverRan, onlyForFriends,
  onlyPlayersChanged, replacesServer, riskIssues, runningMods, serverStays, serverStaysText, stepsToUpdate, tickStep,
} from "./existing";
import { backupsPlace } from "./compose";
import { importCompose } from "./importCompose";
import { mod, state } from "./fixtures";
import { hasStarted, updateMessage } from "./guide";
import { buildReadme } from "./kit";
import { DEFAULT_SERVER, DEFAULT_STATE, parseSavedState, type BuilderState } from "./state";

const deployed = (s: BuilderState): BuilderState => ({ ...s, deployed: describeServer(s) });
const risks = (s: BuilderState) => riskIssues(s).map((i) => [i.tab, i.message]);

describe("riskIssues", () => {
  const server = deployed(state({ serverName: "Friends", mods: [mod("waystones"), mod("lithium")] }));

  it("says nothing for a new server or harmless changes", () => {
    expect(riskIssues(state({ mcVersion: "1.20.1" }))).toEqual([]);
    expect(riskIssues({ ...server, serverName: "Other", server: { ...DEFAULT_SERVER, memory: 8 }, mods: [...server.mods, mod("jei")] })).toEqual([]);
  });

  it("tells a one-way upgrade from a downgrade that cannot work", () => {
    expect(risks({ ...server, mcVersion: "26.4.1", mods: [] })[0]).toEqual(["version", expect.stringContaining("cannot be undone")]);
    expect(risks({ ...server, mcVersion: "1.20.1", mods: [] })[0]).toEqual(["version", expect.stringContaining("cannot be opened in the older 1.20.1")]);
  });

  it("warns when the new file would start with an empty world", () => {
    expect(risks({ ...server, server: { ...DEFAULT_SERVER, storage: "volume" } })).toEqual([["server", expect.stringContaining("keeps the world in the data folder, but the new file uses a Docker volume")]]);
    const inVolume = deployed(state({ serverName: "Friends", server: { ...DEFAULT_SERVER, storage: "volume" } }));
    expect(risks({ ...inVolume, serverName: "Other" })).toEqual([["server", expect.stringContaining("Change the name back to “Friends”")]]);
    expect(risks({ ...server, deployed: { ...server.deployed!, imported: true, service: "minecraft", data: null } })).toEqual([["server", expect.stringContaining("docker compose cp minecraft:/data ./data")]]);
  });

  it("knows the order of snapshots from Fabric's list, and is careful without it", () => {
    const versions = ["1.21.11", "26w05a", "1.21.10"].map((version) => ({ version, stable: !version.includes("w") }));
    const on = (version: string) => ({ ...server, deployed: { ...server.deployed!, mcVersion: version }, mods: server.mods });
    const message = (from: string, to: string, list = versions) => riskIssues({ ...on(from), mcVersion: to }, list)[0].message;
    expect(message("26w05a", "1.21.10")).toMatch(/cannot be opened in the older 1.21.10/);
    expect(message("26w05a", "1.21.11")).toMatch(/cannot be undone/);
    expect(message("26w05a", "1.21.10", [])).toMatch(/check that 1.21.10 is newer/);
    expect(message("", "1.21.10")).toMatch(/does not set the Minecraft version/);
  });

  it("names removed mods, but not those that are being checked or left out", () => {
    expect(risks({ ...server, mods: [mod("lithium")] })).toEqual([["mods", expect.stringMatching(/has waystones, .* If it adds blocks/)]]);
    expect(risks({ ...server, mods: [mod("lithium"), mod("waystones", { sideOverride: "client" })] })).toHaveLength(1);
    expect(risks({ ...server, mods: [mod("lithium", { status: "loading" }), mod("waystones", { status: "incompatible" })] })).toEqual([]);
  });

  it("knows which removed mods can be put back, and which are only set to another place", () => {
    const missing = (mods: BuilderState["mods"]) => riskIssues({ ...server, mods })[0].missing;
    expect(missing([mod("lithium")])).toEqual([{ id: "waystones", title: "waystones", listed: false }]);
    expect(missing([mod("lithium"), mod("waystones", { sideOverride: "client" })])).toEqual([{ id: "waystones", title: "waystones", listed: true }]);
  });

  it("offers the setting that brings the world back", () => {
    const moved = { ...server, server: { ...DEFAULT_SERVER, storage: "volume" as const } };
    expect(riskIssues(moved)[0].back).toEqual({ storage: "folder" });
    const inVolume = deployed(state({ serverName: "Friends", server: { ...DEFAULT_SERVER, storage: "volume" } }));
    expect(riskIssues({ ...inVolume, serverName: "Other" })[0].back).toEqual({ serverName: "Friends" });
    // Saved before the name was on record.
    expect(riskIssues({ ...inVolume, serverName: "Other", deployed: { ...inVolume.deployed!, serverName: undefined } })[0].back).toEqual({ serverName: "friends" });
    // Another place cannot be chosen on the page.
    expect(riskIssues({ ...moved, deployed: { ...server.deployed!, data: "/srv/mc" } })[0].back).toBeUndefined();
  });

  it("ends the warning about a name that the file takes from a variable", () => {
    const { patch, deployed: server } = importCompose("name: ${STACK:-family}\nservices:\n  mc:\n    image: itzg/minecraft-server\n    environment:\n      TYPE: FABRIC\n      VERSION: 1.21.1\n    volumes:\n      - world:/data\nvolumes:\n  world: {}\n");
    const s = state({ ...patch, deployed: { ...server!, mods: [] } });
    const back = riskIssues({ ...s, serverName: "Other" })[0].back;
    expect(back).toEqual({ serverName: "family" });
    expect(riskIssues({ ...s, serverName: "Other", ...back })).toEqual([]);
  });

  it("remembers where a mod was put, to add it back there", () => {
    expect(runningMods({ mods: [mod("modmenu", { sideOverride: "both" }), mod("lithium")] }).map((m) => m.sideOverride)).toEqual(["both", undefined]);
  });

  it("does not scare people away from a change when nobody said that the server ever ran", () => {
    const moved = { ...server, server: { ...DEFAULT_SERVER, storage: "volume" as const } };
    expect(riskIssues(moved)[0].message).toMatch(/^The server from your earlier kit .*If you never started that server, this is fine/);
    const runs = tickStep(server, "linux:Start the server", true);
    expect(riskIssues({ ...runs, server: moved.server })[0].message).toMatch(/^Your server keeps .* would start with an empty world\. Change/);
  });
});

describe("needsUpdate", () => {
  const first = state({ serverName: "Friends", mods: [mod("lithium")] });
  const given = handOut(first, first, true);
  const started = tickStep(given, "linux:Start the server", true);

  it("has nothing to update until the server that runs gets another file", () => {
    expect(needsUpdate(first)).toBe(false);
    expect(needsUpdate(given)).toBe(false);
    expect(needsUpdate(started)).toBe(false);
    const changed = { ...started, server: { ...started.server, pvp: false } };
    expect(needsUpdate(changed)).toBe(true);
    expect(needsUpdate(handOut(changed, changed, true))).toBe(true);
  });

  it("knows a server that runs without a ticked start", () => {
    const changed = { ...given, mods: [] };
    const waiting = handOut(changed, changed, true);
    expect(needsUpdate(waiting)).toBe(true);
    const runs = confirmPending(waiting);
    expect([hasRun(runs), needsUpdate(runs)]).toEqual([true, false]);
    const imported = { ...runs, deployed: { ...runs.deployed!, imported: true } };
    expect(needsUpdate(imported)).toBe(false);
    expect(needsUpdate({ ...imported, startedPrint: null })).toBe(true);
  });

  it("takes a start back when it is unticked or never worked", () => {
    expect(tickStep(started, "linux:Start the server", false).startedPrint).toBeNull();
    const changed = { ...started, mods: [] };
    const never = neverRan(handOut(changed, changed, true));
    expect([hasRun(never), needsUpdate(never), hasStarted(never.guideDone)]).toEqual([false, false, false]);
  });

  it("does not count a kit that never ran as the one in hand", () => {
    const moved = { ...given, server: { ...given.server, storage: "volume" as const } };
    const never = neverRan(moved);
    expect([never.deployed, never.handed]).toEqual([null, null]);
    // With the kit for this setup in hand, its first start is next.
    expect(neverRan(given).handed).toBe(kitPrint(given));
  });

  it("stays with the update until friends know about their new mods", () => {
    const changed = { ...started, mods: [mod("waystones", { clientSide: "required" })] };
    const runs = confirmPending(handOut(changed, changed, true));
    expect([needsUpdate(runs), isUpdating(runs)]).toEqual([false, true]);
    // Every step but the one for friends is done.
    expect(stepsToUpdate(runs.deployed!, runs).filter((x) => !runs.guideDone.includes(`update:${x.title}`)).map((x) => x.title)).toEqual(["Send your friends the new mods"]);
    const told = tickStep(runs, "update:Send your friends the new mods", true);
    expect(isUpdating(handOut({ ...told, mods: [] }, { ...told, mods: [] }, true))).toBe(false);
  });

  it("keeps a server that runs when one of two ticks is taken off", () => {
    const both = tickStep(started, "windows:Start the server", true);
    expect(needsUpdate(tickStep(both, "linux:Start the server", false))).toBe(false);
    const again = tickStep(tickStep(started, "update:Start the server", true), "update:Start the server", false);
    expect([hasRun(again), needsUpdate(again)]).toEqual([true, true]);
  });

  it("does not take the hidden marker for a step", () => {
    const ticked = tickStep(given, "update:Back up the world", true);
    expect([isUpdating(ticked), hasRun(ticked)]).toEqual([true, true]);
    expect(isUpdating(tickStep(ticked, "update:Back up the world", false))).toBe(false);
  });

  it("forgets the start with the server", () => {
    expect(started.startedPrint).toBe(kitPrint(started));
    expect(asNewServer(started).startedPrint).toBeNull();
  });
});

describe("describeServer", () => {
  it("remembers every variable that was ever written", () => {
    const s = deployed(state({ server: { ...DEFAULT_SERVER, onlineMode: false } }));
    expect(describeServer({ ...s, server: DEFAULT_SERVER }).keys).toContain("ONLINE_MODE");
  });
});

describe("handing out a file", () => {
  const old = ["services:", "  minecraft:", "    image: itzg/minecraft-server", "    environment:", "      TYPE: FABRIC", "      VERSION: 1.21.1", ""].join("\n");
  const imported = (): BuilderState => {
    const { patch, deployed: server } = importCompose(old);
    return { ...DEFAULT_STATE, ...patch, deployed: { ...server!, mods: [] } };
  };
  const commands = (s: BuilderState) => stepsToUpdate(s.deployed!, s).map((x) => x.code).join("\n");

  it("keeps the warnings and the steps of the running server until the user says it was updated", () => {
    const s = imported();
    const after = handOut(s, s);
    expect(after.pending).not.toBeNull();
    expect(riskIssues(after)).toEqual(riskIssues(s));
    expect(riskIssues(after)[0].message).toContain("docker compose cp minecraft:/data ./data");
    expect(commands(after)).toBe("docker compose stop\ndocker compose cp minecraft:/data ./data\ndocker compose down\n\ndocker compose up -d");
    expect(riskIssues({ ...after, deployed: after.pending, pending: null })).toEqual([]);
  });

  it("moves on by itself when nothing is at stake", () => {
    const first = handOut(state(), state());
    expect(first.deployed).not.toBeNull();
    const next = { ...first, mods: [mod("jei")] };
    expect(handOut(next, next)).toMatchObject({ pending: null, deployed: { mods: [{ id: "jei" }] } });
  });

  it("records the file, not what the page shows by then", () => {
    expect(handOut(state({ mcVersion: "26.1" }), state()).deployed!.mcVersion).toBe("1.21.1");
    const other = imported();
    expect(handOut(other, state())).toBe(other);
  });

  it("warns about going back from a file that the server may already run", () => {
    const first = handOut(state(), state());
    const newer = { ...first, mcVersion: "26.1", mods: [mod("waystones")] };
    const waiting = handOut(newer, newer);
    expect(waiting.pending!.mcVersion).toBe("26.1");
    // Going on from there is no new risk.
    expect(risks(waiting)).toEqual(risks(newer));
    const back = { ...waiting, mcVersion: "1.21.1", mods: [] };
    const expected = [["version", expect.stringMatching(/^If your server already runs .* is on Minecraft 26.1 and cannot be opened in the older 1.21.1/)], ["mods", expect.stringMatching(/it has waystones, and this setup does not/)]];
    expect(risks(back)).toEqual(expected);
    // Downloading the older file does not settle which of them runs.
    const twice = handOut(back, back);
    expect(twice.deployed!.mcVersion).toBe("1.21.1");
    expect(risks(twice)).toEqual(expected);
    expect(risks(confirmPending(twice))).toEqual([]);
    expect(confirmPending(twice)).toMatchObject({ pending: null, deployed: { mcVersion: "1.21.1" } });
    // Files that the next one just continues are dropped.
    const on = { ...waiting, mods: [mod("waystones"), mod("jei")] };
    expect(handOut(on, on).pending!.before).toEqual([]);
    // Where both files keep the world in the same place, one warning is enough.
    const volume = { ...DEFAULT_SERVER, storage: "volume" as const };
    const moved = { ...waiting, mcVersion: "26.1", server: volume };
    expect(risks(moved).filter(([tab]) => tab === "server")).toHaveLength(1);
    const elsewhere = { ...moved, pending: { ...waiting.pending!, data: "/srv/mc" } };
    expect(risks(elsewhere)).toContainEqual(["server", expect.stringMatching(/its world is in the folder \/srv\/mc, but the new file uses a Docker volume/)]);
  });

  it("has the commands for players who lose access", () => {
    const access = (whitelist: string, ops: string, whitelistEnabled = true) => ({ ...DEFAULT_SERVER, whitelistEnabled, whitelist, ops });
    const s = deployed(state({ server: access("Steve, Alex", "Steve, Alex") }));
    const less = { ...s, server: access("steve", "") };
    expect(risks(less)).toEqual([
      ["server", expect.stringMatching(/^Alex can still join after the update, until .*“Take away access”/)],
      ["server", expect.stringMatching(/^Steve and Alex stay admins after the update/)],
    ]);
    // A step takes care of it, so there is nothing to review.
    expect(riskIssues(less).every((i) => i.note)).toBe(true);
    const command = (x: BuilderState) => stepsToUpdate(x.deployed!, x).filter((step) => step.title === "Take away access").map((step) => step.code);
    expect(command(less)).toEqual(["docker compose exec mc rcon-cli whitelist remove Alex\ndocker compose exec mc rcon-cli deop Steve\ndocker compose exec mc rcon-cli deop Alex"]);
    expect(command(handOut(less, less))).toEqual(command(less));
    expect(command(s)).toEqual([]);
    // The server's list outlives a time without a whitelist.
    const open = { ...s, server: access("Steve, Alex", "Steve, Alex", false) };
    const closed = { ...handOut(open, open), server: access("Steve", "Steve, Alex") };
    expect(command(closed)).toEqual(["docker compose exec mc rcon-cli whitelist remove Alex"]);
    // Without a whitelist there is nobody to lock out.
    expect(risks({ ...s, server: access("", "Steve, Alex", false) })).toEqual([]);
  });

  it("does not put text from a file into a command, and trusts a file that synchronizes the lists", () => {
    const load = (...env: string[]): BuilderState => {
      const { patch, deployed: server } = importCompose([old.trimEnd(), ...env.map((e) => `      ${e}`), ""].join("\n"));
      return { ...DEFAULT_STATE, ...patch, deployed: { ...server!, data: "./data", mods: [] } };
    };
    const odd = load('OPS: "Alex;reboot, $(id), ${WHO}, Steve"');
    const code = (s: BuilderState) => stepsToUpdate(s.deployed!, s).at(-1)!.code;
    expect(code({ ...odd, server: { ...odd.server, ops: "" } })).toBe("docker compose exec minecraft rcon-cli deop Steve");
    const synced = load("OPS: Steve, Alex", "EXISTING_OPS_FILE: SYNCHRONIZE");
    expect(code({ ...synced, server: { ...synced.server, ops: "Steve" } })).toBe("docker compose up -d");
    // The image skips an empty list.
    expect(code({ ...synced, server: { ...synced.server, ops: "" } })).toMatch(/deop Steve\n.*deop Alex/);
  });

  it("does not promise a world from a folder that the new file does not read", () => {
    const s = imported();
    const texts = (x: BuilderState) => stepsToUpdate(x.deployed!, x).map((step) => step.body).join(" ");
    expect(texts(s)).toMatch(/reads the world from there.*opens the same world\./);
    const volume = texts({ ...s, server: { ...s.server, storage: "volume" } });
    expect(volume).toMatch(/does not read that folder/);
    expect(volume).toMatch(/starts with an empty world/);
  });

  it("sends a risky file for a server made here to the update steps too", () => {
    const first = handOut(state(), state());
    expect(replacesServer(state())).toBe(false);
    expect(replacesServer(first)).toBe(false);
    const newer = { ...first, mcVersion: "26.1" };
    expect(replacesServer(newer)).toBe(true);
    expect(buildReadme(newer)).toMatch(/## Update the server you already have[\s\S]*Back up the world/);
    expect(buildReadme(first)).not.toMatch(/Update the server you already have/);
    expect(replacesServer(imported())).toBe(true);
  });

  it("does not promise the same world when it is stored elsewhere", () => {
    const s = deployed(state());
    expect(stepsToUpdate(s.deployed!, s).at(-1)!.body).toMatch(/opens the same world\.$/);
    expect(stepsToUpdate(s.deployed!, { ...s, server: { ...s.server, storage: "volume" } }).at(-1)!.body).toMatch(/starts with an empty world/);
  });

  it("gives a new server a name of its own, so Docker does not replace the running one", () => {
    const named = (serverName: string) => asNewServer(deployed(state({ serverName })));
    expect(["family", "family-2", "Friends SMP", "Friends SMP 9", ""].map((n) => named(n).serverName)).toEqual(["family-2", "family-3", "Friends SMP 2", "Friends SMP 10", "my-server-2"]);
    expect(named("family")).toMatchObject({ carried: null, deployed: null, pending: null });
  });

  it("gives a new server a port of its own", () => {
    const port = (n: number) => asNewServer(deployed(state({ server: { ...DEFAULT_SERVER, port: n } }))).server.port;
    expect([port(25565), port(65535), port(NaN)]).toEqual([25566, 65535, NaN]);
  });

  it("remembers the names of servers that left the app", () => {
    const first = handOut(state({ serverName: "Family" }), state({ serverName: "Family" }));
    expect(first.names).toEqual(["family"]);
    expect(handOut(first, first).names).toEqual(["family"]);
    expect([freeName("Family", first.names), freeName("Other", first.names)]).toEqual(["Family-2", "Other"]);
    expect(freeName("my-server", ["my-server", "my-server-2"])).toBe("my-server-3");
    expect(asNewServer({ ...first, names: ["family", "family-2"] }).serverName).toBe("Family-3");
  });

  it("starts clean when no server ever ran", () => {
    const s = handOut(state({ auto: { memory: false, storage: true } }), state({ auto: { memory: false, storage: true } }));
    // The kit in hand is still the one to start.
    expect(neverRan(s).deployed).not.toBeNull();
    const nas = neverRan({ ...s, host: "nas", mods: [mod("lithium")] });
    expect(nas).toMatchObject({ deployed: null, pending: null, names: [], server: { storage: "volume" } });
    expect(riskIssues(nas)).toEqual([]);
  });
});

describe("compareVersions", () => {
  it("orders releases and gives up on snapshots", () => {
    expect(compareVersions("1.21.11", "1.21.2")).toBeGreaterThan(0);
    expect(compareVersions("1.21", "26.1")).toBeLessThan(0);
    expect(compareVersions("1.21", "1.21.0")).toBe(0);
    expect(compareVersions("26.4.1-rc-4", "26.4")).toBeNull();
  });
});

describe("what friends have to change", () => {
  const minimap = (versionId: string) => mod("minimap", { clientSide: "required", serverSide: "unsupported", versionId });
  const last = (s: BuilderState) => stepsToUpdate(s.deployed!, s).at(-1)!;
  const TOLD = "update:Send your friends the new mods";
  const start = () => {
    const first = state({ mods: [minimap("one"), mod("lithium")] });
    return handOut(first, first, true);
  };
  const withMap = (s: BuilderState, versionId: string) => ({ ...s, mods: [minimap(versionId), mod("lithium")] });

  it("is said only when their mods or the version change", () => {
    const s = start();
    expect(last(s).title).toBe("Start the server");
    expect(last(withMap(s, "two"))).toMatchObject({ title: "Send your friends the new mods", body: expect.stringMatching(/^1 mod in their folder is new or changed/) });
    expect(last({ ...s, mods: [minimap("one"), mod("lithium", { versionId: "new" })] }).title).toBe("Start the server");
    const plain = state();
    expect(last({ ...handOut(plain, plain), mcVersion: "1.21.4" }).body).toBe("They now join with Minecraft 1.21.4.");
  });

  it("is still said after the new kit is downloaded, until it is ticked and another one follows", () => {
    const two = withMap(start(), "two");
    const out = handOut(two, two, true);
    expect(out.pending).toBeNull();
    expect(last(out).title).toBe("Send your friends the new mods");
    // The ticked step does not vanish under the pointer.
    const told = { ...out, guideDone: [TOLD] };
    expect(last(told).title).toBe("Send your friends the new mods");
    const again = handOut(told, told, true);
    expect(last(again).title).toBe("Start the server");
    expect(again.guideDone).toEqual([]);
    expect(last(withMap(again, "three")).title).toBe("Send your friends the new mods");
  });

  it("is all there is to do when the file for the server stays the same", () => {
    const runs = tickStep(start(), "linux:Start the server");
    const two = withMap(runs, "two");
    expect([onlyPlayersChanged(two), onlyForFriends(two), needsUpdate(two)]).toEqual([true, true, true]);
    const out = handOut(two, two, true);
    expect(stepsToUpdate(out.deployed!, out).map((x) => x.title)).toEqual(["Send your friends the new mods"]);
    expect(buildReadme(two)).toMatch(/## What changes for your friends\n\nYour server stays as it is: only the mods for players changed\.\n\n1\. \*\*Send your friends/);
    // Said, it stays on the page, and nothing is left to do.
    const told = tickStep(out, TOLD);
    expect([onlyForFriends(told), needsUpdate(told), friendsToTell(told)]).toEqual([true, false, undefined]);
    // They can keep a mod that the setup no longer has.
    const fewer = { ...runs, mods: [mod("lithium")] };
    expect([onlyPlayersChanged(fewer), onlyForFriends(fewer), needsUpdate(fewer)]).toEqual([true, false, false]);
    // Another file for the server needs all the steps, also once its start is ticked.
    const both = { ...two, server: { ...two.server, pvp: false } };
    const started = tickStep(handOut(both, both, true), "update:Start the server");
    expect([onlyForFriends(both), onlyForFriends(started)]).toEqual([false, false]);
    expect(stepsToUpdate(started.deployed!, started)).toHaveLength(5);
  });

  it("ticks the steps before the start along with it", () => {
    const quiet = { ...start(), server: { ...state().server, pvp: false } };
    const done = tickStep(quiet, "update:Start the server").guideDone;
    expect(stepsToUpdate(quiet.deployed!, quiet).every((x) => done.includes(`update:${x.title}`))).toBe(true);
  });

  it("says that mods which fit two versions still need Fabric for the new one", () => {
    expect(last({ ...start(), mcVersion: "1.21.4" })).toMatchObject({ title: "Tell your friends about the new version", body: "They now join with Minecraft 1.21.4. They need Fabric for that version too, but no new mods." });
  });

  it("adds up the kits that friends did not hear about", () => {
    const two = withMap(start(), "two");
    const more = { ...handOut(two, two, true) };
    const both = { ...more, mods: [...more.mods, mod("waystones", { clientSide: "required" })] };
    expect(last(handOut(both, both, true)).body).toMatch(/^2 mods/);
  });

  it("survives the word that the server runs the new file", () => {
    const next = { ...withMap(start(), "two"), mcVersion: "1.21.4" };
    const out = handOut(next, next, true);
    expect(out.pending).not.toBeNull();
    expect(last(confirmPending(out)).title).toBe("Send your friends the new mods");
  });

  it("is in the README of the new kit", () => {
    expect(buildReadme(start())).not.toContain("already play here");
    expect(buildReadme(withMap(start(), "two"))).toMatch(/## If your friends already play here\n\n\*\*Send your friends the new mods\.\*\* 1 mod/);
  });

  it("does not take untouched mods of an older save for new ones, except those its kit left out", () => {
    const s = start();
    const old = { ...s, friendsHave: null, deployed: { ...s.deployed!, friends: undefined } };
    expect(last(old).title).toBe("Start the server");
    const voice = state({ mods: [mod("simple-voice-chat")] });
    const before = handOut(voice, voice);
    expect(last({ ...before, friendsHave: null, deployed: { ...before.deployed!, friends: undefined } }).body).toMatch(/^1 mod .*can still join without it\. Those who want it need/);
  });

  it("tells everyone about the version when mods are only recommended", () => {
    const voice = state({ mods: [mod("simple-voice-chat")] });
    const next = { ...handOut(voice, voice), mcVersion: "1.21.4", mods: [mod("simple-voice-chat", { versionId: "new" })] };
    expect(last(next)).toMatchObject({ title: "Tell your friends about the new version", body: expect.stringMatching(/^They now join with Minecraft 1\.21\.4\. Those who use the recommended mods/) });
  });
});

describe("a server through several kits", () => {
  const map = (versionId = "one") => mod("minimap", { clientSide: "required", serverSide: "unsupported", versionId });
  const FRIENDS = "Send your friends the new mods";
  const titles = (s: BuilderState) => stepsToUpdate(s.deployed!, s).map((x) => x.title);
  const set = (s: BuilderState, over: Partial<BuilderState["server"]>) => ({ ...s, server: { ...s.server, ...over } });
  const kit = (s: BuilderState) => handOut(s, s, true);
  const first = (over: Parameters<typeof state>[0] = {}) => kit(state({ mods: [mod("lithium")], ...over }));
  const running = (over?: Parameters<typeof state>[0]) => tickStep(first(over), "linux:Start the server");

  it("asks whether an earlier file runs until someone says so, also after docker-compose.yml alone", () => {
    const one = first();
    expect(one.doubt).toBe(false);
    // The same kit again is still the first one.
    expect(kit(one).doubt).toBe(true);
    expect(handOut(one, one).doubt).toBe(false);
    const other = set(one, { ops: "Steve" });
    const alone = handOut(other, other);
    expect([alone.doubt, parseSavedState(JSON.stringify(alone)).doubt, hasRun(alone)]).toEqual([true, true, false]);
    expect(neverRan(alone).doubt).toBe(false);
    expect(parseSavedState(JSON.stringify({ ...one, doubt: undefined })).doubt).toBe(false);
  });

  it("keeps the ticks and the news for friends when the same kit is downloaded again", () => {
    const next = set({ ...running(), mods: [mod("lithium"), map()] }, { pvp: false });
    const done = tickStep(kit(next), "update:Start the server");
    const again = kit(done);
    expect(again.guideDone).toEqual(done.guideDone);
    expect(friendsToTell(again)?.title).toBe(FRIENDS);
  });

  it("has nothing to update when a mod for players goes away again", () => {
    const added = tickStep(kit({ ...running(), mods: [mod("lithium"), map()] }), `update:${FRIENDS}`);
    const back = { ...added, mods: [mod("lithium")] };
    expect([onlyPlayersChanged(back), needsUpdate(back), onlyForFriends(back), titles(back)]).toEqual([true, false, false, []]);
    expect(serverStaysText(back)).toBe("Your server stays as it is: only the mods for players changed. Your friends need no new mods.");
    // The tick for the last kit does not count for another mod.
    const more = { ...added, mods: [...added.mods, mod("sodium", { clientSide: "required", serverSide: "unsupported" })] };
    expect([needsUpdate(more), friendsToTell(more)?.title]).toEqual([true, FRIENDS]);
  });

  it("does not take the first kit for the running one after another file left", () => {
    const four = running({ server: { ...DEFAULT_SERVER, memory: 4 } });
    const back = set(kit(set(four, { memory: 6 })), { memory: 4 });
    expect([needsUpdate(back), needsUpdate(kit(back))]).toEqual([true, true]);
    expect(buildReadme(back)).toContain("## Update the server you already have");
    const known = tickStep(kit(back), "update:Start the server");
    expect(needsUpdate(known)).toBe(false);
  });

  it("asks for one step when nobody said that the server runs, but its file never changed", () => {
    const two = kit({ ...first(), mods: [mod("lithium"), map()] });
    expect([titles(two), serverStays(two), needsUpdate(two)]).toEqual([[FRIENDS], true, false]);
    const other = kit(set(two, { pvp: false }));
    expect(titles(other)).toHaveLength(5);
    // Not when a different one was handed out in between.
    expect(titles(kit(set(other, { pvp: true })))).toHaveLength(5);
  });

  it("takes back the steps that were only ticked along with the start", () => {
    const next = kit(set(running(), { pvp: false }));
    const slip = tickStep(tickStep(next, "update:Start the server"), "update:Start the server");
    expect([slip.guideDone.filter((k) => k.startsWith("update:") && k !== "update:handed out"), isUpdating(slip)].flat().join()).not.toMatch(/Back up|Take the old|Replace/);
    const backup = tickStep(next, "update:Back up the world");
    expect(tickStep(tickStep(backup, "update:Start the server"), "update:Start the server").guideDone).toContain("update:Back up the world");
  });

  it("starts with the last file when the ones before it never ran", () => {
    const moved = kit(set(first(), { storage: "volume" }));
    expect(moved.pending).not.toBeNull();
    const started = tickStep(moved, "linux:Start the server");
    expect([started.pending, needsUpdate(started), riskIssues(started)]).toEqual([null, false, []]);
    // Its world is on record, also when the setup changed after that kit.
    const later = tickStep(set(moved, { pvp: false }), "linux:Start the server");
    expect(riskIssues(set(later, { storage: "folder" }))).toHaveLength(1);
  });

  it("tells friends that they can join as before when only extras changed", () => {
    const news = (s: BuilderState) => updateMessage({ ...forFriends(s.deployed!, s), server: "Family", zip: "mods.zip", instructions: "HOW-TO-INSTALL.txt" })!;
    const extra = { ...running(), mods: [mod("lithium"), map()] };
    expect(news(extra)).toMatch(/^There are new mods for our Minecraft server "Family"\. You can join as before\. If you use the extra mods:\n\n1\. .*If you played without mods until now, follow HOW-TO-INSTALL\.txt/);
    const must = { ...running(), mods: [mod("lithium"), mod("ores", { clientSide: "required" })] };
    expect(news(must)).toMatch(/^I updated our Minecraft server "Family"\. Before you join again:/);
    expect(stepsToUpdate(must.deployed!, must).at(-1)!.body).toMatch(/Those who played without mods until now need Fabric too/);
  });
});

describe("the last kit and the ticks", () => {
  const first = () => {
    const s = state({ mods: [mod("waystones", { clientSide: "required" })] });
    return handOut(s, s, true);
  };
  const quiet = (s: BuilderState) => ({ ...s, server: { ...s.server, pvp: false } });

  it("the compose file alone is enough while the players' mods are the same", () => {
    const next = quiet(first());
    expect(next.handed).not.toBe(kitPrint(next));
    const out = handOut(next, next);
    expect(out.handed).toBe(kitPrint(out));
    const more = { ...out, mods: [...out.mods, mod("other", { clientSide: "required" })] };
    expect(handOut(more, more).handed).toBe(out.handed);
    const never = state();
    expect(handOut(never, never).handed).toBeNull();
  });

  it("an update under way keeps its ticks, a finished one starts over", () => {
    const under = { ...quiet(first()), guideDone: ["linux:Start the server", "update:Back up the world"] };
    expect(handOut(under, under).guideDone).toEqual(under.guideDone);
    const done = { ...under, guideDone: [...under.guideDone, "update:Start the server"] };
    expect(handOut(done, done).guideDone).toEqual(["linux:Start the server"]);
  });
});

describe("backups of a server that already makes them", () => {
  const on = (over: Partial<BuilderState> = {}) => state({ ...over, server: { ...DEFAULT_SERVER, backups: true } });
  it("stay in their place when the host changes", () => {
    const s = on();
    const nas = { ...handOut(s, s), host: "nas" as const };
    expect(backupsPlace(nas)).toBe("./backups");
    // Saved before the place was on record.
    expect(backupsPlace({ ...nas, deployed: { ...nas.deployed!, backups: undefined } })).toBe("./backups");
    // Off and on again.
    const off = { ...nas, server: { ...nas.server, backups: false } };
    const handed = handOut(off, off);
    expect(backupsPlace({ ...handed, server: on().server })).toBe("./backups");
  });
  it("go to a volume on a NAS that had none", () => {
    expect(backupsPlace(on({ host: "nas" }))).toBe("mc-backups");
    const s = state({ host: "nas" });
    expect(backupsPlace({ ...handOut(s, s), server: on().server })).toBe("mc-backups");
  });
});

describe("rounds of updates", () => {
  const map = (versionId: string) => mod("minimap", { clientSide: "required", serverSide: "unsupported", versionId });
  const last = (s: BuilderState) => stepsToUpdate(s.deployed!, s).at(-1)!;
  const imported = (env = "") => {
    const { patch } = importCompose(`services:\n  mc:\n    image: itzg/minecraft-server\n    environment:\n      TYPE: FABRIC\n${env}    volumes:\n      - ./data:/data\n`);
    const s = state({ ...patch, mcVersion: "1.21.1", mods: [] });
    return { ...s, deployed: { ...describeServer(s), imported: true, mcVersion: patch.mcVersion ?? "" } };
  };

  it("tells friends about a new version also when the imported file had none", () => {
    const s = imported();
    const runs = confirmPending(handOut(s, s));
    expect(runs.pending).toBeNull();
    expect(last({ ...runs, mcVersion: "1.21.4" }).body).toBe("They now join with Minecraft 1.21.4.");
  });

  it("does not take the builds of another version for what friends of an older save have", () => {
    const s = state({ mods: [map("one")] });
    const old = { ...handOut(s, s), friendsHave: null };
    const next = { ...old, deployed: { ...old.deployed!, friends: undefined }, mcVersion: "1.21.4", mods: [map("two")] };
    expect(last(next).body).toMatch(/^1 mod .*Fabric for Minecraft 1\.21\.4/);
  });

  it("starts friends with the last kit at the first start", () => {
    const s = state({ mods: [mod("lithium")] });
    const first = handOut(s, s);
    const more = { ...first, mods: [...first.mods, map("one")] };
    const out = handOut(more, more, true);
    expect(last(tickStep(out, "linux:Start the server")).title).toBe("Start the server");
    expect(last(neverRan(out)).title).toBe("Start the server");
    // A server that was started already keeps counting.
    const running = tickStep(first, "linux:Start the server");
    const next = { ...running, mods: more.mods };
    expect(last(tickStep(handOut(next, next, true), "nas:Deploy it")).title).toBe("Send your friends the new mods");
  });

  it("keeps the ticks once the server runs the file, until the next one, and remembers what friends were told", () => {
    const s = imported("      VERSION: 1.21.1\n");
    const next = { ...s, mcVersion: "1.21.4", mods: [map("one")] };
    const out = tickStep(handOut(next, next, true), "update:Send your friends the new mods");
    const runs = confirmPending(out);
    expect(isUpdating(runs)).toBe(true);
    expect(last(runs).title).toBe("Start the server");
    const other = { ...runs, server: { ...runs.server, pvp: false } };
    expect(handOut(other, other, true).guideDone).toEqual([]);
  });

  it("does not carry a backup over to the next change", () => {
    const s = state();
    const quiet = (over: Partial<BuilderState["server"]>) => (x: BuilderState) => ({ ...x, server: { ...x.server, ...over } });
    const out = tickStep(handOut(s, s), "update:Back up the world");
    // The same file again belongs to the same round.
    expect(handOut(out, out).guideDone).toContain("update:Back up the world");
    const other = quiet({ pvp: false })(out);
    expect(handOut(other, other).guideDone).toEqual([]);
    // Ticked for a file that has not left yet.
    const ahead = tickStep(quiet({ pvp: false })(handOut(s, s)), "update:Back up the world");
    expect(handOut(ahead, ahead).guideDone).toEqual(["update:Back up the world"]);
  });

  it("moves the backups along with a world that moves", () => {
    const s = state({ server: { ...DEFAULT_SERVER, backups: true } });
    const out = handOut(s, s);
    expect(backupsPlace({ ...out, host: "nas", server: { ...out.server, storage: "volume" } })).toBe("mc-backups");
  });
});
