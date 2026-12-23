import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildCompose, dependencyReasons, extraPorts, gpuModsOnServer, hostPort, installsOnServer, missingDependencies, pinnedProjects, playerMods,
  recommendMemory, vanillaClientsCanJoin,
} from "../lib/compose";
import {
  asNewServer, blocksGone, compareVersions, confirmPending, freeName, handOut, kitPrint, nameOf, neverRan, riskIssues, runningMods, tickStep,
} from "../lib/existing";
import { gamePort, openCompose } from "../lib/composeFile";
import { UPDATE_STARTED } from "../lib/guide";
import { importCompose, otherModSources } from "../lib/importCompose";
import { importMods } from "../lib/importMods";
import { friendMods } from "../lib/kit";
import {
  fetchFabricGameVersions, fetchFabricGameVersionsOf, fetchProjects, fetchStableFabricLoader, resolveDependencies,
  resolveVersion, splitByBuild, ApiError, type GameVersion, type ProjectSummary, type SearchHit,
} from "../lib/modrinth";
import { detectOs } from "../lib/download";
import { badNames, nobodyCanJoin, onlyAdminsCanJoin } from "../lib/settings";
import { encodeShare, openShared, readSharedHash } from "../lib/share";
import { PLACEMENT_TEXT, kindOf } from "../lib/sides";
import { applyUpdates, type UpdateCheck } from "../lib/updates";
import {
  DEFAULT_STATE, newMod, newSetup, randomPassword, toProjectName, usePersistentState, withHost,
  type BuilderState, type Host, type SelectedMod, type ServerConfig, type SideOverride, type Storage, type TabId,
} from "../lib/state";
import { listNames } from "../lib/text";

export interface Issue {
  level: "error" | "warning";
  message: string;
  tab: TabId;
  /** Element to focus when the user follows the issue link. */
  field?: string;
  /** Picked mods to act on, so the issue can be fixed where it is shown. */
  mods?: { id: string; title: string }[];
  /** Resolves by itself in a moment; blocks the export but is nothing to fix. */
  pending?: boolean;
  /** Asking again may be all it takes: Modrinth about these mods, or Fabric about its loader. */
  retry?: boolean;
  /** Nothing to change here, because a step of the update takes care of it. Shown next to the setting, and not counted. */
  note?: boolean;
  /** Mods that the server has and the kit would take away. `listed`: still picked, but not for the server. */
  missing?: { id: string; title: string; listed: boolean }[];
  /** What the setting was, for a button that puts it back. */
  back?: { storage: Storage } | { serverName: string };
  /** Another Minecraft version would solve it too. */
  version?: boolean;
  /** What to do in the details of these mods, when looking is not enough. */
  choose?: boolean;
}

const refs = (mods: SelectedMod[]) => mods.map((m) => ({ id: m.projectId, title: m.title }));

const TABS: TabId[] = ["version", "mods", "server", "export"];

export function portError(port: number) {
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? null : "Use a whole number between 1 and 65535.";
}

/** An imported file may name a picture inside the container or hold a variable; that is left alone. */
export function iconError(url: string, carried?: string) {
  if (!url.trim() || url === carried || url.includes("$")) return null;
  try {
    if (/^https?:$/.test(new URL(url).protocol)) return null;
  } catch {
    // Not an address at all.
  }
  return "Use a full link that starts with https://.";
}

export function nameError(name: string) {
  return toProjectName(name) ? null : "Use at least one letter or number.";
}

/** The text to import is not a docker-compose.yml, as opposed to Modrinth not answering. */
export class FileError extends Error {}

/** What only a look at the network tells. */
interface Lookups {
  /** The version list did not load, so a missing version will not fill itself in. */
  versionsFailed?: boolean;
  versions?: GameVersion[] | null;
  /** An address for the icon whose picture does not load. */
  badIcon?: string | null;
  /** The loader that goes with the chosen Minecraft version. */
  loader?: "pending" | "failed" | null;
}

export function issuesFor(state: BuilderState, { versionsFailed = false, versions, badIcon, loader }: Lookups = {}): Issue[] {
  const issues: Issue[] = [];
  const { mcVersion } = state;
  if (!state.mcVersion)
    issues.push(versionsFailed
      ? { level: "error", tab: "version", field: "choose-version", message: "Pick a Minecraft version." }
      : { level: "error", tab: "version", pending: true, message: "Still finding the newest Minecraft version. This takes a few seconds." });
  if (nameError(state.serverName)) issues.push({ level: "error", tab: "server", field: "server-name", message: "Give the server a name with at least one letter or number." });
  if (portError(state.server.port)) issues.push({ level: "error", tab: "server", field: "port", message: "The port must be a whole number between 1 and 65535." });
  // Once a server has its world, the storage does not follow the answer any more.
  if (!state.host && !state.deployed && state.auto.storage)
    issues.push({ level: "warning", tab: "server", field: "host", message: "Choose where the server will run. It decides how the world is stored: on Windows and on a NAS, a world in a folder causes problems." });
  if (nobodyCanJoin(state)) issues.push({ level: "warning", tab: "server", field: "whitelist", message: "Only listed players can join, but the list is empty. Add your username, or nobody gets in." });
  if (onlyAdminsCanJoin(state)) issues.push({ level: "warning", tab: "server", field: "whitelist", message: "Only admins can join: the list of allowed players is empty. Add your friends' usernames." });
  if (iconError(state.server.iconUrl, state.carried?.server.iconUrl)) issues.push({ level: "error", tab: "server", field: "icon", message: "The server icon needs a full link that starts with https://, or the server does not start. Correct it or leave it empty." });
  else if (badIcon && badIcon === state.server.iconUrl) issues.push({ level: "warning", tab: "server", field: "icon", message: "The server icon does not load from its link. If the server cannot download it either, it will not start. Use another link or leave it empty." });
  for (const list of ["ops", "whitelist"] as const) {
    // What an imported file has is known to work.
    const bad = list === "whitelist" && !state.server.whitelistEnabled ? [] : badNames(state.server[list]).filter((name) => !state.carried?.server[list].includes(name));
    if (bad.length)
      issues.push({ level: "warning", tab: "server", field: list, message: `${listNames(bad.map((n) => `“${n}”`))} cannot be ${bad.length === 1 ? "a Minecraft username" : "Minecraft usernames"}. Usernames have no spaces or accents: only the letters A to Z, numbers and _, up to 16 characters.` });
  }
  // A mod resolved for another version is about to be looked up again; its pinned build is the wrong one.
  if (state.mods.some((m) => m.status === "loading" || m.status === "pending" || (m.status === "ok" && m.resolvedFor !== state.mcVersion)))
    issues.push({ level: "error", tab: "mods", pending: true, message: "Still checking mod versions. This takes a few seconds." });
  else if (loader === "pending") issues.push({ level: "error", tab: "mods", pending: true, message: "Still looking up the Fabric loader. This takes a few seconds." });
  if (loader === "failed")
    issues.push({ level: "warning", tab: "mods", retry: true, message: `Could not look up the newest Fabric loader, so it is still ${state.loaderVersion}. That may be too old for Minecraft ${mcVersion}.` });
  for (const { modId, mod, dep } of missingDependencies(state))
    issues.push({ level: "error", tab: "mods", version: true, message: `${mod} needs ${dep}, which does not support ${mcVersion}. Remove ${mod} or pick another version.`, mods: [{ id: modId, title: mod }] });
  const gpu = gpuModsOnServer(state);
  if (gpu.length) {
    const ids = new Set(gpu.map((p) => p.projectId));
    const culprits = state.mods.filter((m) => m.status === "ok" && installsOnServer(m) && (ids.has(m.projectId) || m.requiredDeps.some((d) => ids.has(d.id))));
    const titles = listNames(gpu.map((p) => p.title));
    const own = listNames(culprits.map((m) => m.title));
    const one = culprits.length === 1;
    const way = `Remove ${own}, or set ${one ? "it" : "them"} to “Players only” in ${one ? "its" : "their"} details.`;
    // A library the user never picked means nothing to them; name the mod that brings it in.
    issues.push({
      level: "error", tab: "mods", mods: refs(culprits),
      message: culprits.every((m) => ids.has(m.projectId))
        ? `${own} ${one ? "needs" : "need"} a graphics card. A server in Docker cannot use one, so it would crash. ${way}`
        : `${own} ${one ? "uses" : "use"} ${titles}, which ${gpu.length === 1 ? "needs" : "need"} a graphics card. A server in Docker cannot use one, so it would crash. ${way}`,
    });
  }
  const failed = state.mods.filter((m) => m.status === "error");
  if (failed.length)
    issues.push({ level: "error", tab: "mods", retry: true, message: failed.length === 1 ? `Could not check ${failed[0].title}. Try again, or remove it.` : `Could not check ${failed.length} of your mods. Try again, or remove them.`, mods: refs(failed) });
  const skipped = state.mods.filter((m) => m.status === "incompatible");
  if (skipped.length) {
    const had = skipped.filter((m) => state.deployed?.mods.some((x) => x.id === m.projectId)).map((m) => m.title);
    issues.push({
      level: "warning", tab: "mods", mods: refs(skipped), version: true,
      message: (skipped.length === 1
        ? `${skipped[0].title} does not support ${mcVersion}, so it is left out of the kit.`
        : `${skipped.length} of your mods do not support ${mcVersion}, so they are left out of the kit.`)
        + (had.length ? ` ${nameOf(state.deployed!, state)} has ${skipped.length === 1 ? "it" : listNames(had)}. ${blocksGone(had)}` : ""),
    });
  }
  const unknownSide = state.mods.filter((m) => m.status === "ok" && !m.sideOverride && (m.serverSide === "unknown" || m.clientSide === "unknown"));
  if (unknownSide.length)
    issues.push({
      level: "warning", tab: "mods", mods: refs(unknownSide), choose: true,
      message: unknownSide.length === 1
        ? `Modrinth does not say if ${unknownSide[0].title} must be on the server, in the players' game or both. Until you choose, it counts as “${PLACEMENT_TEXT[kindOf({ ...unknownSide[0], id: unknownSide[0].projectId })].short}”.`
        : `Modrinth does not say where ${unknownSide.length} of your mods must be installed. Open each one to see what it counts as now, and choose.`,
    });
  return [...issues, ...riskIssues(state, versions ?? undefined)];
}

/** Nothing in this setup would be missed if another one took its place. */
const isUntouched = (s: BuilderState) =>
  !s.mods.length && !s.deployed && !s.carried && [DEFAULT_STATE.serverName, freeName(DEFAULT_STATE.serverName, s.names)].includes(s.serverName) &&
  [DEFAULT_STATE, newSetup()].some(({ server }) =>
    Object.entries(server).every(([key, value]) => s.server[key as keyof ServerConfig] === value || (key in s.auto && s.auto[key as keyof typeof s.auto])));

/** What goes along to any other setup: the user's own choices, and the names that servers from here have. */
const kept = ({ showSnapshots, eulaAccepted, names }: BuilderState) => ({ showSnapshots, eulaAccepted, names });

/**
 * A setup from a link starts clean: nothing of the server that was here before goes with it. Export
 * shows all of it, for someone who only has to download it and for a friend who wants to look.
 */
const fromLink = (s: BuilderState, shared: Partial<BuilderState>): BuilderState => {
  const setup = openShared(shared, detectOs());
  return { ...setup, ...kept(s), serverName: freeName(setup.serverName, s.names), tab: "export" };
};

/** Set when a setup got another name than it asked for, because a server from here has that one. */
const renamed = (wanted: string, got: string) => (wanted === got ? null : { from: wanted, to: got });
export type Renamed = ReturnType<typeof renamed>;

const tabFromHash = () => {
  const id = location.hash.slice(1) as TabId;
  return TABS.includes(id) ? id : null;
};

export function useBuilder() {
  const [state, setState] = usePersistentState(tabFromHash());
  const [versions, setVersions] = useState<GameVersion[] | null>(null);
  const [versionsError, setVersionsError] = useState<string | null>(null);
  /** A share link that was opened: applied already, waiting for an answer because it would replace a setup, or unreadable. */
  const [shared, setShared] = useState<{ kind: "opened"; renamed: Renamed } | { kind: "ask"; setup: Partial<BuilderState> } | { kind: "damaged" } | null>(null);
  /** Game versions each selected mod supports, for the compatibility counts. */
  const [support, setSupport] = useState<Record<string, Set<string> | "loading" | "error">>({});
  const inFlight = useRef(new Set<string>());
  const stateRef = useRef(state);
  stateRef.current = state;

  const setMods = useCallback(
    (fn: (mods: SelectedMod[]) => SelectedMod[]) => setState((s) => ({ ...s, mods: fn(s.mods) })),
    [setState],
  );
  const patchMod = useCallback(
    (id: string, patch: Partial<SelectedMod>) => setMods((mods) => mods.map((m) => (m.projectId === id ? { ...m, ...patch } : m))),
    [setMods],
  );

  // A share link opens a setup; a plain #step hash restores the step (browser back works).
  useEffect(() => {
    const follow = () => {
      const link = readSharedHash(location.hash);
      const tab = tabFromHash();
      if (!link) {
        // The browser's Back leaves the link, and the question with it.
        setShared(null);
        if (tab) setState((s) => ({ ...s, tab }));
        return !!tab;
      }
      const s = stateRef.current;
      if (link === "damaged") setShared({ kind: "damaged" });
      else if (isUntouched(s)) {
        const next = fromLink(s, link);
        setState(next);
        setShared({ kind: "opened", renamed: renamed(link.serverName ?? next.serverName, next.serverName) });
        history.replaceState(null, "", `${location.pathname}${location.search}#export`);
        return true;
      }
      // Your own link needs no question.
      else if (location.hash.endsWith(`=${encodeShare(s)}`)) setShared(null);
      else setShared({ kind: "ask", setup: link });
      return false;
    };
    const keepStep = () => history.replaceState(null, "", `${location.pathname}${location.search}#${stateRef.current.tab}`);
    if (!follow()) keepStep();
    // Also fires when a link is pasted into the address bar of an open tab.
    const onPop = () => {
      if (!follow() && location.hash) keepStep();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
    // Runs once on load; reading the initial step from stateRef avoids re-running on every step change.
  }, [setState]);

  const loadVersions = useCallback(() => {
    setVersionsError(null);
    fetchFabricGameVersions()
      .then(setVersions)
      .catch((e: Error) => setVersionsError(e.message));
  }, []);

  useEffect(loadVersions, [loadVersions]);

  // Also for a link that comes without a version after the list has loaded.
  const newest = versions?.find((v) => v.stable)?.version;
  useEffect(() => {
    if (newest && !state.mcVersion) setState((s) => (s.mcVersion ? s : { ...s, mcVersion: newest }));
  }, [newest, state.mcVersion, setState]);

  // New mods refuse an old loader, so another Minecraft version gets the newest one, which also runs
  // older versions. The one in use stays until then: without any, an imported file would keep its own.
  const { mcVersion } = state;
  const loaderKnown = !!state.loaderVersion && (!mcVersion || mcVersion in state.loaders);
  const [loaderFailed, setLoaderFailed] = useState(false);
  const [loaderTry, setLoaderTry] = useState(0);
  useEffect(() => {
    if (loaderKnown) return;
    setLoaderFailed(false);
    let current = true;
    fetchStableFabricLoader()
      .then((newest) => setState((s) => {
        if (s.loaderVersion && (!s.mcVersion || s.mcVersion in s.loaders)) return s;
        const loaderVersion = s.loaderVersion && (compareVersions(newest, s.loaderVersion) ?? 0) <= 0 ? s.loaderVersion : newest;
        return { ...s, loaderVersion, loaders: s.mcVersion ? { ...s.loaders, [s.mcVersion]: loaderVersion } : s.loaders };
      }))
      // Without a pinned loader the image picks the newest one, which still works.
      .catch(() => current && setLoaderFailed(true));
    return () => {
      current = false;
    };
  }, [loaderKnown, loaderTry, mcVersion, setState]);
  // The first one is only looked up; there is nothing yet that could be too old.
  const loader = loaderKnown || !state.loaderVersion ? null : loaderFailed ? "failed" as const : "pending" as const;

  // A picture that does not load here most likely keeps the server from starting. What an imported
  // file has is left alone, because its server may have it already.
  const { iconUrl } = state.server;
  const carriedIcon = state.carried?.server.iconUrl;
  const [badIcon, setBadIcon] = useState<string | null>(null);
  useEffect(() => {
    if (!/^https?:/i.test(iconUrl.trim()) || iconUrl === carriedIcon || iconError(iconUrl, carriedIcon)) return;
    let current = true;
    // Not for every letter of an address that is being typed.
    const wait = setTimeout(() => {
      const picture = new Image();
      picture.onload = () => current && setBadIcon(null);
      picture.onerror = () => current && setBadIcon(iconUrl);
      picture.src = iconUrl;
    }, 500);
    return () => {
      current = false;
      clearTimeout(wait);
    };
  }, [iconUrl, carriedIcon]);

  // The backup service and the server share a generated console password.
  useEffect(() => {
    if (state.server.backups && !state.rconPassword) setState((s) => ({ ...s, rconPassword: randomPassword() }));
  }, [state.server.backups, state.rconPassword, setState]);

  // Resolve each selected mod to a concrete version for the chosen game version.
  useEffect(() => {
    const version = state.mcVersion;
    if (!version) return;
    for (const mod of state.mods) {
      const key = `${mod.projectId}@${version}`;
      // One that failed keeps the version it failed for, so it is asked again only for another one or by hand.
      if (mod.resolvedFor === version || inFlight.current.has(key)) continue;
      // The builds the user updated to, or else the server's own, come back when their version does.
      const running = stateRef.current.deployed?.mods.find((m) => m.id === mod.projectId)?.build;
      const settled = [mod.kept, running].find((build) => build?.resolvedFor === version);
      if (settled) {
        patchMod(mod.projectId, settled);
        continue;
      }
      inFlight.current.add(key);
      // Clearing resolvedFor lets the mod be looked up again if this result is dropped below.
      patchMod(mod.projectId, { status: "loading", resolvedFor: null });
      // An answer for a version that is no longer chosen must not overwrite the current one.
      const current = () => stateRef.current.mcVersion === version;
      // Nor a build that an import or an undo settled in the meantime.
      const settle = (patch: Partial<SelectedMod>) =>
        setMods((mods) => mods.map((m) => (m.projectId === mod.projectId && m.resolvedFor === null ? { ...m, ...patch } : m)));

      (async () => {
        try {
          const resolved = await resolveVersion(mod.projectId, version);
          const deps = resolved ? await resolveDependencies(resolved.requiredDepIds, version) : [];
          if (current()) settle({
            resolvedFor: version,
            status: resolved ? "ok" : "incompatible",
            versionId: resolved?.id ?? null,
            versionNumber: resolved?.versionNumber ?? null,
            versionType: resolved?.versionType ?? null,
            published: resolved?.published ?? null,
            requiredDeps: deps,
          });
        } catch {
          if (current()) settle({ resolvedFor: version, status: "error" });
        } finally {
          inFlight.current.delete(key);
        }
      })();
    }
  }, [state.mods, state.mcVersion, patchMod, setMods]);

  // Side data was captured when each mod was added and authors fix it over time; refresh it once
  // per session in one request. Pinned versions are left alone so an existing server never shifts.
  const refreshed = useRef(new Set<string>());
  const refreshing = useRef(new Set<string>());
  useEffect(() => {
    // Mods from a share link come with their id in the place of the slug, every time one is opened.
    const stale = state.mods.map((m) => m.projectId === m.slug || !refreshed.current.has(m.projectId) ? m.projectId : "").filter((id) => id && !refreshing.current.has(id));
    if (!stale.length) return;
    stale.forEach((id) => refreshing.current.add(id));
    fetchProjects(stale)
      .then((projects) => {
        const found = new Map(projects.map((p) => [p.id, p]));
        for (const id of stale) {
          refreshed.current.add(id);
          // One that Modrinth does not have, or whose slug is its id, would be asked for again and again.
          if (found.has(id) && found.get(id)!.slug !== id) refreshing.current.delete(id);
        }
        setMods((mods) =>
          mods.map((m) => {
            const p = found.get(m.projectId);
            return p ? { ...m, clientSide: p.client_side, serverSide: p.server_side, iconUrl: p.icon_url, title: p.title, slug: p.slug } : m;
          }),
        );
      })
      .catch(() => stale.forEach((id) => refreshing.current.delete(id)));
  }, [state.mods, setMods]);

  // Learn which game versions each selected mod supports (cached per session).
  useEffect(() => {
    for (const mod of state.mods) {
      if (support[mod.projectId]) continue;
      setSupport((s) => ({ ...s, [mod.projectId]: "loading" }));
      fetchFabricGameVersionsOf(mod.projectId)
        .then((set) => setSupport((s) => ({ ...s, [mod.projectId]: set })))
        .catch(() => setSupport((s) => ({ ...s, [mod.projectId]: "error" })));
    }
  }, [state.mods, support]);

  const compatibility = useMemo(() => {
    const known = state.mods.map((m) => support[m.projectId]).filter((s): s is Set<string> => s instanceof Set);
    const ready = state.mods.length > 0 && known.length === state.mods.length;
    return {
      ready,
      /** Some lookups failed; the rest is still known. */
      failed: state.mods.some((m) => support[m.projectId] === "error"),
      total: state.mods.length,
      count: (version: string) => known.filter((s) => s.has(version)).length,
      unsupported: (version: string) => state.mods.filter((m) => {
        const s = support[m.projectId];
        return s instanceof Set && !s.has(version);
      }),
    };
  }, [state.mods, support]);

  /** Puts another setup in the place of this one. Returns a function that brings this one back. */
  const replace = useCallback((next: BuilderState | ((s: BuilderState) => BuilderState)) => {
    const before = stateRef.current;
    setState(next);
    return () => setState((s) => ({ ...before, tab: s.tab }));
  }, [setState]);

  const goTo = useCallback((tab: TabId) => {
    setState((s) => ({ ...s, tab }));
    if (location.hash !== `#${tab}`) history.pushState(null, "", `${location.pathname}${location.search}#${tab}`);
    window.scrollTo({ top: 0 });
    // Another step is under the pointer now, and the second click of a double click is not for it.
    const swallow = (e: MouseEvent) => {
      if (e.detail > 1) (e.preventDefault(), e.stopPropagation());
    };
    window.addEventListener("click", swallow, true);
    setTimeout(() => window.removeEventListener("click", swallow, true), 600);
  }, [setState]);

  const actions = useMemo(() => ({
    goTo,
    /** Opens the Mods step, or shows where to go on when it is open already. */
    addMore: () => {
      const here = stateRef.current.tab === "mods";
      goTo("mods");
      // After the phone sheet has given focus back.
      setTimeout(() => document.querySelector<HTMLElement>(here ? "#mod-search" : "main h1")?.focus({ preventScroll: !here }), 50);
    },
    /** Changes the version, without the mods named. Returns a function that brings both back. */
    setVersion: (mcVersion: string, removeIds: string[] = []) => {
      const { mcVersion: was, mods } = stateRef.current;
      const move = (s: BuilderState, to: string) => {
        // One that was still being looked up does not count as known.
        const loaders = s.mcVersion in s.loaders ? { ...s.loaders, [s.mcVersion]: s.loaderVersion } : s.loaders;
        return { mcVersion: to, loaders, loaderVersion: loaders[to] ?? s.loaderVersion };
      };
      setState((s) => ({ ...s, ...(mcVersion === s.mcVersion ? {} : move(s, mcVersion)), mods: s.mods.filter((m) => !removeIds.includes(m.projectId)) }));
      const moved = mcVersion !== was;
      // With the same builds as before, but without undoing what was changed by hand since. When it only
      // removed mods, a version that was chosen since stays, with its builds.
      return () => setState((s) => {
        const now = new Map(s.mods.map((m) => [m.projectId, m]));
        const back = mods
          .filter((m) => removeIds.includes(m.projectId) || now.has(m.projectId))
          .map((m) => (!moved && now.get(m.projectId)) || { ...m, sideOverride: (now.get(m.projectId) ?? m).sideOverride });
        return { ...s, ...(!moved || was === s.mcVersion ? {} : move(s, was)), mods: [...back, ...s.mods.filter((m) => !mods.some((x) => x.projectId === m.projectId))] };
      });
    },
    setShowSnapshots: (showSnapshots: boolean) => setState((s) => ({ ...s, showSnapshots })),
    setServerName: (serverName: string) => setState((s) => ({ ...s, serverName })),
    setEula: (eulaAccepted: boolean) => setState((s) => ({ ...s, eulaAccepted })),
    /** A setting that someone chose is theirs from then on. */
    patchServer: (patch: Partial<ServerConfig>) => setState((s) => ({
      ...s,
      server: { ...s.server, ...patch },
      auto: { memory: s.auto.memory && !("memory" in patch), storage: s.auto.storage && !("storage" in patch) },
    })),
    setHost: (host: Host) => setState((s) => withHost(s, host)),
    /** Puts a setting back to what the running server has, so that it finds its world. */
    putBack: (back: NonNullable<Issue["back"]>) => setState((s) => ("storage" in back ? { ...s, server: { ...s.server, ...back } } : { ...s, ...back })),
    /** Lets the memory follow the mods and the players again. */
    autoMemory: () => setState((s) => ({ ...s, auto: { ...s.auto, memory: true } })),
    addMod: (hit: SearchHit) =>
      setMods((mods) => (mods.some((m) => m.projectId === hit.project_id) ? mods : [...mods, newMod({ ...hit, id: hit.project_id })])),
    /**
     * Adds the mods that have a build for the chosen version (e.g. a starter pack). Returns how many were
     * new, how many Modrinth knows, and which were left out.
     */
    addBySlugs: async (slugs: string[]) => {
      const { fits, without } = await splitByBuild(slugs, stateRef.current.mcVersion);
      const { mods: picked, deployed, pending } = stateRef.current;
      const have = new Set(picked.map((m) => m.projectId));
      const fresh = fits.filter((p) => !have.has(p.id));
      const onServer = [deployed, pending, ...(pending?.before ?? [])].flatMap((d) => d?.mods ?? []);
      /** One that a server has goes back to where it was: on that server, whatever its Modrinth page says. */
      const add = (p: ProjectSummary): SelectedMod => {
        const was = onServer.find((m) => m.id === p.id);
        const mod = { ...newMod(p), ...(was?.sideOverride ? { sideOverride: was.sideOverride } : {}) };
        return was && !installsOnServer(mod) ? { ...mod, sideOverride: "both" } : mod;
      };
      setMods((mods) => [...mods, ...fresh.filter((p) => !mods.some((m) => m.projectId === p.id)).map(add)]);
      return { added: fresh.length, found: fits.length + without.length, without: without.map((p) => p.title) };
    },
    /** Removes a mod and returns a function that puts it back where it was. */
    removeMod: (id: string) => {
      let removed: { mod: SelectedMod; index: number } | null = null;
      setMods((mods) => {
        const index = mods.findIndex((m) => m.projectId === id);
        if (index >= 0) removed = { mod: mods[index], index };
        return mods.filter((m) => m.projectId !== id);
      });
      return () =>
        setMods((mods) => {
          if (!removed || mods.some((m) => m.projectId === id)) return mods;
          const next = [...mods];
          next.splice(removed.index, 0, removed.mod);
          return next;
        });
    },
    setSideOverride: (id: string, sideOverride: SideOverride | null) => patchMod(id, { sideOverride }),
    retryMod: (id: string) => patchMod(id, { status: "pending", resolvedFor: null }),
    /** Asks Fabric again for its newest loader. */
    retryLoader: () => setLoaderTry((n) => n + 1),
    /** Applies updates the user chose. Returns a function that brings the earlier versions back. */
    update: (check: UpdateCheck, chosen: Set<string>, loader: boolean) => {
      const { mods, loaderVersion, loaders } = stateRef.current;
      setState((s) => applyUpdates(s, check, chosen, loader));
      return () => setState((s) => ({ ...s, loaderVersion, loaders, mods: s.mods.map((m) => mods.find((x) => x.projectId === m.projectId && x.resolvedFor === s.mcVersion) ?? m) }));
    },
    /** Remembers the setup whose file left the app, alone or in a kit; later changes are compared with it. */
    markDeployed: (file: BuilderState, kit = false) => setState((s) => handOut(s, file, kit)),
    tickGuide: (key: string, done?: boolean) => setState((s) => tickStep(s, key, done)),
    /** The earlier file was never started, so the last one is for a first start. */
    neverRan: () => setState(neverRan),
    /** The user put the last file in place. Returns the undo. */
    confirmUpdated: () => {
      const { deployed, pending, guideDone, friendsHave, startedPrint } = stateRef.current;
      // A change without risks waits for nobody, so there the tick of the start is all there is to set.
      setState((s) => (s.pending ? confirmPending(s) : tickStep(tickStep(s, UPDATE_STARTED, false), UPDATE_STARTED, true)));
      return () => setState((s) => ({ ...s, deployed, pending, guideDone, friendsHave, startedPrint }));
    },
    /** The setup is for a new server after all. Returns the undo, the new name and port, and the ports of mods that the old server has too. */
    forgetServer: () => {
      const old = stateRef.current;
      const next = asNewServer(old);
      const taken = extraPorts(old).map((p) => hostPort(p.port));
      const shared = extraPorts(next).map(({ port, label }) => ({ port: hostPort(port), label })).filter(({ port }) => taken.includes(port));
      return { serverName: next.serverName, port: next.server.port, shared, undo: replace(asNewServer) };
    },
    openShared: (setup: Partial<BuilderState>) => {
      setShared(null);
      history.pushState(null, "", `${location.pathname}${location.search}#export`);
      const next = fromLink(stateRef.current, setup);
      return { undo: replace(next), renamed: renamed(setup.serverName ?? next.serverName, next.serverName), mods: next.mods.length };
    },
    dismissShared: () => setShared(null),
    reset: () => {
      if (location.hash !== "#version") history.pushState(null, "", `${location.pathname}${location.search}#version`);
      const next = newSetup();
      const { eulaAccepted, names } = stateRef.current;
      const serverName = freeName(next.serverName, names);
      return {
        undo: replace({ ...next, mcVersion: versions?.find((v) => v.stable)?.version ?? "", eulaAccepted, names, serverName }),
        renamed: renamed(next.serverName, serverName),
      };
    },
    retryVersions: loadVersions,
    /** Asks again which versions the mods support, for those whose lookup failed. */
    retryCompatibility: () => setSupport((s) => Object.fromEntries(Object.entries(s).filter(([, v]) => v !== "error"))),
    /**
     * Reads an existing docker-compose.yml and looks up its mods, without changing anything until `apply`
     * is called; that returns the undo. Throws a FileError when the text is not such a file, and
     * anything else when Modrinth does not answer.
     */
    readFile: async (text: string) => {
      let file: ReturnType<typeof importCompose>;
      try {
        file = importCompose(text);
      } catch (e) {
        throw new FileError((e as Error).message);
      }
      const exact = !!file.patch.mcVersion;
      // Without a version of its own the image runs the newest release.
      const mcVersion = file.patch.mcVersion ?? versions?.find((v) => v.stable)?.version ?? stateRef.current.mcVersion;
      if (!mcVersion) throw new ApiError("The version list has not loaded", 0);
      const { mods, libraries, warnings } = await importMods(file.modRefs, mcVersion, exact);
      if (file.versionDoubt && file.deployed)
        file.warnings.unshift(`${file.versionDoubt} The new file sets ${mcVersion}. If your server is on another version, change it in the Version step.`);
      const deployed = file.deployed && { ...file.deployed, mods: runningMods({ mods }) };
      return {
        mcVersion,
        mods: mods.length,
        libraries,
        /** False when the file is for another image, so only its settings could be used. */
        server: !!deployed,
        warnings: [...file.warnings, ...warnings],
        apply: () => {
          window.scrollTo({ top: 0 });
          history.pushState(null, "", `${location.pathname}${location.search}#mods`);
          return replace((s) => {
            const { loaderVersion } = file.patch;
            const project = deployed?.project;
            const next: BuilderState = {
              ...DEFAULT_STATE, ...kept(s), ...file.patch, mcVersion, mods, deployed, tab: "mods",
              names: project && !s.names.includes(project) ? [...s.names, project] : s.names,
              // The loader that a server runs with is the one for its version.
              loaders: loaderVersion ? { [mcVersion]: loaderVersion } : {},
            };
            if (deployed) return next;
            // For another image this is a new server, which must not take the place of the one in the file.
            const names = file.project ? [...new Set([...s.names, toProjectName(next.serverName)])] : s.names;
            return withHost({ ...next, names, serverName: freeName(next.serverName, names) }, detectOs(), true);
          });
        },
      };
    },
  }), [setState, setMods, patchMod, goTo, replace, versions, loadVersions]);

  const derived = useMemo(() => {
    const server = pinnedProjects(state);
    const yaml = buildCompose(state);
    return {
      yaml,
      issues: issuesFor(state, { versionsFailed: !!versionsError, versions, badIcon, loader }),
      serverProjects: server,
      serverModCount: state.mods.filter((m) => m.status === "ok" && installsOnServer(m)).length,
      players: playerMods(state),
      friends: friendMods(state),
      /** The last downloaded kit, against this setup. */
      kit: state.handed === null ? "none" as const : state.handed === kitPrint(state) ? "current" as const : "old" as const,
      vanillaOk: vanillaClientsCanJoin(state),
      ports: extraPorts(state),
      /** An imported file can keep the game port closed, or take the network of another container. */
      gamePort: state.carried ? gamePort(openCompose(yaml).service).how : "published",
      reasons: dependencyReasons(state),
      /** Where the imported file gets mods that are not listed here, so nothing is known about them. */
      unseen: otherModSources(state.carried?.source),
      memoryAdvice: recommendMemory(server.length, state.server.maxPlayers),
      projectName: toProjectName(state.serverName),
    };
  }, [state, versionsError, versions, badIcon, loader]);

  // While mods are looked up, or could not be, their number is not final, and the memory would jump back and forth.
  const { gb } = derived.memoryAdvice;
  const settled = !state.mods.some((m) => m.status === "loading" || m.status === "pending" || m.status === "error");
  useEffect(() => {
    if (state.auto.memory && settled && state.server.memory !== gb) setState((s) => (s.auto.memory ? { ...s, server: { ...s.server, memory: gb } } : s));
  }, [state.auto.memory, state.server.memory, settled, gb, setState]);

  return {
    state, versions, versionsError, compatibility, shared, actions, ...derived,
  };
}

export type Builder = ReturnType<typeof useBuilder>;
