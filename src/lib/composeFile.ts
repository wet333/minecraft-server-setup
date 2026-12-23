// Reading a docker-compose.yml that somebody else wrote, down to the parts this tool works with.
import { parseDocument, type Document } from "yaml";
import type { ServerConfig } from "./state";

export type Env = Record<string, string>;

export interface ComposeService {
  image?: string;
  environment?: unknown;
  env_file?: unknown;
  ports?: unknown;
  volumes?: unknown;
  networks?: unknown;
  network_mode?: string;
  healthcheck?: unknown;
  secrets?: unknown;
  configs?: unknown;
  depends_on?: unknown;
}

export interface Mount {
  /** Host path or volume name; null for a volume without a name. */
  source: string | null;
  target: string;
  /** "ro", "z"… */
  options: string[];
}

export interface Port {
  /** Port on the host; undefined when Docker picks one. */
  host?: string;
  container: string;
  protocol: string;
}

export interface ComposeFile {
  doc: Document.Parsed;
  name: string | null;
  /** The service that runs Minecraft. */
  serviceName: string;
  service: ComposeService;
  /** Whether that service uses the itzg/minecraft-server image, the only one this tool can configure. */
  supported: boolean;
  backupName: string | null;
  backup: ComposeService | null;
  /** Every service that uses the backup image, for whichever server. */
  backups: string[];
  /** More Minecraft servers in the same file. */
  otherServers: string[];
  services: Record<string, ComposeService>;
  volumes: Record<string, unknown>;
}

const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/** Compose wants a list for ports and volumes; an empty key or a lone value is not a reason to give up on the file. */
export const asList = (x: unknown): unknown[] => (Array.isArray(x) ? x : x === undefined || x === null || x === "" ? [] : [x]);

/**
 * What Compose makes of a value: `${PORT:-25570}` is 25570 unless the .env file says otherwise, and
 * `$$` is a plain dollar sign. null when the value is only known outside the file.
 */
export function fill(raw: string): string | null {
  let known = true;
  const text = raw.replace(/\$\$|\$\{\w+(?:(:?[-+?])([^}]*))?\}|\$\w+/g, (match, op?: string, fallback?: string) => {
    if (match === "$$") return "$";
    if (op?.endsWith("-") && !fallback?.includes("$")) return fallback ?? "";
    known = false;
    return match;
  });
  return known ? text : null;
}

/** `${NAME}`, also with a default that holds another one. */
const VARIABLE = String.raw`\$\{(?:[^{}]|\{[^{}]*\})*\}`;

/** The variables in a value as it is written. `$$` is not one. */
const variablesIn = (raw: string) => (raw.match(new RegExp(String.raw`\$\$|${VARIABLE}|\$[A-Za-z_]\w*`, "g")) ?? []).filter((x) => x !== "$$");

/** A value for a text field: what Compose makes of it, with variables that are only known outside the file as they are written. */
export const readable = (raw: string) => fill(raw) ?? raw.replace(new RegExp(String.raw`\$\$|${VARIABLE}`, "g"), (m) => (m === "$$" ? "$" : m));

/** Text that Compose must take literally, except for the variables that the value had when it was `written` before. */
export function escapeValue(text: string, written = "") {
  const literal = (part: string) => part.replace(/\$/g, "$$$$");
  const kept = variablesIn(written).sort((a, b) => b.length - a.length).map((v) => v.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"));
  return kept.length ? text.split(new RegExp(`(${kept.join("|")})`)).map((part, i) => (i % 2 ? part : literal(part))).join("") : literal(text);
}

/** Splits a list at commas and spaces, but not inside a variable: "Steve, ${OPS:-Alex, Bob}" has two entries. */
export const words = (text: string): string[] => text.match(new RegExp(String.raw`(?:${VARIABLE}|[^\s,])+`, "g")) ?? [];

/** The players a list names. Variables are left out: who they stand for is not known here. */
export const playerNames = (text: string) => words(text).filter((name) => /^[.\w][.\w-]*$/.test(name));

/** Settings for a server that does not have the variables of the file they came from. */
export function withoutVariables(s: ServerConfig): ServerConfig {
  const whole = (text: string) => (variablesIn(text).length ? "" : text);
  const names = (text: string) => words(text).filter((w) => !variablesIn(w).length).join(", ");
  return {
    ...s, motd: s.motd.replace(new RegExp(VARIABLE, "g"), "").trim(), iconUrl: whole(s.iconUrl), seed: whole(s.seed), timezone: whole(s.timezone),
    whitelist: names(s.whitelist), ops: names(s.ops),
  };
}

/** A path on the host, as opposed to the name of a Docker volume. */
export const isHostPath = (source: string) => /^([./~$]|[A-Za-z]:[\\/])/.test(source);

/** Variables as they are written, from the map form or the list form. */
export function readEnv(raw: unknown): Env {
  if (Array.isArray(raw)) {
    return Object.fromEntries(
      raw.map(String).map((line) => {
        const i = line.indexOf("=");
        return i === -1 ? [line, ""] : [line.slice(0, i), line.slice(i + 1)];
      }),
    );
  }
  return isObject(raw) ? Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v === null ? "" : String(v)])) : {};
}

/** "./data:/data:z", "C:\\mc:/data", "/data" or the long form with source and target. */
export function readMount(raw: unknown): Mount {
  const clean = (source: string | undefined, target: string | undefined, options: string[] = []) =>
    ({ source: source || null, target: (target ?? "").replace(/(.)\/$/, "$1"), options });
  if (isObject(raw)) {
    const { type, source: written, target, read_only } = raw as { type?: string; source?: string; target?: string; read_only?: string };
    const source = written && (fill(written) ?? written);
    // In the long form "data" can be a folder next to the file; in the short form it is always a volume.
    return clean(type === "bind" && source && !isHostPath(source) ? `./${source}` : source, target, read_only === "true" ? ["ro"] : []);
  }
  const m = String(raw).match(/^(.*):(\/[^:]*)(?::([\w,]+))?$/);
  return m ? clean(fill(m[1]) ?? m[1], m[2], m[3]?.split(",")) : clean(undefined, String(raw));
}

const PART = String.raw`(?:\$\{[^}]*\}|[^:])+`;

/** Whether two mounts have the same source: "./data" and "./data/" do. */
export const sameSource = (a: string | null, b: string | null) => a !== null && b !== null && a.replace(/(.)\/+$/, "$1") === b.replace(/(.)\/+$/, "$1");

/** "25570:25565", "127.0.0.1:25570:25565/tcp", "${PORT:-25570}:25565" or the long form. */
export function readPort(raw: unknown): Port {
  const read = (v: string | undefined) => (v === undefined ? undefined : (fill(v) ?? v));
  if (isObject(raw)) {
    const { published, target, protocol } = raw as { published?: string; target?: string; protocol?: string };
    return { host: read(published), container: read(target) ?? "", protocol: protocol ?? "tcp" };
  }
  const [, ports, protocol] = String(raw).match(/^(.*?)(?:\/(tcp|udp))?$/)!;
  const parts = ports.match(new RegExp(PART, "g")) ?? [];
  return { host: read(parts.at(-2)), container: read(parts.at(-1)) ?? "", protocol: protocol ?? "tcp" };
}

/** The same entry of `ports` with another port on the host. The address it is bound to stays. */
export const withHostPort = (raw: string, port: number) =>
  new RegExp(`${PART}:${PART}$`).test(raw) ? raw.replace(new RegExp(`${PART}(:${PART})$`), `${port}$1`) : `${port}:${raw}`;

export type GamePort =
  /** The container shares the host's network, so the server's own port is the one players use. */
  | { how: "host" | "none" | "elsewhere"; inner: string; port?: string }
  | { how: "published"; inner: string; port?: string; index: number; range: boolean };

/** How players reach the Minecraft port of a service. */
export function gamePort(service: ComposeService): GamePort {
  const raw = readEnv(service.environment).SERVER_PORT || "25565";
  const inner = fill(raw) ?? raw;
  if (service.network_mode === "host") return { how: "host", inner, port: inner };
  if (service.network_mode && /^(service|container):/.test(service.network_mode)) return { how: "elsewhere", inner };
  const ports = asList(service.ports).map(readPort);
  const index = ports.findIndex((p) => p.protocol !== "udp" && p.container === inner);
  if (index >= 0) return { how: "published", inner, port: ports[index].host, index, range: false };
  const bounds = (text = "") => text.match(/^(\d+)-(\d+)$/)?.slice(1).map(Number);
  for (const [i, p] of ports.entries()) {
    const to = bounds(p.container);
    if (p.protocol === "udp" || !to || Number(inner) < to[0] || Number(inner) > to[1]) continue;
    const from = bounds(p.host);
    return { how: "published", inner, port: from && String(from[0] + Number(inner) - to[0]), index: i, range: true };
  }
  return { how: "none", inner };
}

export interface World {
  /** What is mounted at /data; null when nothing with a name is. */
  data: string | null;
  /** More places that hold part of it, e.g. a disk mounted at /data/world. */
  alsoAt: string[];
  /** Docker finds the volume by the project's name, so renaming the project loses it. */
  volumeByProject: boolean;
}

/** Where a server keeps its files. */
export function worldOf(file: ComposeFile): World {
  const mounts = asList(file.service.volumes).map(readMount);
  const data = mounts.find((m) => m.target === "/data" && m.source)?.source ?? null;
  const declared = data === null ? undefined : file.volumes[data];
  const own = isObject(declared) && (declared.name || (declared.external && declared.external !== "false"));
  return {
    data,
    alsoAt: mounts.flatMap((m) => (m.source && m.target.startsWith("/data/") ? [m.source] : [])),
    volumeByProject: data !== null && !isHostPath(data) && !own,
  };
}

/** What is wrong with a file that cannot be read, and what to do. The parser may notice a mistake some lines later. */
function mistake({ code, linePos }: { code: string; linePos?: [{ line: number }, ...unknown[]] }) {
  const line = linePos?.[0].line;
  if (code === "TAB_AS_INDENT" && line) return `Line ${line} starts with a tab. Use spaces at the start of the lines.`;
  return `The file has a mistake${line ? ` near line ${line}` : ""}. Copy the whole docker-compose.yml again, with the spaces at the start of each line.`;
}

/** Opens a compose file. Throws with a readable reason when it is not one. */
export function openCompose(text: string): ComposeFile {
  if (/^\s*(sudo\s+)?docker\s+(container\s+)?run\b/.test(text)) throw new Error("This is a docker run command. Only docker-compose.yml files can be imported.");
  // "failsafe" reads every value as the text in the file: seeds keep all their digits and 1.20 stays 1.20.
  const doc = parseDocument(text, { schema: "failsafe", merge: true });
  if (doc.errors.length) throw new Error(mistake(doc.errors[0]));
  const content = doc.toJS() as unknown;
  const top = isObject(content) ? content : {};
  const services = Object.fromEntries(Object.entries(isObject(top.services) ? top.services : {}).filter(([, s]) => isObject(s))) as Record<string, ComposeService>;
  const names = Object.keys(services);
  if (!names.length) throw new Error("No server was found in this text. Paste the whole docker-compose.yml, with the spaces at the start of each line.");
  const uses = (image: string) => names.filter((n) => new RegExp(`(^|/)${image}(?![\\w-])`).test(String(services[n].image ?? "")));
  const servers = uses("itzg/minecraft-server");
  const serviceName = servers[0] ?? names[0];
  // With several servers in the file, the backup that belongs to this one names it as its host.
  const backups = uses("itzg/mc-backup");
  const hostOf = (n: string) => readEnv(services[n].environment).RCON_HOST;
  const backupName = backups.find((n) => hostOf(n) === serviceName) ?? (servers.length < 2 ? backups[0] : undefined) ?? null;
  return {
    doc,
    name: typeof top.name === "string" && top.name ? top.name : null,
    serviceName,
    service: services[serviceName],
    supported: servers.length > 0,
    backupName,
    backup: backupName === null ? null : services[backupName],
    backups,
    otherServers: servers.slice(1),
    services,
    volumes: isObject(top.volumes) ? top.volumes : {},
  };
}

/** An entry of MODRINTH_PROJECTS. */
export interface ModRef {
  /** Modrinth slug or project ID. */
  ref: string;
  /** Version ID or number the file fixes; null when the server takes the newest build. */
  pin: string | null;
  /** Without a pin: how unfinished a build may be. */
  channel?: "beta" | "alpha";
}

const PREFIX = /^(fabric|forge|neoforge|quilt|paper|datapack):/;

/** Splits MODRINTH_PROJECTS into Fabric mods and entries this tool has no notion of, such as datapacks. */
export function readProjects(value: string, defaultChannel = "release") {
  const mods = new Map<string, ModRef>();
  const others: string[] = [];
  for (const entry of words(value.replace(/#.*$/gm, ""))) {
    const prefix = entry.match(PREFIX)?.[1];
    if (entry.startsWith("@") || /[/$]/.test(entry) || (prefix && prefix !== "fabric")) {
      others.push(entry);
      continue;
    }
    // "slug", "slug?", "slug:versionId", "slug?:1.2.3", "slug:beta", "fabric:slug:versionId"
    const [name, version = ""] = entry.replace(PREFIX, "").split(":");
    const ref = name.replace(/\?$/, "");
    const wanted = version.replace(/\?$/, "");
    const channel = /^(release|beta|alpha)$/.test(wanted) || !wanted ? wanted || defaultChannel : null;
    if (!mods.has(ref)) mods.set(ref, { ref, pin: channel ? null : wanted, ...(channel === "beta" || channel === "alpha" ? { channel } : {}) });
  }
  return { mods: [...mods.values()], others };
}
