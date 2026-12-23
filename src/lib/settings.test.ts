import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { iconError, issuesFor } from "../hooks/useBuilder";
import { buildCompose } from "./compose";
import { detectOs } from "./download";
import { state } from "./fixtures";
import { ADVANCED, RULES, badNames, changedSettings, rulesSummary } from "./settings";
import { decodeShare, encodeShare, openShared } from "./share";
import { DEFAULT_SERVER, newSetup, withHost, type BuilderState } from "./state";

const fresh = (over: Partial<BuilderState> = {}): BuilderState => ({ ...newSetup(), mcVersion: "1.21.1", ...over });
const device = (userAgent: string, platform?: string, maxTouchPoints = 0, coarse = false) =>
  detectOs({ userAgent, maxTouchPoints, userAgentData: platform ? { platform } : undefined }, coarse);

describe("detectOs", () => {
  it("does not take a phone or tablet for the server", () => {
    expect(device("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "Windows")).toBe("windows");
    expect(device("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toBe("mac");
    expect(device("Mozilla/5.0 (X11; Linux x86_64)", "Linux")).toBe("linux");
    expect(device("Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile", "Android")).toBeNull();
    expect(device("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)")).toBeNull();
    expect(device("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", undefined, 5)).toBeNull();
    // A large Android tablet asks for the pages of a computer.
    expect(device("Mozilla/5.0 (X11; Linux x86_64)", undefined, 5, true)).toBeNull();
    expect(device("Mozilla/5.0 (X11; Linux x86_64)", "Linux", 10, false)).toBe("linux");
  });
});

describe("where the server runs", () => {
  it("chooses the storage for a new server until someone else does", () => {
    const windows = withHost(fresh(), "windows");
    expect(windows.server.storage).toBe("volume");
    expect(withHost(windows, "linux").server.storage).toBe("folder");
    expect(withHost({ ...windows, auto: { memory: true, storage: false } }, "linux").server.storage).toBe("volume");
  });

  it("never moves the world of a server that exists", () => {
    const s = fresh({ deployed: {} as BuilderState["deployed"] });
    expect(withHost(s, "windows").server.storage).toBe("folder");
  });

  it("keeps backups in a volume on a NAS, where relative folders break", () => {
    const yaml = (host: "nas" | "linux") => parse(buildCompose(withHost(fresh({ server: { ...newSetup().server, backups: true } }), host)));
    expect(yaml("nas").services.backups.volumes).toEqual(["mc-data:/data:ro", "mc-backups:/backups"]);
    expect(yaml("nas").volumes).toEqual({ "mc-data": {}, "mc-backups": {} });
    expect(yaml("linux").services.backups.volumes).toEqual(["./data:/data:ro", "./backups:/backups"]);
    expect(yaml("linux").volumes).toBeUndefined();
  });
});

describe("share links and the host", () => {
  const open = (s: BuilderState, os: BuilderState["host"]) => openShared(decodeShare(encodeShare(s))!, os);
  it("brings a setup from a phone to the computer that will run it", () => {
    const phone = withHost(fresh(), null);
    expect(open(phone, "windows")).toMatchObject({ host: "windows", hostGuessed: true, auto: { memory: true, storage: true }, server: { storage: "volume", maxPlayers: 10 } });
  });
  it("keeps what the sender chose, and does not send a guess as a choice", () => {
    expect(open(withHost(fresh(), "nas"), "linux")).toMatchObject({ host: "nas", hostGuessed: false, server: { storage: "volume" } });
    expect(open(withHost(fresh(), "windows", true), "linux")).toMatchObject({ host: "linux", server: { storage: "folder" } });
  });
  it("leaves the settings of older links alone", () => {
    const old = state({ server: { ...DEFAULT_SERVER, memory: 6 } });
    expect(open(old, "windows")).toMatchObject({ host: null, auto: { memory: false, storage: false }, server: { storage: "folder", memory: 6, maxPlayers: 20 } });
  });
});

describe("closed rows", () => {
  it("says what is set and how much of it was changed", () => {
    const s = withHost(fresh(), "windows");
    expect(rulesSummary(s)).toBe("Survival · Normal difficulty · PvP on · random world · up to 10 players");
    expect([changedSettings(s, RULES), changedSettings(s, ADVANCED)]).toEqual([[], []]);
    const mine = { ...s, server: { ...s.server, pvp: false, seed: "42", levelType: "minecraft:amplified" as const, storage: "folder" as const } };
    expect(rulesSummary(mine)).toBe("Survival · Normal difficulty · PvP off · amplified world from your seed · up to 10 players");
    expect(changedSettings(mine, RULES)).toEqual(["pvp", "seed", "levelType"]);
    expect(changedSettings(mine, ADVANCED)).toEqual(["storage"]);
  });
  it("does not call the old default number of players a change", () => {
    expect(changedSettings(state(), RULES)).toEqual([]);
  });
});

describe("players", () => {
  const about = (server: Partial<BuilderState["server"]>) => issuesFor(fresh({ host: "linux", server: { ...newSetup().server, ...server } })).map((i) => i.message).join();
  it("warns when a list lets in nobody, or only you", () => {
    expect(about({ whitelistEnabled: true })).toMatch(/nobody gets in/);
    expect(about({ whitelistEnabled: true, ops: "Steve" })).toMatch(/^Only admins can join/);
    expect(about({ whitelistEnabled: true, whitelist: "Alex" })).toBe("");
  });
  it("warns about an icon that is not an address, but not about one from an imported file", () => {
    expect(about({ iconUrl: "example.com/icon.png" })).toMatch(/^The server icon needs a full link/);
    expect(about({ iconUrl: "https://example.com/icon.png" })).toBe("");
    expect(about({ iconUrl: "${ICON}" })).toBe("");
    expect(iconError("/data/icon.png", "/data/icon.png")).toBeNull();
  });
  it("spots names that no account can have", () => {
    expect(badNames("Steve, Pérez a-b .Bedrock 069a79f4-44e9-4726-a5be-fca90e38aaf5 ${OPS}")).toEqual(["Pérez", "a-b"]);
    expect(about({ ops: "Juan Pérez" })).toMatch(/“Pérez” cannot be a Minecraft username/);
    expect(about({ whitelist: "Pérez" })).toBe("");
  });
});
