// What the Server step says about settings: which row they are in, how they read closed, and what to check.
import { FOLDER, dataSource } from "./compose";
import { words } from "./composeFile";
import { neededMemory } from "./guide";
import { DEFAULT_SERVER, NEW_MAX_PLAYERS, storageFor, type BuilderState, type ServerConfig } from "./state";
import { plural } from "./text";

type Key = keyof ServerConfig;

export const RULES: Key[] = ["mode", "difficulty", "pvp", "hardcore", "maxPlayers", "seed", "levelType", "motd", "iconUrl"];
export const ADVANCED: Key[] = [
  "port", "storage", "viewDistance", "simulationDistance", "backupInterval", "backupKeepDays", "onlineMode", "allowFlight",
  "commandBlocks", "spawnProtection", "timezone",
];

/** Settings that are not what a new server gets or, after an import, what the file has. */
export function changedSettings(state: BuilderState, keys: Key[]): Key[] {
  const base: ServerConfig = state.carried?.server ?? { ...DEFAULT_SERVER, storage: storageFor(state.host) };
  return keys.filter((key) => {
    const value = state.server[key];
    if (Object.is(value, base[key])) return false;
    // Setups from before new servers got another number have the old one, which nobody chose either.
    return state.carried || key !== "maxPlayers" || value !== NEW_MAX_PLAYERS;
  });
}

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

export function rulesSummary({ server: s }: BuilderState): string {
  const world = s.levelType === "minecraft:normal" ? "" : `${s.levelType.replace("minecraft:", "").replace("_", " ")} `;
  return [
    capital(s.mode), s.hardcore ? "Hardcore" : `${capital(s.difficulty)} difficulty`, `PvP ${s.pvp ? "on" : "off"}`,
    s.seed.trim() ? `${world}world from your seed` : `random ${world}world`, `up to ${plural(s.maxPlayers, "player")}`,
  ].join(" · ");
}

/** "data folder", "Docker volume", or the place an imported file names. */
export function storageName(state: BuilderState): string {
  const data = dataSource(state);
  return data === FOLDER ? "data folder" : data === "mc-data" ? "Docker volume" : data;
}

export function advancedSummary(state: BuilderState, gamePort = "published"): string {
  const s = state.server;
  const port = gamePort === "elsewhere" ? "set in another container" : gamePort === "none" ? "not open" : Number.isNaN(s.port) ? "missing" : s.port;
  return [`Port ${port}`, `world in ${storageName(state)}`, `view ${s.viewDistance} chunks`, `online mode ${s.onlineMode ? "on" : "off"}`].join(" · ");
}

/** What running the server on that computer asks for. */
export function hostAdvice(state: BuilderState): string {
  const memory = neededMemory(state.server.memory);
  const need = `${memory} GB`;
  switch (state.host) {
    case "windows":
      return `Your PC needs at least ${2 * memory} GB of memory (RAM): Docker Desktop gives the server up to half of it.`;
    case "mac":
      return `In the settings of Docker Desktop, give it at least ${need} of memory.`;
    case "linux":
      return `It needs about ${need} of free memory.`;
    case "nas":
      return `It needs about ${need} of free memory. You paste docker-compose.yml into Portainer or your NAS's Docker app.`;
    case null:
      return state.auto.storage && !state.deployed && !state.carried
        ? "Sets where the world is stored and which steps you get."
        : "Sets which steps you get. It does not change where the world is stored.";
  }
}

const UUID = /^[0-9a-f]{8}-?([0-9a-f]{4}-?){3}[0-9a-f]{12}$/i;

/** Names in a list that no Java account can have. Variables of an imported file are not names. */
export const badNames = (text: string) => words(text).filter((name) => !name.includes("$") && !UUID.test(name) && !/^\.?\w{1,16}$/.test(name));

/** The whitelist is on, and as far as this page knows it lets nobody in. Admins always get in. */
export const nobodyCanJoin = ({ server: s, carried }: BuilderState) =>
  s.whitelistEnabled && !carried?.server.whitelistEnabled && !words(s.whitelist).length && !words(s.ops).length;

/** The same, but for the admins: friends would be turned away. */
export const onlyAdminsCanJoin = ({ server: s, carried }: BuilderState) =>
  s.whitelistEnabled && !carried?.server.whitelistEnabled && !words(s.whitelist).length && words(s.ops).length > 0;
