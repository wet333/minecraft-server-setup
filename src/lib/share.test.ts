import { describe, expect, it } from "vitest";
import { mod, state } from "./fixtures";
import { decodeShare, encodeShare, readSharedHash, shareUrl } from "./share";
import { DEFAULT_SERVER } from "./state";

describe("share links", () => {
  const s = state({
    serverName: "Friends SMP",
    server: { ...DEFAULT_SERVER, difficulty: "hard", motd: "Hola ñandú 🎮" },
    mods: [mod("lithium"), mod("waystones", { clientSide: "required" })],
  });

  it("round-trips the version, name, settings and mod picks", () => {
    const patch = decodeShare(encodeShare(s))!;
    expect(patch.mcVersion).toBe("1.21.1");
    expect(patch.serverName).toBe("Friends SMP");
    expect(patch.server).toEqual({ ...DEFAULT_SERVER, difficulty: "hard", motd: "Hola ñandú 🎮" });
    expect(patch.mods!.map((m) => [m.slug, m.clientSide, m.status, m.versionId])).toEqual([
      ["lithium", "optional", "pending", null],
      ["waystones", "required", "pending", null],
    ]);
  });

  it("keeps links short enough to paste in chat", () => {
    const many = state({ mods: Array.from({ length: 30 }, (_, i) => mod(`some-mod-number-${i}`)) });
    expect(shareUrl(many, "https://x.dev/").length).toBeLessThan(2000);
  });

  it("carries where a mod is installed, and nothing about the server it came from", () => {
    const patch = decodeShare(encodeShare({
      ...s,
      mods: [mod("minimap", { sideOverride: "client" }), mod("lithium")],
      rconPassword: "s3cret",
      carried: {
        source: "CF_API_KEY: key", service: "mc", project: null, serverName: "x", mcVersion: "", server: DEFAULT_SERVER, memory: null,
        data: "/home/me/mc", alsoAt: [], volumeByProject: false,
      },
    }))!;
    expect(patch.mods!.map((m) => m.sideOverride)).toEqual(["client", undefined]);
    expect(JSON.stringify(patch)).not.toMatch(/s3cret|CF_API_KEY|home/);
  });

  it("ignores settings that are unknown or of the wrong kind", () => {
    const bad = { ...s, server: { ...DEFAULT_SERVER, motd: { a: 1 }, port: "x", memory: 6, nope: true } } as unknown as typeof s;
    expect(decodeShare(encodeShare(bad))!.server).toEqual({ ...DEFAULT_SERVER, memory: 6 });
  });

  it("does not trust what a link says about a mod or a setting", () => {
    const crafted = {
      ...s, mods: [mod("harmless", { slug: "some-other-mod, lithium" }), mod("a, b")],
      server: { ...DEFAULT_SERVER, memory: -3, mode: "nope", storage: "x", port: 70000, maxPlayers: 1.5 },
    } as unknown as typeof s;
    const patch = decodeShare(encodeShare(crafted))!;
    expect(patch.mods!.map((m) => m.slug)).toEqual(["harmless"]);
    expect(patch.server).toEqual(DEFAULT_SERVER);
    expect(decodeShare(encodeShare({ ...s, mcVersion: "1.21\", x" }))).toBeNull();
  });

  it("rejects damaged links", () => {
    expect(decodeShare("not-a-real-code")).toBeNull();
    expect(readSharedHash("#other=1")).toBeNull();
    expect(readSharedHash("#setup=cut-off")).toBe("damaged");
    expect(readSharedHash(`#setup=${encodeShare(s)}`)).toMatchObject({ serverName: "Friends SMP" });
  });
});
