import type { SideSupport } from "./modrinth";
import type { SideOverride } from "./state";

export interface Placement {
  server: boolean;
  players: boolean;
}

/** Where a mod is installed: Modrinth's side data unless the user overrode it. */
export function placement(clientSide: SideSupport, serverSide: SideSupport, override?: SideOverride | null): Placement {
  if (override) return { server: override !== "client", players: override !== "server" };
  return {
    server: serverSide !== "unsupported",
    players: clientSide === "required" || serverSide === "unsupported",
  };
}

/**
 * Mods that start on the server alone, but do their work in the players' game: friends without voice
 * chat cannot talk, and only players with JEI see its recipes. Modrinth gives them the same side data
 * as Lithium, so this list is by hand. By id, with the slug next to it.
 */
const FOR_FRIENDS_TOO = new Set([
  "9eGKb6K1", "simple-voice-chat",
  "1bZhdhsH", "plasmo-voice",
  "u6dRKJwZ", "jei",
  "nfn13YXA", "rei",
  "nvQzSEkH", "jade",
  "6AQIaxuO", "wthit",
  "EsAfCjCV", "appleskin",
  "lfHFW1mp", "journeymap",
]);

/** A mod as the search, a picked mod or a project from Modrinth describes it. */
interface Sided {
  id: string;
  slug: string;
  clientSide: SideSupport;
  serverSide: SideSupport;
  sideOverride?: SideOverride | null;
}

/** Players can join without the mod, but want it. Someone who set where it goes has decided that. */
export const goodForPlayers = (m: Sided) =>
  !m.sideOverride && (FOR_FRIENDS_TOO.has(m.id) || FOR_FRIENDS_TOO.has(m.slug)) && !placement(m.clientSide, m.serverSide).players;

export type PlacementKind = "both" | "server" | "players" | "recommended";

export function kindOf(m: Sided): PlacementKind {
  if (goodForPlayers(m)) return "recommended";
  const p = placement(m.clientSide, m.serverSide, m.sideOverride);
  return p.server && p.players ? "both" : p.server ? "server" : "players";
}

export const PLACEMENT_TEXT: Record<PlacementKind, { short: string; long: string }> = {
  both: { short: "Server + players", long: "Installed on the server, and every player needs it too." },
  server: { short: "Server only", long: "Runs on the server; players join with plain Minecraft." },
  recommended: { short: "Server, players optional", long: "Runs on the server, and players can join without it. They need it to use what it adds, so it goes in their mods folder too." },
  players: { short: "Players only", long: "Runs in the players' game; it goes in their mods folder, not on the server." },
};
