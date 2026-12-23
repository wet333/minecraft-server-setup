import { describe, expect, it } from "vitest";
import { issuesFor } from "../hooks/useBuilder";
import { handOut } from "./existing";
import { dep, mod, state } from "./fixtures";
import { importCompose } from "./importCompose";
import type { BuilderState } from "./state";
import { exportBlock, stepStatus } from "./status";

const text = (s: BuilderState, id: Parameters<typeof stepStatus>[2]) => stepStatus(s, issuesFor(s), id);

describe("stepStatus", () => {
  it("asks where the server will run while that decides the storage", () => {
    const open = state({ eulaAccepted: true, auto: { memory: true, storage: true } });
    expect(text(open, "server")).toEqual({ text: "1 to review", tone: "warning" });
    expect(text({ ...open, host: "linux" }, "server").tone).toBeNull();
    expect(text({ ...open, auto: { memory: true, storage: false } }, "server").tone).toBeNull();
  });

  it("does not say that there are no mods when the file takes them from elsewhere", () => {
    expect(text(state(), "mods")).toMatchObject({ text: "None yet" });
    const { patch } = importCompose("services:\n  mc:\n    image: itzg/minecraft-server\n    environment:\n      TYPE: FABRIC\n      CURSEFORGE_FILES: jei\n");
    expect(text(state({ ...patch, mcVersion: "1.21.1" }), "mods")).toMatchObject({ text: "None listed" });
  });

  it("does not count what a step of the update takes care of", () => {
    const issues = [{ level: "warning" as const, tab: "server" as const, message: "Alex can still join", note: true }];
    expect(stepStatus(state({ eulaAccepted: true }), issues, "server").tone).toBeNull();
  });

  it("does not call an untouched setup ready before the EULA is accepted", () => {
    expect(text(state(), "export")).toEqual({ text: "Accept EULA", tone: null });
    expect(text(state({ eulaAccepted: true }), "export")).toEqual({ text: "Ready", tone: null });
  });

  it("shows left-out mods as something to review on Mods and Export", () => {
    const s = state({ eulaAccepted: true, mods: [mod("krypton", { status: "incompatible", versionId: null })] });
    expect(text(s, "mods")).toEqual({ text: "1 to review", tone: "warning" });
    expect(text(s, "export")).toEqual({ text: "1 to review", tone: "warning" });
    expect(text(s, "server").tone).toBeNull();
  });

  it("puts errors before the EULA and warnings", () => {
    const s = state({ mods: [mod("a", { requiredDeps: [dep("x", { versionId: null })] }), mod("b", { status: "incompatible" })] });
    expect(text(s, "export")).toEqual({ text: "1 to fix", tone: "error" });
  });

  it("waits for the first version instead of reporting a problem, unless the list failed to load", () => {
    const s = state({ mcVersion: "" });
    expect(text(s, "version")).toEqual({ text: "Checking…", tone: null });
    expect(stepStatus(s, issuesFor(s, { versionsFailed: true }), "version")).toEqual({ text: "1 to fix", tone: "error" });
  });

  it("does not flag mods that are still being checked as a problem", () => {
    const s = state({ mods: [mod("a", { status: "loading" })] });
    expect(text(s, "mods")).toEqual({ text: "Checking…", tone: null });
    expect(text(s, "export")).toEqual({ text: "Checking…", tone: null });
  });
});

describe("exportBlock", () => {
  const block = (s: BuilderState) => exportBlock(s, issuesFor(s));
  it("stops the compose file until problems are fixed and the EULA is accepted", () => {
    expect(block(state())).toBe("eula");
    expect(block(state({ eulaAccepted: true }))).toBeNull();
    expect(block(state({ eulaAccepted: true, mods: [mod("a", { status: "error" })] }))).toBe("issues");
  });
  it("waits for mods still being checked, also when they are pinned for another version", () => {
    expect(block(state({ eulaAccepted: true, mods: [mod("a", { status: "loading" })] }))).toBe("pending");
    expect(block(state({ eulaAccepted: true, mcVersion: "1.21.4", mods: [mod("a")] }))).toBe("pending");
  });
  it("lets warnings through", () => {
    expect(block(state({ eulaAccepted: true, mods: [mod("a", { status: "incompatible" })] }))).toBeNull();
  });
});

describe("issuesFor", () => {
  it("says what is left out, and what that means for a server that has it", () => {
    const old = (slug: string) => mod(slug, { status: "incompatible", versionId: null });
    const about = (s: BuilderState) => issuesFor(s).find((i) => i.message.includes("left out"));
    expect(about(state({ mods: [old("a")] }))?.message).toBe("a does not support 1.21.1, so it is left out of the kit.");
    const two = about(state({ mods: [old("a"), old("b"), mod("c")] }));
    expect(two).toMatchObject({ version: true, mods: [{ id: "a" }, { id: "b" }], message: "2 of your mods do not support 1.21.1, so they are left out of the kit." });
    const had = handOut(state({ mods: [mod("a")] }), state({ mods: [mod("a")] }));
    expect(about({ ...had, mods: [old("a")] })?.message).toMatch(/The server from your earlier kit has it\. If it adds blocks/);
  });
  it("says where a mod goes while Modrinth does not know", () => {
    const unknown = (slug: string) => mod(slug, { clientSide: "unknown", serverSide: "unknown" });
    const about = (...slugs: string[]) => issuesFor(state({ mods: slugs.map(unknown) })).find((i) => i.choose)?.message;
    expect(about("a")).toMatch(/^Modrinth does not say if a must be .* it counts as “/);
    expect(about("a", "b")).toMatch(/^Modrinth does not say where 2 of your mods/);
  });
  it("reports an icon that does not load, until there is another address", () => {
    const s = state({ server: { ...state().server, iconUrl: "https://example.com/a.png" } });
    const about = (badIcon: string) => issuesFor(s, { badIcon }).filter((i) => i.field === "icon");
    expect(about("https://example.com/a.png")).toMatchObject([{ level: "warning" }]);
    expect(about("https://example.com/b.png")).toEqual([]);
  });
  it("names the picked mod that pulls in a GPU library, not the library", () => {
    const s = state({ mods: [mod("voxy", { requiredDeps: [dep("c2me-ocl")] }), mod("lithium")] });
    const issue = issuesFor(s).find((i) => i.message.includes("graphics card"));
    expect(issue?.mods).toEqual([{ id: "voxy", title: "voxy" }]);
    expect(issue?.message).toMatch(/^voxy uses c2me-ocl, which needs a graphics card\. .* Remove voxy, or set it to “Players only” in its details\.$/);
  });
});
