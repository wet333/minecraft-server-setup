import { Document, Scalar, YAMLMap, YAMLSeq } from "yaml";
import { APP_NAME, APP_URL } from "./brand";
import { escapeValue, words } from "./composeFile";
import { editCompose, keptSource, writtenBefore } from "./editCompose";
import { goodForPlayers, placement } from "./sides";
import { type BuilderState, type SelectedMod, VANILLA_DEFAULTS, toProjectName } from "./state";
import { plural } from "./text";

const IMAGE = "itzg/minecraft-server";
export const BACKUP_IMAGE = "itzg/mc-backup";
export const VOLUME = "mc-data";
export const FOLDER = "./data";
const BACKUP_VOLUME = "mc-backups";

/** Quotes every value, so YAML never reads "1.20" or "no" as something else. */
export const YAML_STYLE = { defaultStringType: "QUOTE_DOUBLE", defaultKeyType: "PLAIN", lineWidth: 0 } as const;

/** What a server without the variable runs with: Minecraft's own defaults, and the image's for difficulty. */
export const UNSET = {
  ...VANILLA_DEFAULTS,
  motd: "",
  mode: "survival",
  difficulty: "easy",
  hardcore: false,
  pvp: true,
  levelType: "minecraft:normal",
} as const;

export const list = (text: string) => words(text).join(",");

export interface PinnedProject {
  projectId: string;
  slug: string;
  title: string;
  versionId: string;
  versionNumber: string;
  published?: string | null;
}

/** Ports that mods open on top of the game port. */
export const MOD_PORTS: Record<string, { port: string; label: string }> = {
  "simple-voice-chat": { port: "24454:24454/udp", label: "Simple Voice Chat" },
  "plasmo-voice": { port: "60606:60606/udp", label: "Plasmo Voice" },
  bluemap: { port: "8100:8100/tcp", label: "BlueMap web map" },
  dynmap: { port: "8123:8123/tcp", label: "Dynmap web map" },
  squaremap: { port: "8080:8080/tcp", label: "squaremap web map" },
};

/**
 * Mods that need a graphics driver. The server container has none, so they crash the server
 * thread while the first world is created and leave a half-written world behind.
 */
export const GPU_MODS = new Set(["c2me-ocl"]);

const resolved = (state: BuilderState) => state.mods.filter((m) => m.status === "ok" && m.versionId);

/** Whether the server installs the mod: Modrinth's side data unless the user overrode it. */
export const installsOnServer = (m: SelectedMod) => placement(m.clientSide, m.serverSide, m.sideOverride).server;

/** Whether the mod runs in the players' game. Only with one that is on the server too do they need it to join (`neededToJoin`). */
export const neededByPlayers = (m: SelectedMod) => placement(m.clientSide, m.serverSide, m.sideOverride).players;

const pin = (p: { id: string; slug: string; title: string; versionId: string; versionNumber: string | null; published?: string | null }): PinnedProject => ({
  projectId: p.id, slug: p.slug, title: p.title, versionId: p.versionId, versionNumber: p.versionNumber ?? "", published: p.published,
});

/**
 * Adds each mod and its pinned dependencies, once each, in selection order. Mods looked up at
 * different times can name different builds of a library; the newest one suits them all.
 */
function collect(mods: SelectedMod[]) {
  const out = new Map<string, PinnedProject>();
  for (const m of mods) if (!out.has(m.projectId)) out.set(m.projectId, pin({ ...m, id: m.projectId, versionId: m.versionId! }));
  const picked = new Set(out.keys());
  for (const m of mods) {
    for (const d of m.requiredDeps) {
      if (!d.versionId || picked.has(d.id)) continue;
      const have = out.get(d.id);
      if (!have || (d.published ?? "") > (have.published ?? "")) out.set(d.id, pin({ ...d, versionId: d.versionId }));
    }
  }
  return [...out.values()];
}

/**
 * Server mods plus their required dependencies, each pinned to a version.
 * The image skips dependency expansion for projects listed explicitly, so pinning
 * dependencies here avoids its release-only version picking.
 */
export function pinnedProjects(state: BuilderState): PinnedProject[] {
  return collect(resolved(state).filter(installsOnServer));
}

/**
 * What runs in the players' game: mods the client needs and their dependencies, plus libraries of
 * server mods that the client requires on their own. Those of a mod that does not run in the players'
 * game stay on the server with it. `recommended` adds the mods they can join without but want, such
 * as voice chat: what goes in their folder.
 */
export function playerMods(state: BuilderState, recommended = false): PinnedProject[] {
  const mods = resolved(state);
  const wanted = (m: SelectedMod) => neededByPlayers(m) || (recommended && goodForPlayers({ ...m, id: m.projectId }));
  const out = collect(mods.filter(wanted));
  const ids = new Set(out.map((p) => p.projectId));
  for (const m of mods.filter((x) => installsOnServer(x) && !wanted(x) && !x.sideOverride && x.clientSide !== "unsupported")) {
    for (const d of m.requiredDeps) {
      if (d.versionId && d.clientSide === "required" && !ids.has(d.id)) {
        ids.add(d.id);
        out.push(pin({ ...d, versionId: d.versionId }));
      }
    }
  }
  return out;
}

/** Which selected mods pulled in a dependency, for "why is this here?" hints. */
export function dependencyReasons(state: BuilderState): Map<string, string[]> {
  const reasons = new Map<string, string[]>();
  for (const m of resolved(state)) {
    for (const d of m.requiredDeps) reasons.set(d.id, [...(reasons.get(d.id) ?? []), m.title]);
  }
  return reasons;
}

/** Required dependencies with no build for the game version; the server or the players' game would fail to start. */
export function missingDependencies(state: BuilderState): { modId: string; mod: string; dep: string }[] {
  return state.mods
    .filter((m) => m.status === "ok")
    .flatMap((m) => m.requiredDeps.filter((d) => !d.versionId).map((d) => ({ modId: m.projectId, mod: m.title, dep: d.title })));
}

/** Server mods, or their dependencies, that cannot run without a GPU. */
export function gpuModsOnServer(state: BuilderState): PinnedProject[] {
  return pinnedProjects(state).filter((p) => GPU_MODS.has(p.slug));
}

/** Ports for mods that the new file opens. An imported file can use other ones on the host, or none. */
export function extraPorts(state: BuilderState): { port: string; label: string }[] {
  const wanted = pinnedProjects(state).flatMap((p) => (MOD_PORTS[p.slug] ? [MOD_PORTS[p.slug]] : []));
  if (!state.carried) return wanted;
  const open = editCompose(state).ports;
  return wanted.flatMap(({ port, label }) => {
    const inner = port.split(":")[1];
    const found = open.find((p) => `${p.container}/${p.protocol}` === inner);
    return found?.host ? [{ port: `${found.host}:${inner}`, label }] : [];
  });
}

/** The side of a port mapping that players and routers see: "24454:24454/udp" -> "24454/udp". */
export const hostPort = (mapping: string) => mapping.replace(/:[^/]*/, "");

/** What players cannot join without. A mod that is not on the server is not missed there. */
export const neededToJoin = (state: BuilderState) => playerMods({ ...state, mods: state.mods.filter(installsOnServer) });

/** True when nothing has to be installed on the players' side. */
export const vanillaClientsCanJoin = (state: BuilderState) => neededToJoin(state).length === 0;

/**
 * Image tag with the Java version Mojang requires for a game version, so a restart never
 * jumps Java and breaks with "class file version" errors. See the itzg image's Java table.
 */
export function javaTagFor(mcVersion: string): string {
  const release = mcVersion.match(/^(\d+)\.(\d+)(?:\.(\d+))?/);
  if (release) {
    const [major, minor, patch] = [Number(release[1]), Number(release[2]), Number(release[3] ?? 0)];
    // Since 26.1 versions are year-based and need Java 25.
    if (major !== 1) return "java25";
    if (minor <= 16) return "java8";
    if (minor < 20 || (minor === 20 && patch < 5)) return "java17";
    return "java21";
  }
  // Weekly snapshots like "24w14a": 24w and 25w are the 1.20.5–1.21.x cycle.
  const weekly = mcVersion.match(/^(\d\d)w/);
  if (weekly) return Number(weekly[1]) >= 26 ? "java25" : Number(weekly[1]) >= 24 ? "java21" : "java17";
  return "java25";
}

/** Where the new file keeps the world: a folder on the host or the name of a volume. */
export const dataSource = (state: BuilderState): string => keptSource(state) ?? (state.server.storage === "volume" ? VOLUME : FOLDER);

/**
 * Where the backups go when this page adds them. Stacks on a NAS break on relative paths, so a new
 * server there gets a volume. One that already makes backups keeps its place, and a file that was
 * imported gets a folder, whatever the host.
 */
export function backupsPlace(state: BuilderState): string {
  const server = state.pending ?? state.deployed;
  // Backups stay with their world. If that moves, they go where a new server would have them.
  const stays = server && server.data === dataSource(state);
  if (state.carried || (stays && server.backups === undefined)) return "./backups";
  return (stays && server.backups) || (state.host === "nas" ? BACKUP_VOLUME : "./backups");
}

/** Compose service that runs Minecraft in the new file. */
export const serviceName = (state: BuilderState) => state.carried?.service ?? "mc";

/** Compose project name; null keeps an imported file without one, where Docker uses the folder's name. */
export function composeName(state: BuilderState): string | null {
  const c = state.carried;
  if (c && c.serverName === state.serverName) return c.project;
  return toProjectName(state.serverName) || "minecraft";
}

/** Environment variables of the Minecraft service in the new file. */
export function buildEnvironment(state: BuilderState): Record<string, string> {
  if (state.carried) return editCompose(state).env;
  const s = state.server;
  const env: Record<string, string> = {
    // Only the user can accept the EULA; without it the image refuses to start, which is correct.
    EULA: state.eulaAccepted ? "TRUE" : "FALSE",
    TYPE: "FABRIC",
    VERSION: state.mcVersion,
  };
  if (state.loaderVersion) env.FABRIC_LOADER_VERSION = state.loaderVersion;

  // The image leaves server.properties alone for variables it does not get. So a value that is back
  // at Minecraft's default must still be written if an earlier file changed it.
  const written = writtenBefore(state);
  const put = (key: string, value: string | number | boolean, vanilla: unknown) => {
    if (value !== vanilla || written.has(key)) env[key] = String(value);
  };
  env.MOTD = s.motd;

  // Downloaded once: the image keeps an existing server-icon.png, so a host that later blocks or
  // expires the link cannot fail every restart. Delete data/server-icon.png to change it.
  if (s.iconUrl.trim()) env.ICON = s.iconUrl.trim();

  env.MODE = s.mode;
  env.DIFFICULTY = s.difficulty;
  put("HARDCORE", s.hardcore, UNSET.hardcore);
  env.PVP = String(s.pvp);
  if (s.seed.trim()) env.SEED = s.seed.trim();
  put("LEVEL_TYPE", s.levelType, UNSET.levelType);

  put("MAX_PLAYERS", s.maxPlayers, UNSET.maxPlayers);
  put("VIEW_DISTANCE", s.viewDistance, UNSET.viewDistance);
  put("SIMULATION_DISTANCE", s.simulationDistance, UNSET.simulationDistance);
  put("ONLINE_MODE", s.onlineMode, UNSET.onlineMode);
  put("ALLOW_FLIGHT", s.allowFlight, UNSET.allowFlight);
  put("ENABLE_COMMAND_BLOCK", s.commandBlocks, UNSET.commandBlocks);
  put("SPAWN_PROTECTION", s.spawnProtection, UNSET.spawnProtection);

  if (s.whitelistEnabled) {
    env.ENABLE_WHITELIST = "true";
    // Kicks online players who are no longer listed when the whitelist changes.
    env.ENFORCE_WHITELIST = "true";
    if (list(s.whitelist)) env.WHITELIST = list(s.whitelist);
  } else if (written.has("ENABLE_WHITELIST")) {
    env.ENABLE_WHITELIST = "false";
  }
  if (list(s.ops)) env.OPS = list(s.ops);

  const projects = pinnedProjects(state);
  if (projects.length > 0) {
    env.MODRINTH_PROJECTS = projects.map((p) => `${p.slug}:${p.versionId}`).join(", ");
    // The full dependency graph is pinned above, so the image must not pick versions itself.
    // No REMOVE_OLD_MODS: the image already removes old versions and unlisted projects, and wiping
    // the folder would re-download every jar on each start.
    env.MODRINTH_DOWNLOAD_DEPENDENCIES = "none";
  } else if (written.has("MODRINTH_PROJECTS")) {
    // Without the variable the image leaves the mods folder alone; only an empty list takes the last mods away.
    env.MODRINTH_PROJECTS = "";
  }

  env.MEMORY = `${s.memory}G`;
  // Well-tested garbage collector tuning for Minecraft servers.
  env.USE_AIKAR_FLAGS = "true";
  if (s.timezone.trim()) env.TZ = s.timezone.trim();
  // The backup service needs to know the console password; the console port itself stays private.
  if (s.backups && state.rconPassword) env.RCON_PASSWORD = state.rconPassword;
  return env;
}

/** What is shown while the port is not a number yet; nothing leaves the app like that. */
export const portOr = (port: number) => (Number.isInteger(port) ? port : 25565);

export function buildCompose(state: BuilderState): string {
  if (state.carried) return editCompose(state).text;
  const s = state.server;
  const ports = [`${portOr(s.port)}:25565/tcp`, ...extraPorts(state).map((p) => p.port)];
  const data = dataSource(state);
  // Compose replaces $NAME in values; a dollar sign in a message or a password is just that.
  const literal = (env: Record<string, string>) => Object.fromEntries(Object.entries(env).map(([k, v]) => [k, escapeValue(v)]));

  const services: Record<string, unknown> = {
    mc: {
      image: `${IMAGE}:${javaTagFor(state.mcVersion)}`,
      restart: "unless-stopped",
      // The image saves the world for up to 60 s on shutdown; Docker would kill it after 10 s.
      stop_grace_period: "2m",
      tty: true,
      stdin_open: true,
      ports,
      environment: literal(buildEnvironment(state)),
      volumes: [`${data}:/data`],
    },
  };
  if (s.backups) {
    services.backups = {
      image: BACKUP_IMAGE,
      restart: "unless-stopped",
      depends_on: { mc: { condition: "service_healthy" } },
      environment: literal({
        RCON_HOST: "mc",
        RCON_PASSWORD: state.rconPassword,
        BACKUP_INTERVAL: s.backupInterval,
        PRUNE_BACKUPS_DAYS: String(s.backupKeepDays),
        // No point archiving an unchanged world.
        PAUSE_IF_NO_PLAYERS: "true",
        ...(s.timezone.trim() ? { TZ: s.timezone.trim() } : {}),
      }),
      volumes: [`${data}:/data:ro`, `${backupsPlace(state)}:/backups`],
    };
  }

  const volumes = [data, ...(s.backups ? [backupsPlace(state)] : [])].filter((place) => place === VOLUME || place === BACKUP_VOLUME);
  const doc = new Document({
    name: composeName(state),
    services,
    ...(volumes.length ? { volumes: Object.fromEntries(volumes.map((name) => [name, {}])) } : {}),
  });

  doc.commentBefore = ` Generated by ${APP_NAME} (${APP_URL})\n Start it with: docker compose up -d`;

  // Identifiers read better unquoted; every other string stays double-quoted.
  const plain = [["name"], ["services", "mc", "image"], ["services", "mc", "restart"], ["services", "mc", "stop_grace_period"]];
  if (s.backups) plain.push(["services", "backups", "image"], ["services", "backups", "restart"], ["services", "backups", "depends_on", "mc", "condition"]);
  for (const path of plain) (doc.getIn(path, true) as Scalar).type = Scalar.PLAIN;
  for (const name of volumes) (doc.getIn(["volumes", name]) as YAMLMap).flow = true;

  const portSeq = doc.getIn(["services", "mc", "ports"]) as YAMLSeq<Scalar>;
  portSeq.items[0].commentBefore = " Game port";
  extraPorts(state).forEach((p, i) => (portSeq.items[i + 1].commentBefore = ` ${p.label}`));

  return doc.toString(YAML_STYLE);
}

/**
 * Suggested Java heap. Modded servers need more as the mod count grows; each extra
 * handful of players adds loaded chunks. Never so little that the first start struggles, and
 * capped where more memory stops helping.
 */
export function recommendMemory(serverModCount: number, maxPlayers: number): { gb: number; reason: string } {
  const base = serverModCount === 0 ? 2 : serverModCount <= 20 ? 4 : serverModCount <= 60 ? 6 : 8;
  const extra = Math.max(0, Math.ceil((maxPlayers - 10) / 10));
  const gb = Math.min(Math.max(base + extra, 3), 16);
  return { gb, reason: `${gb} GB suits ${serverModCount === 0 ? "no mods" : plural(serverModCount, "mod")} and up to ${plural(maxPlayers, "player")}.` };
}
