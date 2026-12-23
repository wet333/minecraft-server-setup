import type { TabId } from "./state";

export interface StepMeta {
  id: TabId;
  label: string;
  title: string;
  lead: string;
}

export const STEPS: StepMeta[] = [
  {
    id: "version",
    label: "Version",
    title: "Pick your world's version",
    lead: "Build a modded server to run on your own computer: choose a version, pick mods, download one zip and start it with one command.",
  },
  {
    id: "mods",
    label: "Mods",
    title: "Fill your inventory",
    lead: "Pick the mods you want. The server uses Fabric, so you see only mods made for Fabric. Helper mods that they need (libraries) are added for you.",
  },
  {
    id: "server",
    label: "Server",
    title: "Tune the server",
    lead: "Six things to look at. Everything else already has a value.",
  },
  {
    id: "export",
    label: "Export",
    title: "Craft your server kit",
    lead: "One zip with everything for the server and your friends. Look at “Check your setup” before you download it.",
  },
];

/**
 * Server-side performance mods that vanilla players can still join with. C2ME is left out on
 * purpose: it can clash with world generation mods.
 */
export const PERFORMANCE_PACK = ["lithium", "ferrite-core", "krypton"];

/**
 * Mods to start with, for people who do not know any by name. Only ones that friends can join
 * without. What has no build for the chosen version is not shown.
 */
export const STARTERS: { label: string; what: string; mods: string[]; /** Changes only terrain that nobody has seen yet. */ world?: boolean }[] = [
  { label: "Voice chat", what: "Hear the players who are near you", mods: ["simple-voice-chat"] },
  { label: "Map", what: "See where you are and where you have been", mods: ["journeymap"] },
  { label: "Recipes", what: "Look up how to craft anything", mods: ["jei"] },
  { label: "New places", what: "More landscapes, dungeons and villages to explore", mods: ["terralith", "structory", "dungeons-and-taverns", "towns-and-towers", "nullscape"], world: true },
  { label: "Small comforts", what: "Fell whole trees, harvest with a click, find your items in a grave where you died", mods: ["fallingtree", "rightclickharvest", "universal-graves"] },
];

/** Modrinth's mod categories, most useful for servers first. Values are Modrinth's tag names. */
export const MOD_CATEGORIES = [
  { value: "optimization", label: "Optimization" },
  { value: "worldgen", label: "World gen" },
  { value: "adventure", label: "Adventure" },
  { value: "technology", label: "Technology" },
  { value: "magic", label: "Magic" },
  { value: "utility", label: "Utility" },
  { value: "decoration", label: "Decoration" },
  { value: "storage", label: "Storage" },
  { value: "mobs", label: "Mobs" },
  { value: "equipment", label: "Equipment" },
  { value: "food", label: "Food" },
  { value: "game-mechanics", label: "Game mechanics" },
  { value: "transportation", label: "Transportation" },
  { value: "management", label: "Management" },
  { value: "social", label: "Social" },
  { value: "economy", label: "Economy" },
  { value: "minigame", label: "Minigames" },
  { value: "library", label: "Libraries" },
  { value: "cursed", label: "Cursed" },
] as const;

export const EULA_URL = "https://aka.ms/MinecraftEULA";
export const MODRINTH_URL = "https://modrinth.com";
export const ITZG_DOCS = "https://docker-minecraft-server.readthedocs.io/";

export const BACKUP_INTERVALS = [
  { value: "6h", label: "Every 6 hours" },
  { value: "12h", label: "Every 12 hours" },
  { value: "24h", label: "Daily" },
];

export const LEGAL_NOTICE =
  "Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft. " +
  "Not affiliated with Modrinth or the itzg/minecraft-server project.";
