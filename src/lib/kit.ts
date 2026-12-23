import { strToU8, zipSync, type Zippable } from "fflate";
import { APP_NAME, APP_URL } from "./brand";
import { backupsPlace, buildCompose, dataSource, extraPorts, hostPort, neededToJoin, playerMods, portOr, serviceName, type PinnedProject } from "./compose";
import { BACKUP_INTERVALS } from "./content";
import { describeServer, needsUpdate, onlyPlayersChanged, replacesServer, serverStaysText, stepsToUpdate } from "./existing";
import {
  AFTER_RESTART, EVERYDAY_COMMANDS, EVERYDAY_WHERE, FABRIC_INSTALLER_URL, FRIEND_PATHS, FRIEND_STEPS, PLATFORMS, PRIVATE_NETWORK, TROUBLESHOOTING, forService,
  friendSteps, joinSteps, startSteps,
  type GuideStep, type JoinContext,
} from "./guide";
import { otherModSources } from "./importCompose";
import { gamePort, isHostPath, openCompose } from "./composeFile";
import { downloadVersionFiles, fetchVersionFiles, type DownloadProgress } from "./modrinth";
import { type BuilderState, toProjectName } from "./state";
import { listNames, plural } from "./text";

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

/** "daily", "every 6 hours" */
export const backupsEvery = (interval: string) => BACKUP_INTERVALS.find((b) => b.value === interval)?.label.toLowerCase() ?? `every ${interval}`;

const displayName = (state: BuilderState) => state.serverName.trim() || "Minecraft server";

/** What goes in the players' folder: the mods they must have, and the ones they can join without. */
export function friendMods(state: BuilderState) {
  const all = playerMods(state, true);
  const must = new Set(neededToJoin(state).map((p) => p.projectId));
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
    through: !!state.carried && ["none", "elsewhere"].includes(gamePort(openCompose(buildCompose(state)).service).how),
    extraPorts: extraPorts(state).map((p) => ({ port: hostPort(p.port), label: p.label })),
    needed: needed.length, recommended: extraNames, others: otherModSources(state.carried?.source), listed: state.server.whitelistEnabled, hasAdmin: !!state.server.ops.trim(),
    playersFolder, instructions,
  };
}

/** Plain-text steps that travel with the mods folder, for players who never see this site. */
export function buildPlayerInstructions(state: BuilderState): string {
  const { needed, extra, extraNames } = friendMods(state);
  const line = (m: PinnedProject) => `- ${m.title} ${m.versionNumber}  (https://modrinth.com/mod/${m.slug})`;
  const loader = state.loaderVersion ? ` and loader ${state.loaderVersion}` : "";
  const { others, through } = joinContext(state);
  const { port } = state.server;
  return [
    `How to join ${displayName(state)}`,
    "=".repeat(`How to join ${displayName(state)}`.length),
    "",
    ...(needed.length
      ? [`You need Minecraft Java Edition ${state.mcVersion} with the Fabric loader, plus the mods in the "mods" folder.${others.length ? " The server may need others too: ask whoever runs it." : ""}`]
      : others.length
        ? [`You need Minecraft Java Edition ${state.mcVersion}. The mods in the "mods" folder are optional, but the server may need others: ask whoever runs it.`]
        : [
            `You can join with plain Minecraft Java Edition ${state.mcVersion}: skip to step 4.`,
            `To use ${listNames(extraNames)} too, install the Fabric loader and copy the mods in the "mods" folder into Minecraft.`,
          ]),
    "",
    "1. Install Fabric",
    "   Close Minecraft and the Minecraft Launcher. Download the installer and run it:",
    `   ${FABRIC_INSTALLER_URL}`,
    `   Choose Minecraft ${state.mcVersion}${loader}, leave "Create profile" ticked and click Install.`,
    "   macOS and Linux: take the Universal/.JAR download. It needs Java:",
    "   https://docs.fabricmc.net/players/installing-java/macos (or /linux)",
    "   If macOS blocks it: System Settings > Privacy & Security > Open Anyway.",
    "",
    "2. Open your Minecraft folder",
    "   Windows: press Win+R, type %appdata%\\.minecraft and press Enter",
    "   macOS:   in Finder, Go > Go to Folder..., then ~/Library/Application Support/minecraft",
    "   Linux:   ~/.minecraft",
    "",
    "3. Copy the mods",
    `   Copy every .jar file from this "mods" folder into the "mods" folder there (create it if it`,
    "   does not exist). Move the mods you already had to another folder first, so versions do not clash.",
    "",
    "4. Play",
    `   In the Minecraft Launcher, choose the Fabric profile for ${state.mcVersion} and start the game.`,
    ...(needed.length || others.length ? [] : [`   Without mods: Installations > New installation, version ${state.mcVersion}.`]),
    "   Then go to Multiplayer > Add Server and enter the address that the host gave you.",
    ...(port === 25565 || through ? [] : [`   If it is only numbers, like 192.168.1.20, add :${port} after it.`]),
    "",
    `Do you use Prism Launcher, the Modrinth App or CurseForge? Create a Fabric ${state.mcVersion} instance`,
    "there, and copy the .jar files into the mods folder of that instance.",
    "",
    ...(needed.length ? ["Mods you need to join:", ...needed.map(line), ""] : []),
    ...(extra.length ? [needed.length ? "Recommended (you can join without them):" : "Mods included:", ...extra.map(line), ""] : []),
    `Made with ${APP_NAME}. Mods are downloaded from Modrinth.`,
    "",
  ].join("\n");
}

/**
 * The jars for the players, downloaded from Modrinth and checked against its checksums.
 * Returns file name → contents, or null when there are none.
 */
export async function fetchPlayerMods(
  state: BuilderState,
  onProgress?: (p: DownloadProgress) => void,
): Promise<Map<string, Uint8Array> | null> {
  const mods = playerMods(state, true);
  if (mods.length === 0) return null;
  const files = await fetchVersionFiles(mods.map((m) => m.versionId));
  // An error has to name the mod, not a file nobody has heard of.
  const titles = new Map(mods.map((m) => [m.versionId, m.title]));
  return downloadVersionFiles(files.map((f) => ({ ...f, title: titles.get(f.versionId) })), onProgress);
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
  const ctx = { zip: names.zip, folder: names.folder, port, storage: state.server.storage, data: dataSource(state), memory: state.server.memory };
  const lines = [
    `# ${displayName(state)}`,
    "",
    `Fabric server for Minecraft ${state.mcVersion}, made with ${APP_NAME} (${APP_URL}).`,
    "",
    `“Server step”, “Mods step” and “Export step” in this file are pages of ${APP_NAME}, the website that made this kit. Your setup is saved in the browser you used.`,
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
  /** More folders with part of the world, e.g. a disk of its own. */
  const alsoAt = (state.carried?.alsoAt ?? []).map((place) => `\`${place}\``);
  // The same rule as the guide on the page.
  const updating = !!state.deployed && (replacesServer(state) || needsUpdate(state));

  if (state.deployed && updating) {
    lines.push(...(onlyPlayersChanged(state) ? ["## What changes for your friends", "", serverStaysText(state), ""] : ["## Update the server you already have", ""]));
    steps(stepsToUpdate(state.deployed, state));
    lines.push(
      "## Start it on another computer", "",
      `The kit does not contain your world, so these steps start with an empty one.${
        data === "./data" ? " To bring yours, stop the old server and copy its `data` folder into the new server's folder, next to docker-compose.yml, before you start it." : ""
      }${data === "./data" && alsoAt.length ? ` Its files in ${listNames(alsoAt)} have to go to the same place there.` : ""}`,
      "",
    );
  } else lines.push("## Start the server", "");

  // Where the update steps are not needed, friends who already play still have to hear about this.
  const news = state.deployed && !updating && stepsToUpdate(state.deployed, state).find((step) => Object.values(FRIEND_STEPS).includes(step.title));

  // The reader's own system first.
  for (const { id, label } of [...PLATFORMS].sort((a, b) => Number(b.id === state.host) - Number(a.id === state.host))) {
    lines.push(`### ${label}`, "");
    steps(startSteps(id, ctx));
  }

  const { project, volumeByProject } = describeServer(state);
  /** What Docker Desktop shows. Without a name in the file, or with a variable in it, only Docker knows. */
  const volume = volumeByProject && project && !project.includes("$") ? `${project}_${data}` : null;
  lines.push(
    "## Where the world is", "",
    isHostPath(data)
      ? alsoAt.length
        ? `The world and all server files are in ${listNames([data === "./data" ? "the `data` folder next to docker-compose.yml" : `\`${data}\``, ...alsoAt])}. To back them up, stop the server with \`docker compose stop\`, copy all of them and start the server again.`
        : `The world and all server files are in ${data === "./data" ? "the `data` folder next to docker-compose.yml, which the first start creates" : `\`${data}\``}. To back it up, stop the server with \`docker compose stop\`, copy that folder and start the server again.`
      : `Docker keeps the world and all server files in ${volume ? `a volume, not in this folder. In Docker Desktop it is called \`${volume}\`` : `the volume that docker-compose.yml calls \`${data}\`, not in this folder`}. To copy it here, use the backup command under “Everyday commands”.`,
    "",
  );
  if (state.server.backups) {
    const every = backupsEvery(state.server.backupInterval);
    lines.push(
      state.carried?.server.backups
        ? `Automatic backups run ${every}, to the place that your own file sets.`
        : `Automatic backups run ${every} while people play. They go to ${backupsPlace(state) === "./backups" ? "the `backups` folder" : `the Docker volume \`${backupsPlace(state)}\``} and are kept for ${plural(state.server.backupKeepDays, "day")}.`,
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

  const others = joinContext(state).others;
  const listed = (mods: PinnedProject[]) => mods.map((m) => `- [${m.title}](https://modrinth.com/mod/${m.slug}) ${m.versionNumber}`);
  if (needed.length > 0) {
    lines.push(
      "## What players need",
      "",
      `Players need Fabric for Minecraft ${state.mcVersion} and these mods. Send them the \`${names.playersFolder}/\` folder from this kit. \`${names.instructions}\` in it shows`,
      "how to install Fabric and copy the .jar files from its `mods/` folder into their own Minecraft `mods` folder. To send it in a chat, zip that folder first.",
      "",
      ...listed(needed),
      "",
      ...(extra.length
        ? [`The folder also has ${extra.length === 1 ? "a mod that is" : `${extra.length} mods that are`} not needed to join. Players need ${extra.length === 1 ? "it" : "them"} only to use ${listNames(extraNames)}:`, "", ...listed(extra), ""]
        : []),
    );
  } else if (all.length > 0) {
    lines.push(
      "## What players need", "",
      `${others.length ? "Nothing from this kit is needed to join." : `Nothing to join: plain Minecraft ${state.mcVersion} works.`} To use ${listNames(extraNames)}, they need Fabric and the mods in the`,
      `\`${names.playersFolder}/\` folder. \`${names.instructions}\` in it shows how to install Fabric and copy the mods into Minecraft.`, "", ...listed(extra), "",
    );
  } else {
    lines.push("## What players need", "", others.length ? "Nothing from this kit." : `Nothing extra: players can join with plain Minecraft ${state.mcVersion}.`, "");
  }
  if (others.length)
    lines.push(`Your file also installs mods from ${listNames(others.map((name) => `\`${name}\``))}. They are not in these lists or in the \`${names.playersFolder}/\` folder, so check yourself whether players need them too.`, "");

  lines.push("## Everyday commands", "", EVERYDAY_WHERE, "", "| Command | What it does |", "| --- | --- |");
  for (const c of EVERYDAY_COMMANDS) lines.push(`| \`${c.command}\` | ${c.what} |`);
  lines.push(
    "",
    AFTER_RESTART,
    "",
    "## Changing mods or settings",
    "",
    `Open ${APP_NAME} in the browser where you made this kit: your setup is saved there. In another browser, choose “Import its docker-compose.yml” in the Version step and give it the file in this folder.`,
    "Make your changes, download the kit and follow “Update the server” in its guide. It starts with a backup of the world.",
    "",
    "If you remove a mod that adds blocks or items, those disappear from the world. World generation mods only change terrain that has not been generated yet.",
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

/** Zip with a ready-to-run server folder: docker-compose.yml, README and the players' mods folder. */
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
