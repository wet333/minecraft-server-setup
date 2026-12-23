import { pinnedProjects, playerMods } from "./compose";
import { compareVersions } from "./existing";
import { fetchStableFabricLoader, fetchVersions, forgetVersions, resolveDependencies, resolveVersion, type ResolvedDependency } from "./modrinth";
import { buildOf, type BuilderState, type SelectedMod } from "./state";

export interface ModUpdate {
  id: string;
  title: string;
  /** Version in use; null when the mod was left out until now. */
  from: string | null;
  to: string;
  patch: Partial<SelectedMod>;
}

export interface LibraryUpdate {
  id: string;
  title: string;
  /** null when it had no build until now. */
  from: string | null;
  to: string;
  build: ResolvedDependency;
  /** What the new build needs in turn. */
  needs: ResolvedDependency[];
  /** Picked mods that use it. */
  usedBy: string[];
}

export interface UpdateCheck {
  mods: ModUpdate[];
  /** Newer builds of libraries that no mod update has to bring. */
  libraries: LibraryUpdate[];
  /** Newer stable Fabric loader, if there is one. */
  loader: string | null;
  /** What could not be checked. */
  failed: string[];
  /** When the builds in use came out, for setups that were saved without the dates. */
  dates: Map<string, string>;
}

/**
 * Asks Modrinth and Fabric for newer builds without changing anything. Builds are compared by date:
 * the suggested release can be older than a beta that is in use, and that is not an update.
 */
export async function checkUpdates(state: BuilderState): Promise<UpdateCheck> {
  forgetVersions();
  const mc = state.mcVersion;
  const mods = state.mods.filter((m) => m.status !== "loading" && m.status !== "pending");

  const undated = mods.flatMap((m) => [m, ...m.requiredDeps]).flatMap((x) => (x.versionId && !x.published ? [x.versionId] : []));
  const dates = new Map([...(await fetchVersions(undated)).values()].map((v) => [v.id, v.date_published]));
  const dateOf = (x: { versionId: string | null; published?: string | null }) => x.published ?? dates.get(x.versionId ?? "") ?? "";

  const updates: ModUpdate[] = [];
  const failed: string[] = [];
  const checkMod = async (m: SelectedMod) => {
    try {
      const build = await resolveVersion(m.projectId, mc);
      if (!build) return;
      const inUse = m.status === "ok" && !!m.versionId;
      if (inUse && (build.id === m.versionId || build.published <= dateOf(m))) return;
      const deps = await resolveDependencies(build.requiredDepIds, mc);
      // An update that needs a library without a build would break a server that works.
      if (inUse && deps.some((d) => !d.versionId)) return;
      updates.push({
        id: m.projectId,
        title: m.title,
        from: inUse ? m.versionNumber : null,
        to: build.versionNumber,
        patch: {
          status: "ok", resolvedFor: mc, versionId: build.id, versionNumber: build.versionNumber,
          versionType: build.versionType, published: build.published, requiredDeps: deps,
        },
      });
    } catch {
      failed.push(m.title);
    }
  };

  // Mods can name different builds of a library they share; the newest one is the one in use.
  const inUse = new Map<string, { dep: ResolvedDependency; usedBy: string[] }>();
  for (const m of mods.filter((x) => x.status === "ok")) {
    for (const dep of m.requiredDeps) {
      if (mods.some((x) => x.projectId === dep.id)) continue;
      const have = inUse.get(dep.id);
      inUse.set(dep.id, { dep: have && dateOf(have.dep) >= dateOf(dep) ? have.dep : dep, usedBy: [...(have?.usedBy ?? []), m.projectId] });
    }
  }
  const libraries: LibraryUpdate[] = [];
  const checkLibrary = async ({ dep, usedBy }: { dep: ResolvedDependency; usedBy: string[] }) => {
    try {
      const build = await resolveVersion(dep.id, mc);
      if (!build || build.id === dep.versionId || (dep.versionId && build.published <= dateOf(dep))) return;
      const needs = await resolveDependencies(build.requiredDepIds, mc);
      if (needs.some((d) => !d.versionId)) return;
      libraries.push({
        id: dep.id, title: dep.title, from: dep.versionId ? dep.versionNumber : null, to: build.versionNumber, usedBy, needs,
        build: { ...dep, versionId: build.id, versionNumber: build.versionNumber, versionType: build.versionType, published: build.published },
      });
    } catch {
      failed.push(dep.title);
    }
  };
  await Promise.all([...mods.map(checkMod), ...[...inUse.values()].map(checkLibrary)]);

  let loader: string | null = null;
  if (state.loaderVersion) {
    try {
      const newest = await fetchStableFabricLoader();
      if ((compareVersions(newest, state.loaderVersion) ?? 0) > 0) loader = newest;
    } catch {
      failed.push("the Fabric loader");
    }
  }
  const order = new Map(state.mods.map((m, i) => [m.projectId, i]));
  updates.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  libraries.sort((a, b) => a.title.localeCompare(b.title));
  return { mods: updates, libraries, loader, failed, dates };
}

/** The setup with the chosen updates, mods and libraries. A mod brings the libraries its new build needs. */
export function applyUpdates(state: BuilderState, check: UpdateCheck, chosen: Set<string>, loader: boolean): BuilderState {
  const patches = new Map(check.mods.filter((u) => chosen.has(u.id)).map((u) => [u.id, u.patch]));
  const libraries = check.libraries.filter((l) => chosen.has(l.id));
  const dated = <T extends { versionId: string | null; published?: string | null }>(x: T): T => {
    const published = x.published ?? check.dates.get(x.versionId ?? "");
    return published ? { ...x, published } : x;
  };
  return {
    ...state,
    ...(loader && check.loader ? { loaderVersion: check.loader, loaders: { ...state.loaders, [state.mcVersion]: check.loader } } : {}),
    mods: state.mods.map((m) => {
      const next: SelectedMod = dated({ ...m, ...patches.get(m.projectId) });
      const deps = new Map(next.requiredDeps.map((d) => [d.id, dated(d)]));
      for (const l of libraries) {
        if (!deps.has(l.id)) continue;
        // The new build can need libraries the old one did not, or newer ones.
        for (const d of [l.build, ...l.needs]) {
          const have = deps.get(d.id);
          if (!have?.versionId || (d.published ?? "") > (have.published ?? "")) deps.set(d.id, d);
        }
      }
      const updated = { ...next, requiredDeps: [...deps.values()] };
      // Remembered, so that looking at another Minecraft version and coming back does not undo the update.
      return updated.status === "ok" ? { ...updated, kept: buildOf(updated) } : updated;
    }),
  };
}

export interface PinChange {
  id: string;
  title: string;
  /** null for a library that was not there before. */
  from: string | null;
  to: string;
}

/** Libraries, which nobody picked, that differ between two setups. The server and the players can have different builds of one. */
export function libraryChanges(before: BuilderState, after: BuilderState): PinChange[] {
  const picked = new Set(after.mods.map((m) => m.projectId));
  const [server, players] = [pinnedProjects, playerMods].map((of) => new Map(of(before).map((p) => [p.projectId, p])));
  const changes = new Map<string, PinChange>();
  for (const [list, mine, theirs] of [[pinnedProjects(after), server, players], [playerMods(after), players, server]] as const) {
    for (const p of list) {
      const old = mine.get(p.projectId) ?? theirs.get(p.projectId);
      if (old?.versionId === p.versionId || picked.has(p.projectId) || changes.has(p.projectId)) continue;
      changes.set(p.projectId, { id: p.projectId, title: p.title, from: old?.versionNumber ?? null, to: p.versionNumber });
    }
  }
  return [...changes.values()];
}

export const LOADER = "loader";

export interface UpdateRow extends PinChange {
  on: boolean;
  /** Something ticked needs it, so it cannot be left out. */
  locked: boolean;
}

export interface UpdatePlan {
  /** Mods and libraries to update. */
  chosen: Set<string>;
  loader: boolean;
  after: BuilderState;
  mods: UpdateRow[];
  libraries: UpdateRow[];
}

/** What the update does with these ticks. `ticks` holds only what the user changed; everything else follows from it. */
export function planUpdates(state: BuilderState, check: UpdateCheck, ticks: Map<string, boolean>): UpdatePlan {
  const listed = new Map(check.mods.map((u) => [u.id, u]));
  /** The updates to apply. `without`: as if that one had been unticked, to see whether the others bring it back. */
  const select = (without?: string) => {
    const ticked = (id: string, byDefault: boolean) => id !== without && (ticks.get(id) ?? byDefault);
    const chosen = new Map(check.mods.filter((u) => ticked(u.id, true)).map((u) => [u.id, u.patch.requiredDeps ?? []]));
    for (let size = -1; size !== chosen.size; ) {
      size = chosen.size;
      // A mod that is held back may not work with the newest build of its library, so that stays too unless ticked.
      for (const l of check.libraries) if (ticked(l.id, l.usedBy.every((id) => chosen.has(id) || !listed.has(id)))) chosen.set(l.id, l.needs);
      // A library can also be one of the picked mods.
      for (const d of [...chosen.values()].flat()) if (listed.has(d.id)) chosen.set(d.id, listed.get(d.id)!.patch.requiredDeps ?? []);
    }
    return new Set(chosen.keys());
  };
  const chosen = select();
  const loader = !!check.loader && (ticks.get(LOADER) ?? true);
  const after = applyUpdates(state, check, chosen, loader);
  const changes = libraryChanges(state, after);
  const own = new Set(check.libraries.map((l) => l.id));
  const stays = (id: string) => libraryChanges(state, applyUpdates(state, check, select(id), false)).some((l) => l.id === id);
  return {
    chosen, loader, after,
    mods: [
      ...check.mods.map((u) => ({ id: u.id, title: u.title, from: u.from, to: u.to, on: chosen.has(u.id), locked: chosen.has(u.id) && select(u.id).has(u.id) })),
      ...(check.loader ? [{ id: LOADER, title: "Fabric loader", from: state.loaderVersion, to: check.loader, on: loader, locked: false }] : []),
    ],
    libraries: [
      ...changes.map((l) => ({ ...l, on: true, locked: !own.has(l.id) || stays(l.id) })),
      ...check.libraries.filter((l) => !changes.some((x) => x.id === l.id)).map((l) => ({ id: l.id, title: l.title, from: l.from, to: l.to, on: false, locked: false })),
    ].sort((a, b) => a.title.localeCompare(b.title)),
  };
}

/** Whether the players' folder changes, so friends need it again. */
export function playersNeedNewMods(before: BuilderState, after: BuilderState): boolean {
  const ids = (s: BuilderState) => playerMods(s, true).map((p) => p.versionId).sort().join();
  return ids(before) !== ids(after);
}
