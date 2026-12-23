import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate";
import { DEFAULT_SERVER, DEFAULT_STATE, withHost, type BuilderState, type SelectedMod, type SideOverride } from "./state";

// A shared setup carries only what cannot be looked up again; mod versions re-resolve on open. A chat
// message has room for about 2,000 characters, so every field of a mod counts.
interface SharedSetup {
  v: 1;
  mc: string;
  name: string;
  server: Partial<BuilderState["server"]>;
  /** Where the server runs, if the sender said so, and what this page decides. Links from before these existed have neither. */
  host?: BuilderState["host"];
  auto?: (keyof BuilderState["auto"])[];
  /** `slug` and `iconUrl` are only in older links. */
  mods: (Pick<SelectedMod, "projectId" | "title" | "clientSide" | "serverSide" | "sideOverride"> & Partial<Pick<SelectedMod, "slug" | "iconUrl">>)[];
}

const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

const fromBase64Url = (text: string) => {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0));
};

/** Only settings that differ from the defaults, to keep links short. */
function changedSettings(server: BuilderState["server"]) {
  return Object.fromEntries(
    Object.entries(server).filter(([key, value]) => DEFAULT_SERVER[key as keyof typeof DEFAULT_SERVER] !== value),
  ) as Partial<BuilderState["server"]>;
}

export function encodeShare(state: BuilderState): string {
  const setup: SharedSetup = {
    v: 1,
    mc: state.mcVersion,
    name: state.serverName,
    server: changedSettings(state.server),
    ...(state.host && !state.hostGuessed ? { host: state.host } : {}),
    ...(state.auto.memory || state.auto.storage ? { auto: (["memory", "storage"] as const).filter((key) => state.auto[key]) } : {}),
    mods: state.mods.map(({ projectId, title, clientSide, serverSide, sideOverride }) => ({
      projectId, title, clientSide, serverSide, ...(sideOverride ? { sideOverride } : {}),
    })),
  };
  return toBase64Url(deflateSync(strToU8(JSON.stringify(setup)), { level: 9 }));
}

const between = (min: number, max: number) => (v: unknown) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const among = (...values: string[]) => (v: unknown) => values.includes(v as string);

/** Settings that not every value of the right kind fits. */
const ALLOWED: Partial<Record<keyof BuilderState["server"], (v: unknown) => boolean>> = {
  mode: among("survival", "creative", "adventure", "spectator"),
  difficulty: among("peaceful", "easy", "normal", "hard"),
  levelType: among("minecraft:normal", "minecraft:flat", "minecraft:large_biomes", "minecraft:amplified"),
  storage: among("folder", "volume"),
  maxPlayers: between(1, 10_000),
  memory: between(1, 512),
  port: between(1, 65535),
  viewDistance: between(2, 32),
  simulationDistance: between(2, 32),
  spawnProtection: between(0, 10_000),
  backupKeepDays: between(1, 3650),
  backupInterval: (v) => typeof v === "string" && /^\d+(\.\d+)?[smhd]?$/.test(v),
};

/** A link can come from anyone: keep only known settings with a value that fits. */
function readSettings(raw: unknown): Partial<BuilderState["server"]> {
  if (!raw || typeof raw !== "object") return {};
  return Object.fromEntries(
    Object.entries(raw).filter(([k, value]) => {
      const key = k as keyof BuilderState["server"];
      return Object.hasOwn(DEFAULT_SERVER, key) && typeof value === typeof DEFAULT_SERVER[key] && (ALLOWED[key]?.(value) ?? true);
    }),
  );
}

const isHost = among("windows", "mac", "linux", "nas");

const text = (value: unknown) => (typeof value === "string" ? value : "");
const isOverride = (value: unknown): value is SideOverride => value === "both" || value === "server" || value === "client";

/** Returns the state patch for a shared setup, or null when the link is damaged. */
export function decodeShare(code: string): Partial<BuilderState> | null {
  try {
    const setup = JSON.parse(strFromU8(inflateSync(fromBase64Url(code)))) as SharedSetup;
    if (setup.v !== 1 || !/^[\w.\- ]{0,40}$/.test(setup.mc) || !Array.isArray(setup.mods)) return null;
    const auto = Array.isArray(setup.auto) ? setup.auto : [];
    return {
      host: isHost(setup.host) ? setup.host! : null,
      auto: { memory: auto.includes("memory"), storage: auto.includes("storage") },
      mcVersion: setup.mc,
      serverName: String(setup.name ?? ""),
      server: { ...DEFAULT_SERVER, ...readSettings(setup.server) },
      mods: setup.mods.filter((m) => /^[\w-]{1,64}$/.test(text(m?.projectId))).map((m) => ({
        projectId: m.projectId,
        // Never the slug in the link: it goes into the file, and could name another mod than the page shows.
        slug: m.projectId,
        title: text(m.title) || text(m.slug) || m.projectId,
        iconUrl: text(m.iconUrl) || null,
        clientSide: m.clientSide,
        serverSide: m.serverSide,
        ...(isOverride(m.sideOverride) ? { sideOverride: m.sideOverride } : {}),
        description: "",
        status: "pending",
        resolvedFor: null,
        versionId: null,
        versionNumber: null,
        versionType: null,
        requiredDeps: [],
      })),
    };
  } catch {
    return null;
  }
}

/**
 * The setup of a link, for the device that opened it. A server that nobody has placed yet probably
 * runs here: a link is also how a setup gets from a phone to the computer.
 */
export function openShared(shared: Partial<BuilderState>, os: BuilderState["host"]): BuilderState {
  const setup = { ...DEFAULT_STATE, ...shared };
  return setup.host || !setup.auto.storage ? setup : withHost(setup, os, true);
}

const HASH_KEY = "#setup=";

export function shareUrl(state: BuilderState, base = `${location.origin}${location.pathname}`): string {
  return `${base}${HASH_KEY}${encodeShare(state)}`;
}

/** The setup in a link; "damaged" when it cannot be read, null when the address is not a share link. */
export function readSharedHash(hash: string): Partial<BuilderState> | "damaged" | null {
  return hash.startsWith(HASH_KEY) ? (decodeShare(hash.slice(HASH_KEY.length)) ?? "damaged") : null;
}
