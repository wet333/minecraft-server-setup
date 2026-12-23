import { useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, ChevronDown, Dices, ImageOff, Lightbulb, RotateCcw, Signal } from "lucide-react";
import { iconError, nameError, portError, type Builder } from "../../hooks/useBuilder";
import { FOLDER, backupsPlace, dataSource } from "../../lib/compose";
import { BACKUP_INTERVALS } from "../../lib/content";
import { PLATFORMS, neededMemory } from "../../lib/guide";
import { ADVANCED, RULES, advancedSummary, changedSettings, hostAdvice, rulesSummary } from "../../lib/settings";
import type { Difficulty, GameMode, LevelType } from "../../lib/state";
import { plural } from "../../lib/text";
import { Badge, Button, Field, NumberField, Segmented, Select, TextArea, TextInput, Toggle, buttonClass, cx, describedBy, focusField } from "../ui/core";
import { StepHeader } from "./VersionStep";

/**
 * Settings that already have a good value: one line that says which, open on request. The fields stay
 * in the page while it is closed, so a link to one of them can open the row and focus it.
 */
function SettingsRow({ title, summary, changed, problem, review = 0, children }: { title: string; summary: string; changed: number; problem?: boolean; /** Warnings about settings in here. */ review?: number; children: ReactNode }) {
  // Only how it starts; after that it is the browser's own.
  const [startsOpen] = useState(problem || review > 0);
  return (
    <details open={startsOpen} className="group pixel card">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-4 sm:px-6">
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span role="heading" aria-level={2} className="text-lg font-semibold">{title}</span>
            {problem ? <Badge tone="redstone">1 to fix</Badge> : review > 0 ? <Badge tone="gold">{review} to review</Badge> : changed > 0 && <Badge>{changed} changed</Badge>}
          </span>
          <span className="mt-0.5 block text-sm text-muted">{summary}</span>
        </span>
        <ChevronDown aria-hidden className="h-5 w-5 shrink-0 text-faint transition-transform group-open:rotate-180" />
      </summary>
      <div className="grid gap-x-10 gap-y-6 border-t-2 border-line px-4 py-5 sm:px-6 @4xl:grid-cols-2">{children}</div>
    </details>
  );
}

const Column = ({ children }: { children: ReactNode }) => <div className="flex min-w-0 flex-col gap-6">{children}</div>;

/** How the server looks in the game's multiplayer list. */
function ServerListPreview({ name, motd, icon, players, failed, onFailed }: { name: string; motd: string; icon: string; players: number; failed: boolean; onFailed: () => void }) {
  return (
    <div className="pixel slot flex items-center gap-3 p-2.5" aria-hidden>
      <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden bg-raised">
        {icon && !failed ? <img src={icon} alt="" className="h-full w-full object-cover" onError={onFailed} /> : <ImageOff className="h-5 w-5 text-faint" />}
      </div>
      <div className="min-w-0 flex-1 font-mono text-[13px] leading-snug">
        <div className="flex justify-between gap-2">
          <span className="truncate text-ink">{name || "Minecraft Server"}</span>
          <span className="flex shrink-0 items-center gap-1 text-faint">0/{players} <Signal className="h-3.5 w-3.5 text-emerald" /></span>
        </div>
        <div className="truncate text-muted">{motd || "A Minecraft Server"}</div>
      </div>
    </div>
  );
}

/** Phones start a word with a capital and correct what they do not know, which changes seeds and usernames. */
const AS_TYPED = { autoCapitalize: "none", autoCorrect: "off", autoComplete: "off", spellCheck: false } as const;

const showPort = (port: number) => (Number.isNaN(port) ? "" : String(port));
/** Only digits: "25,565" is not port 565. */
const readPort = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : NaN);

export function ServerStep({ builder }: { builder: Builder }) {
  const { state, actions, memoryAdvice } = builder;
  const s = state.server;
  const set = actions.patchServer;
  const mount = dataSource(state);
  const iconErr = iconError(s.iconUrl, state.carried?.server.iconUrl);
  // Someone who comes here to fix a field sees what is wrong with it; while typing, only on leaving it.
  const [touched, setTouched] = useState<Record<string, boolean>>(() => ({ name: !!nameError(state.serverName), icon: !!iconErr }));
  /** The picture that did not load; another address starts clean. */
  const [badIcon, setBadIcon] = useState("");
  const [port, setPort] = useState(showPort(s.port));
  // An undo can bring another port back while this is open.
  useEffect(() => setPort((text) => (Object.is(readPort(text), s.port) ? text : showPort(s.port))), [s.port]);
  const touch = (field: string) => setTouched((t) => ({ ...t, [field]: true }));
  const nameErr = touched.name ? nameError(state.serverName) : null;
  const portErr = portError(s.port);
  const oldFile = !!state.carried?.server.backups;
  const every = BACKUP_INTERVALS.find((b) => b.value === s.backupInterval)?.label ?? `Every ${s.backupInterval}`;
  /** A world in a folder where that goes wrong. A server that exists already has its world there, and moving it is another matter. */
  const badFolder = !state.deployed && mount === FOLDER && (state.host === "windows" || state.host === "nas") ? state.host : null;

  const warnings = (field: string) => builder.issues.filter((i) => i.tab === "server" && i.level === "warning" && i.field === field);
  /** What the step bar counts as "to review", next to the setting it is about. */
  const notes = (field: string) => (
    <div id={`${field}-note`} className="-mt-3 flex flex-col gap-3 empty:hidden">
      {warnings(field).map((i, n) => (
        <div key={n} className="flex items-start gap-2 text-sm text-gold">
          <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0">
            <p className="break-words">{i.message}</p>
            {i.back && <Button size="sm" className="mt-2" onClick={() => (actions.putBack(i.back!), focusField(field))}><RotateCcw aria-hidden className="h-4 w-4" /> Change it back</Button>}
          </div>
        </div>
      ))}
    </div>
  );
  const javaNeeds = `Java itself takes about ${neededMemory(0)} GB more.`;

  return (
    <div>
      <StepHeader id="server" />
      {/* Two columns once the content area (not the window) is wide enough; one column with the side panel open. */}
      <div className="flex max-w-[760px] flex-col gap-4 @4xl:max-w-none">
        <section aria-labelledby="essentials" className="pixel card p-4 sm:p-6">
          <h2 id="essentials" className="text-lg font-semibold">Essentials</h2>
          <div className="mt-5 grid gap-x-10 gap-y-6 @4xl:grid-cols-2">
            <Column>
              <Field id="server-name" label="Server name" envKey="name" error={nameErr} hint="Your friends see it in the invitation. The kit's folder gets the same name.">
                <TextInput
                  id="server-name"
                  value={state.serverName}
                  onChange={(e) => actions.setServerName(e.target.value)}
                  onBlur={() => touch("name")}
                  aria-invalid={!!nameErr}
                  aria-describedby={`${describedBy("server-name", { hint: true, error: nameErr })} server-name-note`}
                />
              </Field>
              {notes("server-name")}
              <Field id="ops" label="Your Minecraft username" optional envKey="OPS" hint="Makes you admin, with commands like /gamemode, and always lets you in. For more admins, separate the names with commas.">
                <TextInput id="ops" placeholder="Steve" {...AS_TYPED} value={s.ops} onChange={(e) => set({ ops: e.target.value })} aria-describedby="ops-hint ops-note" />
              </Field>
              {notes("ops")}
              <Field id="access" label="Who can join" envKey="ENABLE_WHITELIST" hint={s.whitelistEnabled ? "Best when the server can be reached from the internet." : "Fine at home. On the internet, strangers can find it too."}>
                <Segmented
                  labelledBy="access-label"
                  describedBy="access-hint"
                  value={s.whitelistEnabled ? "list" : "anyone"}
                  onChange={(v) => set({ whitelistEnabled: v === "list" })}
                  options={[
                    { value: "anyone", label: "Anyone with the address" },
                    { value: "list", label: "Only listed players" },
                  ]}
                />
              </Field>
              {s.whitelistEnabled && (
                <Field id="whitelist" label="Allowed players" envKey="WHITELIST" hint={`Java usernames, separated by commas or new lines.${s.ops.trim() ? " Admins are always allowed." : ""}`}>
                  <TextArea id="whitelist" placeholder="Alex, Efe" {...AS_TYPED} value={s.whitelist} onChange={(e) => set({ whitelist: e.target.value })} aria-describedby="whitelist-hint whitelist-note" />
                </Field>
              )}
              {notes("whitelist")}
            </Column>

            <Column>
              <Field
                id="host"
                label="Where will it run?"
                hint={`${state.hostGuessed ? "Guessed from this device; change it if the server runs on another one. " : ""}${hostAdvice(state)}`}
              >
                <Segmented labelledBy="host-label" describedBy="host-hint" value={state.host} onChange={actions.setHost} options={PLATFORMS.map((p) => ({ value: p.id, label: p.label }))} />
              </Field>
              {notes("host")}
              {badFolder && (
                <div className="pixel -mt-3 flex flex-wrap items-center gap-3 bg-gold-soft px-3 py-2 text-sm">
                  <AlertTriangle aria-hidden className="h-4 w-4 text-gold" />
                  <span className="min-w-48 flex-1">
                    {badFolder === "windows"
                      ? "The world is set to go in a folder. On Windows that is slow and can damage it."
                      : "The world is set to go in a folder next to docker-compose.yml. On a NAS, the server often cannot find it."}
                  </span>
                  <Button size="sm" onClick={() => (set({ storage: "volume" }), focusField("host"))}>Use a Docker volume</Button>
                </div>
              )}

              {state.auto.memory ? (
                <Field id="memory" label="Memory" envKey="MEMORY">
                  <div className="pixel slot flex items-center gap-3 py-1.5 pr-1.5 pl-3">
                    <p id="memory-value" className="min-w-0 flex-1 text-sm text-muted">
                      <span className="font-semibold text-ink">{s.memory} GB</span> for the game, set automatically for your mods and players. {javaNeeds}
                    </p>
                    <button
                      id="memory"
                      type="button"
                      aria-label="Change the memory"
                      aria-describedby="memory-value"
                      className={buttonClass("ghost", "sm")}
                      onClick={() => {
                        set({ memory: s.memory });
                        setTimeout(() => focusField("memory"), 50);
                      }}
                    >
                      Change
                    </button>
                  </div>
                </Field>
              ) : (
                <>
                  <Field id="memory" label="Memory" envKey="MEMORY" hint={`${memoryAdvice.reason}${builder.unseen.length ? " That does not count the mods from your file that are not listed here." : ""} ${javaNeeds}`}>
                    <NumberField id="memory" value={s.memory} min={1} max={32} unit="GB" onChange={(memory) => set({ memory })} describedBy="memory-hint" />
                  </Field>
                  <div className={cx("-mt-3 flex flex-wrap items-center gap-3 text-sm", memoryAdvice.gb > s.memory && "pixel bg-copper-soft px-3 py-2")}>
                    {memoryAdvice.gb > s.memory && (
                      <>
                        <Lightbulb aria-hidden className="h-4 w-4 text-copper-ink" />
                        <span className="min-w-48 flex-1">That may be too little for this setup.</span>
                      </>
                    )}
                    <button
                      type="button"
                      className={memoryAdvice.gb > s.memory ? buttonClass("secondary", "sm") : buttonClass("link", "sm", "text-sm")}
                      onClick={() => {
                        actions.autoMemory();
                        setTimeout(() => focusField("memory"), 50);
                      }}
                    >
                      Set it automatically ({memoryAdvice.gb} GB)
                    </button>
                  </div>
                </>
              )}

              <Toggle
                id="backups"
                label="Automatic backups"
                hint={oldFile
                  ? s.backups
                    ? "Your file already has them. They keep going where they go now."
                    : "The new file makes no more backups. Those you have stay where they are."
                  : s.backups
                    ? `${every}, kept for ${plural(s.backupKeepDays, "day")} in ${backupsPlace(state) === "./backups" ? "a backups folder" : "a Docker volume"}. Only when someone has played.`
                    : "Saves copies of the world while people play."}
                checked={s.backups}
                onChange={(backups) => set({ backups })}
                envKey="backups"
              />
            </Column>
          </div>
        </section>

        <SettingsRow title="World and rules" summary={rulesSummary(state)} changed={changedSettings(state, RULES).length} problem={!!iconErr} review={warnings("icon").length}>
          <Column>
            <Field id="mode" label="Game mode" envKey="MODE">
              <Segmented<GameMode>
                labelledBy="mode-label"
                value={s.mode}
                onChange={(mode) => set({ mode })}
                options={[
                  { value: "survival", label: "Survival" },
                  { value: "creative", label: "Creative" },
                  { value: "adventure", label: "Adventure" },
                  { value: "spectator", label: "Spectator" },
                ]}
              />
            </Field>
            <Field id="difficulty" label="Difficulty" envKey="DIFFICULTY">
              <Segmented<Difficulty>
                labelledBy="difficulty-label"
                value={s.difficulty}
                onChange={(difficulty) => set({ difficulty })}
                options={[
                  { value: "peaceful", label: "Peaceful" },
                  { value: "easy", label: "Easy" },
                  { value: "normal", label: "Normal" },
                  { value: "hard", label: "Hard" },
                ]}
              />
            </Field>
            <Toggle id="pvp" label="PvP" hint="Players can hurt each other." checked={s.pvp} onChange={(pvp) => set({ pvp })} envKey="PVP" />
            <Toggle id="hardcore" label="Hardcore" hint="One life: dying turns a player into a spectator." checked={s.hardcore} onChange={(hardcore) => set({ hardcore })} envKey="HARDCORE" />
            <Field id="max-players" label="Max players" envKey="MAX_PLAYERS">
              <NumberField id="max-players" value={s.maxPlayers} min={1} max={100} onChange={(maxPlayers) => set({ maxPlayers })} />
            </Field>
          </Column>
          <Column>
            <Field id="seed" label="Seed" optional envKey="SEED" hint="Leave it empty for a random world. It only counts when the world is first created.">
              <div className="flex gap-2">
                <TextInput id="seed" placeholder="Random" {...AS_TYPED} value={s.seed} onChange={(e) => set({ seed: e.target.value })} aria-describedby="seed-hint" />
                <Button aria-label="Random seed" size="icon-md" onClick={() => set({ seed: String(Math.floor(Math.random() * 2 ** 52) - 2 ** 51) })}>
                  <Dices aria-hidden className="h-4 w-4" />
                </Button>
              </div>
            </Field>
            <Field id="level" label="World type" envKey="LEVEL_TYPE" hint="Also only for a world that does not exist yet.">
              <Segmented<LevelType>
                labelledBy="level-label"
                describedBy="level-hint"
                value={s.levelType}
                onChange={(levelType) => set({ levelType })}
                options={[
                  { value: "minecraft:normal", label: "Normal" },
                  { value: "minecraft:large_biomes", label: "Large biomes" },
                  { value: "minecraft:amplified", label: "Amplified" },
                  { value: "minecraft:flat", label: "Flat" },
                ]}
              />
            </Field>
            <Field id="motd" label="Message of the day" envKey="MOTD" hint="Shown under the name in the multiplayer list.">
              <TextInput id="motd" value={s.motd} maxLength={120} onChange={(e) => set({ motd: e.target.value })} aria-describedby="motd-hint" />
            </Field>
            <Field id="icon" label="Server icon link" optional envKey="ICON" error={touched.icon ? iconErr : null} hint="A direct link to a square PNG or JPG, downloaded once. Avoid wiki images (Fandom) and Discord links: those sites block the download, and then the server does not start.">
              <TextInput id="icon" type="url" placeholder="https://…/icon.png" value={s.iconUrl} onChange={(e) => set({ iconUrl: e.target.value })} onBlur={() => touch("icon")} aria-invalid={touched.icon && !!iconErr} aria-describedby={describedBy("icon", { hint: true, error: touched.icon ? iconErr : null })} />
            </Field>
            <ServerListPreview
              name={state.serverName} motd={s.motd} icon={iconErr ? "" : s.iconUrl} players={s.maxPlayers}
              failed={!!badIcon && badIcon === s.iconUrl} onFailed={() => setBadIcon(s.iconUrl)}
            />
            <div role="status">{notes("icon")}</div>
          </Column>
        </SettingsRow>

        <SettingsRow title="Advanced" summary={advancedSummary(state, builder.gamePort)} changed={changedSettings(state, ADVANCED).length} problem={!!portErr} review={warnings("storage").length}>
          <Column>
            <Field id="port" label="Port" envKey="ports" error={portErr} hint={builder.gamePort === "elsewhere"
              ? "Another container in your file sets the port. Changing it here has no effect."
              : builder.gamePort === "none"
                ? "Your file does not open this port: only other containers, such as a proxy, reach the server. Another number here opens it."
                : s.port === 25565
                  ? "Keep 25565: Minecraft uses it when the address has no port. Change it only if another server on that computer uses it."
                  : `Players add :${s.port} after the address.`}>
              <TextInput
                id="port"
                inputMode="numeric"
                className="max-w-40 font-mono"
                value={port}
                onChange={(e) => {
                  setPort(e.target.value);
                  set({ port: readPort(e.target.value) });
                }}
                aria-invalid={!!portErr}
                aria-describedby={describedBy("port", { hint: true, error: portErr })}
              />
            </Field>
            <Field
              id="storage"
              label="Where the world is stored"
              envKey="volumes"
              hint={mount !== "./data" && mount !== "mc-data" ? `Your server keeps it in ${mount}, and so does the new file.` : s.storage === "folder" ? "A data folder next to docker-compose.yml: easy to find and copy." : "Storage that Docker looks after, instead of a normal folder. Best on Windows and on a NAS."}
            >
              <Segmented
                labelledBy="storage-label"
                value={s.storage}
                onChange={(storage) => set({ storage })}
                options={[
                  { value: "folder", label: "Folder next to the file" },
                  { value: "volume", label: "Docker volume" },
                ]}
              />
            </Field>
            {notes("storage")}
            {s.backups && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="backup-interval" label="How often to back up" envKey="BACKUP_INTERVAL">
                  <Select id="backup-interval" value={s.backupInterval} onChange={(e) => set({ backupInterval: e.target.value })}>
                    {!BACKUP_INTERVALS.some((b) => b.value === s.backupInterval) && <option value={s.backupInterval}>Every {s.backupInterval}</option>}
                    {BACKUP_INTERVALS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
                  </Select>
                </Field>
                <Field id="backup-keep" label="Keep backups for" envKey="PRUNE_BACKUPS_DAYS">
                  <NumberField id="backup-keep" value={s.backupKeepDays} min={1} max={90} unit={s.backupKeepDays === 1 ? "day" : "days"} onChange={(backupKeepDays) => set({ backupKeepDays })} />
                </Field>
              </div>
            )}
            <Field id="view-distance" label="View distance" envKey="VIEW_DISTANCE" hint="How far players see, in chunks. A lower number needs less memory and processor.">
              <NumberField id="view-distance" value={s.viewDistance} min={3} max={32} unit="chunks" onChange={(viewDistance) => set({ viewDistance })} describedBy="view-distance-hint" />
            </Field>
            <Field id="sim-distance" label="Simulation distance" envKey="SIMULATION_DISTANCE" hint="How far crops grow and machines run around each player.">
              <NumberField id="sim-distance" value={s.simulationDistance} min={3} max={32} unit="chunks" onChange={(simulationDistance) => set({ simulationDistance })} describedBy="sim-distance-hint" />
            </Field>
          </Column>
          <Column>
            <Toggle id="online" label="Online mode" hint="Checks every account with Mojang. When it is off, anyone can join with any name, even yours." checked={s.onlineMode} onChange={(onlineMode) => set({ onlineMode })} envKey="ONLINE_MODE" />
            <Toggle id="flight" label="Allow flight" hint="Keep it on with mods. Some mods move players in ways that look like flying, and the server would kick them." checked={s.allowFlight} onChange={(allowFlight) => set({ allowFlight })} envKey="ALLOW_FLIGHT" />
            <Toggle id="command-blocks" label="Command blocks" hint="Blocks that run commands. Some adventure maps need them." checked={s.commandBlocks} onChange={(commandBlocks) => set({ commandBlocks })} envKey="ENABLE_COMMAND_BLOCK" />
            <Field id="spawn-protection" label="Spawn protection" envKey="SPAWN_PROTECTION" hint="Only admins can build this close to the spawn point. 0 turns it off.">
              <NumberField id="spawn-protection" value={s.spawnProtection} min={0} max={64} unit={s.spawnProtection === 1 ? "block" : "blocks"} onChange={(spawnProtection) => set({ spawnProtection })} describedBy="spawn-protection-hint" />
            </Field>
            <Field id="timezone" label="Time zone" optional envKey="TZ" hint="For the times in the server's log. Example: America/New_York.">
              <TextInput id="timezone" className="font-mono" value={s.timezone} onChange={(e) => set({ timezone: e.target.value })} aria-describedby="timezone-hint" />
            </Field>
          </Column>
        </SettingsRow>
      </div>
    </div>
  );
}
