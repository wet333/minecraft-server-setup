import { ArrowLeft, ArrowRight, BookOpen, Boxes, FileArchive, FileCode2, Loader2, UserCheck, Users } from "lucide-react";
import type { Builder } from "../../hooks/useBuilder";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { APP_NAME, CONTACT_EMAIL, ISSUES_URL, REPO_URL } from "../../lib/brand";
import { LEGAL_NOTICE, MODRINTH_URL, STEPS } from "../../lib/content";
import { plural } from "../../lib/text";
import { busyProps, type Busy } from "../steps/ExportStep";
import { buttonClass, cx, once, useClearPreviewOn } from "../ui/core";
import { ModIcon, Slot } from "../ui/slot";
import { isChecking, modStatusText, slotBadge, type PanelTab } from "./InventoryPanel";

export function Footer() {
  return (
    // Bottom padding keeps the footer clear of the dock.
    <footer className="mt-16 border-t-2 border-line pb-28">
      <div className="mx-auto flex max-w-[1320px] flex-col gap-3 px-4 pt-6 text-sm text-faint sm:px-6">
        <p className="text-muted">
          {APP_NAME} runs entirely in your browser: no account, no tracking. It saves your setup in this browser as you go. Mod data comes from{" "}
          <a className="text-copper-ink underline underline-offset-2" href={MODRINTH_URL} target="_blank" rel="noreferrer">Modrinth</a>.
        </p>
        <p>{LEGAL_NOTICE}</p>
        <p className="flex flex-wrap gap-x-4 gap-y-1">
          <a className="underline underline-offset-2 hover:text-ink" href={REPO_URL} target="_blank" rel="noreferrer">Source code</a>
          <a className="underline underline-offset-2 hover:text-ink" href={ISSUES_URL} target="_blank" rel="noreferrer">Report a problem</a>
          {CONTACT_EMAIL && (
            <a className="underline underline-offset-2 hover:text-ink" href={`mailto:${CONTACT_EMAIL}`}>Contact</a>
          )}
        </p>
      </div>
    </footer>
  );
}

/** "Back" at the end of each step, naming where it goes. "Next" lives in the dock. */
export function StepNav({ builder }: { builder: Builder }) {
  const index = STEPS.findIndex((s) => s.id === builder.state.tab);
  const prev = STEPS[index - 1];
  if (!prev) return null;
  return (
    <div className="mt-10 border-t-2 border-line pt-6">
      <button type="button" onClick={() => builder.actions.goTo(prev.id)} className={buttonClass("ghost")}>
        <ArrowLeft aria-hidden className="h-4 w-4" /> Back: {prev.label}
      </button>
    </div>
  );
}

/** Where the keyboard goes when the panel that these open is closed. */
export const DOCK_COMPOSE = "dock-compose";
/** The slots go away when the inventory opens beside them, so focus moves here first. */
export const DOCK_INVENTORY = "dock-inventory";
const PLACES = { wide: 9, medium: 5 };

/**
 * Fixed bar at the bottom of every screen, like the game's hotbar: your mods at a glance,
 * the inventory and docker-compose.yml on demand, and the way forward.
 */
export function Dock({ builder, panel, busy, onPanel, onOpenMod, onDownloadKit, onShowGuide }: {
  builder: Builder;
  busy: Busy;
  onDownloadKit: () => void;
  onShowGuide: () => void;
  panel: PanelTab | null;
  onPanel: (tab: PanelTab | null) => void;
  onOpenMod: (id: string) => void;
}) {
  const { state, actions, kit, vanillaOk, unseen } = builder;
  useClearPreviewOn(state.tab);
  const wide = useMediaQuery("(min-width: 64rem)");
  const medium = useMediaQuery("(min-width: 40rem)");
  // On a phone the button with the number of mods does it; with the inventory open the slots would be there twice.
  const slots = medium && !(wide && panel === "inventory");
  const places = wide ? PLACES.wide : PLACES.medium;
  // The last place says how many more there are.
  const shown = state.mods.slice(0, state.mods.length > places ? places - 1 : places);
  const hidden = state.mods.length - shown.length;
  const unchecked = state.mods.filter((m) => m.status === "error").length;
  const leftOut = state.mods.filter((m) => m.status === "incompatible").length;
  const checking = isChecking(state.mods);
  /** One that could not be checked blocks the kit, so it goes first. */
  const trouble = unchecked ? { text: `${unchecked} not checked`, tone: "text-redstone" } : leftOut ? { text: `${leftOut} left out`, tone: "text-gold" } : null;
  // Nothing is known about mods without an answer from Modrinth, or that only the imported file names.
  const players = !vanillaOk ? "Players need mods too" : unchecked ? null : checking ? "Checking your mods…" : unseen.length ? "Some mods not checked" : "Players need no mods";
  const index = STEPS.findIndex((s) => s.id === state.tab);
  const next = STEPS[index + 1];
  const toggle = (tab: PanelTab) => onPanel(panel === tab ? null : tab);

  return (
    <div id="dock" tabIndex={-1} role="region" aria-label="Dock: your mods and the next step" className="focus:outline-none fixed inset-x-0 bottom-0 z-30 h-[var(--dock-h)] border-t-2 border-line bg-chrome/95 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-[1320px] items-center gap-2 px-3 sm:gap-3 sm:px-6">
        {slots && <ul aria-label="Picked mods" className="flex min-w-0 items-center gap-1 overflow-hidden py-1.5 pr-1.5">
          {shown.map((m) => (
            <li key={m.projectId}>
              <Slot
                size="sm"
                badge={slotBadge(m)}
                aria-label={`${m.title}: ${modStatusText(m, state.mcVersion)}. Open details`}
                title={m.title}
                onClick={() => onOpenMod(m.projectId)}
                className="h-10 w-10"
              >
                <ModIcon url={m.iconUrl} className={m.status === "incompatible" ? "opacity-50 grayscale" : undefined} />
              </Slot>
            </li>
          ))}
          {hidden > 0 && (
            <li>
              <Slot size="sm" aria-label={`+${hidden} more mods. Open inventory`} onClick={() => (document.getElementById(DOCK_INVENTORY)?.focus(), onPanel("inventory"))} className="h-10 w-10">
                <span className="font-mono text-xs font-semibold text-muted">+{hidden}</span>
              </Slot>
            </li>
          )}
          {state.mods.length === 0 && (
            <li>
              <Slot size="sm" aria-label="Add mods" onClick={actions.addMore} className="h-10 w-10 text-faint">
                <span aria-hidden className="text-lg">+</span>
              </Slot>
            </li>
          )}
        </ul>}

        <button
          id={DOCK_INVENTORY}
          type="button"
          aria-pressed={panel === "inventory"}
          onClick={() => toggle("inventory")}
          className={cx("pixel flex h-11 min-w-0 items-center gap-2.5 px-2.5 text-left leading-tight transition hover:bg-hover", panel === "inventory" && "bg-hover")}
        >
          <Boxes aria-hidden className={cx("h-4 w-4 shrink-0 max-[359px]:hidden", panel === "inventory" ? "text-copper-ink" : "text-muted")} />
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold">
              <span className="sr-only">Inventory: </span>
              {plural(state.mods.length, "mod")}{trouble && <span className={cx("max-md:hidden", trouble.tone)}>, {trouble.text}</span>}
            </span>
            {trouble && <span className={cx("block truncate text-xs md:hidden", trouble.tone)}>{trouble.text}</span>}
            {players && <span className={cx("items-center gap-1 truncate text-xs max-md:sr-only md:flex", !vanillaOk ? "text-teal" : unseen.length || checking ? "text-muted" : "text-emerald")}>
              {vanillaOk && !unseen.length && !checking ? <UserCheck aria-hidden className="h-3.5 w-3.5" /> : <Users aria-hidden className="h-3.5 w-3.5" />}
              {players}
            </span>}
          </span>
        </button>

        <div className="ml-auto flex shrink-0 items-center gap-1">
          <button
            id={DOCK_COMPOSE}
            type="button"
            aria-pressed={panel === "compose"}
            onClick={() => toggle("compose")}
            className={buttonClass("ghost", "md", cx("px-3", panel === "compose" && "bg-hover text-ink"))}
          >
            <FileCode2 aria-hidden className="h-4 w-4" />
            <span className="sr-only lg:not-sr-only lg:font-mono lg:text-sm">docker-compose.yml</span>
          </button>
          {next && (
            <button type="button" onClick={once(() => actions.goTo(next.id))} className={buttonClass("primary", "md", "ml-1")}>
              Next: {next.label} <ArrowRight aria-hidden className="h-4 w-4" />
            </button>
          )}
          {/* On wide screens the kit card has this button, next to the EULA. */}
          {!next && !wide && (kit === "current" ? (
            <button type="button" onClick={once(onShowGuide)} className={buttonClass("primary", "md", "ml-1")}><BookOpen aria-hidden className="h-4 w-4" /> Show me the steps</button>
          ) : (
            <button type="button" onClick={once(onDownloadKit)} {...busyProps(busy, "kit")} className={buttonClass("primary", "md", "ml-1")}>
              {busy?.kind === "kit" ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <FileArchive aria-hidden className="h-4 w-4" />}
              <span aria-live="polite">{busy?.kind === "kit" ? busy.label.replace("Downloading mods", "Mods") : "Download kit"}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
