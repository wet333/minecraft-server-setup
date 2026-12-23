// How to run the exported kit. Shared by the in-app guide and the README inside the zip.

import type { Host } from "./state";
import { listNames, plural } from "./text";

export type Platform = Host;

export const PLATFORMS: { id: Platform; label: string }[] = [
  { id: "windows", label: "Windows" },
  { id: "mac", label: "macOS" },
  { id: "linux", label: "Linux" },
  { id: "nas", label: "NAS / Portainer" },
];

export interface GuideStep {
  title: string;
  body: string;
  code?: string;
  /** Shown as a caution when the chosen settings are risky on this platform, or for a common trap. */
  caution?: string;
}

export interface GuideContext {
  zip: string;
  folder: string;
  port: number;
  storage: "folder" | "volume";
  /** Where the file keeps the world, if that is not ./data. */
  data?: string;
  /** Java heap in GB (the MEMORY setting). */
  memory: number;
}

const DOCKER_WINDOWS = "https://docs.docker.com/desktop/setup/install/windows-install/";
const DOCKER_MAC = "https://docs.docker.com/desktop/setup/install/mac-install/";
const DOCKER_ENGINE = "https://docs.docker.com/engine/install/";

/** Where the setting is, for steps that are read away from the page that has it. */
const USE_VOLUME = "In the Server step open Advanced, choose “Docker volume”, then download the kit again.";

/** For a file that was saved under a name with spaces. */
const quoted = (name: string) => (/^[\w.-]+$/.test(name) ? name : `'${name.replaceAll("'", "'\\''")}'`);

/** The heap plus room for Java itself, mods' native memory and the image's tools. */
export function neededMemory(memory: number) {
  return memory + 2;
}

export function startSteps(platform: Platform, c: GuideContext): GuideStep[] {
  const need = neededMemory(c.memory);
  const data = c.data ?? "./data";
  const run: GuideStep = {
    title: "Start the server",
    body: "The first start takes a few minutes while Minecraft, Fabric and the mods download.",
    code: "docker compose up -d",
  };
  const logs: GuideStep = {
    title: "Wait until it is ready",
    body: "Watch the log until a line says “Done” with a time, like “Done (25.3s)!”. Then press Ctrl+C to stop watching; the server keeps running.",
    code: "docker compose logs -f mc",
  };

  switch (platform) {
    case "windows":
      return [
        {
          title: "Install Docker Desktop",
          body: `Docker is the free program that runs your server. Install it with the options it suggests, and restart the PC if it asks. Then open Docker Desktop from the Start menu, accept its terms and leave it open: the commands below only work while it runs. ${DOCKER_WINDOWS}`,
          caution: `Docker gets half of the PC's memory (RAM), so this server needs a PC with at least ${2 * need} GB. With less, lower the memory in the Server step, or give Docker more in the app “WSL Settings” (in the Start menu). Without enough memory the server stops while it starts.`,
        },
        {
          title: "Unzip the kit",
          body: `Right-click ${c.zip}, choose Extract All, write C:\\Minecraft as the folder and click Extract. Then press the Windows key, type PowerShell and press Enter. Paste this line in the window that opens and press Enter. Use the same window for the next steps.`,
          code: `cd C:\\Minecraft\\${c.folder}`,
          caution:
            c.storage === "folder"
              ? `Worlds kept in a Windows folder run slowly under Docker and can get corrupted. ${USE_VOLUME}`
              : undefined,
        },
        run,
        logs,
      ];
    case "mac":
      return [
        {
          title: "Install Docker Desktop",
          body: `Docker is the free program that runs your server. Install it, open it from Applications, accept its terms and leave it open: the commands below only work while it runs. ${DOCKER_MAC}`,
          caution: `Docker Desktop gives the server a fixed amount of memory. In its Settings → Resources, set Memory to at least ${need} GB. Without enough memory the server stops while it starts.`,
        },
        {
          title: "Unzip the kit",
          body: `Open Terminal (press Command+Space and type Terminal) and run this. If you saved the kit somewhere else, change ~/Downloads. If Safari already unzipped it, run this instead: \`mkdir -p ~/minecraft && mv ~/Downloads/${c.folder} ~/minecraft && cd ~/minecraft/${c.folder}\``,
          code: `mkdir -p ~/minecraft && unzip ~/Downloads/${quoted(c.zip)} -d ~/minecraft\ncd ~/minecraft/${c.folder}`,
        },
        run,
        logs,
      ];
    case "linux":
      return [
        {
          title: "Install Docker Engine",
          body: `Docker is the free program that runs your server. Follow the page for your Linux system at ${DOCKER_ENGINE} (it includes Docker Compose). Then run this, so that you can use Docker without sudo, and log out and in again.`,
          code: "sudo usermod -aG docker $USER",
          caution: `Use Docker Engine, not Docker Desktop: Desktop runs containers in a virtual machine with its own memory limit, often below the ${need} GB this server needs. If both are installed, run \`docker context use default\` first.`,
        },
        {
          title: "Unzip the kit",
          body: `Run this in a terminal on the computer that will run the server. Change ~/Downloads if the kit is somewhere else or if that folder has another name in your language. If unzip is missing on Ubuntu or Debian: \`sudo apt install unzip\`. To copy the kit to a server without a screen: \`scp ${quoted(c.zip)} user@server-address:\``,
          code: `mkdir -p ~/minecraft && unzip ~/Downloads/${quoted(c.zip)} -d ~/minecraft\ncd ~/minecraft/${c.folder}`,
        },
        run,
        logs,
      ];
    case "nas":
      return [
        {
          title: "Create a stack",
          body: "On your own computer, unzip the kit and open docker-compose.yml with a text editor. Then create a project on the NAS and paste the whole text there. Portainer: Stacks → Add stack → Web editor. Synology: Container Manager → Project → Create. TrueNAS: Apps → Discover Apps → ⋮ → Install via YAML. Unraid needs the plugin Compose Manager Plus first.",
          caution:
            c.storage === "folder" && data.startsWith(".")
              ? `On a NAS, projects often cannot find a folder like ${data}. ${USE_VOLUME} Or replace ${data} in the text with a full path, such as /mnt/user/appdata/${c.folder}.`
              : undefined,
        },
        { title: "Deploy it", body: "Start the project (Portainer calls it a stack). The first start takes a few minutes. Open the log of the Minecraft container and wait for a line that says “Done” with a time, like “Done (25.3s)!”." },
      ];
  }
}

/** The commands here use the service name of new files; an imported file can have another one. */
export const forService = (text: string, service: string) =>
  text.replace(/(docker compose (?:exec|cp|logs(?: -f)?|run --rm --entrypoint rm)) mc(?![\w-])/g, `$1 ${service}`);

/** For the name of a folder: the same command a month later must not copy into the old backup. */
function today() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
}

/** The steps that bring friends up to date. Ticking one tells this page that they have the new mods. */
export const FRIEND_STEPS = { mods: "Send your friends the new mods", version: "Tell your friends about the new version" };
/** The key of the tick that ends an update. */
export const UPDATE_STARTED = "update:Start the server";

/** What the button that makes it is called, for texts that send people to it. */
export const FRIENDS_ZIP = "Download the zip for friends";

export const FABRIC_INSTALLER_URL = "https://fabricmc.net/use/installer/";

/** Above the step for friends, when it is the only one. */
export const SERVER_STAYS = "Your server stays as it is: only the mods for players changed.";

/** How to put a new compose file in the place of the one a server already runs. */
export function updateSteps(c: {
  service: string;
  data: string | null;
  alsoAt: string[];
  folder: boolean;
  sameWorld: boolean;
  /** The new file keeps the world in ./data. */
  readsFolder: boolean;
  /** Run once the new server is up. */
  commands: string[];
  /** What changes for the players, if anything: how many of their mods, or just the game version. */
  friends: FriendsChange;
}): GuideStep[] {
  const folders = [c.data === "./data" ? "the data folder" : (c.data ?? ""), ...c.alsoAt];
  const backup: GuideStep =
    c.data === null
      ? {
          title: "Copy the world out of Docker",
          body: `In the folder with your current docker-compose.yml, stop the server and copy its files into a data folder. If there is a data folder already, rename it first. ${c.readsFolder ? "The new file reads the world from there, so do not skip this step." : "The new file uses a Docker volume and does not read that folder. To keep the world, choose “Folder next to the file” in the Server step and download the file again."}`,
          code: `docker compose stop\ndocker compose cp ${c.service}:/data ./data`,
        }
      : c.folder
        ? {
            title: "Back up the world",
            body: `In the folder with your current docker-compose.yml, stop the server. Then make a copy of ${listNames(folders)} in a safe place.`,
            code: "docker compose stop",
          }
        : {
            title: "Back up the world",
            body: "In the folder with your current docker-compose.yml, stop the server and copy its files out of Docker.",
            code: `docker compose stop\ndocker compose cp ${c.service}:/data ./world-backup-${today()}`,
          };
  return [
    backup,
    {
      title: "Take the old container down",
      body: "Do this while the old file is still there. The world is not deleted.",
      code: "docker compose down",
    },
    {
      title: "Replace docker-compose.yml",
      body: "Rename the old docker-compose.yml to docker-compose.old.yml, so that you can go back. Then put the docker-compose.yml of the new kit in its place. It is inside the zip; you can also download it alone in the Export step. In Portainer or on a NAS, keep a copy of the old text and paste the new one into the same project.",
      caution: "Do not run the start command in the folder of the new kit: that can start a server with an empty world.",
    },
    {
      title: "Start the server",
      body: c.sameWorld || (c.data === null && c.readsFolder)
        ? "It downloads what changed and opens the same world."
        : "It downloads what changed. It starts with an empty world, because the new file looks for the world in another place.",
      code: "docker compose up -d",
    },
    ...(c.commands.length
      ? [{
          title: "Take away access",
          body: "The server keeps its own lists of players, and a new file only adds to them. Once it is up, run this to remove those you took off.",
          code: c.commands.join("\n"),
        }]
      : []),
    ...friendNews(c.friends),
  ];
}

/** For friends who joined with plain Minecraft: they have no mods folder to empty. */
const FIRST_MODS = " Those who played without mods until now need Fabric too: they follow HOW-TO-INSTALL.txt in the zip instead.";

function friendNews({ mods, version, needed }: FriendsChange): GuideStep[] {
  const changed = `${plural(mods, "mod")} in their folder ${mods === 1 ? "is" : "are"} new or changed.`;
  const swap = "empty their mods folder and copy in the new files";
  const zip = `the new zip for friends (“${FRIENDS_ZIP}” in the Export step, under “Download separately”)`;
  if (mods && needed) {
    return [{ title: FRIEND_STEPS.mods, body: `${changed} Send them ${zip}: they ${swap}.${version ? ` They also need Fabric for Minecraft ${version}.` : FIRST_MODS}` }];
  }
  if (version) {
    return [{
      title: FRIEND_STEPS.version,
      body: `They now join with Minecraft ${version}.${needed ? " They need Fabric for that version too, but no new mods." : mods ? ` Those who use the recommended mods also need Fabric for that version and ${zip}: they ${swap}.` : ""}`,
    }];
  }
  const it = mods === 1 ? "it" : "them";
  return mods
    ? [{ title: FRIEND_STEPS.mods, body: `${changed} They can still join without ${it}. Those who want ${it} need ${zip}: they ${swap}.${FIRST_MODS}` }]
    : [];
}

/** Whether the step that starts a new server is ticked, on any system. */
export const hasStarted = (done: string[]) =>
  PLATFORMS.some((p) => ["Start the server", "Deploy it"].some((title) => done.includes(`${p.id}:${title}`)));

export interface JoinContext {
  mcVersion: string;
  /** Null when nobody said where the server runs. */
  host: Platform | null;
  port: number;
  /** Players come in through another container of the imported file, such as a proxy, so `port` is not the one they use. */
  through: boolean;
  /** Ports that mods open, as players reach them, e.g. "24454/udp". */
  extraPorts: { port: string; label: string }[];
  /** Mods that players must have, and those they only want. */
  needed: number;
  recommended: string[];
  /** Where the imported file gets mods that are not listed here, so nobody knows whether players need them. */
  others: string[];
  /** Only listed players can join. */
  listed: boolean;
  /** Someone was made admin in the Server step. */
  hasAdmin: boolean;
  playersFolder: string;
  instructions: string;
}

/** The launcher starts the newest release unless told otherwise. */
const pickVersion = (version: string, arrow = "→") => `If your launcher starts another version, go to Installations ${arrow} New installation, choose ${version} and play that one.`;

/** Minecraft fills in its usual port by itself. */
export const withPort = (address: string, port: number) => (port === 25565 ? address : `${address}:${port}`);

/** For players who come in through a proxy: the page does not know which port it opens. */
const PROXY = "your proxy or other container opens for players";
const PROXY_PORTS = "see “ports:” of that service in docker-compose.yml";

/** The person who set the server up goes first: if they get in, the server works. */
export function joinSteps(c: JoinContext): GuideStep[] {
  const files = `the ${c.playersFolder} folder of the kit and follow ${c.instructions}`;
  const first = c.listed ? "Only listed players can join, but admins always can. " : "";
  const admin: GuideStep[] = c.hasAdmin
    ? []
    : [c.host === "nas"
        ? { title: "Make yourself admin", body: `${first}In Portainer or your NAS's app, open the console of the Minecraft container and run this. Replace YourName with your Minecraft username.`, code: "rcon-cli op YourName" }
        : { title: "Make yourself admin", body: `${first}In a terminal in the server's folder, run this. Replace YourName with your Minecraft username.`, code: "docker compose exec mc rcon-cli op YourName" }];
  return [
    {
      title: "Get your own game ready",
      body: c.needed
        ? `You need the same mods as your friends. Open ${files}.${c.others.length ? ` Check too whether you need those from ${listNames(c.others)} in your file.` : ""}`
        : `Start Minecraft Java Edition ${c.mcVersion}. ${c.others.length ? `No mod from this kit is needed to join, but check whether those from ${listNames(c.others)} in your file are.` : "It needs no mods."} ${pickVersion(c.mcVersion)}${c.recommended.length ? ` To use ${listNames(c.recommended)}, open ${files} first.` : ""}`,
    },
    // Whoever is not on the list gets turned away at the next step.
    ...(c.listed ? admin : []),
    c.host === "nas"
      ? { title: "Add the server", body: `In the game, go to Multiplayer → Add Server and enter your NAS's address${c.through ? `, followed by : and the port that ${PROXY} (${PROXY_PORTS})` : c.port === 25565 ? "" : ` followed by :${c.port}`}. The address is the one you open its web page with, such as 192.168.1.20.` }
      : c.through
        ? {
            title: "Add the server",
            body: `In the game, go to Multiplayer → Add Server and enter localhost, followed by : and the port that ${PROXY} (${PROXY_PORTS}). It works on the computer that runs the server; on another one, use the address for the same Wi-Fi below.`,
          }
        : {
            title: "Add the server",
            body: "In the game, go to Multiplayer → Add Server and enter this address. It works on the computer that runs the server; on another one, use the address for the same Wi-Fi below.",
            code: withPort("localhost", c.port),
          },
    ...(c.listed ? [] : admin),
  ];
}

export type FriendPath = "wifi" | "tunnel" | "port";

export const FRIEND_PATHS: { id: FriendPath; label: string; when: string }[] = [
  { id: "wifi", label: "Same Wi-Fi", when: "Everyone plays in the same home or network." },
  { id: "tunnel", label: "Internet, with a tunnel", when: "The easier way over the internet: nothing to change on your router." },
  { id: "port", label: "Internet, opening a port", when: "No extra program, but you need access to your router." },
];

const FIND_ADDRESS: Record<Platform, { body: string; code?: string }> = {
  windows: { body: "On the computer that runs the server, open PowerShell and run this. Under your Wi-Fi or Ethernet adapter, take the number next to “IPv4 Address”, such as 192.168.1.20. Skip adapters with “vEthernet” in the name.", code: "ipconfig" },
  mac: { body: "On the computer that runs the server, open Terminal and run this. It prints an address such as 192.168.1.20. If it prints nothing, try en1 instead of en0.", code: "ipconfig getifaddr en0" },
  linux: { body: "Run this on the computer that runs the server. If it prints several addresses, take the one that looks like 192.168.1.20 or 10.0.0.20. Those that start with 172. are usually Docker's own.", code: "hostname -I" },
  nas: { body: "It is the one you open your NAS's web page with, such as 192.168.1.20." },
};

/** For when nobody said what the server runs on. */
const FIND_ANY_ADDRESS = {
  body: "On the computer that runs the server, run `ipconfig` (Windows), `ipconfig getifaddr en0` (macOS) or `hostname -I` (Linux). The address looks like 192.168.1.20. For a NAS, it is the one you open its web page with.",
};

/** The usual reasons at home. Docker Engine on Linux opens its ports in the firewall by itself. */
const NOT_AT_HOME = "Check that they are on the same Wi-Fi, not on a guest network.";
const FIREWALL: Record<Platform, string> = {
  windows: " Then open the Start menu, type “Allow an app through Windows Firewall” and open it. Click Change settings and tick Private for the entries with “docker” in the name. Your Wi-Fi must be set as a private network in Windows.",
  mac: " Then allow Docker in System Settings → Network → Firewall → Options.",
  linux: "",
  nas: "",
};

/** Edits the file where it is, in a folder or in a volume. */
const VOICE_HOST = "sed -i 's/^voice_host=.*/voice_host=ADDRESS:PORT/' /data/config/voicechat/voicechat-server.properties";

/** The address as friends have to type it. A tunnel's already leads to the right port. */
export function friendAddress(path: FriendPath, address: string, port: number): string {
  const typed = address.trim();
  return !typed || path === "tunnel" || /:\d+$/.test(typed) ? typed : withPort(typed, port);
}

/** How friends reach the server, one way at a time. */
export function friendSteps(path: FriendPath, c: JoinContext): GuideStep[] {
  const suffix = c.through ? `, followed by : and the port that ${PROXY},` : c.port === 25565 ? "" : ` followed by :${c.port}`;
  const where = c.host === "nas" ? "open the console of the Minecraft container and run this" : "run this in a terminal in the server's folder";
  const rcon = (command: string) => (c.host === "nas" ? `rcon-cli ${command}` : `docker compose exec mc rcon-cli ${command}`);
  const enlist = (who: string): GuideStep => ({
    title: "Put your friends on the list",
    body: `${who}, ${where}. Replace NAME with their Minecraft username, not their Xbox gamertag.`,
    code: rcon("whitelist add NAME"),
  });
  /** Everyone who is not on the list gets turned away, whatever the way in. */
  const list: GuideStep[] = c.listed ? [enlist("Only listed players can join. For each friend who is not on the list yet")] : [];
  /** The server runs already, so this is a command and not another file. */
  const guard: GuideStep[] = c.listed
    ? list
    : [
        {
          title: "Let in only people you know",
          body: `On the internet, strangers can find your server. To make it refuse everyone who is not on its list, ${where}. For your next kit, also choose “Only listed players” in the Server step.`,
          code: rcon("whitelist on"),
        },
        enlist("For yourself and each friend"),
      ];
  switch (path) {
    case "wifi":
      return [
        ...list,
        { title: "Find the server's address", ...(c.host ? FIND_ADDRESS[c.host] : FIND_ANY_ADDRESS) },
        { title: "Give it to your friends", body: `They add that address${suffix} in Multiplayer → Add Server.` },
        { title: "If they cannot connect", body: NOT_AT_HOME + (c.host ? FIREWALL[c.host] : " On Windows and macOS, also allow Docker in the firewall of the computer that runs the server.") },
      ];
    case "tunnel":
      return [
        ...guard,
        {
          title: "Install playit on the computer that runs the server",
          body: `It gives your server a public address, and you can start for free. Follow the link it shows to connect the computer to your account.${c.host === "nas" ? " For a NAS, choose Docker on that page." : ""} https://playit.gg/download`,
        },
        { title: "Create a tunnel", body: `On the playit page, choose Minecraft Java and check that the port is ${c.through ? `the one that ${PROXY}` : c.port}. Leave playit running while people play.` },
        ...c.extraPorts.map(({ port, label }): GuideStep => {
          const [number, protocol] = port.split("/");
          return label === "Simple Voice Chat"
            ? {
                title: "Create another tunnel for Simple Voice Chat",
                body: `Choose Simple Voice Chat, with the port ${number}. Then tell the mod about it: ${where}, but replace ADDRESS:PORT with the address and port that playit gives.${c.host === "nas" ? " Then restart the project." : ""} https://playit.gg/support/svc-minecraft/`,
                code: c.host === "nas" ? VOICE_HOST : `docker compose exec mc ${VOICE_HOST}\ndocker compose restart`,
              }
            : { title: `Create another tunnel for ${label}`, body: `It uses the port ${number} (${protocol.toUpperCase()}).` };
        }),
        { title: "Give your friends the address", body: "Copy the one that playit shows for the Minecraft tunnel. They add it in Multiplayer → Add Server." },
      ];
    case "port":
      return [
        ...guard,
        {
          title: "Open the port on your router",
          body: `Forward ${listNames([c.through ? `the port that ${PROXY} (${PROXY_PORTS})` : `${c.port}/tcp`, ...c.extraPorts.map((p) => p.port)])} to the address of the computer that runs the server, such as 192.168.1.20. The router's settings call this port forwarding.`,
        },
        { title: "Give your friends your public address", body: `Search the web for “what is my IPv4” at home. It is four numbers with dots, such as 203.0.113.7. They add that address${suffix} in Multiplayer → Add Server. Let a friend test it: from your own Wi-Fi it often does not work, even when it works for them.` },
        {
          title: "If they cannot connect",
          body: "Compare your public address with the one your router shows for its internet connection. If they differ, your provider shares one address among many homes (CGNAT) and opening a port cannot work: use a tunnel. If it worked before and stopped, one of the two addresses may have changed: look both up again, and correct the router's rule or tell your friends.",
        },
      ];
  }
}

/** For a group that does not want a public address. */
export const PRIVATE_NETWORK = "Prefer to stay private? With Tailscale, only people you invite can reach the server. You and each friend need its app and an account; then you share the computer that runs the server. https://tailscale.com/kb/1084/sharing";

/** With its name, unless nobody gave it one. */
const called = (server: string) => (/^my-server(-\d+)?$/.test(server) ? "" : ` "${server}"`);
const numbered = (steps: string[]) => steps.map((step, i) => `${i + 1}. ${step}`);

/** A message to paste in the group's chat. */
export function inviteMessage(c: JoinContext & { server: string; address: string; zip: string }): string {
  const zip = c.needed
    ? `Unzip ${c.zip}, which I am sending you, and follow ${c.instructions} inside.`
    : c.recommended.length
      ? `If you want ${listNames(c.recommended)}: unzip ${c.zip}, which I am sending you, and follow ${c.instructions} inside.${c.others.length ? "" : " You can also join without it."}`
      : null;
  const steps = [
    `You need Minecraft Java Edition ${c.mcVersion} on a computer. Bedrock (consoles, phones) does not work.${zip ? "" : ` ${pickVersion(c.mcVersion, ">")}`}`,
    ...(zip ? [zip] : []),
    `In the game, go to Multiplayer > Add Server and enter: ${c.address.trim() || "[write the address here]"}`,
  ];
  return [`Join my Minecraft server${called(c.server)}!`, "", ...numbered(steps)].join("\n");
}

/** What an update changes for the players: how many of their mods, and the game version if that is another one. */
export interface FriendsChange {
  mods: number;
  version: string | null;
  /** Whether players have to do something about their mods before they can join again. */
  needed: boolean;
}

/** The message for friends who play already, after an update; null when nothing changes for them. */
export function updateMessage(c: FriendsChange & { server: string; zip: string; instructions: string }): string | null {
  if (!c.mods && !c.version) return null;
  const updated = `I updated our Minecraft server${called(c.server)}.`;
  const start = c.version ? ` It now runs Minecraft ${c.version}: start that version to join.` : "";
  if (!c.mods && c.needed) return `${updated} It now runs Minecraft ${c.version}. Before you join again, install Fabric for that version (${FABRIC_INSTALLER_URL}) and play with it. You need no new mods.`;
  if (!c.mods) return updated + start;
  const steps = numbered([
    `Unzip ${c.zip}, which I am sending you.${c.version ? "" : ` If you played without mods until now, follow ${c.instructions} inside and skip the next steps.`}`,
    ...(c.version ? [`Install Fabric for Minecraft ${c.version}. ${c.instructions} in the zip shows how.`] : []),
    "Take the old files out of your mods folder.",
    "Copy in the new ones from the zip.",
  ]);
  const intro = c.needed ? "Before you join again:" : `${start ? start.trim() : "You can join as before."} If you use the extra mods:`;
  const news = c.needed || c.version ? updated : `There are new mods for our Minecraft server${called(c.server)}.`;
  return [`${news} ${intro}`, "", ...steps].join("\n");
}

export interface Trouble {
  symptom: string;
  fix: string;
}

/** What people meet first comes first: starting it, then joining it, then the rest. */
export const TROUBLESHOOTING: Trouble[] = [
  {
    symptom: "“docker is not recognized” or “docker: command not found”",
    fix: "Docker is not installed, or this window was open before you installed it. Open a new window and try again; if it still fails, restart the computer.",
  },
  {
    symptom: "“failed to connect to the docker API” or “Cannot connect to the Docker daemon”",
    fix: "Docker is not running. Open Docker Desktop and wait until it has started; on Linux run `sudo systemctl start docker`. Then run the command again.",
  },
  {
    symptom: "“permission denied while trying to connect to the docker API”",
    fix: "On Linux, run `sudo usermod -aG docker $USER`, then log out and in again.",
  },
  {
    symptom: "“no configuration file provided: not found”",
    fix: "The terminal is in another folder. Go to the server's folder, the one with docker-compose.yml, and run the command again.",
  },
  {
    symptom: "“port is already allocated”, “ports are not available” or “address already in use”",
    fix:
      "Another server or program uses that port. If it is the game port, choose another one in the Server step, under Advanced, such as 25566, and use the new file. " +
      "If it is 24454, another server already uses Simple Voice Chat: stop that server, or take the mod out of one of them.",
  },
  {
    symptom: "“Can't connect to server”, “Connection refused” or “Timed out”",
    fix: "Check that the log says “Done”, that the address and port are right, and that the firewall allows Docker. On Windows and macOS, Docker Desktop must be open.",
  },
  {
    symptom: "“Incompatible client! Please use …”",
    fix: "That player's Minecraft is another version. They need the version in the message: in the launcher, Installations → New installation.",
  },
  {
    symptom: "“You are not white-listed on this server”",
    fix: "Run `docker compose exec mc rcon-cli whitelist add NAME`, with the player's Minecraft username as NAME. Add them under “Allowed players” in the Server step too, for your next kit.",
  },
  {
    symptom: "Players get “This server requires Fabric Loader and Fabric API”, “registry entries that are unknown to this client” or “Failed to decode packet”",
    fix: "Their mods differ from the server's, or Fabric is not installed. Have them install Fabric, empty their mods folder and copy in all the .jar files from the mods folder in the latest zip for friends.",
  },
  {
    symptom: "The server restarts over and over after changing mods",
    fix: "Run `docker compose logs mc` and look for “requires” or “HARD_DEP”. A mod needs another one that is missing, or does not support this Minecraft version. Make the file again in MCServerSetup; it adds what is missing.",
  },
  {
    symptom: "The server restarts within seconds with no error, “exitCode: -1” or exit code 137, or the computer slows to a crawl",
    fix:
      "It ran out of memory. Docker Desktop limits the memory of all its containers (Settings → Resources, or the app “WSL Settings” on Windows); " +
      "the limit must be at least the memory setting plus 2 GB. Otherwise lower the memory in the Server step so that 1–2 GB stay free for the system, or remove heavy mods.",
  },
  {
    symptom: "An update went wrong and you want the old server back",
    fix:
      "If the world is in a data folder: run `docker compose down`. Delete the new docker-compose.yml and give docker-compose.old.yml its old name back. " +
      "Rename the data folder, put your copy in its place and name it data. Then run `docker compose up -d`.",
  },
  {
    symptom: "“Unsupported class file major version” or “class file version 65”",
    fix: "Wrong Java for this Minecraft version. The image tag in docker-compose.yml must fit it: :java17 for 1.17 to 1.20.4, :java21 for 1.20.5 to 1.21.11, :java25 for 26.1 and newer. Files from MCServerSetup have the right one, unless you imported a file that sets its own.",
  },
  {
    symptom: "“Overworld settings missing” or “Unable to read or access the world gen settings file”",
    fix:
      "The first start was interrupted before the world was saved, and left an empty world behind. First solve what stopped it. " +
      "Then, only if nobody has played yet, delete that world with `docker compose run --rm --entrypoint rm mc -rf /data/world` and start again.",
  },
  {
    symptom: "Modrinth answers 429 (rate limited) while the server starts",
    fix: "Too many downloads in a short time. Wait a minute and run `docker compose up -d` again.",
  },
  {
    symptom: "“Failed to download icon” and the server restarts",
    fix: "The website of the image blocks downloads, as wikis such as Fandom and Discord do. Use a direct link to a PNG or JPG in the Server step and use the new file.",
  },
  {
    symptom: "“Failed to load OpenCL” or another GPU error",
    fix: "A mod that uses the graphics card, such as C2ME's OpenCL add-on, cannot reach it inside Docker. Remove it in the Mods step.",
  },
  {
    symptom: "The log asks you to accept the Minecraft EULA and the server stops",
    fix: "The file says EULA: \"FALSE\". Tick the EULA box in the Export step and download the file again, or change that line to \"TRUE\" if you accept the EULA.",
  },
];

/** Compose finds the server by the folder it runs in. */
export const EVERYDAY_WHERE =
  "Open a terminal in the server's folder, the one with docker-compose.yml, and run these there. On Windows, open the folder in File Explorer, click the address bar, type powershell and press Enter. " +
  "On a Mac, type cd and a space in Terminal, drag the folder in and press Enter. On a NAS, use the start, stop and console buttons of its Docker app instead.";

/** For the systems where Docker is an app that someone has to open. */
export const AFTER_RESTART =
  "On Windows and macOS, the server runs only while Docker Desktop is open. After you restart the computer, open it again: the server starts by itself, unless you had stopped it. " +
  "To skip that, turn on “Start Docker Desktop when you sign in to your computer” in its settings. Set the computer not to sleep while people play.";

export const EVERYDAY_COMMANDS: { command: string; what: string }[] = [
  { command: "docker compose down", what: "Stop the server. The world is kept." },
  { command: "docker compose up -d", what: "Start again, or use a new docker-compose.yml." },
  { command: "docker compose stop; docker compose cp mc:/data ./world-backup; docker compose up -d", what: "Copy the world and all server files into the folder world-backup. The server stops for a moment. Use another folder name each time." },
  { command: "docker compose exec mc rcon-cli", what: "Open the server's console, for commands such as op YourName. Type exit to leave." },
  { command: "docker compose logs -f mc", what: "See what the server is doing. Press Ctrl+C to stop watching." },
  { command: "docker compose up -d --pull always", what: "Get the newest server image. Minecraft and your mods stay on their versions." },
];
