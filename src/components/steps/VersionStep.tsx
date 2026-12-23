import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronDown, Gamepad2, Link2, Loader2, MemoryStick, MonitorCheck, RefreshCw, RotateCcw, Search, Sparkles, Terminal } from "lucide-react";
import type { Builder } from "../../hooks/useBuilder";
import { STEPS } from "../../lib/content";
import { detectOs } from "../../lib/download";
import { blocksGone, hasRun, nameOf } from "../../lib/existing";
import { neededMemory } from "../../lib/guide";
import type { GameVersion } from "../../lib/modrinth";
import type { SelectedMod, TabId } from "../../lib/state";
import { listNames, plural } from "../../lib/text";
import { Button, Dialog, TextInput, Toggle, buttonClass, cx, focusField, useToast } from "../ui/core";

// The first step shown after page load keeps the browser's natural focus; later steps take it.
let firstStepShown = false;

/** `brief` leaves the explanation out on phones, where the step itself needs the first screen. */
export function StepHeader({ id, brief }: { id: string; brief?: boolean }) {
  const index = STEPS.findIndex((s) => s.id === id);
  const step = STEPS[index];
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (firstStepShown) heading.current?.focus({ preventScroll: true });
    firstStepShown = true;
  }, [id]);
  return (
    <div className="mb-6">
      <p className="font-mono text-xs tracking-wider text-faint uppercase">Step {index + 1} of {STEPS.length}</p>
      <h1 ref={heading} tabIndex={-1} className="display-heading mt-1 text-[clamp(28px,4vw,40px)] leading-[1.1] font-semibold focus:outline-none">{step.title}</h1>
      <p className={cx("mt-2 max-w-2xl text-muted", brief && "max-sm:hidden")}>{step.lead}</p>
    </div>
  );
}

const TOGGLE_ID = "choose-version";
const LIST_ID = "version-list";
/** Says why next to what it does, so on a narrow screen it takes two lines. */
const LONG_BUTTON = "h-auto min-h-11 max-w-full flex-wrap py-1.5";

/** Shows the list of versions, from another step. */
export function goToVersions(goTo: (tab: TabId) => void) {
  goTo("version");
  // After the step has rendered.
  setTimeout(() => {
    const toggle = document.getElementById(TOGGLE_ID);
    if (toggle?.getAttribute("aria-expanded") === "false") toggle.click();
    focusField(TOGGLE_ID);
  }, 50);
}

/** "1.21.4" -> "1.21.x", "26.3" -> "26.x"; snapshots in their own group. */
function groupKey(v: GameVersion) {
  if (!v.stable) return "Snapshots and pre-releases";
  const [major, minor] = v.version.split(".");
  return major === "1" ? `1.${minor}.x` : `${major}.x`;
}

export function VersionStep({ builder, onImport }: { builder: Builder; onImport: () => void }) {
  const { state, versions, versionsError, compatibility, actions } = builder;
  const [filter, setFilter] = useState("");
  const [pending, setPending] = useState<{ version: string; affected: SelectedMod[] } | null>(null);
  const latest = versions?.find((v) => v.stable)?.version;
  const showCounts = compatibility.total > 0;

  const groups = useMemo(() => {
    const map = new Map<string, GameVersion[]>();
    for (const v of versions ?? []) {
      if (!v.stable && !state.showSnapshots) continue;
      if (filter.trim() && !v.version.includes(filter.trim())) continue;
      map.set(groupKey(v), [...(map.get(groupKey(v)) ?? []), v]);
    }
    return [...map.entries()];
  }, [versions, state.showSnapshots, filter]);

  // Highest stable version that every picked mod supports.
  const best = useMemo(() => {
    if (!compatibility.ready) return null;
    return versions?.find((v) => v.stable && compatibility.count(v.version) === compatibility.total)?.version ?? null;
  }, [versions, compatibility]);

  const suggested = showCounts ? best : latest;
  // A world cannot go back once a newer version has opened it, so the way back to the server's own is never far.
  const server = state.deployed;
  const own = server?.mcVersion && server.mcVersion !== state.mcVersion ? server.mcVersion : null;

  // The version is already chosen on arrival, so the full list stays closed until someone asks for
  // it, or until picked mods do not fit and the counts on each version are what helps.
  const { total } = compatibility;
  const misfits = compatibility.unsupported(state.mcVersion).length;
  const [picked, setPicked] = useState<boolean | null>(null);
  const open = picked ?? (misfits > 0 || !!versionsError);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const toggleList = () => {
    setPicked(!open);
    // Where it opens below the screen, the button would seem to do nothing.
    if (!open) setTimeout(() => {
      const list = document.getElementById(LIST_ID);
      if (list && list.getBoundingClientRect().top > innerHeight - 200) list.scrollIntoView({ block: "start" });
    }, 50);
  };

  /** "3 of your 5 mods do not support" */
  const without = (n: number) =>
    total === 1 ? "The mod you picked does not support" : n === total ? `None of your ${total} mods supports` : `${n} of your ${total} mods ${n === 1 ? "does" : "do"} not support`;
  const noneFits = compatibility.ready && !best ? (total === 1 ? " No full release of Minecraft works with it." : " No single version works with all of them.") : "";
  const note = showCounts
    ? misfits
      ? `${without(misfits)} it.${noneFits}`
      : compatibility.failed
        ? "Could not check every mod you picked."
        : !compatibility.ready
          ? "Checking which of your mods support it…"
          : `Works with ${total === 1 ? "the mod" : total === 2 ? "both mods" : `all ${total} mods`} you picked.`
    : `${state.mcVersion === latest ? "The newest release. Some mods are not ready for it yet. " : ""}You can still change it after you pick mods.`;
  const risks = builder.issues.filter((i) => i.tab === "version" && i.level === "warning");
  const memory = neededMemory(state.server.memory);
  const [onPhone] = useState(() => detectOs() === null);
  const needs = [
    ...(onPhone ? [{ icon: Link2, text: "You can set it up on this device. The last step gives you a link to open it on the computer that will run the server." }] : []),
    { icon: Gamepad2, text: "Minecraft Java Edition for every player. Bedrock (consoles, phones, tablets) cannot join." },
    { icon: MonitorCheck, text: "A computer that stays on while people play" },
    // On Windows, Docker gets half of the memory.
    { icon: MemoryStick, text: state.host === "windows" ? `At least ${2 * memory} GB of memory (RAM) in that PC, more if you also play on it` : `About ${memory} GB of free memory on it` },
    { icon: Terminal, text: "Docker, a free app that runs the server. The kit explains how to install it." },
  ];

  const choose = (version: string) => {
    if (version === state.mcVersion) return;
    const affected = compatibility.unsupported(version);
    if (affected.length) setPending({ version, affected });
    else actions.setVersion(version);
  };
  const toast = useToast();
  const switchWithout = (version: string, mods: SelectedMod[]) => {
    const undo = actions.setVersion(version, mods.map((m) => m.projectId));
    setPending(null);
    toast({ message: `Switched to ${version} and removed ${plural(mods.length, "mod")}.`, action: { label: "Undo", onClick: undo } });
  };
  const chooseFromList = (version: string) => {
    // It must not vanish under the pointer once the mods fit.
    setPicked(true);
    choose(version);
  };

  const them = pending?.affected.length === 1 ? "it" : "them";
  const onServer = pending && server ? pending.affected.filter((m) => server.mods.some((x) => x.id === m.projectId)).map((m) => m.title) : [];

  return (
    <div>
      <StepHeader id="version" />

      <div className={cx("grid gap-4", !showCounts && "@2xl:grid-cols-2")}>
        <section aria-labelledby="your-version" className={cx("pixel flex flex-col gap-4 card p-4 sm:p-6", showCounts && "@4xl:flex-row @4xl:items-center @4xl:justify-between")}>
          <div className="min-w-0">
            <h2 id="your-version" className="text-sm font-semibold text-muted">Minecraft version</h2>
            {state.mcVersion ? (
              <p className="display-heading mt-1 text-4xl font-semibold text-ink">{state.mcVersion}</p>
            ) : versionsError ? (
              <p className="mt-1 text-muted">The version list did not load. Try again below.</p>
            ) : (
              <p className="mt-1 flex items-center gap-2 text-muted"><Loader2 aria-hidden className="h-4 w-4 animate-spin" /> Finding the newest version…</p>
            )}
            {state.mcVersion && (
              <p className={cx("mt-1 text-sm", misfits || (showCounts && compatibility.failed) ? "text-gold" : "text-muted")}>
                {note}{" "}
                {showCounts && compatibility.failed && (
                  <button type="button" className={buttonClass("link", "sm", "text-sm")} onClick={() => (actions.retryCompatibility(), toggleRef.current?.focus())}>
                    {misfits ? "Some could not be checked. Try again" : "Try again"}
                  </button>
                )}
              </p>
            )}
            {risks.map((risk) => (
              <p key={risk.message} role="status" className="mt-2 flex items-start gap-2 text-sm text-gold">
                <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" /> {risk.message}
              </p>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 @4xl:shrink-0">
            {own ? (
              <Button className={LONG_BUTTON} onClick={() => (choose(own), toggleRef.current?.focus())}>
                <RotateCcw aria-hidden className="h-4 w-4 text-copper-ink" /> Go back to {own}
                <span className="font-normal text-muted">· {server!.imported || hasRun(state) ? "your server's version" : "as in your earlier kit"}</span>
              </Button>
            ) : suggested && suggested !== state.mcVersion && (
              <Button className={LONG_BUTTON} onClick={() => (choose(suggested), toggleRef.current?.focus())}>
                <Sparkles aria-hidden className="h-4 w-4 text-copper-ink" /> Use {suggested}
                <span className="font-normal text-muted">{!showCounts ? "· newest" : total === 1 ? "· works with your mod" : "· works with all your mods"}</span>
              </Button>
            )}
            <button
              ref={toggleRef}
              id={TOGGLE_ID}
              type="button"
              aria-expanded={open}
              aria-controls={LIST_ID}
              onClick={toggleList}
              className={buttonClass()}
            >
              {open ? "Hide other versions" : "Choose another version"}
              <ChevronDown aria-hidden className={cx("h-4 w-4 transition-transform", open && "rotate-180")} />
            </button>
          </div>
        </section>
        {!showCounts && (
          <section aria-labelledby="needs" className="pixel border-2 border-dashed border-line p-4 sm:p-6">
            <h2 id="needs" className="text-sm font-semibold text-muted">What you will need</h2>
            <ul className="mt-2 flex flex-col gap-1.5 text-sm text-muted">
              {needs.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-start gap-2"><Icon aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-copper-ink" /> {text}</li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <p className="mt-4 text-sm text-muted">
        Already running a server?{" "}
        <button type="button" onClick={onImport} className={buttonClass("link", "sm", "text-sm")}>Import its docker-compose.yml</button>
      </p>

      <section id={LIST_ID} hidden={!open} aria-labelledby="all-versions" className="pixel mt-6 card p-4 sm:p-6">
        <div className="flex flex-col gap-3">
          <h2 id="all-versions" className="text-lg font-semibold">All versions</h2>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
            <div className="relative sm:w-56">
              <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-faint" />
              <label htmlFor="version-filter" className="sr-only">Filter versions</label>
              <TextInput id="version-filter" placeholder="Filter, e.g. 1.21" value={filter} onChange={(e) => setFilter(e.target.value)} className="pl-9" />
            </div>
            <div>
              <Toggle id="snapshots" label="Show snapshots" checked={state.showSnapshots} onChange={actions.setShowSnapshots} />
            </div>
          </div>
        </div>
        {showCounts && compatibility.ready && (
          <p className="mt-3 text-sm text-muted">
            {total === 1 ? "1/1 marks the versions your mod supports." : `The number on each version is how many of your ${total} mods support it.`}
          </p>
        )}

        <div className="mt-4 flex flex-col gap-5">
          {versionsError && (
            <div role="alert" className="pixel flex flex-wrap items-center gap-3 bg-redstone-soft p-3 text-sm text-redstone">
              <AlertTriangle aria-hidden className="h-4 w-4" /> <span className="min-w-0 flex-1 basis-56">The versions did not load. {versionsError}</span>
              <Button size="sm" onClick={() => (setPicked(true), actions.retryVersions(), toggleRef.current?.focus({ preventScroll: true }))}><RefreshCw aria-hidden className="h-4 w-4" /> Try again</Button>
            </div>
          )}
          {!versions && !versionsError && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-2" aria-busy="true" aria-label="Loading versions">
              {Array.from({ length: 12 }, (_, i) => <div key={i} className="pixel skeleton h-11" />)}
            </div>
          )}
          {versions && groups.length === 0 && <p className="text-muted">No versions match “{filter}”.</p>}
          {groups.map(([group, items]) => (
            // Not a radio group: a choice can open a question first, so the arrow keys must not choose.
            <div key={group} role="group" aria-label={group}>
              <h3 className="mb-2 font-mono text-[13px] text-faint">{group}</h3>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(118px,1fr))] gap-2">
                {items.map((v) => {
                  const selected = v.version === state.mcVersion;
                  const count = showCounts && compatibility.ready ? compatibility.count(v.version) : null;
                  const full = count === compatibility.total;
                  return (
                    <button
                      key={v.version}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => chooseFromList(v.version)}
                      className={cx(
                        "pixel flex h-11 items-center justify-between gap-1 px-2.5 font-mono text-[15px] transition",
                        selected ? "btn-selected" : "btn-secondary",
                      )}
                    >
                      <span>{v.version}{v.version === latest && <span className="sr-only">, latest release</span>}</span>
                      {count !== null ? (
                        <span className={cx("text-[11px] font-bold", selected ? "" : full ? "text-emerald" : count === 0 ? "text-redstone" : "text-gold")}>
                          {count}/{compatibility.total}<span className="sr-only"> mods</span>
                        </span>
                      ) : (
                        v.version === latest && <span aria-hidden className={cx("text-[11px] font-bold", selected ? "" : "text-copper-ink")}>new</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>

      <Dialog
        open={!!pending}
        onClose={() => setPending(null)}
        title={`Switch to ${pending?.version}?`}
        description={`${without(pending?.affected.length ?? 0)} this version.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPending(null)}>Cancel</Button>
            <Button variant="danger" onClick={() => switchWithout(pending!.version, pending!.affected)}>Switch and remove {them}</Button>
            <Button variant="primary" onClick={() => (actions.setVersion(pending!.version), setPending(null))}>Switch and keep {them}</Button>
          </>
        }
      >
        <ul className="flex flex-col gap-1.5">
          {pending?.affected.map((m) => <li key={m.projectId} className="font-semibold">{m.title}</li>)}
        </ul>
        <p className="mt-4 text-sm text-muted">
          {total === 1 || pending?.affected.length === 1 ? "If you keep it, it stays in your inventory, but is not installed until you pick a version it supports." : "If you keep them, they stay in your inventory, but are not installed until you pick a version they support."}
          {onServer.length > 0 && ` ${nameOf(server!, state)} has ${listNames(onServer)}. ${blocksGone(onServer)}`}
          {server && " Back up the world before you update the server."}
        </p>
      </Dialog>
    </div>
  );
}
