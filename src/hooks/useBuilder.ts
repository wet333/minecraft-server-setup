import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildCompose, dependencyReasons, extraPorts, gpuModsOnServer, installsOnServer, missingDependencies, pinnedProjects, playerMods,
  recommendMemory, vanillaClientsCanJoin,
} from "../lib/compose";
import { asNewServer, confirmPending, handOut, kitPrint, neverRan, riskIssues, runningMods, tickStep } from "../lib/existing";
import { importCompose } from "../lib/importCompose";
import { importMods } from "../lib/importMods";
import { friendMods } from "../lib/kit";
import {
  fetchFabricGameVersions, fetchFabricGameVersionsOf, fetchProjects, fetchStableFabricLoader, resolveDependencies,
  resolveVersion, splitByBuild, ApiError, type GameVersion, type SearchHit,
} from "../lib/modrinth";
import { detectOs } from "../lib/download";
import { badNames, nobodyCanJoin, onlyAdminsCanJoin } from "../lib/settings";
import { encodeShare, openShared, readSharedHash } from "../lib/share";
import { applyUpdates, type UpdateCheck } from "../lib/updates";
import {
  DEFAULT_STATE, newMod, newSetup, randomPassword, toProjectName, usePersistentState, withHost,
  type BuilderState, type Host, type SelectedMod, type ServerConfig, type SideOverride, type TabId,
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
  /** Asking Modrinth again may be all it takes. */
  retry?: boolean;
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
  return "Use a full address that starts with https://.";
}

export function nameError(name: string) {
  return toProjectName(name) ? null : "Use at least one letter or number.";
}

/** The text to import is not a compose file, as opposed to Modrinth not answering. */
export class FileError extends Error {}

/** `versionsFailed`: the version list did not load, so a missing version will not fill itself in. */
export function issuesFor(state: BuilderState, versionsFailed = false, versions?: GameVersion[] | null): Issue[] {
  const issues: Issue[] = [];
  if (!state.mcVersion)
    issues.push(versionsFailed
      ? { level: "error", tab: "version", field: "choose-version", message: "Pick a Minecraft version." }
      : { level: "error", tab: "version", pending: true, message: "Still finding the newest Minecraft version. This takes a few seconds." });
  if (nameError(state.serverName)) issues.push({ level: "error", tab: "server", field: "server-name", message: "Give the server a name with at least one letter or number." });
  if (portError(state.server.port)) issues.push({ level: "error", tab: "server", field: "port", message: "The port must be a whole number between 1 and 65535." });
  if (nobodyCanJoin(state)) issues.push({ level: "warning", tab: "server", field: "whitelist", message: "Only listed players can join, but the list is empty. Add your username, or nobody gets in." });
  if (onlyAdminsCanJoin(state)) issues.push({ level: "warning", tab: "server", field: "whitelist", message: "Only admins can join: the list of allowed players is empty. Add your friends' usernames." });
  if (iconError(state.server.iconUrl, state.carried?.server.iconUrl)) issues.push({ level: "warning", tab: "server", field: "icon", message: "The server icon is not a full web address, so the server would not start. Correct it or leave it empty." });
  for (const list of ["ops", "whitelist"] as const) {
    // What an imported file has is known to work.
    const bad = list === "whitelist" && !state.server.whitelistEnabled ? [] : badNames(state.server[list]).filter((name) => !state.carried?.server[list].includes(name));
    if (bad.length)
      issues.push({ level: "warning", tab: "server", field: list, message: `${listNames(bad.map((n) => `“${n}”`))} cannot be ${bad.length === 1 ? "a Minecraft username" : "Minecraft usernames"}. Usernames have no spaces or accents: only the letters A to Z, numbers and _, up to 16 characters.` });
  }
  // A mod resolved for another version is about to be looked up again; its pinned build is the wrong one.
  if (state.mods.some((m) => m.status === "loading" || m.status === "pending" || (m.status === "ok" && m.resolvedFor !== state.mcVersion)))
    issues.push({ level: "error", tab: "mods", pending: true, message: "Still checking mod versions. This takes a few seconds." });
  for (const { modId, mod, dep } of missingDependencies(state))
    issues.push({ level: "error", tab: "mods", message: `${mod} needs ${dep}, which has no Fabric build for ${state.mcVersion}. Remove ${mod} or pick another version.`, mods: [{ id: modId, title: mod }] });
  const gpu = gpuModsOnServer(state);
  if (gpu.length) {
    const ids = new Set(gpu.map((p) => p.projectId));
    const culprits = state.mods.filter((m) => m.status === "ok" && installsOnServer(m) && (ids.has(m.projectId) || m.requiredDeps.some((d) => ids.has(d.id))));
    const titles = gpu.map((p) => p.title).join(", ");
    // A library the user never picked means nothing to them; name the mod that brings it in.
    const subject = culprits.every((m) => ids.has(m.projectId)) ? `${titles} needs` : `${culprits.map((m) => m.title).join(", ")} brings in ${titles}, which needs`;
    issues.push({ level: "error", tab: "mods", mods: refs(culprits), message: `${subject} a graphics card, which the server container does not have; the server would crash while creating the world. Remove it or set it to players only.` });
  }
  const failed = state.mods.filter((m) => m.status === "error");
  if (failed.length)
    issues.push({ level: "error", tab: "mods", retry: true, message: `Could not check ${listNames(failed.map((m) => m.title))}. Try again, or remove ${failed.length === 1 ? "it" : "them"}.`, mods: refs(failed) });
  const skipped = state.mods.filter((m) => m.status === "incompatible");
  if (skipped.length)
    issues.push({ level: "warning", tab: "mods", message: `${skipped.map((m) => m.title).join(", ")} ${skipped.length === 1 ? "has no build" : "have no builds"} for ${state.mcVersion}, so the server starts without ${skipped.length === 1 ? "it" : "them"}.`, mods: refs(skipped) });
  const unknownSide = state.mods.filter((m) => m.status === "ok" && !m.sideOverride && (m.serverSide === "unknown" || m.clientSide === "unknown"));
  if (unknownSide.length)
    issues.push({ level: "warning", tab: "mods", message: `Modrinth does not say where ${unknownSide.map((m) => m.title).join(", ")} must be installed. Check the mod page and set it in the mod's details.`, mods: refs(unknownSide) });
  return [...issues, ...riskIssues(state, versions ?? undefined)];
}

/** Nothing in this setup would be missed if another one took its place. */
const isUntouched = (s: BuilderState) =>
  !s.mods.length && !s.deployed && !s.carried && s.serverName === DEFAULT_STATE.serverName &&
  [DEFAULT_STATE, newSetup()].some(({ server }) =>
    Object.entries(server).every(([key, value]) => s.server[key as keyof ServerConfig] === value || (key in s.auto && s.auto[key as keyof typeof s.auto])));

/** A setup from a link starts clean: nothing of the server that was here before goes with it. */
const fromLink = (s: BuilderState, shared: Partial<BuilderState>): BuilderState => ({
  ...openShared(shared, detectOs()), showSnapshots: s.showSnapshots, eulaAccepted: s.eulaAccepted, tab: "mods",
});

const tabFromHash = () => {
  const id = location.hash.slice(1) as TabId;
  return TABS.includes(id) ? id : null;
};

export function useBuilder() {
  const [state, setState] = usePersistentState(tabFromHash());
  const [versions, setVersions] = useState<GameVersion[] | null>(null);
  const [versionsError, setVersionsError] = useState<string | null>(null);
  /** A share link that was opened: applied already, waiting for an answer because it would replace a setup, or unreadable. */
  const [shared, setShared] = useState<{ kind: "opened" } | { kind: "ask"; setup: Partial<BuilderState> } | { kind: "damaged" } | null>(null);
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
        if (tab) setState((s) => ({ ...s, tab }));
        return !!tab;
      }
      const s = stateRef.current;
      if (link === "damaged") setShared({ kind: "damaged" });
      else if (isUntouched(s)) {
        setState((now) => fromLink(now, link));
        setShared({ kind: "opened" });
        history.replaceState(null, "", `${location.pathname}${location.search}#mods`);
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
      .then((list) => {
        setVersions(list);
        setState((s) => (s.mcVersion ? s : { ...s, mcVersion: list.find((v) => v.stable)?.version ?? "" }));
      })
      .catch((e: Error) => setVersionsError(e.message));
  }, [setState]);

  useEffect(loadVersions, [loadVersions]);

  useEffect(() => {
    if (state.loaderVersion) return;
    fetchStableFabricLoader()
      .then((loaderVersion) => setState((s) => (s.loaderVersion ? s : { ...s, loaderVersion })))
      .catch(() => {
        // Without a pinned loader the image picks the newest one, which still works.
      });
  }, [state.loaderVersion, setState]);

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
      setState((s) => ({ ...s, mcVersion, mods: s.mods.filter((m) => !removeIds.includes(m.projectId)) }));
      // With the same builds as before, but without undoing what was changed by hand since.
      return () => setState((s) => {
        const now = new Map(s.mods.map((m) => [m.projectId, m]));
        const back = mods
          .filter((m) => removeIds.includes(m.projectId) || now.has(m.projectId))
          .map((m) => ({ ...m, sideOverride: (now.get(m.projectId) ?? m).sideOverride }));
        return { ...s, mcVersion: was, mods: [...back, ...s.mods.filter((m) => !mods.some((x) => x.projectId === m.projectId))] };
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
    /** Lets the memory follow the mods and the players again. */
    autoMemory: () => setState((s) => ({ ...s, auto: { ...s.auto, memory: true } })),
    addMod: (hit: SearchHit) =>
      setMods((mods) => (mods.some((m) => m.projectId === hit.project_id) ? mods : [...mods, newMod({ ...hit, id: hit.project_id })])),
    /** Adds the mods that have a build for the chosen version (e.g. a starter pack). Returns how many were new and which were left out. */
    addBySlugs: async (slugs: string[]) => {
      const { fits, without } = await splitByBuild(slugs, stateRef.current.mcVersion);
      const have = new Set(stateRef.current.mods.map((m) => m.projectId));
      const fresh = fits.filter((p) => !have.has(p.id));
      setMods((mods) => [...mods, ...fresh.filter((p) => !mods.some((m) => m.projectId === p.id)).map(newMod)]);
      return { added: fresh.length, without: without.map((p) => p.title) };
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
    /** Applies updates the user chose. Returns a function that brings the earlier versions back. */
    update: (check: UpdateCheck, chosen: Set<string>, loader: boolean) => {
      const { mods, loaderVersion } = stateRef.current;
      setState((s) => applyUpdates(s, check, chosen, loader));
      return () => setState((s) => ({ ...s, loaderVersion, mods: s.mods.map((m) => mods.find((x) => x.projectId === m.projectId && x.resolvedFor === s.mcVersion) ?? m) }));
    },
    /** Remembers the setup whose file left the app, alone or in a kit; later changes are compared with it. */
    markDeployed: (file: BuilderState, kit = false) => setState((s) => handOut(s, file, kit)),
    tickGuide: (key: string, done?: boolean) => setState((s) => tickStep(s, key, done)),
    /** The earlier file was never started, so the last one is for a first start. */
    neverRan: () => setState(neverRan),
    /** The user put the last file in place. Returns the undo. */
    confirmUpdated: () => {
      const { deployed, pending, guideDone, friendsHave, startedPrint } = stateRef.current;
      setState(confirmPending);
      return () => setState((s) => ({ ...s, deployed, pending, guideDone, friendsHave, startedPrint }));
    },
    /** The setup is for a new server after all. Returns the undo and the new name. */
    forgetServer: () => {
      const { serverName } = asNewServer(stateRef.current);
      return { serverName, undo: replace(asNewServer) };
    },
    openShared: (setup: Partial<BuilderState>) => {
      setShared(null);
      history.pushState(null, "", `${location.pathname}${location.search}#mods`);
      return replace((s) => fromLink(s, setup));
    },
    dismissShared: () => setShared(null),
    reset: () => {
      if (location.hash !== "#version") history.pushState(null, "", `${location.pathname}${location.search}#version`);
      return replace({
        ...newSetup(),
        mcVersion: versions?.find((v) => v.stable)?.version ?? "",
        eulaAccepted: state.eulaAccepted,
      });
    },
    retryVersions: loadVersions,
    /** Asks again which versions the mods support, for those whose lookup failed. */
    retryCompatibility: () => setSupport((s) => Object.fromEntries(Object.entries(s).filter(([, v]) => v !== "error"))),
    /**
     * Reads an existing compose file and looks up its mods, without changing anything until `apply`
     * is called; that returns the undo. Throws a FileError when the text is not a compose file, and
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
      // Without a fixed version the image runs the newest release.
      const mcVersion = file.patch.mcVersion ?? versions?.find((v) => v.stable)?.version ?? stateRef.current.mcVersion;
      if (!mcVersion) throw new ApiError("The version list has not loaded", 0);
      const { mods, libraries, warnings } = await importMods(file.modRefs, mcVersion, exact);
      if (file.versionDoubt)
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
          return replace((s) => ({
            ...DEFAULT_STATE, showSnapshots: s.showSnapshots, eulaAccepted: s.eulaAccepted, ...file.patch, mcVersion, mods, deployed, tab: "mods",
          }));
        },
      };
    },
  }), [setState, setMods, patchMod, goTo, replace, versions, state.eulaAccepted, loadVersions]);

  const derived = useMemo(() => {
    const server = pinnedProjects(state);
    return {
      yaml: buildCompose(state),
      issues: issuesFor(state, !!versionsError, versions),
      serverProjects: server,
      serverModCount: state.mods.filter((m) => m.status === "ok" && installsOnServer(m)).length,
      players: playerMods(state),
      friends: friendMods(state),
      /** The last downloaded kit, against this setup. */
      kit: state.handed === null ? "none" as const : state.handed === kitPrint(state) ? "current" as const : "old" as const,
      vanillaOk: vanillaClientsCanJoin(state),
      ports: extraPorts(state),
      reasons: dependencyReasons(state),
      memoryAdvice: recommendMemory(server.length, state.server.maxPlayers),
      projectName: toProjectName(state.serverName),
    };
  }, [state, versionsError, versions]);

  // While mods are looked up their number is not final, and the memory would jump back and forth.
  const { gb } = derived.memoryAdvice;
  const settled = !state.mods.some((m) => m.status === "loading" || m.status === "pending");
  useEffect(() => {
    if (state.auto.memory && settled && state.server.memory !== gb) setState((s) => (s.auto.memory ? { ...s, server: { ...s.server, memory: gb } } : s));
  }, [state.auto.memory, state.server.memory, settled, gb, setState]);

  return {
    state, versions, versionsError, compatibility, shared, actions, ...derived,
  };
}

export type Builder = ReturnType<typeof useBuilder>;
