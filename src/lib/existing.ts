// A server that already runs: what its file sets up, and which changes would hurt its world.
import type { Issue } from "../hooks/useBuilder";
import { FOLDER, backupsPlace, buildCompose, buildEnvironment, composeName, dataSource, installsOnServer, neededToJoin, pinnedProjects, playerMods, serviceName } from "./compose";
import { isHostPath, playerNames, withoutVariables } from "./composeFile";
import { editCompose, stuckImage } from "./editCompose";
import { FRIEND_STEPS, SERVER_STAYS, UPDATE_STARTED, hasStarted, updateSteps, type FriendsChange, type GuideStep } from "./guide";
import type { GameVersion } from "./modrinth";
import { buildOf, toProjectName, withHost, type BuilderState, type Deployed, type FriendsHave } from "./state";
import { listNames } from "./text";

/** The mods that run on the server, with their builds. */
export const runningMods = (state: Pick<BuilderState, "mods">): Deployed["mods"] =>
  state.mods.filter((m) => m.status === "ok" && installsOnServer(m))
    .map((m) => ({ id: m.projectId, title: m.title, build: buildOf(m), ...(m.sideOverride ? { sideOverride: m.sideOverride } : {}) }));

/** The server that the file for this setup makes. */
export function describeServer(state: BuilderState): Deployed {
  const data = dataSource(state);
  const kept = state.carried && data === state.carried.data ? state.carried : null;
  return {
    imported: state.deployed?.imported ?? false,
    mcVersion: state.mcVersion,
    service: serviceName(state),
    project: composeName(state),
    serverName: state.serverName,
    data,
    alsoAt: state.carried?.alsoAt ?? [],
    volumeByProject: kept ? kept.volumeByProject : !isHostPath(data),
    keys: [...new Set([...(state.deployed?.keys ?? []), ...(state.pending?.keys ?? []), ...Object.keys(buildEnvironment(state))])],
    mods: runningMods(state),
    // Turning the whitelist off does not empty the server's own list, which counts again once it is back on.
    whitelist: state.server.whitelistEnabled
      ? playerNames(state.server.whitelist)
      : [...new Set([...(state.deployed ? [state.deployed] : []), ...unconfirmed(state)].flatMap((s) => s.whitelist ?? []))],
    ops: playerNames(state.server.ops),
    friends: playerMods(state, true).map((p) => p.versionId),
    // Backups that were turned off are still there, and new ones go next to them.
    print: kitPrint(state),
    backups: state.server.backups ? backupsPlace(state) : state.deployed ? (state.pending ?? state.deployed).backups : null,
  };
}

/**
 * Changes whenever the kit would: another file for the server, or other mods for the players. The
 * two parts are apart because the compose file can also be taken alone.
 */
export function kitPrint(state: BuilderState): string {
  const hash = (text: string) => {
    let h = 5381;
    for (let i = 0; i < text.length; i++) h = (Math.imul(h, 33) ^ text.charCodeAt(i)) >>> 0;
    return `${text.length}-${h.toString(36)}`;
  };
  return `${hash(buildCompose(state))}/${hash(playerMods(state, true).map((p) => p.versionId).join("\n"))}`;
}
const [serverPart, playersPart] = [0, 1].map((i) => (print: string) => print.split("/")[i]);

const isForFriends = ({ title }: GuideStep) => Object.values(FRIEND_STEPS).includes(title);
const toldFriends = (s: BuilderState) => Object.values(FRIEND_STEPS).some((title) => s.guideDone.includes(`update:${title}`));

/** Marks that steps were ticked for a file that had already left. */
const AFTER_FILE = "update:after file";

/** Friends with the players' folder of the last file. */
function withKit(s: BuilderState): FriendsHave | null {
  const last = s.pending ?? s.deployed;
  return last?.friends ? { mods: last.friends, version: last.mcVersion } : s.friendsHave;
}

/** For a server from before this page kept track: what its friends most likely play with. */
function guessFriends(server: Deployed, state: BuilderState): FriendsHave {
  const have = new Set(server.mods.flatMap((m) => [m.build.versionId, ...m.build.requiredDeps.map((d) => d.versionId)]).filter((id) => id !== null));
  // An imported file does not have the mods that only players use, so those count as new. For a kit made
  // here they were in the players' folder, and the recommended ones were not yet.
  if (!server.imported) {
    const must = new Set(playerMods(state).map((p) => p.projectId));
    const onServer = new Set(pinnedProjects(state).map((p) => p.projectId));
    for (const p of playerMods(state, true)) {
      if (!must.has(p.projectId)) have.delete(p.versionId);
      else if (!onServer.has(p.projectId) && state.mcVersion === server.mcVersion) have.add(p.versionId);
    }
  }
  return { mods: [...have], version: server.mcVersion };
}

function friendsHave(server: Deployed, state: BuilderState, handingOut = false): FriendsHave {
  const last = state.pending ?? server;
  if (toldFriends(state) && last.friends) {
    const now = playerMods(state, true).map((p) => p.versionId);
    const same = last.mcVersion === state.mcVersion && now.length === last.friends.length && now.every((id) => last.friends!.includes(id));
    // The ticked step stays as it is until there is something else to tell.
    if (handingOut || !same) return { mods: last.friends, version: last.mcVersion };
  }
  return state.friendsHave ?? guessFriends(server, state);
}

/** What the players have to change when the file for this setup replaces the one that server runs. */
export function forFriends(server: Deployed, state: BuilderState): FriendsChange {
  const have = friendsHave(server, state);
  const fresh = playerMods(state, true).filter((p) => !have.mods.includes(p.versionId));
  const must = new Set(neededToJoin(state).map((p) => p.projectId));
  const version = have.version && have.version !== state.mcVersion ? state.mcVersion : null;
  // For another version every mod needs Fabric again; otherwise only what changed can keep someone out.
  return { mods: fresh.length, version, needed: version ? playerMods(state).length > 0 : fresh.some((p) => must.has(p.projectId)) };
}

/** Files that left the app and that the server could be running, although nobody said so. */
const unconfirmed = ({ pending }: BuilderState): Deployed[] => (pending ? [pending, ...(pending.before ?? [])] : []);

/**
 * Remembers a file that left the app. If it holds changes that can cost the running server its world,
 * that server stays on record, with its warnings and steps, until the user says that it runs the new file.
 */
export function handOut(current: BuilderState, file: BuilderState, kit = false): BuilderState {
  // Another server took its place while the file was being made.
  if (current.deployed !== file.deployed) return current;
  const print = kitPrint(file);
  const ticks = { ...file, guideDone: current.guideDone, friendsHave: current.friendsHave };
  // A finished update starts its steps over. One that is under way needs this file for its next step.
  // Ticks made after the last file left are for that one, not for another.
  const last = file.pending ?? file.deployed;
  const sameFile = !file.deployed || (!!last?.sameFile && !!last.print && serverPart(last.print) === serverPart(print));
  const next: Deployed = { ...describeServer(file), sameFile };
  const restart = last?.print !== print && [UPDATE_STARTED, AFTER_FILE].some((key) => current.guideDone.includes(key));
  const told = Object.values(FRIEND_STEPS).map((title) => `update:${title}`);
  const name = composeName(file);
  const now: BuilderState = {
    ...current,
    names: name && !current.names.includes(name) ? [...current.names, name] : current.names,
    // With the same mods for the players, the compose file alone brings the last kit up to date.
    handed: kit || (current.handed !== null && playersPart(current.handed) === playersPart(print)) ? print : current.handed,
    friendsHave: file.deployed ? friendsHave(file.deployed, ticks, true) : { mods: next.friends!, version: next.mcVersion },
    guideDone: current.guideDone.filter((key) => !(restart ? key.startsWith("update:") : told.includes(key))),
    doubt: !!file.deployed && !file.deployed.imported && (kit || last?.print !== print || current.doubt),
    // The start was ticked before there was a file, so it was for this one.
    ...(!file.deployed && hasStarted(current.guideDone) ? { startedPrint: print } : {}),
    // From here on it can run this one or the one before, and only an answer tells which.
    ...(current.startedPrint && serverPart(current.startedPrint) !== serverPart(print) ? { startedPrint: "" } : {}),
  };
  if (!file.deployed || !riskIssues(file).length) return { ...now, deployed: next, pending: null };
  // Files that this one just continues are not worth remembering.
  const before = unconfirmed(file).filter((p) => doubtIssues(p, file).length || lostAccess([p], file).length).slice(0, 5).map((p) => ({ ...p, before: undefined }));
  return { ...now, pending: { ...next, before } };
}

/** The user says that the server runs the last file. */
export function confirmPending(s: BuilderState): BuilderState {
  if (!s.pending) return s;
  const deployed = { ...s.pending, before: undefined };
  const next: BuilderState = {
    ...s,
    deployed,
    pending: null,
    startedPrint: s.pending.print ?? null,
    friendsHave: toldFriends(s) ? withKit(s) : s.friendsHave && { ...s.friendsHave, version: s.friendsHave.version || s.pending.mcVersion },
    guideDone: s.guideDone.filter((key) => !key.startsWith("update:")),
  };
  // Everything up to its start is done, and stays ticked until the next file. Some steps have another title once the server runs the new one.
  return { ...next, guideDone: [...new Set([...s.guideDone, ...untilStart(s), ...untilStart(next), UPDATE_STARTED, AFTER_FILE])] };
}

/** The ticks of an update up to its start: whoever got there did the steps before it. */
function untilStart(s: BuilderState): string[] {
  const keys = s.deployed ? stepsToUpdate(s.deployed, s).map((step) => `update:${step.title}`) : [];
  return keys.slice(0, keys.indexOf(UPDATE_STARTED) + 1);
}

/**
 * The user says that no earlier file ever ran, so a ticked start did not work out. With the kit for
 * this setup in hand, friends start with that one. Before it is made there is no server at all.
 */
export function neverRan(s: BuilderState): BuilderState {
  const guideDone = s.guideDone.filter((key) => !key.startsWith("update:") && !hasStarted([key]));
  if (isHandedOut(s)) return { ...confirmPending(s), guideDone, friendsHave: withKit(s), startedPrint: null, doubt: false };
  // The last kit does not count either: its server would run without being on record.
  const none = { ...s, deployed: null, pending: null, handed: null, friendsHave: null, startedPrint: null, guideDone, names: s.names.filter((n) => n !== s.deployed?.project) };
  return withHost(none, s.host, s.hostGuessed);
}

/** Whether the last file that left the app is the one for this setup. */
export const isHandedOut = (s: BuilderState) => (s.pending ?? s.deployed)?.print === kitPrint(s);

/** Marks a step that was only ticked along with the start, to take both back together. */
const along = (key: string) => `update:along ${key}`;

/** Ticks a step of the run guide, or takes the tick off. */
export function tickStep(s: BuilderState, key: string, done?: boolean): BuilderState {
  const has = s.guideDone.includes(key);
  if (has === (done ?? !has)) return s;
  if (has) {
    const gone = key === UPDATE_STARTED ? s.guideDone.filter((k) => s.guideDone.includes(along(k))).flatMap((k) => [k, along(k)]) : [];
    const left = s.guideDone.filter((k) => k !== key && !gone.includes(k));
    return { ...s, guideDone: left, startedPrint: key === UPDATE_STARTED ? "" : hasStarted([key]) && !hasStarted(left) ? null : s.startedPrint };
  }
  // The first start of a server from here is with the last file: the ones before it never ran.
  if (s.pending && !s.deployed?.imported && !hasRun(s) && hasStarted([key])) s = { ...s, deployed: { ...s.pending, before: undefined }, pending: null };
  const before = key === UPDATE_STARTED ? untilStart(s).filter((k) => k !== key && !s.guideDone.includes(k)) : [];
  const next = { ...s, guideDone: [...s.guideDone, ...before, ...before.map(along), key] };
  // From here on the server runs the last file, so only another one is an update.
  if (key === UPDATE_STARTED || (!hasStarted(s.guideDone) && hasStarted(next.guideDone))) next.startedPrint = (s.pending ?? s.deployed)?.print ?? null;
  if (key.startsWith("update:")) {
    return isHandedOut(s) ? { ...next, guideDone: [...new Set([...next.guideDone, AFTER_FILE])] } : next;
  }
  // With the first start, friends begin with the last kit, whatever was downloaded before it.
  return !s.deployed?.imported && !hasStarted(s.guideDone) && hasStarted(next.guideDone) ? { ...next, friendsHave: withKit(s) } : next;
}

/** Whether the file for this setup goes to a server that runs, and needs its update steps instead of a first start. */
export const replacesServer = (s: BuilderState) => !!s.deployed && (s.deployed.imported || riskIssues(s).length > 0);

/** Whether a step to update a server is ticked. */
export const isUpdating = (s: BuilderState) => s.guideDone.some((key) => key.startsWith("update:") && key !== AFTER_FILE);

/** Whether the user said, by a tick or a confirmation, that a server from here runs. */
export const hasRun = (s: BuilderState) => hasStarted(s.guideDone) || s.startedPrint !== null || isUpdating(s);

/**
 * Whether the next thing to do with the kit is to update a server. One that was just started with this
 * same file has nothing to update: what is left is to join it and to let friends in.
 */
export const needsUpdate = (s: BuilderState) =>
  !runsThis(s) && (replacesServer(s) || (!!s.deployed && hasRun(s))) && (!onlyPlayersChanged(s) || !!friendsToTell(s));

/** Whether the server was started with the last file, and that is the one for this setup. */
const runsThis = (s: BuilderState) => !s.pending && [s.startedPrint, s.deployed?.print].every((print) => print === kitPrint(s));

/** Whether the server runs this same file already, and only the mods for the players are others. */
export function onlyPlayersChanged(s: BuilderState): boolean {
  const now = kitPrint(s);
  return !s.pending && !runsThis(s) && [s.startedPrint, s.deployed?.print].every((print) => !!print && serverPart(print) === serverPart(now));
}

/** The step with what friends still have to hear, until it is ticked. A tick from before the last changes is for the file that left. */
export const friendsToTell = (s: BuilderState): GuideStep | undefined =>
  s.deployed ? stepsToUpdate(s.deployed, s).find((step) => isForFriends(step) && !(isHandedOut(s) && s.guideDone.includes(`update:${step.title}`))) : undefined;

/** Whether an update is only for the friends: their step is the only one. */
export const onlyForFriends = (s: BuilderState) => !!s.deployed && onlyPlayersChanged(s) && stepsToUpdate(s.deployed, s).length > 0;

/** Whether the server keeps its file. Without an answer this is only for a server that runs. */
export const serverStays = (s: BuilderState) => !!s.deployed && stepsToUpdate(s.deployed, s).every(isForFriends);

/** Said above the step for friends, or in its place when they need nothing. */
export const serverStaysText = (s: BuilderState) => `${SERVER_STAYS}${s.deployed && stepsToUpdate(s.deployed, s).length ? "" : " Your friends need no new mods."}`;

/** "family" -> "family-2", "Friends SMP 2" -> "Friends SMP 3" */
function nextName(name: string) {
  const [, base, dash, n] = name.trim().match(/^(.*?)(?:([ _-])(\d+))?$/)!;
  return base ? `${base}${dash ?? (base.includes(" ") ? " " : "-")}${Number(n ?? 1) + 1}` : "my-server-2";
}

/** The name itself, or the next one that no server from here has. */
export function freeName(name: string, taken: string[]): string {
  let free = name;
  while (taken.includes(toProjectName(free))) free = nextName(free);
  return free;
}

/**
 * The same setup for another server. Docker tells servers apart by the project's name: with the old
 * one, starting the new server would replace the running one and could open its world. Two servers on
 * one computer also need two ports.
 */
export const asNewServer = (s: BuilderState): BuilderState => ({
  ...s,
  carried: null,
  deployed: null,
  pending: null,
  handed: null,
  friendsHave: null,
  guideDone: [],
  startedPrint: null,
  rconPassword: "",
  serverName: freeName(nextName(toProjectName(s.serverName) ? s.serverName : ""), s.names),
  // What the old file's variables stood for is not there for another server.
  server: { ...(s.carried ? withoutVariables(s.server) : s.server), port: s.server.port < 65535 ? s.server.port + 1 : s.server.port },
});

/** The steps to put the file for this setup in the place of the one that server runs. A server that has this file stays as it is, and without news for friends there are none. */
export function stepsToUpdate(server: Deployed, state: BuilderState): GuideStep[] {
  const steps = updateSteps({
    service: server.service,
    data: server.data,
    alsoAt: server.alsoAt,
    folder: isHostPath(server.data ?? ""),
    sameWorld: !worldIssue(server, state),
    readsFolder: dataSource(state) === FOLDER,
    friends: forFriends(server, state),
    commands: lostAccess([server, ...unconfirmed(state)], state).map(({ list, name }) => `docker compose exec ${serviceName(state)} rcon-cli ${list === "ops" ? "deop" : "whitelist remove"} ${name}`),
  });
  const news = steps.filter(isForFriends);
  // Nobody said which file the server runs, but all of them are the same for it.
  const same = state.startedPrint === null && !state.pending && !!server.sameFile && !!server.print && serverPart(server.print) === serverPart(kitPrint(state));
  return onlyPlayersChanged(state) || (news.length && same) ? news : steps;
}

/**
 * Players that one of these servers let in or made admins, and that this setup does not list. The
 * image only adds to the server's own lists, unless the file tells it to synchronize them.
 */
function lostAccess(servers: Deployed[], state: BuilderState): { list: "whitelist" | "ops"; name: string }[] {
  if (!servers.some((s) => s.whitelist?.length || s.ops?.length)) return [];
  const env = buildEnvironment(state);
  const synced = (name: string) => !!env[name] && (/^synchronize$/i.test(env[`EXISTING_${name}_FILE`] ?? "") || /^true$/i.test(env[`OVERRIDE_${name}`] ?? ""));
  const gone = (list: "whitelist" | "ops") => {
    const now = new Set(playerNames(state.server[list]).map((n) => n.toLowerCase()));
    const had = new Map(servers.flatMap((s) => s[list] ?? []).map((n) => [n.toLowerCase(), n]));
    return synced(list.toUpperCase()) ? [] : [...had].filter(([key]) => !now.has(key)).map(([, name]) => ({ list, name }));
  };
  return [...(state.server.whitelistEnabled ? gone("whitelist") : []), ...gone("ops")];
}

function accessIssues(servers: Deployed[], state: BuilderState): Issue[] {
  const gone = lostAccess(servers, state);
  return (["whitelist", "ops"] as const).flatMap((list): Issue[] => {
    const names = gone.filter((g) => g.list === list).map((g) => g.name);
    return names.length
      ? [{
          level: "warning", tab: "server", field: list, note: true,
          message: `${listNames(names)} ${list === "whitelist" ? "can still join" : names.length === 1 ? "stays admin" : "stay admins"} after the update, until you run the command in the step “Take away access” in Export.`,
        }]
      : [];
  });
}

/** Negative when `a` is the older version; null when that cannot be told. Snapshots only have an order in Fabric's list, newest first. */
export function compareVersions(a: string, b: string, versions: GameVersion[] = []): number | null {
  if (![a, b].every((v) => /^\d+(\.\d+)*$/.test(v))) {
    const [i, j] = [a, b].map((v) => versions.findIndex((x) => x.version === v));
    return i < 0 || j < 0 ? null : j - i;
  }
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const diff = (x[i] ?? 0) - (y[i] ?? 0);
    if (diff) return diff;
  }
  return 0;
}

/** A kit that nobody started is not "your server" yet. */
export const nameOf = (server: Deployed, state: BuilderState) => (server.imported || hasRun(state) ? "Your server" : "The server from your earlier kit");

/** Where a world is, in the words of the setting. */
function place(data: string | null): string {
  if (data === null) return "a Docker volume without a name";
  if (data === FOLDER) return "the data folder";
  return isHostPath(data) ? `the folder ${data}` : data === "mc-data" ? "a Docker volume" : `the Docker volume “${data}”`;
}

/** Set when the new file would not open the world the server has. */
function worldIssue(last: Deployed, state: BuilderState): Issue | null {
  const data = dataSource(state);
  if (last.data === null) {
    const copy = `Your old file does not say where the world is kept, so Docker has it in a volume without a name. Before you take that server down, copy the world with “docker compose cp ${last.service}:/data ./data” in its folder. Otherwise the server starts with an empty world. The update steps in Export have this command.`;
    return state.server.storage === "folder"
      ? { level: "warning", tab: "server", field: "storage", message: copy }
      : { level: "warning", tab: "server", field: "storage", back: { storage: "folder" }, message: `${copy} For that, set “Where the world is stored” to “Folder next to the file”.` };
  }
  if (last.data !== data) {
    const storage = isHostPath(last.data) ? "folder" as const : "volume" as const;
    const works = dataSource({ ...state, server: { ...state.server, storage } }) === last.data;
    // Whoever never started that server has no world to lose.
    const unsure = !last.imported && !hasRun(state);
    return {
      level: "warning", tab: "server", field: "storage", ...(works ? { back: { storage } } : {}),
      message: `${nameOf(last, state)} keeps the world in ${place(last.data)}, but the new file uses ${place(data)}${
        unsure
          ? ". If you never started that server, this is fine: use the new kit. If you did, change “Where the world is stored” back, or the server starts with an empty world."
          : ", so the server would start with an empty world. Change “Where the world is stored” back to keep your world."
      }`,
    };
  }
  if (last.volumeByProject && composeName(state) !== last.project) {
    const serverName = last.serverName ?? (state.carried?.project === last.project ? state.carried?.serverName : last.project);
    return {
      level: "warning", tab: "server", field: "server-name", ...(serverName ? { back: { serverName } } : {}),
      message: `Docker finds the world by the server's name. With a new name, the server starts with an empty world. Change the name back to “${serverName}” to keep your world.`,
    };
  }
  return null;
}

function versionIssue(last: Deployed, state: BuilderState, versions?: GameVersion[]): Issue | null {
  const { mcVersion: next } = state;
  if (!next || last.mcVersion === next) return null;
  const order = last.mcVersion ? compareVersions(next, last.mcVersion, versions) : null;
  const message = !last.mcVersion
    ? `Your old file does not set the Minecraft version, and the new one sets ${next}. If your server is already on a newer version, its world cannot be opened. Check the version in the game or in the server log first.`
    : order === null
      ? `${nameOf(last, state)} is on Minecraft ${last.mcVersion}. A world cannot go back to an older version, so check that ${next} is newer, and back up the world first.`
      : order < 0
        ? `${nameOf(last, state)} is on Minecraft ${last.mcVersion}. Its world cannot be opened in the older ${next}: you would need a backup from that version, or a new world.`
        : `${nameOf(last, state)} is on Minecraft ${last.mcVersion}. Moving its world to ${next} cannot be undone, so back up the world first.`;
  return { level: "warning", tab: "version", field: "choose-version", message };
}

/** Mods the server has and this setup does not. Those still being checked, or left out for not supporting the version, have their own message. */
function goneMods(last: Deployed, state: BuilderState) {
  const now = new Map(state.mods.map((m) => [m.projectId, m]));
  const installed = new Set(pinnedProjects(state).map((p) => p.projectId));
  return last.mods.filter(({ id }) => !installed.has(id) && (!now.has(id) || now.get(id)!.status === "ok"));
}

const toAddBack = (gone: Deployed["mods"], state: BuilderState): Issue["missing"] =>
  gone.map(({ id, title }) => ({ id, title, listed: state.mods.some((m) => m.projectId === id) }));

export const blocksGone = (titles: string[]) => `If ${titles.length === 1 ? "it adds" : "they add"} blocks or items, those disappear from the world.`;

/**
 * What goes wrong if the server already runs an earlier file that nobody confirmed. Going forward from
 * it is fine. `last` is the server on record, when what it shares with this file is already said.
 */
function doubtIssues(maybe: Deployed, state: BuilderState, versions?: GameVersion[], known: string[] = [], last?: Deployed): Issue[] {
  const issues: Issue[] = [];
  const add = (tab: Issue["tab"], field: string | undefined, text: string, more: Partial<Issue> = {}) =>
    issues.push({ level: "warning", tab, ...(field ? { field } : {}), ...more, message: `If your server already runs a file you downloaded before, ${text}` });
  const next = state.mcVersion;
  if (next && maybe.mcVersion !== next && maybe.mcVersion !== last?.mcVersion) {
    const order = compareVersions(next, maybe.mcVersion, versions);
    if (order === null) add("version", "choose-version", `its world is on Minecraft ${maybe.mcVersion}. A world cannot go back to an older version, so check that ${next} is newer.`);
    else if (order < 0) add("version", "choose-version", `its world is on Minecraft ${maybe.mcVersion} and cannot be opened in the older ${next}.`);
  }
  const data = dataSource(state);
  if (maybe.data !== data) {
    if (maybe.data !== last?.data) add("server", "storage", `its world is in ${place(maybe.data)}, but the new file uses ${place(data)}, so the server would start with another world.`);
  } else if (maybe.volumeByProject && composeName(state) !== maybe.project && !(maybe.data === last?.data && last.volumeByProject && last.project === maybe.project)) {
    add("server", "server-name", `its world belongs to the name “${maybe.serverName ?? maybe.project ?? state.carried?.serverName}”. With another name, the server starts with an empty world.`);
  }
  const gone = goneMods(maybe, state).filter((m) => !known.includes(m.id));
  const titles = gone.map((m) => m.title);
  if (gone.length) add("mods", undefined, `it has ${listNames(titles)}, and this setup does not. ${blocksGone(titles)}`, { missing: toAddBack(gone, state) });
  return issues;
}

/** Changes against the running server that can cost its world. `versions` is Fabric's list, to put snapshots in order. */
export function riskIssues(state: BuilderState, versions?: GameVersion[]): Issue[] {
  const last = state.deployed;
  if (!last) return [];
  const issues = [versionIssue(last, state, versions), worldIssue(last, state)].filter((i) => i !== null);
  const stuck = stuckImage(state);
  if (stuck)
    issues.push({
      level: "warning", tab: "version", field: "choose-version",
      message: `Your file sets the image to ${stuck.image}, and this page leaves that as it is. Minecraft ${state.mcVersion} needs another version of Java. Change that line to itzg/minecraft-server:${stuck.tag}, or the server may not start.`,
    });
  const stray = state.carried ? editCompose(state).strayBackups : [];
  if (stray.length)
    issues.push({
      level: "warning", tab: "server", field: "storage",
      message: `This page cannot tell whether ${listNames(stray)} in your file ${stray.length === 1 ? "saves" : "save"} this world. Once the world is in ${place(dataSource(state))}, make sure ${stray.length === 1 ? "that service reads" : "those services read"} it from there, or your backups keep an old one.`,
    });
  const gone = goneMods(last, state);
  const titles = gone.map((m) => m.title);
  if (gone.length)
    issues.push({
      level: "warning", tab: "mods", missing: toAddBack(gone, state),
      message: `${nameOf(last, state)} has ${listNames(titles)}, and this setup does not. ${blocksGone(titles)}`,
    });

  const maybe = unconfirmed(state);
  issues.push(...accessIssues([last, ...maybe], state), ...maybe.flatMap((p) => doubtIssues(p, state, versions, gone.map((m) => m.id), last)));
  return issues.filter((i, at) => issues.findIndex((x) => x.message === i.message) === at);
}
