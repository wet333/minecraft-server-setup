import { useRef, useState } from "react";
import { AlertTriangle, Boxes, ChevronRight, Download, FileCode2, Loader2, Plus, UserCheck, Users, X } from "lucide-react";
import type { Builder } from "../../hooks/useBuilder";
import { PLACEMENT_TEXT, kindOf, placement } from "../../lib/sides";
import { listNames, plural } from "../../lib/text";
import type { SelectedMod } from "../../lib/state";
import { Button, CopyButton, buttonClass, cx, usePreview } from "../ui/core";
import { ModIcon, Slot, SlotBadge } from "../ui/slot";
import { YamlPreview } from "./YamlPreview";

export type PanelTab = "inventory" | "compose";

/** Fills whole rows of six, at least two rows, counting the "add" slot. */
const MIN_SLOTS = 12;

export function modStatusText(m: SelectedMod, mcVersion: string): string {
  switch (m.status) {
    case "pending":
    case "loading":
      return "checking version…";
    case "incompatible":
      return `does not support ${mcVersion}, left out`;
    case "error":
      return "could not be checked";
    case "ok":
      return `${m.versionNumber}${m.versionType !== "release" ? ` (${m.versionType})` : ""} · ${PLACEMENT_TEXT[kindOf({ ...m, id: m.projectId })].short.toLowerCase()}`;
  }
}

/** Corner marker for a mod slot; every marker is also spelled out in the slot's label. */
export function slotBadge(mod: SelectedMod) {
  const p = placement(mod.clientSide, mod.serverSide, mod.sideOverride);
  if (mod.status === "loading" || mod.status === "pending") return <SlotBadge tone="copper"><Loader2 className="h-3 w-3 animate-spin" /></SlotBadge>;
  if (mod.status !== "ok") return <SlotBadge tone={mod.status === "error" ? "redstone" : "gold"}>!</SlotBadge>;
  // One marker fits: what friends must install matters more than a beta build, which the details still name.
  if (p.players) return <SlotBadge tone="teal"><Users className="h-3 w-3" strokeWidth={3} /></SlotBadge>;
  if (mod.versionType !== "release") return <SlotBadge tone="gold">β</SlotBadge>;
  return null;
}

/** Until Modrinth has answered, nothing here can say that players need no mods. */
export const isChecking = (mods: SelectedMod[]) => mods.some((m) => m.status === "pending" || m.status === "loading");

/** A mod in the phone list, to go back to it after its details. */
export const sheetRowId = (projectId: string) => `sheet-${projectId}`;

function InventoryTab({ builder, onOpenMod, onCheckUpdates, onLeave, list }: {
  builder: Builder;
  /** Names instead of a grid of icons, for screens where nothing can be pointed at. */
  list: boolean;
  onOpenMod: (id: string) => void;
  onCheckUpdates: () => void;
  /** Closes the sheet, when there is one. */
  onLeave: () => void;
}) {
  const { state, actions, friends, vanillaOk, serverProjects, unseen } = builder;
  const [inspected, setInspected] = useState<SelectedMod | null>(null);
  const autoDeps = serverProjects.filter((p) => !state.mods.some((m) => m.projectId === p.projectId));
  const cells = Math.max(MIN_SLOTS, Math.ceil((state.mods.length + 1) / 6) * 6);
  const empty = cells - state.mods.length - 1;
  const unchecked = state.mods.filter((m) => m.status === "error").length;
  const leftOut = state.mods.filter((m) => m.status === "incompatible").length;
  const one = friends.all.length === 1;

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="text-sm text-muted">
        <p className="truncate font-semibold text-ink">{state.serverName || "Unnamed server"}</p>
        <p>Fabric {state.mcVersion || "—"} · {plural(state.mods.length, "mod")} picked</p>
      </div>

      {list ? (
        <ul aria-label="Picked mods" className="flex flex-col gap-1.5">
          {state.mods.map((m) => (
            <li key={m.projectId}>
              <button
                id={sheetRowId(m.projectId)}
                type="button"
                onClick={() => onOpenMod(m.projectId)}
                className="pixel flex w-full items-center gap-3 bg-slot p-1.5 pr-3 text-left hover:bg-hover"
              >
                <Slot size="md" badge={slotBadge(m)} aria-hidden><ModIcon url={m.iconUrl} className={m.status === "incompatible" ? "opacity-50 grayscale" : undefined} /></Slot>
                <span className="min-w-0 flex-1 leading-snug">
                  <span className="line-clamp-2 font-semibold break-words">{m.title}</span>
                  <span className={cx("block text-[13px]", m.status === "error" ? "text-redstone" : m.status === "incompatible" ? "text-gold" : "text-muted")}>{modStatusText(m, state.mcVersion)}</span>
                  <span className="sr-only">Open details</span>
                </span>
                <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-faint" />
              </button>
            </li>
          ))}
          <li>
            <Button className="w-full" onClick={() => (onLeave(), actions.addMore())}><Plus aria-hidden className="h-4 w-4" /> Add mods</Button>
          </li>
        </ul>
      ) : <div>
        <ul aria-label="Picked mods" className="grid grid-cols-6 gap-1.5">
          {state.mods.map((m) => (
            <li key={m.projectId}>
              <Slot
                size="md"
                pop
                badge={slotBadge(m)}
                aria-label={`${m.title}: ${modStatusText(m, state.mcVersion)}. Open details`}
                onClick={() => onOpenMod(m.projectId)}
                onPointerEnter={() => setInspected(m)}
                onPointerLeave={() => setInspected(null)}
                onFocus={() => setInspected(m)}
                onBlur={() => setInspected(null)}
              >
                <ModIcon url={m.iconUrl} className={m.status === "incompatible" ? "opacity-50 grayscale" : undefined} />
              </Slot>
            </li>
          ))}
          <li>
            <Slot size="md" aria-label="Add mods" onClick={actions.addMore} className="text-faint hover:text-copper-ink">
              <Plus aria-hidden className="h-5 w-5" />
            </Slot>
          </li>
          {Array.from({ length: empty }, (_, i) => (
            <li key={`empty-${i}`} aria-hidden>
              <Slot size="md" />
            </li>
          ))}
        </ul>
        {/* Like the item name above a game hotbar: details of the hovered or focused slot. */}
        <p className="mt-2 min-h-[2.5rem] text-sm leading-snug" aria-hidden>
          {inspected ? (
            <>
              <span className="block truncate font-semibold text-ink">{inspected.title}</span>
              <span className="block truncate font-mono text-xs text-faint">{modStatusText(inspected, state.mcVersion)}</span>
            </>
          ) : (
            <span className="text-faint">
              {state.mods.length ? "Point at a slot for details, click to change it." : "Your mods appear here as you add them."}
            </span>
          )}
        </p>
      </div>}

      {!(vanillaOk && (unchecked > 0 || isChecking(state.mods))) && (
        <div className={cx("pixel flex items-start gap-2 px-3 py-2 text-sm", !vanillaOk ? "bg-teal-soft text-teal" : unseen.length ? "bg-slot text-muted" : "bg-emerald-soft text-emerald")}>
          {vanillaOk && !unseen.length ? <UserCheck aria-hidden className="mt-0.5 h-4 w-4 shrink-0" /> : <Users aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />}
          <span>
            {!vanillaOk
              ? `Players need ${plural(friends.needed.length, "mod")}${friends.extra.length ? `, and ${friends.extra.length} more ${friends.extra.length === 1 ? "is" : "are"} recommended` : ""}. ${one ? "It is" : "They are"} in the players folder of your kit, ready to copy into Minecraft.${unseen.length ? ` Maybe they also need some from ${listNames(unseen)} in your file.` : ""}`
              : `${unseen.length ? `Players need no mods from this list, but maybe some from ${listNames(unseen)} in your file.` : "Players can join with plain Minecraft."}${friends.extra.length ? ` To use ${listNames(friends.extraNames)}, they need the players folder in your kit.` : ""}`}
          </span>
        </div>
      )}
      {unchecked > 0 && (
        <p className="-mt-2 flex items-start gap-2 text-sm text-redstone">
          <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" /> {plural(unchecked, "mod")} could not be checked. Open {unchecked === 1 ? "it" : "them"} to try again.
        </p>
      )}
      {leftOut > 0 && (
        <p className="-mt-2 flex items-start gap-2 text-sm text-gold">
          <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" /> {plural(leftOut, "mod is", "mods are")} left out. Open {leftOut === 1 ? "it" : "them"} to see why.
        </p>
      )}

      {autoDeps.length > 0 && (
        <div>
          <p className="text-sm font-semibold text-muted">
            Added for you <span className="font-normal text-faint">· {autoDeps.length} required {autoDeps.length === 1 ? "library" : "libraries"}</span>
          </p>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {autoDeps.map((d) => {
              const reasons = listNames(builder.reasons.get(d.projectId) ?? []);
              return (
                <li key={d.projectId} className="pixel bg-slot px-2 py-0.5 text-[13px] text-muted" title={`Needed by ${reasons}`}>
                  {/* A tooltip needs something to point with. */}
                  {d.title}{list && reasons && <span className="text-faint"> · for {reasons}</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {state.mods.length > 0 && (
        <p className="text-sm text-faint">
          Mod versions never change by themselves.{" "}
          <button type="button" className={buttonClass("link", "sm", "text-sm")} onClick={onCheckUpdates}>Check for updates</button>
        </p>
      )}
    </div>
  );
}

function ComposeTab({ builder, onDownloadCompose, onCopied, canExport, fill }: { builder: Builder; onDownloadCompose: () => void; onCopied: () => void; canExport: () => boolean; fill: boolean }) {
  const { active } = usePreview();
  return (
    <div className={cx("flex flex-col", fill && "h-full")}>
      <div className="flex items-center gap-1 border-b-2 border-line py-1.5 pr-1.5 pl-3">
        <span className="mr-auto min-w-0 truncate text-xs text-faint max-[359px]:invisible">Updates as you edit</span>
        <CopyButton text={builder.yaml} guard={canExport} onCopied={onCopied} />
        <Button variant="ghost" size="sm" onClick={onDownloadCompose}>
          <Download aria-hidden className="h-4 w-4" /> Download
        </Button>
      </div>
      <YamlPreview yaml={builder.yaml} activeKeys={active} className={cx("bg-slot/40", fill && "min-h-0 flex-1")} />
    </div>
  );
}

const TABS: { id: PanelTab; label: string; icon: typeof Boxes }[] = [
  { id: "inventory", label: "Inventory", icon: Boxes },
  { id: "compose", label: "docker-compose.yml", icon: FileCode2 },
];

/**
 * The inventory and docker-compose.yml, one tab at a time. As a desktop side panel it fills its
 * column and only the active tab scrolls; inside the phone sheet the sheet itself scrolls.
 */
export function ServerPanel({ builder, tab, onTab, onClose, onLeave, onOpenMod, onCheckUpdates, onCopied, onDownloadCompose, canExport, fill }: {
  builder: Builder;
  tab: PanelTab;
  onTab: (tab: PanelTab) => void;
  onClose?: () => void;
  onLeave: () => void;
  onOpenMod: (id: string) => void;
  onCheckUpdates: () => void;
  onDownloadCompose: () => void;
  /** docker-compose.yml left the app through the clipboard. */
  onCopied: () => void;
  /** Whether docker-compose.yml may be copied; otherwise takes the user to what is missing. */
  canExport: () => boolean;
  /** Fill a fixed-height container (desktop) instead of growing with content (phone sheet). */
  fill: boolean;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (i: number) => {
    const next = (i + TABS.length) % TABS.length;
    onTab(TABS[next].id);
    refs.current[next]?.focus();
  };
  return (
    <div className={cx("flex flex-col", fill && "h-full")}>
      <div className="flex items-center gap-1 border-b-2 border-line px-2 py-1.5">
        <div role="tablist" aria-label="Your server" className="flex min-w-0 flex-1 gap-1">
          {TABS.map((t, i) => {
            const Icon = t.icon;
            const selected = t.id === tab;
            return (
              <button
                key={t.id}
                ref={(el) => {
                  refs.current[i] = el;
                }}
                id={`panel-tab-${t.id}`}
                role="tab"
                type="button"
                aria-selected={selected}
                aria-controls={`panel-${t.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => onTab(t.id)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowRight") (e.preventDefault(), move(i + 1));
                  if (e.key === "ArrowLeft") (e.preventDefault(), move(i - 1));
                }}
                className={cx(
                  "pixel flex h-9 min-w-0 items-center gap-1.5 px-2.5 text-sm font-semibold transition max-sm:h-11",
                  t.id === "compose" && "font-mono",
                  selected ? "bg-hover text-ink" : "text-muted hover:bg-hover hover:text-ink",
                )}
              >
                <Icon aria-hidden className={cx("h-4 w-4 shrink-0 max-[359px]:hidden", selected && "text-copper-ink")} />
                <span className="truncate">{t.label}</span>
              </button>
            );
          })}
        </div>
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Close panel" className={buttonClass("ghost", "icon")}>
            <X aria-hidden className="h-5 w-5" />
          </button>
        )}
      </div>
      <div
        id={`panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`panel-tab-${tab}`}
        className={cx(fill && "min-h-0 flex-1", fill && tab === "inventory" && "overflow-y-auto")}
      >
        {tab === "inventory" ? (
          <InventoryTab builder={builder} list={!fill} onLeave={onLeave} onOpenMod={onOpenMod} onCheckUpdates={onCheckUpdates} />
        ) : (
          <ComposeTab builder={builder} onDownloadCompose={onDownloadCompose} onCopied={onCopied} canExport={canExport} fill={fill} />
        )}
      </div>
    </div>
  );
}
