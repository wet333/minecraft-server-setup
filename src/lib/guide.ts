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
  /** Java heap in GB (the MEMORY setting). */
  memory: number;
}

const DOCKER_DESKTOP = "https://docs.docker.com/desktop/";
const DOCKER_ENGINE = "https://docs.docker.com/engine/install/";

/** For a file that was saved under a name with spaces. */
const quoted = (name: string) => (/^[\w.-]+$/.test(name) ? name : `'${name.replaceAll("'", "'\\''")}'`);

/** The heap plus room for Java itself, mods' native memory and the image's tools. */
export function neededMemory(memory: number) {
  return memory + 2;
}

export function startSteps(platform: Platform, c: GuideContext): GuideStep[] {
  const need = neededMemory(c.memory);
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
          body: `Use the WSL 2 option when asked. ${DOCKER_DESKTOP}`,
          caution: `With WSL 2, containers get half of the PC's RAM by default. This server needs about ${need} GB: if half your RAM is less, lower the memory in the Server step or raise the limit in .wslconfig. Otherwise Java is killed while starting.`,
        },
        {
          title: "Unzip the kit",
          body: `Right-click ${c.zip} → Extract All, for example into C:\\Minecraft. Then open PowerShell in that folder.`,
          code: `cd C:\\Minecraft\\${c.folder}`,
          caution:
            c.storage === "folder"
              ? "Worlds kept in a Windows folder run slowly under Docker and can get corrupted. Choose “Docker volume” storage in the Server step."
              : undefined,
        },
        run,
        logs,
      ];
    case "mac":
      return [
        {
          title: "Install Docker Desktop",
          body: DOCKER_DESKTOP,
          caution: `Docker Desktop gives containers a fixed amount of memory. In Settings → Resources, set Memory to at least ${need} GB, or Java is killed while starting.`,
        },
        { title: "Unzip the kit", body: "Open Terminal and run this. If you saved the kit somewhere else, change ~/Downloads.", code: `mkdir -p ~/minecraft && unzip ~/Downloads/${quoted(c.zip)} -d ~/minecraft\ncd ~/minecraft/${c.folder}` },
        run,
        logs,
      ];
    case "linux":
      return [
        {
          title: "Install Docker Engine",
          body: `Includes the Compose plugin. ${DOCKER_ENGINE}`,
          caution: `Use Docker Engine, not Docker Desktop: Desktop runs containers in a virtual machine with its own memory limit, often below the ${need} GB this server needs. If both are installed, run \`docker context use default\` first.`,
        },
        { title: "Unzip the kit", body: "Run this in a terminal. If you saved the kit somewhere else, change ~/Downloads.", code: `mkdir -p ~/minecraft && unzip ~/Downloads/${quoted(c.zip)} -d ~/minecraft\ncd ~/minecraft/${c.folder}` },
        run,
        logs,
      ];
    case "nas":
      return [
        {
          title: "Create a stack",
          body: "In Portainer, Unraid or TrueNAS, create a new stack (or compose app) and paste the contents of docker-compose.yml.",
          caution:
            c.storage === "folder"
              ? "Stacks often break on relative paths like ./data. Choose “Docker volume” storage in the Server step, or replace ./data with an absolute path such as /mnt/user/appdata/" + c.folder + "."
              : undefined,
        },
        { title: "Deploy it", body: "Deploy the stack, then open the container logs and wait for a line that says “Done” with a time, like “Done (25.3s)!”." },
      ];
  }
}

/** The commands here use the service name of new files; an imported file can have another one. */
export const forService = (text: string, service: string) =>
  text.replace(/(docker compose (?:exec|logs(?: -f)?|run --rm --entrypoint rm)) mc\b/g, `$1 ${service}`);

/** The steps that bring friends up to date. Ticking one tells this page that they have the new mods. */
export const FRIEND_STEPS = { mods: "Send your friends the new mods", version: "Tell your friends about the new version" };
/** The key of the tick that ends an update. */
export const UPDATE_STARTED = "update:Start the server";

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
  friends: { mods: number; version: string | null; /** Whether anyone needs mods to join at all. */ needed: boolean };
}): GuideStep[] {
  const folders = [c.data === "./data" ? "the data folder there" : (c.data ?? ""), ...c.alsoAt];
  const backup: GuideStep =
    c.data === null
      ? {
          title: "Copy the world out of Docker",
          body: `In the folder with your current docker-compose.yml, stop the server and copy its files into a data folder. ${c.readsFolder ? "The new file reads the world from there, so do not skip this step." : "The new file uses a Docker volume and does not read that folder. To keep the world, choose “Folder next to the file” in the Server step and download the file again."}`,
          code: `docker compose stop\ndocker compose cp ${c.service}:/data ./data`,
        }
      : c.folder
        ? {
            title: "Back up the world",
            body: `In the folder with your current docker-compose.yml, stop the server. Then copy ${folders.length > 1 ? `${folders.slice(0, -1).join(", ")} and ${folders.at(-1)}` : folders[0]} somewhere safe.`,
            code: "docker compose stop",
          }
        : {
            title: "Back up the world",
            body: "In the folder with your current docker-compose.yml, stop the server and copy its files out of Docker.",
            code: `docker compose stop\ndocker compose cp ${c.service}:/data ./world-backup`,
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
      body: "Put the new file in that same folder, in the place of the old one. In Portainer or on a NAS, paste it into the same stack.",
      caution: "Do not start the kit from a new folder: it would create an empty world there.",
    },
    {
      title: "Start the server",
      body: c.sameWorld || (c.data === null && c.readsFolder)
        ? "It downloads what changed and opens the same world."
        : "It downloads what changed. It opens the same world only if you moved the world to where the new file looks for it.",
      code: "docker compose up -d",
    },
    ...(c.commands.length
      ? [{
          title: "Take away access",
          body: "The server keeps its own lists of players, and a new file only adds to them. Once it is up, remove those you took off.",
          code: c.commands.join("\n"),
        }]
      : []),
    ...friendNews(c.friends),
  ];
}

function friendNews({ mods, version, needed }: { mods: number; version: string | null; needed: boolean }): GuideStep[] {
  const changed = `${plural(mods, "mod")} in their folder ${mods === 1 ? "is" : "are"} new or changed.`;
  const swap = "empty their mods folder and copy in the new files";
  if (mods && needed) {
    return [{ title: FRIEND_STEPS.mods, body: `${changed} Send them the players folder of the new kit; they ${swap}.${version ? ` They also need Fabric for Minecraft ${version}.` : ""}` }];
  }
  if (version) {
    return [{
      title: FRIEND_STEPS.version,
      body: `They now join with Minecraft ${version}.${mods ? ` Those who use the recommended mods also need Fabric for that version and the players folder of the new kit: they ${swap}.` : ""}`,
    }];
  }
  return mods
    ? [{ title: FRIEND_STEPS.mods, body: `${changed} They can still join without mods. Those who want these get the players folder of the new kit; they ${swap}.` }]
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
  /** Ports that mods open, as players reach them, e.g. "24454/udp". */
  extraPorts: { port: string; label: string }[];
  /** Mods that players must have, and those they only want. */
  needed: number;
  recommended: string[];
  /** Only listed players can join. */
  listed: boolean;
  /** Someone was made admin in the Server step. */
  hasAdmin: boolean;
  playersFolder: string;
  instructions: string;
}

/** Minecraft fills in its usual port by itself. */
export const withPort = (address: string, port: number) => (port === 25565 ? address : `${address}:${port}`);

/** The person who set the server up goes first: if they get in, the server works. */
export function joinSteps(c: JoinContext): GuideStep[] {
  const files = `the ${c.playersFolder} folder of the kit and follow ${c.instructions}`;
  return [
    {
      title: "Get your own game ready",
      body: c.needed
        ? `You need the same mods as your friends. Open ${files}.`
        : `Start Minecraft Java Edition ${c.mcVersion}. It needs no mods.${c.recommended.length ? ` To use ${listNames(c.recommended)}, open ${files} first.` : ""}`,
    },
    c.host === "nas"
      ? { title: "Add the server", body: `In the game, go to Multiplayer → Add Server and enter your NAS's address${c.port === 25565 ? "" : ` followed by :${c.port}`}. It is the one you open its web page with, such as 192.168.1.20.` }
      : {
          title: "Add the server",
          body: "In the game, go to Multiplayer → Add Server and enter this address. It works on the computer that runs the server; on another one, use the address for the same Wi-Fi below.",
          code: withPort("localhost", c.port),
        },
    ...(c.hasAdmin
      ? []
      : [c.host === "nas"
          ? { title: "Make yourself admin", body: "In Portainer or your NAS's app, open the console of the Minecraft container and run this, with your Minecraft username in the place of YourName.", code: "rcon-cli op YourName" }
          : { title: "Make yourself admin", body: "Put your Minecraft username in the place of YourName.", code: "docker compose exec mc rcon-cli op YourName" }]),
  ];
}

export type FriendPath = "wifi" | "tunnel" | "port";

export const FRIEND_PATHS: { id: FriendPath; label: string; when: string }[] = [
  { id: "wifi", label: "Same Wi-Fi", when: "Everyone plays in the same home or network." },
  { id: "tunnel", label: "Internet, with a tunnel", when: "The easier way over the internet: nothing to change on your router." },
  { id: "port", label: "Internet, opening a port", when: "No extra program, but you need access to your router." },
];

const FIND_ADDRESS: Record<Platform, { body: string; code?: string }> = {
  windows: { body: "On the computer that runs the server, open PowerShell. The address is the one next to “IPv4 Address”, such as 192.168.1.20.", code: "ipconfig" },
  mac: { body: "On the computer that runs the server, open Terminal. It prints an address such as 192.168.1.20. If it prints nothing, try en1 in the place of en0.", code: "ipconfig getifaddr en0" },
  linux: { body: "On the computer that runs the server. It is the first address, such as 192.168.1.20.", code: "hostname -I" },
  nas: { body: "It is the one you open your NAS's web page with, such as 192.168.1.20." },
};

/** For when nobody said what the server runs on. */
const FIND_ANY_ADDRESS = {
  body: "On the computer that runs the server, run `ipconfig` (Windows), `ipconfig getifaddr en0` (macOS) or `hostname -I` (Linux). The address looks like 192.168.1.20. For a NAS, it is the one you open its web page with.",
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
  const suffix = c.port === 25565 ? "" : ` followed by :${c.port}`;
  const open = c.listed ? undefined : "Right now anyone who finds the address can join. Choose “Only listed players” in the Server step first, and put the new file on the server.";
  /** Everyone who is not on the list gets turned away, whatever the way in. */
  const list: GuideStep[] = c.listed
    ? [{
        title: "Put your friends on the list",
        body: `Only listed players can join. For each friend who is not on the list yet, ${c.host === "nas" ? "open the console of the Minecraft container and run this" : "run this in the server's folder"}, with their Minecraft username in the place of NAME.`,
        code: c.host === "nas" ? "rcon-cli whitelist add NAME" : "docker compose exec mc rcon-cli whitelist add NAME",
      }]
    : [];
  switch (path) {
    case "wifi":
      return [
        ...list,
        { title: "Find the server's address", ...(c.host ? FIND_ADDRESS[c.host] : FIND_ANY_ADDRESS) },
        { title: "Give it to your friends", body: `They add that address${suffix} in Multiplayer → Add Server. If they cannot connect, allow Docker in the firewall of the computer that runs the server.` },
      ];
    case "tunnel":
      return [
        ...list,
        {
          title: "Install playit on the computer that runs the server",
          body: "It gives your server a public address, and you can start for free. Follow the link it shows to connect the computer to your account. https://playit.gg/download",
          caution: open,
        },
        { title: "Create a tunnel", body: `On the playit page, choose Minecraft Java and check that the port is ${c.port}. Leave playit running while people play.` },
        ...c.extraPorts.map(({ port, label }): GuideStep => {
          const [number, protocol] = port.split("/");
          return label === "Simple Voice Chat"
            ? {
                title: "Create another tunnel for Simple Voice Chat",
                body: `Choose Simple Voice Chat, with the port ${number}. Then tell the mod about it: ${
                  c.host === "nas" ? "open the console of the Minecraft container, run this" : "in the server's folder, run this"
                } with the address and port that playit gives in the place of ADDRESS:PORT${c.host === "nas" ? ", and restart the stack" : ""}. https://playit.gg/support/svc-minecraft/`,
                code: c.host === "nas" ? VOICE_HOST : `docker compose exec mc ${VOICE_HOST}\ndocker compose restart`,
              }
            : { title: `Create another tunnel for ${label}`, body: `It uses the port ${number} (${protocol.toUpperCase()}).` };
        }),
        { title: "Give your friends the address", body: "Copy the one that playit shows for the Minecraft tunnel. They add it in Multiplayer → Add Server." },
      ];
    case "port":
      return [
        ...list,
        {
          title: "Open the port on your router",
          body: `Forward ${[`${c.port}/tcp`, ...c.extraPorts.map((p) => p.port)].join(", ")} to the address of the computer that runs the server, such as 192.168.1.20. The router's settings call this port forwarding.`,
          caution: open,
        },
        { title: "Give your friends your public address", body: `Search the web for “what is my IP” at home. They add that address${suffix} in Multiplayer → Add Server.` },
        {
          title: "If they cannot connect",
          body: "Compare your public address with the one your router shows for its internet connection. If they differ, your provider shares one address among many homes (CGNAT) and opening a port cannot work: use a tunnel.",
        },
      ];
  }
}

/** For a group that does not want a public address. */
export const PRIVATE_NETWORK = "Prefer to stay private? With Tailscale, only people you invite can reach the server. https://tailscale.com/kb/1084/sharing";

/** A message to paste in the group's chat. */
export function inviteMessage(c: JoinContext & { server: string; address: string; zip: string }): string {
  const zip = c.needed
    ? `Unzip ${c.zip}, which I am sending you, and follow ${c.instructions} inside.`
    : c.recommended.length
      ? `If you want ${listNames(c.recommended)}: unzip ${c.zip}, which I am sending you, and follow ${c.instructions} inside. You can also join without it.`
      : null;
  const steps = [
    `You need Minecraft Java Edition ${c.mcVersion}.`,
    ...(zip ? [zip] : []),
    `In the game, go to Multiplayer > Add Server and enter: ${c.address.trim() || "[write the address here]"}`,
  ];
  return [`Join my Minecraft server "${c.server}"!`, "", ...steps.map((step, i) => `${i + 1}. ${step}`)].join("\n");
}

export interface Trouble {
  symptom: string;
  fix: string;
}

export const TROUBLESHOOTING: Trouble[] = [
  {
    symptom: "The log asks you to accept the Minecraft EULA and the server stops",
    fix: "The file says EULA: \"FALSE\". Tick the EULA box in the Export step and download it again, or change that line to \"TRUE\" if you accept the EULA.",
  },
  {
    symptom: "“Unsupported class file major version” or “class file version 65”",
    fix: "Wrong Java for this Minecraft version. The image tag in docker-compose.yml must fit it: :java21 for 1.20.5 to 1.21, :java25 for 26.1 and newer. Files made here have the right one, unless you imported a file that fixes its own.",
  },
  {
    symptom: "The server restarts over and over after changing mods",
    fix: "Run `docker compose logs mc` and look for “requires” or “HARD_DEP”. A mod is missing a dependency or does not fit this version. Regenerate the file here; it resolves dependencies for you.",
  },
  {
    symptom: "Players get “Mismatched mod list”, “Failed to decode packet” or a registry error",
    fix: "Their mods differ from the server's. Have them empty their mods folder and copy in the one from the latest kit's players folder.",
  },
  {
    symptom: "Modrinth answers 429 (rate limited) while the server starts",
    fix: "Too many downloads in a short time. Wait a minute and run `docker compose up -d` again.",
  },
  {
    symptom: "“You are not white-listed on this server”",
    fix: "Add the player under “Allowed players” in the Server step and apply the new file, or run `docker compose exec mc rcon-cli whitelist add NAME`.",
  },
  {
    symptom: "The server restarts within seconds with no error, “exitCode: -1” or exit code 137, or the computer slows to a crawl",
    fix:
      "Out of memory: Java was killed. Docker Desktop caps memory for all containers (Settings → Resources, or .wslconfig on Windows); " +
      "the cap must be the memory setting plus 2 GB. Otherwise lower the memory setting so 1–2 GB stay free for the system, or remove heavy mods.",
  },
  {
    symptom: "“Overworld settings missing” or “Unable to read or access the world gen settings file”",
    fix:
      "The first start was interrupted before the world was saved, leaving an empty world behind. Fix the reason it stopped. " +
      "Then, only if nobody has played yet, delete that world with `docker compose run --rm --entrypoint rm mc -rf /data/world` and start again.",
  },
  {
    symptom: "“Failed to download icon” and the container restarts",
    fix: "The image host blocks downloads (wikis such as Fandom, Discord). Use a direct link to a PNG or JPG in the Server step and apply the new file.",
  },
  {
    symptom: "“Failed to load OpenCL” or another GPU error",
    fix: "A GPU acceleration mod, such as C2ME's OpenCL add-on, cannot reach a graphics driver inside Docker. Remove it in the Mods step.",
  },
];

/** Compose finds the server by the folder it runs in. */
export const EVERYDAY_WHERE =
  "Open a terminal in the server's folder, the one with docker-compose.yml, and run these there. On a NAS, use the start, stop and console buttons of its Docker app instead.";

export const EVERYDAY_COMMANDS: { command: string; what: string }[] = [
  { command: "docker compose exec mc rcon-cli", what: "Server console, e.g. op YourName. Type exit to leave." },
  { command: "docker compose down", what: "Stop the server. The world is kept." },
  { command: "docker compose up -d", what: "Start again, or apply an updated compose file." },
  { command: "docker compose pull && docker compose up -d", what: "Update the server image." },
];
