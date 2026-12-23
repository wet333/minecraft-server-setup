import { strToU8, zipSync, type Zippable } from "fflate";
import { APP_NAME, APP_URL } from "./brand";
import { backupsPlace, buildCompose, dataSource, extraPorts, hostPort, playerMods, portOr, serviceName, type PinnedProject } from "./compose";
import { replacesServer, stepsToUpdate } from "./existing";
import {
  EVERYDAY_COMMANDS, EVERYDAY_WHERE, FRIEND_PATHS, FRIEND_STEPS, PLATFORMS, PRIVATE_NETWORK, TROUBLESHOOTING, forService, friendSteps, joinSteps, startSteps,
  type GuideStep, type JoinContext,
} from "./guide";
import { downloadVersionFiles, fetchVersionFiles, type DownloadProgress } from "./modrinth";
import { type BuilderState, toProjectName } from "./state";
import { listNames, plural } from "./text";

export const FABRIC_INSTALLER_URL = "https://fabricmc.net/use/installer/";

export function kitNames(state: BuilderState) {
  const project = toProjectName(state.serverName) || "minecraft";
  return {
    project,
    folder: project,
    // "my-server" already says it.
    zip: /(^|[-_])server$/.test(project) ? `${project}.zip` : `${project}-server.zip`,
    /** Folder inside the kit, and the standalone zip, with the jars players copy into Minecraft. */
    playersFolder: "players",
    playersZip: `${project}-player-mods.zip`,
    instructions: "HOW-TO-INSTALL.txt",
    compose: "docker-compose.yml",
  };
}

const displayName = (state: BuilderState) => state.serverName.trim() || "Minecraft server";

/** What goes in the players' folder: the mods they must have, and the ones they can join without. */
export function friendMods(state: BuilderState) {
  const all = playerMods(state, true);
  const must = new Set(playerMods(state).map((p) => p.projectId));
  const [needed, extra] = [all.filter((p) => must.has(p.projectId)), all.filter((p) => !must.has(p.projectId))];
  const picked = new Set(state.mods.map((m) => m.projectId));
  /** The extra ones by name, without the libraries they bring. */
  return { all, needed, extra, extraNames: extra.filter((p) => picked.has(p.projectId)).map((p) => p.title) };
}

export function joinContext(state: BuilderState): JoinContext {
  const { needed, extraNames } = friendMods(state);
  const { playersFolder, instructions } = kitNames(state);
  return {
    mcVersion: state.mcVersion, host: state.host, port: portOr(state.server.port),
    extraPorts: extraPorts(state).map((p) => ({ port: hostPort(p.port), label: p.label })),
    needed: needed.length, recommended: extraNames, listed: state.server.whitelistEnabled, hasAdmin: !!state.server.ops.trim(),
    playersFolder, instructions,
  };
}

/** Plain-text steps that travel with the mods folder, for players who never see this site. */
export function buildPlayerInstructions(state: BuilderState): string {
  const { needed, extra, extraNames } = friendMods(state);
  const line = (m: PinnedProject) => `- ${m.title} ${m.versionNumber}  (https://modrinth.com/mod/${m.slug})`;
  const loader = state.loaderVersion ? ` and loader ${state.loaderVersion}` : "";
  const { port } = state.server;
  return [
    `How to join ${displayName(state)}`,
    "=".repeat(`How to join ${displayName(state)}`.length),
    "",
    ...(needed.length
      ? [`You need Minecraft Java Edition ${state.mcVersion} with the Fabric loader, plus the mods in the "mods" folder.`]
      : [
          `You can join with plain Minecraft Java Edition ${state.mcVersion}: skip to step 4.`,
          `To use ${listNames(extraNames)} too, install the Fabric loader and the mods in the "mods" folder.`,
        ]),
    "",
    "1. Install Fabric",
    `   Download the installer from ${FABRIC_INSTALLER_URL}, run it, choose Minecraft ${state.mcVersion}${loader},`,
    "   and click Install.",
    "",
    "2. Open your Minecraft folder",
    "   Windows: press Win+R, type %appdata%\\.minecraft and press Enter",
    "   macOS:   in Finder, Go > Go to Folder..., then ~/Library/Application Support/minecraft",
    "   Linux:   ~/.minecraft",
    "",
    "3. Copy the mods",
    `   Copy every .jar file from this "mods" folder into the "mods" folder there (create it if it`,
    "   does not exist). Move any mods you already had somewhere else first, so versions do not clash.",
    "",
    "4. Play",
    `   In the Minecraft Launcher pick the Fabric profile for ${state.mcVersion}${needed.length ? "" : " (or the plain one)"}, start the game,`,
    "   then go to Multiplayer > Add Server and enter the address the host gave you.",
    ...(port === 25565 ? [] : [`   If it is only numbers, like 192.168.1.20, add :${port} after it.`]),
    "",
    `Using Prism Launcher, the Modrinth App or CurseForge? Create a Fabric ${state.mcVersion} instance and`,
    "copy the jars into that instance's mods folder instead.",
    "",
    ...(needed.length ? ["Mods you need to join:", ...needed.map(line), ""] : []),
    ...(extra.length ? [needed.length ? "Recommended (you can join without them):" : "Mods included:", ...extra.map(line), ""] : []),
    `Made with ${APP_NAME}. Mods are downloaded from Modrinth.`,
    "",
  ].join("\n");
}

/**
 * The jars for the players, downloaded from Modrinth and checksum-verified.
 * Returns file name → contents, or null when there are none.
 */
export async function fetchPlayerMods(
  state: BuilderState,
  onProgress?: (p: DownloadProgress) => void,
): Promise<Map<string, Uint8Array> | null> {
  const mods = playerMods(state, true);
  if (mods.length === 0) return null;
  const files = await fetchVersionFiles(mods.map((m) => m.versionId));
  return downloadVersionFiles(files, onProgress);
}

/** Zip entries for the players' folder: mods/*.jar plus the install steps. Jars are already compressed. */
function playerEntries(state: BuilderState, jars: Map<string, Uint8Array>, prefix = ""): Zippable {
  const entries: Zippable = { [`${prefix}${kitNames(state).instructions}`]: strToU8(buildPlayerInstructions(state)) };
  for (const [name, data] of jars) entries[`${prefix}mods/${name}`] = [data, { level: 0 }];
  return entries;
}

const toBlob = (zipped: Uint8Array) => new Blob([zipped.slice().buffer as ArrayBuffer], { type: "application/zip" });

/** Standalone zip to send to friends: a mods folder and the install steps. */
export async function buildPlayerModsZip(state: BuilderState, onProgress?: (p: DownloadProgress) => void): Promise<Blob | null> {
  const jars = await fetchPlayerMods(state, onProgress);
  return jars ? toBlob(zipSync(playerEntries(state, jars))) : null;
}

const fence = (code: string) => ["```", code, "```"];

export function buildReadme(state: BuilderState): string {
  const names = kitNames(state);
  const port = state.server.port;
  const { all, needed, extra, extraNames } = friendMods(state);
  const join = joinContext(state);
  const ctx = { zip: names.zip, folder: names.folder, port, storage: state.server.storage, memory: state.server.memory };
  const lines = [
    `# ${displayName(state)}`,
    "",
    `Fabric server for Minecraft ${state.mcVersion}, generated by ${APP_NAME} (${APP_URL}).`,
    "",
  ];
  const steps = (list: GuideStep[]) => {
    list.forEach((step, i) => {
      lines.push(`${i + 1}. **${step.title}.** ${step.body}`);
      if (step.caution) lines.push(`   > ${step.caution}`);
      if (step.code) lines.push("", ...fence(step.code).flatMap((l) => l.split("\n")).map((l) => `   ${l}`), "");
    });
    lines.push("");
  };
  const data = dataSource(state);

  if (state.deployed && replacesServer(state)) {
    lines.push("## Update the server you already have", "");
    steps(stepsToUpdate(state.deployed, state));
    lines.push("## Start it on another computer", "");
  } else lines.push("## Start the server", "");

  // Where the update steps are not needed, friends who already play still have to hear about this.
  const news = state.deployed && !replacesServer(state) && stepsToUpdate(state.deployed, state).find((step) => Object.values(FRIEND_STEPS).includes(step.title));

  // The reader's own system first.
  for (const { id, label } of [...PLATFORMS].sort((a, b) => Number(b.id === state.host) - Number(a.id === state.host))) {
    lines.push(`### ${label}`, "");
    steps(startSteps(id, ctx));
  }

  lines.push(
    state.server.storage === "volume"
      ? `The world lives in the Docker volume \`${data}\`. Back it up before big changes.`
      : `The world and all server files live in ${data === "./data" ? "the `data/` folder next to this file" : `\`${data}\``}. Back it up before big changes.`,
    "",
  );
  if (state.server.backups) {
    lines.push(
      state.carried?.server.backups
        ? `Automatic backups run every ${state.server.backupInterval}, to the place your own file sets.`
        : `Automatic backups run every ${state.server.backupInterval} into ${backupsPlace(state) === "./backups" ? "`backups/`" : `the Docker volume \`${backupsPlace(state)}\``} and are kept for ${state.server.backupKeepDays} days.`,
      "",
    );
  }

  lines.push("## Join it yourself", "");
  steps(joinSteps(join));
  if (news) lines.push("## If your friends already play here", "", `**${news.title}.** ${news.body}`, "");
  lines.push("## Let friends in", "", "Choose one way:", "");
  for (const { id, label, when } of FRIEND_PATHS) {
    lines.push(`### ${label}`, "", when, "");
    steps(friendSteps(id, join));
  }
  lines.push(PRIVATE_NETWORK, "");

  const listed = (mods: PinnedProject[]) => mods.map((m) => `- [${m.title}](https://modrinth.com/mod/${m.slug}) ${m.versionNumber}`);
  if (needed.length > 0) {
    lines.push(
      "## What players need",
      "",
      `Players need Fabric for Minecraft ${state.mcVersion} and these mods. Send them the \`${names.playersFolder}/\` folder`,
      `from this kit: its \`mods/\` folder goes into their Minecraft \`mods\` folder, and \`${names.instructions}\``,
      "walks them through installing Fabric and copying the files.",
      "",
      ...listed(needed),
      "",
      ...(extra.length ? [`The folder also has ${plural(extra.length, "mod")} they can join without, but need to use ${listNames(extraNames)}:`, "", ...listed(extra), ""] : []),
    );
  } else if (all.length > 0) {
    lines.push(
      "## What players need", "",
      `Nothing to join: plain Minecraft ${state.mcVersion} works. To use ${listNames(extraNames)}, they install Fabric and the mods in the`,
      `\`${names.playersFolder}/\` folder; \`${names.instructions}\` walks them through it.`, "", ...listed(extra), "",
    );
  } else {
    lines.push("## What players need", "", `Nothing extra: players can join with plain Minecraft ${state.mcVersion}.`, "");
  }

  lines.push("## Everyday commands", "", EVERYDAY_WHERE, "", "| Command | What it does |", "| --- | --- |");
  for (const c of EVERYDAY_COMMANDS) lines.push(`| \`${c.command}\` | ${c.what} |`);
  lines.push(
    "",
    "## Changing mods or settings",
    "",
    "Generate a new compose file, replace `docker-compose.yml`, and run `docker compose up -d`.",
    "Mods removed from the list are deleted from the server automatically. World generation mods",
    "only change terrain that has not been generated yet.",
    "",
    "## Troubleshooting",
    "",
  );
  for (const t of TROUBLESHOOTING) lines.push(`- **${t.symptom}.** ${t.fix}`);
  lines.push(
    "",
    "---",
    "Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft.",
    "",
  );
  return forService(lines.join("\n"), serviceName(state));
}

/** Zip with a ready-to-run server folder: compose file, README and the players' mods folder. */
export async function buildServerKit(state: BuilderState, onProgress?: (p: DownloadProgress) => void): Promise<Blob> {
  const { folder, playersFolder, compose } = kitNames(state);
  const jars = await fetchPlayerMods(state, onProgress);
  const files: Zippable = {
    [`${folder}/${compose}`]: strToU8(buildCompose(state)),
    [`${folder}/README.md`]: strToU8(buildReadme(state)),
    ...(jars ? playerEntries(state, jars, `${folder}/${playersFolder}/`) : {}),
  };
  return toBlob(zipSync(files, { level: 6 }));
}
