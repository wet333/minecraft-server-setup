// The new file for a server that was imported: its own file, with only what changed on this page changed in it.
import { Scalar, YAMLMap, YAMLSeq, isAlias, isMap, isNode, isScalar, isSeq, visit, type Document, type Node } from "yaml";
import { BACKUP_IMAGE, FOLDER, MOD_PORTS, VOLUME, YAML_STYLE, javaTagFor, list, pinnedProjects } from "./compose";
import { asList, escapeValue, fill, gamePort, isHostPath, openCompose, readEnv, readMount, readPort, readProjects, sameSource, withHostPort, type ComposeService, type Env } from "./composeFile";
import { toProjectName, type BuilderState, type ServerConfig } from "./state";

/** What a setup has written before now. The image keeps what a variable did after it is gone from the file. */
export const writtenBefore = (state: BuilderState) => new Set([...(state.deployed?.keys ?? []), ...(state.pending?.keys ?? [])]);

const quoted = (text: string) => {
  const s = new Scalar(text);
  s.type = Scalar.QUOTE_DOUBLE;
  return s;
};

/** Changes an entry of a list. Its comments stay. */
function put(seq: YAMLSeq, index: number, text: string) {
  const have = seq.items[index];
  if (isScalar(have)) {
    have.value = text;
    have.type = Scalar.QUOTE_DOUBLE;
    return;
  }
  const next = quoted(text);
  if (isNode(have)) Object.assign(next, { commentBefore: have.commentBefore, comment: have.comment, spaceBefore: have.spaceBefore });
  seq.set(index, next);
}

const create = (doc: Document, value: unknown) => doc.createNode(value, { aliasDuplicateObjects: false });

/** What a node says, with shared blocks filled in. */
const contentOf = (doc: Document, node: unknown): unknown => (isNode(node) ? node.toJS(doc) : undefined);

/** A copy that can stand next to the original: an anchor may exist only once. */
function copyOf(node: Node): Node {
  const copy = node.clone() as Node;
  visit(copy, { Node: (_, n) => void ("anchor" in n && delete n.anchor) });
  return copy;
}

/** Writes shared blocks out in full wherever they are used, so an edit reaches one service only. */
function unshare(doc: Document) {
  visit(doc, { Alias: (_, alias) => copyOf(alias.resolve(doc)!) });
  visit(doc, { Node: (_, n) => void ("anchor" in n && delete n.anchor) });
}

/** The node for a key, also when it comes from a shared block (`<<: *base`). */
function lookUp(doc: Document, map: YAMLMap, key: string): Node | undefined {
  const real = (node: unknown) => (isAlias(node) ? node.resolve(doc) : isNode(node) ? node : undefined);
  const mine = real(map.get(key, true));
  if (mine) return mine;
  for (const pair of map.items) {
    if (!isScalar(pair.key) || (pair.key.value !== "<<" && typeof pair.key.value !== "symbol")) continue;
    const merged = real(pair.value);
    for (const from of isSeq(merged) ? merged.items.map(real) : [merged]) {
      const found = isMap(from) ? lookUp(doc, from, key) : undefined;
      if (found) return found;
    }
  }
}

/** A list or map of a service, copied into it first if it lives in a shared block. */
function own(doc: Document, service: YAMLMap, key: string, empty: "map" | "seq"): YAMLMap | YAMLSeq {
  const node = service.get(key, true) as unknown;
  if (isMap(node) || isSeq(node)) return node;
  const from = lookUp(doc, service, key);
  let made: YAMLMap | YAMLSeq;
  if (isMap(from) || isSeq(from)) made = copyOf(from) as YAMLMap | YAMLSeq;
  else if (empty === "map") made = new YAMLMap();
  // A lone value, or nothing.
  else made = create(doc, asList(contentOf(doc, from))) as YAMLSeq;
  service.set(key, made);
  return made;
}

/** The variables of a service, in the form the file uses for them. */
function variables(doc: Document, service: YAMLMap, content: ComposeService) {
  const node = own(doc, service, "environment", "map");
  const before = readEnv(content.environment);
  const now: Env = { ...before };
  const at = (name: string) => (isSeq(node) ? node.items.findIndex((i) => isScalar(i) && String(i.value).split("=")[0] === name) : -1);

  const write = (name: string, raw: string) => {
    now[name] = raw;
    if (isSeq(node)) {
      const i = at(name);
      if (i === -1) node.add(quoted(`${name}=${raw}`));
      else put(node, i, `${name}=${raw}`);
      return;
    }
    const have = node.get(name, true) as unknown;
    if (isScalar(have)) {
      have.value = raw;
      have.type = Scalar.QUOTE_DOUBLE;
    } else node.set(name, quoted(raw));
  };
  return {
    now,
    /** Writes the text as it is, `${VARIABLES}` included. */
    write,
    /** Leaves the line alone when it already says this, and the variables in it when the new text still has them. */
    set: (name: string, value: string | number | boolean) => {
      if (now[name] === undefined || fill(now[name]) !== String(value)) write(name, escapeValue(String(value), now[name]));
    },
    remove: (name: string) => {
      if (!(name in now)) return;
      delete now[name];
      if (isSeq(node)) {
        node.delete(at(name));
        return;
      }
      node.delete(name);
      // Still there means that it comes from a shared block, and only an empty value of its own hides that one.
      if (name in readEnv(contentOf(doc, node))) write(name, "");
    },
  };
}

type Variables = ReturnType<typeof variables>;

/** Settings that are one variable each. */
const SETTINGS: [keyof ServerConfig, string][] = [
  ["motd", "MOTD"], ["mode", "MODE"], ["difficulty", "DIFFICULTY"], ["hardcore", "HARDCORE"], ["pvp", "PVP"], ["levelType", "LEVEL_TYPE"],
  ["maxPlayers", "MAX_PLAYERS"], ["viewDistance", "VIEW_DISTANCE"], ["simulationDistance", "SIMULATION_DISTANCE"], ["onlineMode", "ONLINE_MODE"],
  ["allowFlight", "ALLOW_FLIGHT"], ["commandBlocks", "ENABLE_COMMAND_BLOCK"], ["spawnProtection", "SPAWN_PROTECTION"],
];
/** The same, for text that is left out when it is empty. */
const OPTIONAL: [keyof ServerConfig, string][] = [["iconUrl", "ICON"], ["seed", "SEED"], ["timezone", "TZ"], ["ops", "OPS"]];

function editSettings(state: BuilderState, base: ServerConfig, env: Variables) {
  const s = state.server;
  // The image leaves server.properties alone for variables it does not get. A setting that an earlier
  // download changed, and that is now back to what the file had, must therefore still be written.
  const written = writtenBefore(state);
  const stale = (name: string) => written.has(name) && !(name in env.now);

  for (const [key, name] of SETTINGS) if (s[key] !== base[key] || stale(name)) env.set(name, s[key]);
  for (const [key, name] of OPTIONAL) {
    if (s[key] === base[key]) continue;
    const text = key === "ops" ? list(s.ops) : String(s[key]).trim();
    if (text) env.set(name, text);
    else env.remove(name);
  }
  if (s.whitelistEnabled !== base.whitelistEnabled || s.whitelist !== base.whitelist || (!s.whitelistEnabled && stale("ENABLE_WHITELIST"))) {
    env.set("ENABLE_WHITELIST", s.whitelistEnabled);
    // Kicks online players who are no longer listed when the whitelist changes.
    if (s.whitelistEnabled && !base.whitelistEnabled) env.set("ENFORCE_WHITELIST", true);
    if (s.whitelistEnabled && list(s.whitelist)) env.set("WHITELIST", list(s.whitelist));
    else env.remove("WHITELIST");
    // Any of the two turns the whitelist on, whatever ENABLE_WHITELIST says.
    if (!s.whitelistEnabled) env.remove("WHITELIST_FILE");
  }
  // One that could not be read may equal the one shown here only by chance.
  if (s.memory !== base.memory || (state.auto.memory && state.carried?.memory)) {
    env.set("MEMORY", `${s.memory}G`);
    for (const name of ["MAX_MEMORY", "INIT_MEMORY"]) {
      env.remove(name);
      // It comes from a shared block. With both of them empty the image would set no limit at all.
      if (name in env.now) env.set(name, `${s.memory}G`);
    }
  }
}

function editMods(state: BuilderState, env: Variables) {
  const text = env.now.MODRINTH_PROJECTS ?? "";
  const { mods, others } = readProjects(text);
  const before = mods.map((m) => `${m.ref}:${m.pin}`).sort().join();
  const pins = pinnedProjects(state).map((p) => `${p.slug}:${p.versionId}`);
  const all = [...pins, ...others];
  // Without the variable the image leaves the mods folder alone; only an empty list takes the last mods away.
  const last = !all.length && !("MODRINTH_PROJECTS" in env.now) && writtenBefore(state).has("MODRINTH_PROJECTS");
  if (before === [...pins].sort().join() && !last) return;
  // `others` can hold ${VARIABLES}, which must stay as they are.
  env.write("MODRINTH_PROJECTS", all.join(", "));
}

/** The image for another Minecraft version, when that needs another Java. `stuck` is the tag it should have but that cannot be put in. */
function imageFor(state: BuilderState, now: string): { image: string; stuck: string | null } {
  const had = state.carried!.mcVersion;
  const same = { image: now, stuck: null };
  if (!state.mcVersion || state.mcVersion === had) return same;
  const needed = javaTagFor(state.mcVersion);
  const [, image, tag = ""] = now.match(/^([^@]*itzg\/minecraft-server)(?::([\w.-]+))?$/) ?? [];
  if (image && /java\d+/.test(tag)) return { image: `${image}:${tag.replace(/java\d+/, needed)}`, stuck: null };
  if (!had || javaTagFor(had) === needed || new RegExp(`${needed}(?!\\d)`).test(now)) return same;
  return image && /^(latest|stable)?$/.test(tag) ? { image: `${image}:${needed}`, stuck: null } : { image: now, stuck: needed };
}

/** An image with a fixed release, a digest or a variable, which has the wrong Java for the chosen version. */
export function stuckImage(state: BuilderState): { image: string; tag: string } | null {
  if (!state.carried) return null;
  const { image, stuck } = imageFor(state, String(openCompose(state.carried.source).service.image));
  return stuck ? { image, tag: stuck } : null;
}

function editPorts(state: BuilderState, doc: Document, service: YAMLMap, content: ComposeService, env: Variables, inFile: Set<string>) {
  const game = gamePort(content);
  const ports = () => own(doc, service, "ports", "seq") as YAMLSeq;
  if (state.server.port !== state.carried!.server.port && Number.isInteger(state.server.port)) {
    const { port } = state.server;
    if (game.how === "host") env.set("SERVER_PORT", port);
    else if (game.how === "published" && !game.range) {
      const seq = ports();
      const entry = seq.items[game.index];
      if (isMap(entry)) entry.set("published", quoted(String(port)));
      else put(seq, game.index, withHostPort(String(asList(content.ports)[game.index]), port));
    } else if (game.how !== "elsewhere") ports().add(quoted(`${port}:${game.inner}/tcp`));
  }
  // With the network of the host or of another service, Compose does not accept ports here.
  if (game.how === "host" || game.how === "elsewhere") return;
  const open = new Set(asList(content.ports).map(readPort).map((p) => `${p.container}/${p.protocol}`));
  for (const p of pinnedProjects(state)) {
    const extra = MOD_PORTS[p.slug];
    // A mod that was in the file already works the way its owner set it up.
    if (!extra || inFile.has(p.slug) || inFile.has(p.projectId) || open.has(extra.port.split(":")[1])) continue;
    const entry = quoted(extra.port);
    entry.commentBefore = ` ${extra.label}`;
    ports().add(entry);
  }
}

/** The storage setting is not what the file has. A world without a place of its own always gets one. */
const worldMoves = ({ carried, server }: BuilderState) => carried!.data === null || server.storage !== carried!.server.storage;

const mountsOf = (service: ComposeService) => asList(service.volumes).map(readMount);

/** Puts the world where the storage setting says, if that is not where the file keeps it. */
function editStorage(state: BuilderState, doc: Document, services: YAMLMap, service: YAMLMap, file: ReturnType<typeof openCompose>) {
  const { carried, server } = state;
  if (!worldMoves(state)) return;
  const source = server.storage === "volume" ? VOLUME : FOLDER;
  const mounts = asList(file.service.volumes).map(readMount);
  const seq = own(doc, service, "volumes", "seq") as YAMLSeq;
  const index = mounts.findIndex((m) => m.target === "/data");
  if (index === -1) seq.add(quoted(`${source}:/data`));
  else put(seq, index, `${source}:/data`);
  // The backups must follow, or they keep saving the world that was left behind.
  for (const name of followers(state, file)) {
    const theirs = own(doc, services.get(name, true) as unknown as YAMLMap, "volumes", "seq") as YAMLSeq;
    for (const [i, m] of mountsOf(file.services[name]).entries())
      if (sameSource(m.source, carried!.data)) put(theirs, i, [source, m.target, ...(m.options.length ? [m.options.join(",")] : [])].join(":"));
  }
  if (server.storage === "volume" && !doc.hasIn(["volumes", VOLUME])) {
    const empty = new YAMLMap();
    empty.flow = true;
    if (isMap(doc.get("volumes", true))) doc.setIn(["volumes", VOLUME], empty);
    else {
      const volumes = new YAMLMap();
      volumes.set(VOLUME, empty);
      doc.set("volumes", volumes);
    }
  }
}

/** Backup services that save the world this setup moves. */
const followers = (state: BuilderState, file: ReturnType<typeof openCompose>) =>
  worldMoves(state) ? file.backups.filter((name) => mountsOf(file.services[name]).some((m) => sameSource(m.source, state.carried!.data))) : [];

/** Backup services of this server; with other servers in the file, a service is theirs unless it names this one. */
const backupsOf = (file: ReturnType<typeof openCompose>) =>
  file.backups.filter((name) => name === file.backupName || !file.otherServers.length || readEnv(file.services[name].environment).RCON_HOST === file.serviceName);

function editBackups(state: BuilderState, doc: Document, services: YAMLMap, file: ReturnType<typeof openCompose>, main: YAMLMap, env: Variables) {
  const s = state.server;
  const base = state.carried!.server;
  if (s.backups && file.backupName !== null) {
    const port = env.now.SERVER_PORT !== readEnv(file.service.environment).SERVER_PORT;
    if (s.backupInterval === base.backupInterval && s.backupKeepDays === base.backupKeepDays && !port) return;
    const backup = variables(doc, services.get(file.backupName, true) as unknown as YAMLMap, file.backup!);
    if (s.backupInterval !== base.backupInterval) backup.set("BACKUP_INTERVAL", s.backupInterval);
    if (s.backupKeepDays !== base.backupKeepDays) backup.set("PRUNE_BACKUPS_DAYS", s.backupKeepDays);
    // It asks the server there whether anybody is playing.
    if (port) backup.set("SERVER_PORT", s.port);
    return;
  }
  if (!s.backups) {
    const gone = backupsOf(file);
    if (!gone.length) return;
    for (const name of gone) services.delete(name);
    // Compose rejects a file that waits for a service it does not have.
    for (const pair of services.items) {
      if (!isMap(pair.value)) continue;
      const waits = pair.value.get("depends_on", true) as unknown;
      if (isMap(waits)) for (const name of gone) waits.delete(name);
      else if (isSeq(waits)) waits.items = waits.items.filter((i) => !(isScalar(i) && gone.includes(String(i.value))));
      if ((isMap(waits) || isSeq(waits)) && !waits.items.length) pair.value.delete("depends_on");
    }
    return;
  }

  // The console password can be a ${VARIABLE} or in a file, which wins; the backup then uses the same one.
  const secret = env.now.RCON_PASSWORD_FILE;
  const secretAt = secret && (fill(secret) ?? secret);
  const holds = (at: string | undefined) => !!secretAt && !!at && (secretAt === at || secretAt.endsWith(`/${at}`));
  const grants = (x: unknown) => asList(x).filter((g) => holds(typeof g === "object" ? ((g as { target?: string }).target ?? (g as { source?: string }).source) : String(g)));
  const secrets = grants(file.service.secrets);
  const configs = grants(file.service.configs);
  if (!secret && !env.now.RCON_PASSWORD) env.set("RCON_PASSWORD", state.rconPassword);
  if (/^(false|no|0|off)$/i.test(env.now.ENABLE_RCON ?? "")) env.set("ENABLE_RCON", true);
  // On a network of its own the backup would not find the server, so it shares the server's.
  const mode = file.service.network_mode;
  const network = mode && /^(host$|service:|container:)/.test(mode) ? mode : mode || file.service.networks ? `service:${file.serviceName}` : null;
  const unchecked = /disable/.test(JSON.stringify(file.service.healthcheck ?? "")) || "DISABLE_HEALTHCHECK" in env.now;
  const content = { ...file.service, volumes: contentOf(doc, main.get("volumes", true)) ?? file.service.volumes };
  // Everything under /data belongs to the world, also what is mounted there from another disk.
  const mounts = asList(content.volumes)
    .filter((m) => {
      const { source, target } = readMount(m);
      return source && (/^\/data(\/|$)/.test(target) || secretAt === target || !!secretAt?.startsWith(`${target}/`));
    })
    .map((m) => {
      if (typeof m === "object") return { ...m, read_only: "true" };
      const [, path, options] = String(m).match(/^(.*:\/[^:]*)(?::([\w,]+))?$/)!;
      return `${path}:${["ro", ...(options ?? "").split(",").filter((o) => o && o !== "rw" && o !== "ro")].join(",")}`;
    });
  let name = "backups";
  for (let i = 2; services.has(name); i++) name = `backups-${i}`;
  services.set(name, create(doc, {
    image: BACKUP_IMAGE,
    restart: "unless-stopped",
    ...(network ? { network_mode: network } : {}),
    depends_on: { [file.serviceName]: { condition: unchecked ? "service_started" : "service_healthy" } },
    environment: {
      RCON_HOST: network ? "localhost" : file.serviceName,
      ...(env.now.RCON_PORT ? { RCON_PORT: env.now.RCON_PORT } : {}),
      ...(secret ? { RCON_PASSWORD_FILE: secret } : { RCON_PASSWORD: env.now.RCON_PASSWORD ?? "" }),
      // It asks the server there whether anybody is playing.
      ...(env.now.SERVER_PORT ? { SERVER_PORT: env.now.SERVER_PORT } : {}),
      BACKUP_INTERVAL: s.backupInterval,
      PRUNE_BACKUPS_DAYS: String(s.backupKeepDays),
      PAUSE_IF_NO_PLAYERS: "true",
      ...(env.now.TZ ? { TZ: env.now.TZ } : {}),
    },
    ...(secrets.length ? { secrets } : {}),
    ...(configs.length ? { configs } : {}),
    volumes: [...mounts, "./backups:/backups"],
  }));
}

export interface EditedCompose {
  text: string;
  /** Variables of the Minecraft service, as written. */
  env: Env;
  /** Backup services that keep saving another place than the one the world moves to. */
  strayBackups: string[];
  /** What the Minecraft service publishes. */
  ports: ReturnType<typeof readPort>[];
}

const cache = new WeakMap<BuilderState, EditedCompose>();

/** Applies the setup to the file it was imported from. Settings nobody touched, comments and other services stay as they are. */
export function editCompose(state: BuilderState): EditedCompose {
  const hit = cache.get(state);
  if (hit) return hit;
  const carried = state.carried!;
  const file = openCompose(carried.source);
  const { service: content, serviceName } = file;
  const edited = new Set([serviceName, ...(file.backupName === null ? [] : [file.backupName]), ...followers(state, file)]);
  // Other parts of the file can use a block of these services; then every shared block is written out first.
  let shares = false;
  for (const name of edited) visit(file.doc.getIn(["services", name], true) as never, { Node: (_, n) => void (shares ||= "anchor" in n && !!n.anchor) });
  const doc: Document = file.doc;
  if (shares) unshare(doc);
  const services = doc.get("services", true) as unknown as YAMLMap;
  // A service that is only a reference to a shared block gets its own copy.
  for (const name of edited) if (!isMap(services.get(name, true))) services.set(name, copyOf(lookUp(doc, services, name)!));
  const main = services.get(serviceName, true) as unknown as YAMLMap;
  const env = variables(doc, main, content);

  if (state.serverName !== carried.serverName) doc.set("name", toProjectName(state.serverName) || "minecraft");
  const { image } = imageFor(state, String(content.image));
  if (image !== content.image) main.set("image", image);

  // Only the user can accept the EULA; without it the image refuses to start, which is correct.
  if (/^true$/i.test(env.now.EULA ?? "") !== state.eulaAccepted) env.set("EULA", state.eulaAccepted ? "TRUE" : "FALSE");
  if ((fill(env.now.TYPE ?? "") ?? "").toUpperCase() !== "FABRIC") env.set("TYPE", "FABRIC");
  // The mods are fixed for this version, so nothing outside the file may pick another one.
  if (state.mcVersion && env.now.VERSION !== state.mcVersion) env.write("VERSION", state.mcVersion);
  if (state.loaderVersion) env.set("FABRIC_LOADER_VERSION", state.loaderVersion);
  env.remove("VERSION_FROM_MODRINTH_PROJECTS");

  const inFile = new Set(readProjects(readEnv(content.environment).MODRINTH_PROJECTS ?? "").mods.map((m) => m.ref));
  editSettings(state, carried.server, env);
  editMods(state, env);
  editPorts(state, doc, main, content, env, inFile);
  editStorage(state, doc, services, main, file);
  editBackups(state, doc, services, file, main, env);

  const result: EditedCompose = {
    text: doc.toString(YAML_STYLE),
    env: env.now,
    strayBackups: worldMoves(state) && state.server.backups
      ? backupsOf(file).filter((name) => mountsOf(file.services[name]).some((m) => m.source && m.target === "/data" && !sameSource(m.source, carried.data)))
      : [],
    ports: asList(contentOf(doc, main.get("ports", true)) ?? content.ports).map(readPort),
  };
  cache.set(state, result);
  return result;
}

/** Where the new file keeps the world: where it was, for as long as the kind of storage stays the same. */
export function keptSource(state: BuilderState): string | null {
  const c = state.carried;
  return c && c.data !== null && isHostPath(c.data) === (state.server.storage === "folder") ? c.data : null;
}
