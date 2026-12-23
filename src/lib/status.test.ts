import { describe, expect, it } from "vitest";
import { issuesFor } from "../hooks/useBuilder";
import { dep, mod, state } from "./fixtures";
import type { BuilderState } from "./state";
import { exportBlock, stepStatus } from "./status";

const text = (s: BuilderState, id: Parameters<typeof stepStatus>[2]) => stepStatus(s, issuesFor(s), id);

describe("stepStatus", () => {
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
    expect(stepStatus(s, issuesFor(s, true), "version")).toEqual({ text: "1 to fix", tone: "error" });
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
  it("names the picked mod that pulls in a GPU library, not the library", () => {
    const s = state({ mods: [mod("voxy", { requiredDeps: [dep("c2me-ocl")] }), mod("lithium")] });
    const issue = issuesFor(s).find((i) => i.message.includes("graphics card"));
    expect(issue?.mods).toEqual([{ id: "voxy", title: "voxy" }]);
    expect(issue?.message).toMatch(/^voxy brings in c2me-ocl, which needs a graphics card/);
  });
});
