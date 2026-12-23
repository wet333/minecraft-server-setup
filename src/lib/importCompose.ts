import { UNSET } from "./compose";
import { fill, gamePort, isHostPath, openCompose, playerNames, readEnv, readProjects, readable, withoutVariables, words, worldOf, type ModRef } from "./composeFile";
import {
  DEFAULT_SERVER, DEFAULT_STATE, type BuilderState, type Carried, type Deployed, type Difficulty, type GameMode,
  type LevelType, type ServerConfig,
} from "./state";
import { listNames } from "./text";

export interface ImportResult {
  patch: Partial<BuilderState> & { carried: Carried | null };
  /** The server as the file describes it, except for its mods; null when this tool cannot write a file for it. */
  deployed: Omit<Deployed, "mods"> | null;
  modRefs: ModRef[];
  /** Why the file does not tell for sure which Minecraft version the server runs. */
  versionDoubt: string | null;
  /** What the user should know before replacing the old file. */
  warnings: string[];
}

// Values that cannot be read, such as "${PVP}", come back undefined and stay as they were written.
const bool = (v: string) => (/^(true|yes|1|on)$/i.test(v) ? true : /^(false|no|0|off)$/i.test(v) ? false : undefined);
const int = (v: string) => (/^-?\d+$/.test(v) ? Number(v) : undefined);

/** "8G", "8g", "2048M" -> gigabytes, rounded up to a whole number. */
function gigabytes(v: string) {
  const m = v.match(/^(\d+(?:\.\d+)?)\s*([gGmM])?$/);
  if (!m) return undefined;
  const n = Number(m[1]);
  return Math.max(1, Math.ceil(m[2]?.toLowerCase() === "m" ? n / 1024 : n));
}

/** `allowed` is in Minecraft's own order, because the image also takes numbers ("3" is hard). */
const oneOf = <T extends string>(allowed: readonly T[]) => (v: string) => allowed.find((a, i) => a === v.toLowerCase() || String(i) === v);

const LEVEL_TYPES: LevelType[] = ["minecraft:normal", "minecraft:flat", "minecraft:large_biomes", "minecraft:amplified"];

const names = (v = "") => words(v).join(", ");

/** Other ways the image installs mods. They stay in the file, but nothing here checks them. */
const OTHER_MODS = ["MODS", "MODS_FILE", "CURSEFORGE_FILES", "MODRINTH_MODPACK", "MODPACK", "GENERIC_PACK", "GENERIC_PACKS", "PACKWIZ_URL", "CF_SLUG", "CF_PAGE_URL", "MANIFEST"];

/**
 * Reads a docker-compose.yml written for itzg/minecraft-server into builder state. The server it
 * describes may be running, so the file itself is kept too: the new one is this file with only the
 * changes made here. Throws when the text is not a compose file.
 */
export function importCompose(text: string): ImportResult {
  const file = openCompose(text);
  const { service, supported } = file;
  const env = readEnv(service.environment);
  const read = (name: string) => fill(env[name] ?? "")?.trim() ?? "";

  const warnings: string[] = [];
  if (!supported)
    warnings.push("This file does not use the itzg/minecraft-server image, so it cannot be updated here. Its settings were copied into a setup for a new server, without its world.");
  const type = read("TYPE").toUpperCase();
  if (type !== "FABRIC")
    warnings.push(`The server type is ${type || env.TYPE || "not Fabric"}. This tool builds Fabric servers, so its mods or plugins may need replacing. Back up the world before you switch.`);

  // What the file leaves out runs on Minecraft's defaults, not on the ones this tool suggests for new servers.
  const s: ServerConfig = { ...DEFAULT_SERVER, ...UNSET, timezone: "" };
  const unread: string[] = [];
  const set = <K extends keyof ServerConfig>(key: K, name: string, parse: (v: string) => ServerConfig[K] | undefined) => {
    if (!env[name]) return;
    const value = fill(env[name]) === null ? undefined : parse(read(name));
    if (value === undefined) unread.push(`${name} (${env[name].trim()})`);
    else s[key] = value;
  };
  for (const [key, name] of [["motd", "MOTD"], ["iconUrl", "ICON"], ["seed", "SEED"], ["timezone", "TZ"]] as const) if (env[name]) s[key] = readable(env[name]);
  set("mode", "MODE", oneOf<GameMode>(["survival", "creative", "adventure", "spectator"]));
  set("difficulty", "DIFFICULTY", oneOf<Difficulty>(["peaceful", "easy", "normal", "hard"]));
  set("hardcore", "HARDCORE", bool);
  set("pvp", "PVP", bool);
  set("levelType", "LEVEL_TYPE", (v) => LEVEL_TYPES.find((t) => t === v.toLowerCase()));
  set("maxPlayers", "MAX_PLAYERS", int);
  set("viewDistance", "VIEW_DISTANCE", int);
  set("simulationDistance", "SIMULATION_DISTANCE", int);
  set("onlineMode", "ONLINE_MODE", bool);
  set("allowFlight", "ALLOW_FLIGHT", bool);
  set("commandBlocks", "ENABLE_COMMAND_BLOCK", bool);
  set("spawnProtection", "SPAWN_PROTECTION", int);
  set("whitelistEnabled", "ENABLE_WHITELIST", bool);
  s.whitelist = names(env.WHITELIST);
  s.ops = names(env.OPS);
  // The image turns the whitelist on by itself when it gets a list.
  if (s.whitelist || env.WHITELIST_FILE) s.whitelistEnabled = true;

  // MAX_MEMORY is the limit the server runs with; MEMORY only fills it in.
  const limit = (env.MAX_MEMORY || env.MEMORY)?.trim();
  const memory = limit ? gigabytes(fill(limit) ?? "") : undefined;
  if (memory) s.memory = memory;
  else if (limit) unread.push(`${env.MAX_MEMORY ? "MAX_MEMORY" : "MEMORY"} (${limit})`);
  else {
    s.memory = 1;
    warnings.push("The file does not say how much memory the server gets, so it runs with 1 GB. That is little for mods; you can change it in the Server step.");
  }

  const world = worldOf(file);
  s.storage = world.data === null || isHostPath(world.data) ? "folder" : "volume";

  s.backups = !!file.backup;
  if (file.backup) {
    const backup = readEnv(file.backup.environment);
    s.backupInterval = fill(backup.BACKUP_INTERVAL ?? "") || s.backupInterval;
    s.backupKeepDays = int(fill(backup.PRUNE_BACKUPS_DAYS ?? "") ?? "") ?? s.backupKeepDays;
  }

  const game = gamePort(service);
  const port = int(game.port ?? "");
  if (port) s.port = port;
  else if (game.port) unread.push(`the game port (${game.port})`);
  if (supported && game.how === "none")
    warnings.push("The file does not open the game port, so only other containers, such as a proxy, reach the server. That stays so unless you change the port in the Server step.");
  if (supported && game.how === "elsewhere")
    warnings.push("The server uses the network of another container, so its ports are set there. Changing the port here has no effect.");

  // The image takes the version from the mods when it is told to, whatever VERSION says.
  const fromMods = bool(read("VERSION_FROM_MODRINTH_PROJECTS")) === true;
  const written = env.VERSION?.trim() ?? "";
  const version = !fromMods && /^\d/.test(read("VERSION")) ? read("VERSION") : "";
  const versionDoubt = fromMods
    ? "The server picks its Minecraft version from its mods whenever it starts."
    : version && version === written
      ? null
      : written.includes("$")
        ? `The file takes the Minecraft version from outside (${written}).`
        : "The file does not fix a Minecraft version, so the server runs the newest one whenever it starts.";
  const loader = read("FABRIC_LOADER_VERSION");

  const { mods, others } = readProjects(env.MODRINTH_PROJECTS ?? "", env.MODRINTH_PROJECTS_DEFAULT_VERSION_TYPE || env.MODRINTH_ALLOWED_VERSION_TYPE);
  const project = file.name;
  const serverName = (project && fill(project)) || DEFAULT_STATE.serverName;

  if (supported) {
    if (service.env_file)
      warnings.push("The file also reads settings from an env_file, which cannot be seen here. If the version or the mods are in there, set them here too, because this page wins over it.");
    const hidden = [...OTHER_MODS.filter((name) => env[name]), ...others];
    if (hidden.length) warnings.push(`What comes from ${listNames(hidden)} stays in the file, but it is not listed or checked here.`);
    if (unread.length) warnings.push(`Kept as written, because this page cannot read the value: ${listNames(unread)}. The page shows a default for ${unread.length === 1 ? "it" : "them"}.`);
    if (file.otherServers.length) warnings.push(`The file has more than one Minecraft server. This page changes only ${file.serviceName}, not ${listNames(file.otherServers)}.`);
  }

  const server = { service: file.serviceName, project, ...world };
  return {
    patch: {
      ...(version ? { mcVersion: version } : {}),
      loaderVersion: /^\d/.test(loader) ? loader : "",
      // Empty for a password that is set outside the file: the text in it is not the password.
      rconPassword: fill(env.RCON_PASSWORD ?? "") ?? "",
      serverName,
      server: supported ? s : withoutVariables(s),
      carried: supported ? { ...server, source: text, serverName, mcVersion: version, server: s, memory: limit && !memory ? limit : null } : null,
    },
    deployed: supported
      ? {
          ...server, imported: true, mcVersion: version, keys: Object.keys(env).filter((key) => env[key] !== ""),
          whitelist: s.whitelistEnabled ? playerNames(s.whitelist) : [], ops: playerNames(s.ops),
        }
      : null,
    modRefs: mods,
    versionDoubt,
    warnings,
  };
}
