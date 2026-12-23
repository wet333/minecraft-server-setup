import { useRef } from "react";
import { BookOpen, Boxes, FileUp, Hammer, Layers, Link2, MoreVertical, RotateCcw, Settings, SlidersHorizontal } from "lucide-react";
import type { Builder } from "../../hooks/useBuilder";
import { APP_NAME, APP_TAGLINE } from "../../lib/brand";
import { STEPS } from "../../lib/content";
import type { TabId } from "../../lib/state";
import { stepStatus } from "../../lib/status";
import { buttonClass, cx } from "../ui/core";
import { Logo } from "../ui/slot";

const ICONS: Record<TabId, typeof Layers> = { version: Layers, mods: Boxes, server: SlidersHorizontal, export: Hammer };

export function Hotbar({ builder, compact }: { builder: Builder; compact?: boolean }) {
  const current = STEPS.findIndex((s) => s.id === builder.state.tab);
  return (
    <nav aria-label="Steps" className={compact ? "w-full" : undefined}>
      <ol className={cx("flex", compact ? "grid grid-cols-4 gap-1.5" : "gap-1")}>
        {STEPS.map((step, i) => {
          const Icon = ICONS[step.id];
          const active = i === current;
          const status = stepStatus(builder.state, builder.issues, step.id);
          return (
            <li key={step.id}>
              <button
                type="button"
                onClick={() => builder.actions.goTo(step.id)}
                aria-current={active ? "step" : undefined}
                className={cx(
                  "pixel group flex items-center text-left transition",
                  compact ? "w-full flex-col gap-1 px-1 py-1" : "gap-2.5 py-1.5 pr-3 pl-1.5 hover:bg-hover",
                  active && !compact && "bg-hover",
                )}
              >
                <span
                  className={cx(
                    "pixel slot relative flex shrink-0 items-center justify-center",
                    compact ? "h-9 w-9" : "h-11 w-11",
                    active && "outline-2 outline-offset-1 outline-copper-line",
                  )}
                >
                  <Icon aria-hidden className={cx("h-5 w-5", active ? "text-copper-ink" : "text-muted")} />
                  <span aria-hidden className="absolute top-0.5 left-1 font-display text-[11px] leading-none font-semibold text-faint">{i + 1}</span>
                  {status.tone && (
                    <span
                      aria-hidden
                      className={cx(
                        "pixel absolute -right-1.5 -bottom-1.5 flex h-[18px] w-[18px] items-center justify-center text-[11px] font-bold text-sig-glyph ring-2 ring-chrome",
                        status.tone === "error" ? "bg-sig-redstone" : "bg-sig-gold",
                      )}
                    >
                      !
                    </span>
                  )}
                </span>
                <span className={cx("min-w-0 leading-tight", compact && "text-center")}>
                  <span className="sr-only">Step {i + 1} of {STEPS.length}: </span>
                  <span className={cx("block font-semibold", compact ? "text-[13px]" : "text-sm", active ? "text-ink" : "text-muted")}>
                    {step.label}
                  </span>
                  {/* Wide enough for "Accept EULA", so the bar does not move when a status changes. */}
                  <span className={compact ? "sr-only" : "block max-w-[110px] truncate font-mono text-xs text-faint xl:min-w-[11ch]"}>{status.text}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function Header({ builder, onShowGuide, onShare, onImport, onOptions, onReset }: {
  builder: Builder;
  onShowGuide: () => void;
  onShare: () => void;
  onImport: () => void;
  onOptions: () => void;
  onReset: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const run = (fn: () => void) => () => {
    menu.current?.hidePopover();
    fn();
  };
  return (
    // Below lg the first row scrolls away and the steps stay.
    <header className="sticky -top-16 z-30 [@media(max-height:30rem)]:static lg:top-0 border-b-2 border-line bg-chrome/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1320px] items-center gap-3 px-4 sm:px-6 lg:h-[4.75rem]">
        <a href="#version" onClick={(e) => (e.preventDefault(), builder.actions.goTo("version"))} className="flex shrink-0 items-center gap-2.5">
          <Logo className="h-8 w-8" />
          <span className="leading-none">
            <span className="display-heading block text-[22px] font-semibold">{APP_NAME}</span>
            <span className="mt-1 hidden text-xs text-faint xl:block">{APP_TAGLINE}</span>
          </span>
        </a>

        <div className="mr-auto ml-4 hidden lg:block xl:mx-auto">
          <Hotbar builder={builder} />
        </div>

        <div className="ml-auto flex items-center gap-1 lg:ml-0">
          <button type="button" onClick={onShowGuide} title="How to run it" className={buttonClass("ghost", "sm", "max-sm:hidden")}>
            <BookOpen aria-hidden className="h-4 w-4" />
            <span className="lg:max-xl:sr-only">How to run it</span>
          </button>
          <button type="button" onClick={onShare} title="Copy share link" className={buttonClass("ghost", "sm", "max-sm:hidden")}>
            <Link2 aria-hidden className="h-4 w-4" />
            <span className="lg:max-xl:sr-only">Share</span>
          </button>
          <button type="button" popoverTarget="app-menu" className={buttonClass("ghost", "icon")} aria-label="More options">
            <MoreVertical aria-hidden className="h-5 w-5" />
          </button>
          <div
            ref={menu}
            id="app-menu"
            popover="auto"
            className="pixel fixed inset-auto top-[3.75rem] right-3 m-0 w-64 card p-1.5 text-ink shadow-xl lg:top-[4.375rem]"
          >
            <div className="sm:hidden">
              <button type="button" onClick={run(onShowGuide)} className={buttonClass("ghost", "md", "w-full justify-start text-ink")}>
                <BookOpen aria-hidden className="h-4 w-4" /> How to run it
              </button>
              <button type="button" onClick={run(onShare)} className={buttonClass("ghost", "md", "w-full justify-start text-ink")}>
                <Link2 aria-hidden className="h-4 w-4" /> Copy share link
              </button>
            </div>
            <button type="button" onClick={run(onImport)} className={buttonClass("ghost", "md", "w-full justify-start text-ink")}>
              <FileUp aria-hidden className="h-4 w-4" /> Import docker-compose.yml…
            </button>
            <button type="button" onClick={run(onOptions)} className={buttonClass("ghost", "md", "w-full justify-start text-ink")}>
              <Settings aria-hidden className="h-4 w-4" /> Display options…
            </button>
            <div className="my-1 border-t-2 border-line" />
            <button type="button" onClick={run(onReset)} className={buttonClass("danger", "md", "w-full justify-start")}>
              <RotateCcw aria-hidden className="h-4 w-4" /> Start over…
            </button>
          </div>
        </div>
      </div>
      <div className="border-t-2 border-line/60 px-3 py-1.5 lg:hidden">
        <Hotbar builder={builder} compact />
      </div>
    </header>
  );
}
