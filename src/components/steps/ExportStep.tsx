import { useEffect, useState } from "react";
import { BookOpen, Check, ChevronRight, Circle, FileArchive, FileCode2, Link2, Loader2, Package } from "lucide-react";
import type { Builder } from "../../hooks/useBuilder";
import { prefersReducedMotion } from "../../hooks/useOptions";
import { BACKUP_INTERVALS, EULA_URL } from "../../lib/content";
import { hostPort } from "../../lib/compose";
import { detectOs } from "../../lib/download";
import { FRIEND_STEPS } from "../../lib/guide";
import { hasRun, isHandedOut, needsUpdate, stepsToUpdate } from "../../lib/existing";
import { kitNames } from "../../lib/kit";
import type { BuilderState, Deployed, TabId } from "../../lib/state";
import { storageName } from "../../lib/settings";
import { listNames, plural } from "../../lib/text";
import { Button, CodeBlock, Linkify, buttonClass, cx, focusField } from "../ui/core";
import { Slot } from "../ui/slot";
import { IssueNotice, type IssueActions } from "./IssueList";
import { StepHeader } from "./VersionStep";

const CRAFTED_KEY = "composter:crafted";

/** Where focus goes when the compose file cannot be handed out yet. */
export const PROBLEMS_ID = "export-problems";
export const EULA_ID = "eula";
/** The steps to update a server that already runs. */
export const UPDATE_ID = "update-title";
/** What went wrong with the kit. */
export const FAILURE_ID = "kit-failure";

/** A download in progress, with the text its button shows (e.g. "Downloading mods 3/12…"). */
export type Busy = { kind: "kit" | "players"; label: string } | null;
/** A download that failed, until the next one starts. */
export type Failure = { kind: "kit" | "players"; message: string } | null;

/** For a button that starts a download: the one that is working keeps the focus and stays readable, the other waits. */
export const busyProps = (busy: Busy, kind: "kit" | "players") => ({
  disabled: !!busy && busy.kind !== kind,
  "aria-disabled": busy?.kind === kind || undefined,
});

export function FailureNote({ failure, kind }: { failure: Failure; kind: "kit" | "players" }) {
  // Without a role: the toast has said it already.
  return failure?.kind === kind && <p id={kind === "kit" ? FAILURE_ID : undefined} className="pixel mt-3 w-full bg-redstone-soft px-3 py-2 text-sm text-redstone">{failure.message}</p>;
}

/** How to use the new file on a server that already runs. Open for imported servers; one line after a first download. */
function UpdateServer({ server, state, onDownloadCompose, onNewServer, onUpdated, onTold }: {
  server: Deployed;
  state: BuilderState;
  onDownloadCompose: () => void;
  onNewServer: () => void;
  onUpdated: () => void;
  /** Friends heard about the step with this title, or not after all. */
  onTold: (title: string) => void;
}) {
  const told = (title: string) => state.guideDone.includes(`update:${title}`);
  return (
    <details open={server.imported || !!state.pending} className="group pixel card p-4 sm:px-6">
      <summary id={UPDATE_ID} className="flex cursor-pointer list-none items-center gap-2 font-semibold max-sm:py-2.5">
        <ChevronRight aria-hidden className="h-4 w-4 shrink-0 transition-transform group-open:rotate-90" />
        {server.imported || state.pending ? "Update your server" : "Is the server you downloaded before running? Update it"}
      </summary>
      <ol className="mt-4 grid grid-cols-1 gap-4 @4xl:grid-cols-2">
        {stepsToUpdate(server, state).map((step, i) => (
          <li key={step.title} className="min-w-0">
            <h3 className="font-semibold">{i + 1}. {step.title}</h3>
            <p className="mt-0.5 text-sm text-muted"><Linkify text={step.body} /></p>
            {step.caution && <p className="mt-1 text-sm text-gold"><Linkify text={step.caution} /></p>}
            {step.code && <div className="mt-2"><CodeBlock code={step.code} /></div>}
            {step.title === "Replace docker-compose.yml" && (
              <Button size="sm" className="mt-2" onClick={onDownloadCompose}><FileCode2 aria-hidden className="h-4 w-4" /> Download docker-compose.yml</Button>
            )}
            {/* Until it is said, the next updates count these changes again. */}
            {Object.values(FRIEND_STEPS).includes(step.title) && isHandedOut(state) && (
              <Button size="sm" className="mt-2" aria-pressed={told(step.title)} onClick={() => onTold(step.title)}>
                {told(step.title) ? <Check aria-hidden className="h-4 w-4 text-emerald" /> : <Circle aria-hidden className="h-4 w-4 text-faint" />} My friends know
              </Button>
            )}
          </li>
        ))}
      </ol>
      {state.pending && (
        <div className="pixel mt-4 flex flex-wrap items-center gap-3 bg-copper-soft px-3 py-2 text-sm">
          <p className="min-w-56 flex-1">You have the new file. The warnings and steps here stay until your server runs it.</p>
          <Button size="sm" onClick={onUpdated}><Check aria-hidden className="h-4 w-4" /> It runs the new file</Button>
        </div>
      )}
      <p className="mt-4 text-sm text-muted">
        Not for that server?{" "}
        <button type="button" className={buttonClass("link", "sm", "text-sm")} onClick={onNewServer}>Set up a new one</button>
      </p>
    </details>
  );
}

export function ExportStep({ builder, busy, failure, eulaError, onDownloadKit, onDownloadCompose, onDownloadPlayerMods, onShowGuide, onShare, onOpenMod, onRemoveMod, onNewServer, onUpdated }: {
  builder: Builder;
  busy: Busy;
  failure: Failure;
  /** Someone tried to take the compose file without accepting the EULA. */
  eulaError: boolean;
  onDownloadKit: () => void;
  onDownloadCompose: () => void;
  onDownloadPlayerMods: () => void;
  onShowGuide: () => void;
  onShare: () => void;
  onOpenMod: (id: string) => void;
  onRemoveMod: (id: string, title: string) => void;
  /** The setup is not for the server it came from. */
  onNewServer: () => void;
  /** The running server got the last file. */
  onUpdated: () => void;
}) {
  const { state, actions, issues, friends, kit, serverProjects, serverModCount, vanillaOk, ports } = builder;
  const [onPhone] = useState(() => detectOs() === null);
  const errors = issues.filter((i) => i.level === "error" && !i.pending);
  const pending = issues.filter((i) => i.pending);
  const warnings = issues.filter((i) => i.level === "warning");
  const [craft] = useState(() => {
    try {
      if (sessionStorage.getItem(CRAFTED_KEY) || prefersReducedMotion()) return false;
      sessionStorage.setItem(CRAFTED_KEY, "1");
      return true;
    } catch {
      return false;
    }
  });
  const names = kitNames(state);

  // GOV.UK pattern: when there is something to fix, the summary takes focus so it is read first.
  useEffect(() => {
    if (errors.length) document.getElementById(PROBLEMS_ID)?.focus();
    // Only on arrival at this step, not on every edit.
  }, []);

  const fix = (tab: TabId, field?: string) => {
    actions.goTo(tab);
    if (field) setTimeout(() => focusField(field), 50);
  };

  const issueActions: IssueActions = {
    onFix: fix,
    onOpenMod,
    // These buttons go away with the problem; keep the keyboard on this page.
    onRemoveMod: (id, title) => {
      onRemoveMod(id, title);
      document.getElementById("kit-title")?.focus();
    },
    onRetry: (ids) => {
      ids.forEach(actions.retryMod);
      document.getElementById("kit-title")?.focus();
    },
  };

  const pickedForPlayers = friends.needed.filter((p) => state.mods.some((m) => m.projectId === p.projectId)).length;
  const withLibraries = (picked: number, all: number) => (all === picked ? plural(all, "mod") : `${all} (${picked} picked + ${plural(all - picked, "library", "libraries")})`);
  const interval = BACKUP_INTERVALS.find((b) => b.value === state.server.backupInterval)?.label.toLowerCase() ?? `every ${state.server.backupInterval}`;
  /**
   * For a server that is imported or waits for its file it is the main thing here; otherwise it is for later, after the kit.
   * Decided on arrival: its own buttons change the answer, and must not move away from under the pointer.
   */
  const [updating] = useState(() => !!state.deployed && (state.deployed.imported || !!state.pending));
  const update = state.deployed && (
    <UpdateServer
      server={state.deployed}
      state={state}
      onUpdated={() => {
        onUpdated();
        document.getElementById(UPDATE_ID)?.focus();
      }}
      onTold={(title) => actions.tickGuide(`update:${title}`)}
      onDownloadCompose={onDownloadCompose}
      onNewServer={() => {
        onNewServer();
        document.getElementById("kit-title")?.focus();
      }}
    />
  );

  const rows: { label: string; value: string; tab: TabId; field?: string }[] = [
    { label: "Minecraft", value: `${state.mcVersion || "—"} · Fabric loader ${state.loaderVersion || "latest"}`, tab: "version", field: "choose-version" },
    {
      label: "Server mods",
      value: serverProjects.length
        ? withLibraries(serverModCount, serverProjects.length)
        : "None: a plain Fabric server",
      tab: "mods",
    },
    {
      label: "Players need",
      value: vanillaOk
        ? `Nothing: plain Minecraft works${friends.extra.length ? `. Recommended: ${listNames(friends.extraNames)}` : ""}`
        : `${withLibraries(pickedForPlayers, friends.needed.length)}, in a folder they copy into Minecraft${friends.extra.length ? `, with ${friends.extra.length} more recommended` : ""}`,
      tab: "mods",
    },
    { label: "Admin", value: state.server.ops.trim() || (state.carried ? "As on your server" : "Nobody yet"), tab: "server", field: "ops" },
    { label: "Memory", value: state.carried?.memory && !state.auto.memory && state.server.memory === state.carried.server.memory ? `${state.carried.memory}, as in your file` : `${state.server.memory} GB${state.auto.memory ? ", set automatically" : ""}`, tab: "server", field: "memory" },
    { label: "Port", value: Number.isFinite(state.server.port) ? [`${state.server.port}/tcp`, ...ports.map((p) => `${hostPort(p.port)} for ${p.label}`)].join(", ") : "Missing", tab: "server", field: "port" },
    { label: "Who can join", value: state.server.whitelistEnabled ? "Only listed players" : "Anyone with the address", tab: "server", field: "access" },
    {
      label: "Storage",
      value: `${storageName(state)}${state.server.backups ? `, backups ${interval}` : ", no automatic backups"}`,
      tab: "server",
      field: "storage",
    },
  ];

  return (
    <div>
      <StepHeader id="export" />

      <IssueNotice level="error" id={PROBLEMS_ID} issues={errors} {...issueActions} />

      <div role="status">
        {pending.map((i) => (
          <p key={i.message} className="mb-5 flex items-center gap-2 text-sm text-muted"><Loader2 aria-hidden className="h-4 w-4 animate-spin" /> {i.message}</p>
        ))}
      </div>

      <IssueNotice level="warning" issues={warnings} {...issueActions} />

      {updating && update && <div className="mb-5">{update}</div>}

      {/* The kit comes first so phones show the download without scrolling past the summary. */}
      <div className="grid grid-cols-1 gap-5 @4xl:grid-cols-2">
        <section aria-labelledby="kit-title" className="pixel flex flex-col card p-4 sm:p-6">
          <h2 id="kit-title" tabIndex={-1} className="text-lg font-semibold focus:outline-none">
            {kit !== "current"
              ? "Your server kit"
              : `Kit downloaded. Next: ${needsUpdate(state) ? "update your server" : hasRun(state) ? "join it and let friends in" : "start your server"}`}
          </h2>
          {kit === "old" && <p className="pixel mt-3 bg-copper-soft px-3 py-2 text-sm">Changed since your last kit. Download it again to get the changes.</p>}
          {onPhone && kit !== "current" && (
            <div className="pixel mt-3 flex flex-wrap items-center gap-3 bg-teal-soft px-3 py-2 text-sm">
              <p className="min-w-48 flex-1">The kit has to run on a computer. Open this setup there with a link.</p>
              <Button size="sm" onClick={onShare}><Link2 aria-hidden className="h-4 w-4" /> Copy link for your computer</Button>
            </div>
          )}
          <div className="mt-4 flex items-center gap-4">
            <Slot size="lg" className="h-16 w-16" aria-hidden>
              <FileArchive className={cx("h-8 w-8 text-copper-ink", craft && "anim-crafted")} />
            </Slot>
            <div className="min-w-0">
              <p className="font-mono text-sm font-semibold break-all">{names.zip}</p>
              <ul className="mt-1 text-sm text-muted">
                <li className="flex items-start gap-1.5"><FileCode2 aria-hidden className="mt-[3px] h-3.5 w-3.5 shrink-0" /> docker-compose.yml, ready to run</li>
                <li className="flex items-start gap-1.5"><BookOpen aria-hidden className="mt-[3px] h-3.5 w-3.5 shrink-0" /> README with steps for every system</li>
                {friends.all.length > 0 && (
                  <li className="flex items-start gap-1.5">
                    <Package aria-hidden className="mt-[3px] h-3.5 w-3.5 shrink-0" /> {names.playersFolder}/ with the {plural(friends.all.length, "mod")} your friends paste into Minecraft
                  </li>
                )}
              </ul>
            </div>
          </div>

          <div className={cx("pixel mt-5 border-2 p-3", eulaError && !state.eulaAccepted ? "border-redstone bg-redstone-soft" : "border-line")}>
            <label className="flex cursor-pointer items-start gap-3">
              <input
                id={EULA_ID}
                type="checkbox"
                checked={state.eulaAccepted}
                onChange={(e) => actions.setEula(e.target.checked)}
                aria-invalid={eulaError && !state.eulaAccepted}
                aria-describedby="eula-help"
                className="mt-1 h-5 w-5 shrink-0 cursor-pointer accent-[var(--copper)]"
              />
              <span>
                <span className="font-semibold">I accept the Minecraft End User License Agreement</span>
                <span id="eula-help" className="block text-sm text-muted">
                  Every Minecraft server must agree to it.{" "}
                  <a href={EULA_URL} target="_blank" rel="noreferrer" className="text-copper-ink underline underline-offset-2">Read the EULA</a>
                  {eulaError && !state.eulaAccepted && <span className="mt-1 block font-semibold text-redstone">Accept the EULA first; without it the server does not start.</span>}
                </span>
              </span>
            </label>
          </div>

          {/* Once the kit is there, the next thing is running it. Below lg the dock has the main button, always in reach. */}
          {kit === "current" ? (
            <>
              <div className="mt-4 hidden lg:block">
                <Button variant="primary" size="lg" className="w-full" onClick={onShowGuide}><BookOpen aria-hidden className="h-5 w-5" /> Show me the steps</Button>
              </div>
              <Button className="mt-4 w-full lg:mt-2" onClick={onDownloadKit} {...busyProps(busy, "kit")}>
                {busy?.kind === "kit" ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <FileArchive aria-hidden className="h-4 w-4" />}
                <span aria-live="polite">{busy?.kind === "kit" ? busy.label : "Download it again"}</span>
              </Button>
            </>
          ) : (
            <>
              <div className="mt-4 hidden lg:block">
                <Button variant="primary" size="lg" className="w-full" onClick={onDownloadKit} {...busyProps(busy, "kit")}>
                  {busy?.kind === "kit" ? <Loader2 aria-hidden className="h-5 w-5 animate-spin" /> : <FileArchive aria-hidden className="h-5 w-5" />}
                  <span aria-live="polite">{busy?.kind === "kit" ? busy.label : "Download server kit"}</span>
                </Button>
              </div>
              <Button className="mt-4 w-full lg:mt-2" onClick={onShowGuide}>
                <BookOpen aria-hidden className="h-4 w-4" /> How to run it
              </Button>
            </>
          )}
          <FailureNote failure={failure} kind="kit" />
          <details className="group mt-4 text-sm">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 py-1 font-semibold text-muted hover:text-ink max-sm:py-3">
              <ChevronRight aria-hidden className="h-4 w-4 transition-transform group-open:rotate-90" /> Download separately
            </summary>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" onClick={onDownloadCompose}>
                <FileCode2 aria-hidden className="h-4 w-4" /> Only the compose file
              </Button>
              {friends.all.length > 0 && (
                <Button size="sm" onClick={onDownloadPlayerMods} {...busyProps(busy, "players")}>
                  {busy?.kind === "players" ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <Package aria-hidden className="h-4 w-4" />}
                  <span aria-live="polite">{busy?.kind === "players" ? busy.label : "Only the mods for friends"}</span>
                </Button>
              )}
              <FailureNote failure={failure} kind="players" />
            </div>
          </details>
        </section>

        <section aria-labelledby="review-title" className="pixel card p-4 sm:p-6">
          <h2 id="review-title" className="text-lg font-semibold">Check your setup</h2>
          <dl className="mt-3 divide-y-2 divide-line">
            {rows.map((r) => (
              <div key={r.label} className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 py-2.5">
                <dt className="w-full shrink-0 text-sm text-muted sm:w-32">{r.label}</dt>
                <dd className="min-w-0 flex-1 font-semibold">{r.value}</dd>
                <dd>
                  <button type="button" className={buttonClass("link", "sm", "text-sm max-sm:-my-3 max-sm:py-3")} onClick={() => fix(r.tab, r.field)}>
                    Change<span className="sr-only"> {r.label.toLowerCase()}</span>
                  </button>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
      {!updating && update && <div className="mt-5">{update}</div>}
    </div>
  );
}
