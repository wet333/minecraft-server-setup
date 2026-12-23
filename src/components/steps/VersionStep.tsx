import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronDown, Loader2, MemoryStick, MonitorCheck, RefreshCw, Search, Sparkles, Terminal } from "lucide-react";
import type { Builder } from "../../hooks/useBuilder";
import { STEPS } from "../../lib/content";
import { neededMemory } from "../../lib/guide";
import type { GameVersion } from "../../lib/modrinth";
import type { SelectedMod } from "../../lib/state";
import { plural } from "../../lib/text";
import { Button, Dialog, TextInput, Toggle, buttonClass, cx, useToast } from "../ui/core";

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

  // The version is already chosen on arrival, so the full list stays closed until someone asks for
  // it, or until picked mods do not fit and the counts on each version are what helps.
  const { total } = compatibility;
  const misfits = compatibility.unsupported(state.mcVersion).length;
  const [picked, setPicked] = useState<boolean | null>(null);
  const open = picked ?? (misfits > 0 || !!versionsError);
  const toggleRef = useRef<HTMLButtonElement>(null);

  const noneFits = compatibility.ready && !best ? (total === 1 ? " No stable version does." : " No single version fits them all.") : "";
  const note = showCounts
    ? misfits
      ? (total === 1 ? "The mod you picked has no build for it." : `${misfits} of your ${total} mods ${misfits === 1 ? "has" : "have"} no build for it.`) + noneFits
      : compatibility.failed
        ? "Could not check every mod you picked."
        : !compatibility.ready
          ? "Checking which of your mods fit…"
          : `Works with ${total === 1 ? "the mod" : `all ${total} mods`} you picked.`
    : state.mcVersion === latest
      ? "The newest stable release. You can change it later; your mods follow."
      : "You can change it later; your mods follow.";
  const risks = builder.issues.filter((i) => i.tab === "version" && i.level === "warning");
  const needs = [
    { icon: MonitorCheck, text: "A computer that stays on while people play" },
    { icon: MemoryStick, text: `About ${neededMemory(state.server.memory)} GB of free memory on it` },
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

  return (
    <div>
      <StepHeader id="version" />

      <div className={cx("grid gap-4", !showCounts && "@2xl:grid-cols-2")}>
        <section aria-labelledby="your-version" className={cx("pixel flex flex-col gap-4 card p-4 sm:p-6", showCounts && "sm:flex-row sm:items-center sm:justify-between")}>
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
          <div className="flex flex-wrap gap-2 sm:shrink-0">
            {suggested && suggested !== state.mcVersion && (
              <Button onClick={() => (choose(suggested), toggleRef.current?.focus())}>
                <Sparkles aria-hidden className="h-4 w-4 text-copper-ink" /> Use {suggested}
                <span className="font-normal text-muted">{!showCounts ? "· newest" : total === 1 ? "· fits your mod" : "· fits all your mods"}</span>
              </Button>
            )}
            <button
              ref={toggleRef}
              id="choose-version"
              type="button"
              aria-expanded={open}
              aria-controls="version-list"
              onClick={() => setPicked(!open)}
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

      <section id="version-list" hidden={!open} aria-labelledby="all-versions" className="pixel mt-6 card p-4 sm:p-6">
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
              <AlertTriangle aria-hidden className="h-4 w-4" /> <span className="min-w-0 flex-1 basis-56">Could not load the versions from Fabric. {versionsError}</span>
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
        description={`${pending?.affected.length} of your ${plural(total, "mod")} ${pending?.affected.length === 1 ? "has" : "have"} no build for this version.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPending(null)}>Cancel</Button>
            <Button variant="danger" onClick={() => switchWithout(pending!.version, pending!.affected)}>Remove {them}</Button>
            <Button variant="primary" onClick={() => (actions.setVersion(pending!.version), setPending(null))}>Keep {them}, left out</Button>
          </>
        }
      >
        <ul className="flex flex-col gap-1.5">
          {pending?.affected.map((m) => <li key={m.projectId} className="font-semibold">{m.title}</li>)}
        </ul>
        <p className="mt-4 text-sm text-muted">
          Kept mods stay in your inventory but are not installed until you pick a version they support. Back up your world before
          changing the version of an existing server.
        </p>
      </Dialog>
    </div>
  );
}
