import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pinnedProjects, playerMods } from "./compose";
import { state } from "./fixtures";
import { importMods } from "./importMods";
import { clearApiCache } from "./modrinth";
import { applyUpdates, checkUpdates, libraryChanges, planUpdates } from "./updates";

interface Build { id: string; date: string; type?: string; deps?: string[]; mc?: string[]; number?: string }
interface Project { builds: Build[]; library?: boolean; server_side?: string }

let projects: Record<string, Project>;
let loader: string;
let down: string[];

const api = (project: string, b: Build) => ({
  id: b.id, project_id: project, version_number: b.number ?? b.id, version_type: b.type ?? "release", date_published: b.date,
  loaders: ["fabric"], game_versions: b.mc ?? ["1.21.1"], files: [],
  dependencies: (b.deps ?? []).map((d) => ({ project_id: d, dependency_type: "required" })),
});

beforeEach(() => {
  clearApiCache();
  loader = "0.16.10";
  down = [];
  projects = {
    waystones: { builds: [{ id: "wayNEW00", date: "2026-02", deps: ["balm"] }, { id: "wayOLD00", date: "2025-01", number: "21.1.0", deps: ["balm"] }] },
    balm: { library: true, builds: [{ id: "balmNEW0", date: "2026-02" }, { id: "balmOLD0", date: "2025-01" }] },
    lithium: { builds: [{ id: "lithNEW0", date: "2026-01" }, { id: "lithBETA", date: "2026-03", type: "beta" }, { id: "lithOLD0", date: "2025-01" }] },
    minimap: { server_side: "unsupported", builds: [{ id: "miniOLD0", date: "2025-01" }] },
  };
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const url = new URL(input);
    const ids = JSON.parse(url.searchParams.get("ids") ?? "[]") as string[];
    const project = url.pathname.match(/project\/([^/]+)\/version/)?.[1];
    if (project && down.includes(project)) return new Response("", { status: 404 });
    const mc = JSON.parse(url.searchParams.get("game_versions") ?? "[]")[0];
    const body = url.pathname.endsWith("/loader")
      ? [{ version: loader, stable: true }]
      : url.pathname.endsWith("/versions")
        ? Object.entries(projects).flatMap(([p, x]) => x.builds.filter((b) => ids.includes(b.id)).map((b) => api(p, b)))
        : project
          ? projects[project].builds.filter((b) => (b.mc ?? ["1.21.1"]).includes(mc)).sort((a, b) => b.date.localeCompare(a.date)).map((b) => api(project, b))
          : Object.entries(projects).filter(([p]) => ids.includes(p)).map(([p, x]) => ({
              id: p, slug: p, title: p, icon_url: null, client_side: "optional", server_side: x.server_side ?? "required", categories: x.library ? ["library"] : [],
            }));
    return new Response(JSON.stringify(body));
  }));
});
afterEach(() => vi.unstubAllGlobals());

const ref = (r: string) => ({ ref: r.split(":")[0], pin: r.split(":")[1] ?? null });
const load = (refs: string[], exact = true) => importMods(refs.map(ref), "1.21.1", exact);

describe("importMods", () => {
  it("keeps the builds in the file, libraries included", async () => {
    const { mods, libraries, warnings } = await load(["balm:balmOLD0", "waystones:wayOLD00", "lithium:lithBETA"]);
    expect(mods.map((m) => m.slug)).toEqual(["waystones", "lithium"]);
    expect(libraries).toBe(1);
    expect(warnings).toEqual([]);
    expect(pinnedProjects(state({ mods })).map((p) => p.versionId).sort()).toEqual(["balmOLD0", "lithBETA", "wayOLD00"]);
  });

  it("accepts version numbers, and keeps a library that nothing needs", async () => {
    const { mods } = await load(["waystones:21.1.0"]);
    expect(mods[0].versionId).toBe("wayOLD00");
    expect((await load(["balm:balmOLD0"])).mods.map((m) => m.slug)).toEqual(["balm"]);
  });

  it("keeps a mod on the server even if Modrinth lists it for players only", async () => {
    const { mods } = await load(["minimap:miniOLD0"]);
    expect(pinnedProjects(state({ mods }))).toHaveLength(1);
  });

  it("keeps a build that Modrinth does not list for the version, unless the file fixes no version", async () => {
    projects.lithium.builds[2].mc = ["1.21"];
    expect((await load(["lithium:lithOLD0"])).mods[0].versionId).toBe("lithOLD0");
    const loose = await load(["lithium:lithOLD0"], false);
    expect(loose.mods[0].versionId).toBe("lithNEW0");
    expect(loose.warnings[0]).toMatch(/does not support Minecraft 1.21.1/);
  });

  it("takes a beta for a mod that follows betas", async () => {
    const { mods } = await importMods([{ ref: "lithium", pin: null, channel: "beta" }], "1.21.1", true);
    expect(mods[0].versionId).toBe("lithBETA");
  });

  it("says what it had to change", async () => {
    const { warnings } = await load(["gone:abc", "lithium:deleted1", "waystones"]);
    expect(warnings).toEqual([
      expect.stringMatching(/^gone is not on Modrinth/),
      expect.stringMatching(/^lithium now uses another version/),
      expect.stringMatching(/^Your file does not say which version of waystones/),
      expect.stringMatching(/^balm was added/),
    ]);
  });
});

describe("checkUpdates", () => {
  const imported = async (...refs: string[]) => state({ mods: (await load(refs)).mods });

  it("lists newer builds and changes only what was chosen", async () => {
    const s = await imported("waystones:wayOLD00", "balm:balmOLD0", "lithium:lithOLD0");
    loader = "0.17.0";
    const check = await checkUpdates(s);
    expect(check.mods.map((u) => [u.id, u.to])).toEqual([["waystones", "wayNEW00"], ["lithium", "lithNEW0"]]);
    expect(check.loader).toBe("0.17.0");
    const after = applyUpdates(s, check, new Set(["waystones"]), false);
    expect(pinnedProjects(after).map((p) => p.versionId)).toEqual(["wayNEW00", "lithOLD0", "balmNEW0"]);
    expect(after.loaderVersion).toBe("0.16.10");
    expect(libraryChanges(s, after)).toEqual([{ id: "balm", title: "balm", from: "balmOLD0", to: "balmNEW0" }]);
  });

  it("adds what a new library build needs", async () => {
    const s = await imported("waystones:wayNEW00", "balm:balmOLD0");
    projects.core = { library: true, builds: [{ id: "core0000", date: "2026-02" }] };
    projects.balm.builds[0].deps = ["core"];
    const check = await checkUpdates(s);
    expect(check.mods).toEqual([]);
    expect(check.libraries.map((l) => [l.id, l.usedBy])).toEqual([["balm", ["waystones"]]]);
    expect(pinnedProjects(applyUpdates(s, check, new Set(["balm"]), false)).map((p) => p.versionId)).toEqual(["wayNEW00", "balmNEW0", "core0000"]);
    projects.core.builds = [];
    expect((await checkUpdates(s)).libraries).toEqual([]);
  });

  it("leaves the libraries of a mod that is held back", async () => {
    const s = await imported("waystones:wayOLD00", "balm:balmOLD0");
    const check = await checkUpdates(s);
    expect(pinnedProjects(applyUpdates(s, check, new Set(), false)).map((p) => p.versionId)).toEqual(["wayOLD00", "balmOLD0"]);
  });

  const rows = (list: { id: string; on: boolean; locked: boolean }[]) => list.map((r) => `${r.id} ${r.on ? "on" : "off"}${r.locked ? " locked" : ""}`);

  it("locks a library that another ticked library needs", async () => {
    projects.core = { library: true, builds: [{ id: "coreNEW0", date: "2026-02" }, { id: "coreOLD0", date: "2025-01" }] };
    projects.balm.builds.forEach((b) => (b.deps = ["core"]));
    projects.waystones.builds.forEach((b) => (b.deps = ["balm", "core"]));
    const s = await imported("waystones:wayNEW00", "balm:balmOLD0", "core:coreOLD0");
    const check = await checkUpdates(s);
    const plan = (ticks: [string, boolean][] = []) => rows(planUpdates(s, check, new Map(ticks)).libraries);
    expect(plan()).toEqual(["balm on", "core on locked"]);
    expect(plan([["core", false]])).toEqual(["balm on", "core on locked"]);
    expect(plan([["balm", false]])).toEqual(["balm off", "core on"]);
    expect(plan([["balm", false], ["core", false]])).toEqual(["balm off", "core off"]);
  });

  it("locks a picked library that a ticked mod needs", async () => {
    // Picked by the user, not added for Waystones.
    const s = await imported("lithium:lithOLD0", "waystones:wayOLD00");
    projects.lithium.builds[0].deps = ["waystones"];
    clearApiCache();
    const check = await checkUpdates(s);
    const plan = (ticks: [string, boolean][] = []) => planUpdates(s, check, new Map(ticks));
    expect(rows(plan().mods)).toEqual(["lithium on", "waystones on locked"]);
    expect([...plan([["waystones", false]]).chosen]).toContain("waystones");
    expect(rows(plan([["lithium", false]]).mods)).toEqual(["lithium off", "waystones on"]);
  });

  it("shows a library that changes on the server only", async () => {
    const s = await imported("waystones:wayOLD00", "balm:balmOLD0", "minimap:miniOLD0");
    // The minimap also runs in the players' game and keeps the old library there.
    projects.minimap = { builds: [{ id: "miniNEW0", date: "2026-02", deps: ["balm"] }, { id: "miniOLD0", date: "2025-01", deps: ["balm"] }] };
    const shared = { ...s, mods: s.mods.map((m) => (m.slug === "minimap" ? { ...m, sideOverride: null, clientSide: "required" as const, serverSide: "required" as const, requiredDeps: s.mods[0].requiredDeps } : m)) };
    clearApiCache();
    const check = await checkUpdates(shared);
    const plan = planUpdates(shared, check, new Map([["minimap", false]]));
    expect(plan.libraries).toEqual([{ id: "balm", title: "balm", from: "balmOLD0", to: "balmNEW0", on: true, locked: true }]);
    expect(playerMods(plan.after).map((p) => p.versionId)).toEqual(["miniOLD0", "balmOLD0"]);
  });

  it("does not offer an older release in the place of a newer beta", async () => {
    expect((await checkUpdates(await imported("lithium:lithBETA"))).mods).toEqual([]);
  });

  it("asks again instead of repeating an earlier answer", async () => {
    const s = await imported("lithium:lithNEW0");
    expect((await checkUpdates(s)).mods).toEqual([]);
    projects.lithium.builds.unshift({ id: "lithNEWER", date: "2026-06" });
    expect((await checkUpdates(s)).mods.map((u) => u.to)).toEqual(["lithNEWER"]);
  });

  it("reports what it could not check instead of calling it up to date", async () => {
    const s = await imported("lithium:lithOLD0", "minimap:miniOLD0");
    down = ["lithium"];
    expect(await checkUpdates(s)).toMatchObject({ mods: [], failed: ["lithium"] });
  });

  it("skips an update that needs a library without a build", async () => {
    const s = await imported("lithium:lithOLD0");
    projects.newlib = { library: true, builds: [] };
    projects.lithium.builds[0].deps = ["newlib"];
    expect((await checkUpdates(s)).mods).toEqual([]);
  });

  it("works for setups saved without dates", async () => {
    const s = await imported("waystones:wayOLD00", "lithium:lithNEW0");
    const old = { ...s, mods: s.mods.map((m) => ({ ...m, published: undefined, requiredDeps: m.requiredDeps.map((d) => ({ ...d, published: undefined })) })) };
    expect((await checkUpdates(old)).mods.map((u) => u.id)).toEqual(["waystones"]);
  });
});
