import { useEffect, useState } from "react";
import { detectOs } from "./download";
import type { ProjectSummary, ResolvedDependency, SideSupport } from "./modrinth";

export type ModStatus = "pending" | "loading" | "ok" | "incompatible" | "error";

/** Where a mod gets installed when the user overrides Modrinth's (often wrong) side metadata. */
export type SideOverride = "both" | "server" | "client";

export interface SelectedMod {
  projectId: string;
  slug: string;
  title: string;
  description: string;
  iconUrl: string | null;
  clientSide: SideSupport;
  serverSide: SideSupport;
  sideOverride?: SideOverride | null;
  status: ModStatus;
  /** Game version the fields below were resolved for. */
  resolvedFor: string | null;
  versionId: string | null;
  versionNumber: string | null;
  versionType: string | null;
  /** When the build came out (ISO date), to tell an update from an older build. */
  published?: string | null;
  /** Required dependencies, transitive ones included, each pinned to a version. */
  requiredDeps: ResolvedDependency[];
  /** The build the user last updated to; it comes back when its Minecraft version does. */
  kept?: ModBuild;
}

export type GameMode = "survival" | "creative" | "adventure" | "spectator";
export type Difficulty = "peaceful" | "easy" | "normal" | "hard";
export type LevelType = "minecraft:normal" | "minecraft:flat" | "minecraft:large_biomes" | "minecraft:amplified";
export type Storage = "folder" | "volume";
/** The computer that runs the server. */
export type Host = "windows" | "mac" | "linux" | "nas";

export interface ServerConfig {
  motd: string;
  iconUrl: string;
  mode: GameMode;
  difficulty: Difficulty;
  hardcore: boolean;
  pvp: boolean;
  seed: string;
  levelType: LevelType;
  maxPlayers: number;
  /** Java heap in GB; Aikar's flags want the minimum and maximum equal. */
  memory: number;
  port: number;
  viewDistance: number;
  simulationDistance: number;
  onlineMode: boolean;
  allowFlight: boolean;
  commandBlocks: boolean;
  spawnProtection: number;
  whitelistEnabled: boolean;
  whitelist: string;
  ops: string;
  /** IANA zone for log timestamps, e.g. "America/Montevideo". */
  timezone: string;
  /** "folder" keeps files next to docker-compose.yml; "volume" suits Windows, NAS and Portainer. */
  storage: Storage;
  backups: boolean;
  /** mc-backup interval in sleep format, e.g. "24h". */
  backupInterval: string;
  backupKeepDays: number;
}

/** A server that already exists, as far as its compose file tells. */
interface KnownServer {
  /** Compose service that runs Minecraft. */
  service: string;
  /** Compose project name, or null when the file had none and Docker uses the folder's name. */
  project: string | null;
  /** What is mounted at /data, where the world lives; null when nothing was. */
  data: string | null;
  /** More places that hold part of the world, e.g. a disk mounted at /data/world. */
  alsoAt: string[];
  /** Docker finds the volume by the project's name, so renaming the project loses it. */
  volumeByProject: boolean;
  /** "" when the file did not set one. */
  mcVersion: string;
}

/** The file a setup was imported from. New files are this one with only the changes made here. */
export interface Carried extends KnownServer {
  source: string;
  /** The server name right after the import; while it stays the same, so does `project`. */
  serverName: string;
  /** The settings as they are in the file. */
  server: ServerConfig;
  /** The memory limit as written, when it is not a number of gigabytes. */
  memory: string | null;
  /** What the import said about the file and stays true, to read again later. Missing in older saves. */
  notes?: string[];
}

/** The server that runs, or the file for it. A new file is compared with it to spot changes that hurt its world. */
export interface Deployed extends KnownServer {
  imported: boolean;
  /** Variables its files have set. The image keeps the last value of a variable that disappears, so these are always written. */
  keys: string[];
  /** Picked mods it runs, with their exact builds, so that looking at another version and coming back changes nothing. */
  mods: { id: string; title: string; build: ModBuild; /** Where someone, or the import, put it. */ sideOverride?: SideOverride }[];
  /** The server's name on this page, which Docker writes in its own way. Missing in older saves. */
  serverName?: string;
  /** Players its file let in or made admins. The server keeps them until a command takes them off. */
  whitelist?: string[];
  ops?: string[];
  /** Exact builds in the players' folder for this file. */
  friends?: string[];
  /** Where its backups go; null while it makes none. Missing in older saves, which only knew ./backups. */
  backups?: string | null;
  /** Fingerprint of the file. */
  print?: string;
  /** Every file that left the page so far was the same for the server. Missing in older saves. */
  sameFile?: boolean;
  /** For a file that waits: earlier ones that nobody confirmed either, and that the server could be running. */
  before?: Deployed[];
}

/** What a lookup fills in on a picked mod. */
export type ModBuild = Pick<SelectedMod, "status" | "resolvedFor" | "versionId" | "versionNumber" | "versionType" | "published" | "requiredDeps">;

export const buildOf = ({ status, resolvedFor, versionId, versionNumber, versionType, published, requiredDeps }: SelectedMod): ModBuild =>
  ({ status, resolvedFor, versionId, versionNumber, versionType, published, requiredDeps });

export interface FriendsHave {
  /** Exact builds in their mods folder. */
  mods: string[];
  version: string;
}

export type TabId = "version" | "mods" | "server" | "export";

export interface BuilderState {
  tab: TabId;
  mcVersion: string;
  showSnapshots: boolean;
  mods: SelectedMod[];
  server: ServerConfig;
  serverName: string;
  /** Null until someone says it, or when it cannot be guessed. */
  host: Host | null;
  /** `host` is only what this device looks like. */
  hostGuessed: boolean;
  /** Settings that this page still decides: memory by the mods and players, storage by the host. */
  auto: { memory: boolean; storage: boolean };
  /** Fabric loader pinned on the server and named in the players' install steps; "" until fetched. */
  loaderVersion: string;
  /**
   * The loader in use for each Minecraft version that was looked at: new mods refuse an old one, and going back changes nothing.
   * After a reload only those whose mod builds come back too; for another version both are looked up again.
   */
  loaders: Record<string, string>;
  /** The user's own acceptance of the Minecraft EULA; never carried in share links. */
  eulaAccepted: boolean;
  /** Shared by the server and the backup service; never carried in share links. */
  rconPassword: string;
  carried: Carried | null;
  deployed: Deployed | null;
  /** A file that left the app with changes the running server should not get unprepared; until the user says it runs, `deployed` still does. */
  pending: Deployed | null;
  /** Fingerprint of the last kit that was downloaded, to tell whether the setup changed since. */
  handed: string | null;
  /** What friends play with, as far as this page knows: it moves on when the step that tells them is ticked. */
  friendsHave: FriendsHave | null;
  /** Steps of the run guide that were ticked, so it survives a restart to install Docker. */
  guideDone: string[];
  /** Fingerprint of the file that the server was started with, by the ticks; "" when it runs but not known with which file, null when nobody said that it runs. */
  startedPrint: string | null;
  /** The last file is not the first one, so an earlier one may run. It counts only until someone says that a server runs (`hasRun`). */
  doubt: boolean;
  /** Docker names of the servers whose files left the app. Another server with one of them would take that one's place. */
  names: string[];
}

// Vanilla server.properties defaults; the compose only emits values that differ.
export const VANILLA_DEFAULTS = {
  maxPlayers: 20,
  viewDistance: 10,
  simulationDistance: 10,
  onlineMode: true,
  allowFlight: false,
  commandBlocks: false,
  spawnProtection: 16,
} as const;

function browserTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return "";
  }
}

export const DEFAULT_SERVER: ServerConfig = {
  motd: "A Fabric Minecraft Server",
  iconUrl: "",
  mode: "survival",
  difficulty: "normal",
  hardcore: false,
  pvp: true,
  seed: "",
  levelType: "minecraft:normal",
  memory: 4,
  port: 25565,
  ...VANILLA_DEFAULTS,
  // Modded movement (jetpacks, grappling hooks) trips the vanilla anti-fly kick.
  allowFlight: true,
  // Modded servers tick more per chunk; a slightly smaller simulated area keeps them smooth.
  simulationDistance: 8,
  whitelistEnabled: false,
  whitelist: "",
  ops: "",
  timezone: browserTimezone(),
  storage: "folder",
  backups: false,
  backupInterval: "24h",
  backupKeepDays: 7,
};

export const DEFAULT_STATE: BuilderState = {
  tab: "version",
  mcVersion: "",
  showSnapshots: false,
  mods: [],
  server: DEFAULT_SERVER,
  serverName: "my-server",
  host: null,
  hostGuessed: false,
  auto: { memory: false, storage: false },
  loaderVersion: "",
  loaders: {},
  eulaAccepted: false,
  rconPassword: "",
  carried: null,
  deployed: null,
  pending: null,
  handed: null,
  friendsHave: null,
  guideDone: [],
  startedPrint: null,
  doubt: false,
  names: [],
};

/** Docker on Windows is slow with folders and can damage a world in one; stacks on a NAS break on relative paths. */
export const storageFor = (host: Host | null): Storage => (host === "windows" || host === "nas" ? "volume" : "folder");

/** Says where the server runs. The storage follows only while nobody chose it and no server has a world yet. */
export function withHost(s: BuilderState, host: Host | null, guessed = false): BuilderState {
  const follows = s.auto.storage && !s.deployed && !s.carried;
  return { ...s, host, hostGuessed: guessed && host !== null, server: follows ? { ...s.server, storage: storageFor(host) } : s.server };
}

/** Memory for a new server until its mods are known. */
export const NEW_MEMORY = 3;

/** How many people a new server is for; the size of a group of friends. */
export const NEW_MAX_PLAYERS = 10;

/**
 * A setup for a new server. Its values are not in DEFAULT_SERVER because saved setups and share
 * links leave out what equals that, so changing it would change servers that already exist.
 */
export const newSetup = (): BuilderState =>
  withHost(
    { ...DEFAULT_STATE, server: { ...DEFAULT_SERVER, maxPlayers: NEW_MAX_PLAYERS, memory: NEW_MEMORY }, auto: { memory: true, storage: true } },
    detectOs(), true,
  );

/** A picked mod whose version still has to be looked up. */
export function newMod(p: Pick<ProjectSummary, "slug" | "title" | "icon_url" | "client_side" | "server_side" | "description"> & { id: string }): SelectedMod {
  return {
    projectId: p.id,
    slug: p.slug,
    title: p.title,
    description: p.description ?? "",
    iconUrl: p.icon_url,
    clientSide: p.client_side,
    serverSide: p.server_side,
    status: "pending",
    resolvedFor: null,
    versionId: null,
    versionNumber: null,
    versionType: null,
    requiredDeps: [],
  };
}

export function randomPassword(length = 24): string {
  const alphabet = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

const STORAGE_KEY = "composter:v1";
const LEGACY_STORAGE_KEY = "mc-compose-builder:v1";

const isServer = (s: Deployed | null | undefined) => !s || [s.alsoAt, s.keys, s.mods].every(Array.isArray);

/** Restores a saved state, filling fields added since it was written. Never throws. */
export function parseSavedState(raw: string | null): BuilderState {
  if (!raw) return DEFAULT_STATE;
  try {
    const saved = JSON.parse(raw) as Partial<BuilderState> & { server?: Partial<ServerConfig> & { maxMemory?: number } };
    if (typeof saved !== "object" || saved === null) return DEFAULT_STATE;
    const server = { ...DEFAULT_SERVER, ...saved.server };
    // Earlier versions had separate initial and maximum memory.
    if (saved.server && saved.server.memory === undefined && typeof saved.server.maxMemory === "number") {
      server.memory = saved.server.maxMemory;
    }
    // JSON has no NaN, so a port that was left empty comes back as null.
    if (typeof server.port !== "number") server.port = NaN;
    delete (server as { initMemory?: number }).initMemory;
    delete (server as { maxMemory?: number }).maxMemory;
    return {
      ...DEFAULT_STATE,
      ...saved,
      server,
      auto: { ...DEFAULT_STATE.auto, ...saved.auto },
      guideDone: Array.isArray(saved.guideDone) ? saved.guideDone : [],
      // Older saves only have the names in the servers on record.
      names: [...new Set([
        ...(Array.isArray(saved.names) ? saved.names : []),
        ...[saved.deployed, saved.pending, ...(saved.pending?.before ?? [])].flatMap((d) => (d?.project ? [d.project] : [])),
      ])],
      loaders: Object.fromEntries(
        Object.entries(saved.loaders ?? (saved.mcVersion && saved.loaderVersion ? { [saved.mcVersion]: saved.loaderVersion } : {}))
          .filter(([version]) => version === saved.mcVersion || version === saved.deployed?.mcVersion),
      ),
      friendsHave: Array.isArray(saved.friendsHave?.mods) ? saved.friendsHave : null,
      // Without the file it came from, an import cannot be written back.
      ...((saved.carried && typeof saved.carried.source !== "string") || !isServer(saved.deployed) || !isServer(saved.pending)
        ? { carried: null, deployed: null, pending: null }
        : {}),
      // A reload interrupts in-flight lookups, failed ones may work now, and older saves lack dependency details; queue them again.
      mods: (Array.isArray(saved.mods) ? saved.mods : []).map((m) =>
        m.status === "loading" || m.status === "error" || !Array.isArray(m.requiredDeps) || m.requiredDeps.some((d) => !("clientSide" in d))
          ? { ...m, requiredDeps: [], status: "pending", resolvedFor: null }
          : m,
      ),
    };
  } catch {
    return DEFAULT_STATE;
  }
}

function loadState(): BuilderState {
  try {
    const saved = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
    return saved === null ? newSetup() : parseSavedState(saved);
  } catch {
    return newSetup();
  }
}

/** Starts on the step that the address names, so that no other one is shown first. */
export function usePersistentState(step: TabId | null) {
  const [state, setState] = useState<BuilderState>(() => {
    const saved = loadState();
    return step ? { ...saved, tab: step } : saved;
  });
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage can be unavailable (private mode); the app still works without it.
    }
  }, [state]);
  return [state, setState] as const;
}

/** Docker Compose project names: lowercase letters, digits, dashes and underscores. */
export function toProjectName(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "")
    .replace(/-{2,}/g, "-");
}
