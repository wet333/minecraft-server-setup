import type { ModRef } from "./composeFile";
import {
  fetchProjects, fetchVersions, findBuild, resolveDependencies, resolveVersion, toResolved, type ProjectSummary, type ResolvedVersion,
} from "./modrinth";
import { placement } from "./sides";
import { newMod, type SelectedMod } from "./state";
import { listNames } from "./text";

export interface ImportedMods {
  mods: SelectedMod[];
  /** Libraries from the file that a mod in it needs; they come back as part of that mod. */
  libraries: number;
  warnings: string[];
}

const VERSION_ID = /^[A-Za-z0-9]{8}$/;

const verb = (names: string[], one: string, many: string) => `${listNames(names)} ${names.length === 1 ? one : many}`;

/**
 * Looks up the mods of an imported file and keeps the exact builds it names, because the server may
 * be running them. `exact` is false when the file did not set a Minecraft version: its builds are
 * then only kept if they fit `mcVersion`.
 */
export async function importMods(refs: ModRef[], mcVersion: string, exact: boolean): Promise<ImportedMods> {
  const projects = await fetchProjects(refs.map((r) => r.ref));
  const byId = new Map(projects.map((p) => [p.id, p]));
  const bySlug = new Map(projects.map((p) => [p.slug.toLowerCase(), p]));
  const missing: string[] = [];
  const found = new Map<string, { project: ProjectSummary; pin: string | null; channel?: ModRef["channel"] }>();
  for (const { ref, pin, channel } of refs) {
    const project = byId.get(ref) ?? bySlug.get(ref.toLowerCase());
    if (!project) missing.push(ref);
    else if (!found.has(project.id)) found.set(project.id, { project, pin, channel });
  }

  const byVersionId = await fetchVersions([...found.values()].flatMap((f) => (f.pin && VERSION_ID.test(f.pin) ? [f.pin] : [])));
  const changed: string[] = [];
  const unpinned: string[] = [];
  const entries = await Promise.all(
    [...found.values()].map(async ({ project, pin, channel }) => {
      const byId = pin ? byVersionId.get(pin) : undefined;
      const kept = byId?.project_id === project.id ? byId : pin ? await findBuild(project.id, pin, mcVersion) : null;
      if (kept && (exact || kept.game_versions.includes(mcVersion))) return { project, build: toResolved(kept) };
      const build = await resolveVersion(project.id, mcVersion, channel);
      if (build) (pin ? changed : unpinned).push(project.title);
      return { project, build };
    }),
  );

  const known = new Map(entries.flatMap(({ project, build }): [string, ResolvedVersion][] => (build ? [[project.id, build]] : [])));
  const mods = await Promise.all(
    entries.map(async ({ project, build }): Promise<{ mod: SelectedMod; library: boolean }> => {
      const mod = newMod(project);
      return {
        library: !!build && !!project.categories?.includes("library"),
        mod: {
          ...mod,
          status: build ? "ok" : "incompatible",
          resolvedFor: mcVersion,
          versionId: build?.id ?? null,
          versionNumber: build?.versionNumber ?? null,
          versionType: build?.versionType ?? null,
          published: build?.published ?? null,
          requiredDeps: build ? await resolveDependencies(build.requiredDepIds, mcVersion, known) : [],
          // It is on that server, whatever its Modrinth page says about where it runs.
          ...(placement(project.client_side, project.server_side).server ? {} : { sideOverride: "both" as const }),
        },
      };
    }),
  );

  // A library that a real mod brings in is not a pick of its own, or it would stay behind when that mod goes.
  const needed = new Set(mods.filter((m) => !m.library).flatMap((m) => m.mod.requiredDeps.map((d) => d.id)));
  const picked = mods.filter((m) => !m.library || !needed.has(m.mod.projectId)).map((m) => m.mod);
  const added = [...new Set(picked.flatMap((m) => m.requiredDeps.filter((d) => d.versionId && !known.has(d.id)).map((d) => d.title)))];

  const warnings: string[] = [];
  if (missing.length) warnings.push(`${verb(missing, "is", "are")} not on Modrinth, so ${missing.length === 1 ? "it is" : "they are"} not in this setup.`);
  if (changed.length)
    warnings.push(
      exact
        ? `${verb(changed, "now uses", "now use")} another version: the one in your file is not on Modrinth any more.`
        : `${verb(changed, "now uses", "now use")} another version: the one in your file does not support Minecraft ${mcVersion}.`,
    );
  if (unpinned.length) warnings.push(`Your file does not say which version of ${listNames(unpinned)} to use. This page chose the newest for ${mcVersion} and keeps it.`);
  if (added.length) warnings.push(`${verb(added, "was", "were")} added because your mods need ${added.length === 1 ? "it" : "them"}.`);
  return { mods: picked, libraries: mods.length - picked.length, warnings };
}
