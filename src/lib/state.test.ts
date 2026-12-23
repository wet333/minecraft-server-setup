import { describe, expect, it } from "vitest";
import { mod } from "./fixtures";
import { DEFAULT_SERVER, DEFAULT_STATE, parseSavedState, toProjectName } from "./state";

describe("parseSavedState", () => {
  it("falls back to defaults for missing or corrupt data", () => {
    expect(parseSavedState(null)).toEqual(DEFAULT_STATE);
    expect(parseSavedState("{not json")).toEqual(DEFAULT_STATE);
    expect(parseSavedState("42")).toEqual(DEFAULT_STATE);
  });

  it("fills fields added after the state was saved", () => {
    const restored = parseSavedState(JSON.stringify({ mcVersion: "1.20.1", server: { motd: "hi" } }));
    expect(restored.mcVersion).toBe("1.20.1");
    expect(restored.server).toEqual({ ...DEFAULT_SERVER, motd: "hi" });
    expect(restored.loaderVersion).toBe("");
  });

  it("keeps an empty port empty, which JSON saves as null", () => {
    expect(parseSavedState(JSON.stringify({ server: { ...DEFAULT_SERVER, port: NaN } })).server.port).toBeNaN();
  });

  it("asks again about mods that could not be checked", () => {
    expect(parseSavedState(JSON.stringify({ mods: [mod("a", { status: "error" })] })).mods[0]).toMatchObject({ status: "pending", resolvedFor: null });
  });

  it("queues interrupted and outdated mod lookups again", () => {
    const loading = mod("a", { status: "loading" });
    const oldDeps = { ...mod("b"), requiredDeps: [{ id: "x", slug: "x", title: "x" }] };
    const fine = mod("c");
    const restored = parseSavedState(JSON.stringify({ mods: [loading, oldDeps, fine] }));
    expect(restored.mods.map((m) => [m.slug, m.status, m.resolvedFor])).toEqual([
      ["a", "pending", null],
      ["b", "pending", null],
      ["c", "ok", "1.21.1"],
    ]);
  });
});

describe("what an older save lacks", () => {
  const server = (project: string | null, mcVersion = "1.21.1") => ({ project, mcVersion, alsoAt: [], keys: [], mods: [] });
  const load = (over: object) => parseSavedState(JSON.stringify({ mcVersion: "1.21.1", loaderVersion: "0.16.10", ...over }));

  it("gets the names of its servers, which another one must not take", () => {
    const pending = { ...server("two"), before: [server("three"), server(null)] };
    expect(load({ deployed: server("one"), pending }).names).toEqual(["one", "two", "three"]);
    expect(load({ deployed: server("one"), names: [] }).names).toEqual(["one"]);
    expect(load({ names: ["old"] }).names).toEqual(["old"]);
  });

  it("keeps the loader only for versions whose mod builds come back too", () => {
    expect(load({}).loaders).toEqual({ "1.21.1": "0.16.10" });
    expect(load({ deployed: server("one", "1.20.1"), loaders: { "1.21.1": "0.16.10", "1.20.1": "0.15.0", "1.21.11": "0.15.0" } }).loaders).toEqual({ "1.21.1": "0.16.10", "1.20.1": "0.15.0" });
  });
});

describe("toProjectName", () => {
  it.each([
    ["My Server", "my-server"],
    ["  --Friends SMP!!  ", "friends-smp"],
    ["survival_2024", "survival_2024"],
    ["¡¡¡", ""],
  ])("%j -> %j", (input, expected) => {
    expect(toProjectName(input)).toBe(expected);
  });
});
