import { useState } from "react";
import { AlertTriangle, Layers, Loader2, Plus, RefreshCw, RotateCcw, Trash2, XCircle } from "lucide-react";
import type { Builder, Issue } from "../../hooks/useBuilder";
import { STEPS } from "../../lib/content";
import type { TabId } from "../../lib/state";
import { plural } from "../../lib/text";
import { Button, buttonClass, cx, once, useToast } from "../ui/core";
import { goToVersions } from "./VersionStep";

export interface IssueActions {
  /** Goes to the setting that causes it. Left out where that is the step already on screen. */
  onFix?: (tab: TabId, field?: string) => void;
  onOpenMod: (id: string) => void;
  onRemoveMod: (id: string, title: string) => void;
  onRemoveAll: (ids: string[]) => void;
  /** Picks a mod again that the server has. */
  onAddBack: (id: string, title: string) => void;
  /** Those that are being added back. */
  adding: string[];
  /** Puts a setting back to what the server has. */
  onPutBack: (back: NonNullable<Issue["back"]>) => void;
  /** Goes to the list of Minecraft versions. */
  onChooseVersion: () => void;
  /** Asks Modrinth again about these mods, or Fabric about its loader when there are none. */
  onRetry: (ids: string[]) => void;
}

/** What the buttons in a notice do. They go away with their problem, so `goOn` says where the keyboard goes next. */
export function useIssueActions({ builder: { state, actions }, onOpenMod, onRemove, goOn }: {
  builder: Builder;
  onOpenMod: (id: string) => void;
  onRemove: (id: string, title: string) => void;
  goOn: () => void;
}): IssueActions {
  const toast = useToast();
  const [adding, setAdding] = useState<string[]>([]);
  return {
    adding,
    onOpenMod,
    onRemoveMod: (id, title) => (onRemove(id, title), goOn()),
    onRemoveAll: (ids) => {
      const undo = actions.setVersion(state.mcVersion, ids);
      toast({ message: `Removed ${plural(ids.length, "mod")}.`, action: { label: "Undo", onClick: undo } });
      goOn();
    },
    onAddBack: async (id, title) => {
      if (adding.includes(id)) return;
      setAdding((ids) => [...ids, id]);
      try {
        const { found, without } = await actions.addBySlugs([id]);
        toast({
          message: !found
            ? `${title} is no longer on Modrinth, so it was not added.`
            : without.length ? `${title} does not support ${state.mcVersion}, so it was not added.` : `Added ${title} back.`,
        });
      } catch (e) {
        toast({ message: `Could not add ${title}. ${(e as Error).message}` });
      } finally {
        setAdding((ids) => ids.filter((x) => x !== id));
        // Only when the button went away, not for someone who went on to something else.
        setTimeout(() => document.activeElement === document.body && goOn(), 50);
      }
    },
    onPutBack: (back) => (actions.putBack(back), goOn()),
    onChooseVersion: () => goToVersions(actions.goTo),
    onRetry: (ids) => {
      if (ids.length) ids.forEach(actions.retryMod);
      else actions.retryLoader();
      goOn();
    },
  };
}

const link = buttonClass("link", "sm", "py-1 max-sm:py-3");
/** For a button with the name of a mod in it, which can be longer than a phone is wide. */
const named = "h-auto min-h-9 max-w-full py-1.5 text-left whitespace-normal! max-sm:h-auto max-sm:min-h-11";

/** Problems with a mod are fixed right here; the rest link to the field that causes them. */
function IssueList({ issues, onFix, onOpenMod, onRemoveMod, onRemoveAll, onAddBack, adding, onPutBack, onChooseVersion, onRetry }: { issues: Issue[] } & IssueActions) {
  return (
    <ul className="mt-2 flex flex-col gap-3">
      {issues.map((i) => (
        <li key={i.message} className="flex flex-wrap items-baseline gap-x-2">
          <span className="min-w-0 break-words">{i.message}</span>
          {i.back ? (
            <Button size="sm" className="mt-2" onClick={once(() => onPutBack(i.back!))}><RotateCcw aria-hidden className="h-4 w-4" /> Change it back</Button>
          ) : i.missing ? (
            <div className="mt-2 flex w-full flex-wrap gap-2">
              {i.missing.map((m) => m.listed ? (
                // It is still picked, but set to a place that is not the server.
                <Button key={m.id} size="sm" className={named} onClick={() => onOpenMod(m.id)}><span className="min-w-0 break-words">Change where {m.title} goes</span></Button>
              ) : (
                <Button key={m.id} size="sm" className={named} aria-disabled={adding.includes(m.id) || undefined} onClick={once(() => onAddBack(m.id, m.title))}>{adding.includes(m.id) ? <Loader2 aria-hidden className="h-4 w-4 shrink-0 animate-spin" /> : <Plus aria-hidden className="h-4 w-4 shrink-0" />} <span className="min-w-0 break-words">Add {m.title} back</span></Button>
              ))}
            </div>
          ) : i.mods?.length ? (
            <>
              {(i.retry || i.version || (i.mods.length > 1 && !i.choose)) && (
                <div className="mt-2 flex w-full flex-wrap gap-2">
                  {i.retry && <Button size="sm" onClick={once(() => onRetry(i.mods!.map((m) => m.id)))}><RefreshCw aria-hidden className="h-4 w-4" /> Try again</Button>}
                  {i.version && <Button size="sm" onClick={onChooseVersion}><Layers aria-hidden className="h-4 w-4" /> Choose another version</Button>}
                  {i.mods.length > 1 && !i.choose && (
                    <Button size="sm" onClick={once(() => onRemoveAll(i.mods!.map((m) => m.id)))}><Trash2 aria-hidden className="h-4 w-4" /> Remove {i.mods.length === 2 ? "both" : `all ${i.mods.length}`}</Button>
                  )}
                </div>
              )}
              <ul className="flex w-full flex-col">
                {i.mods.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center gap-x-4">
                    {(i.mods!.length > 1 || !i.message.includes(m.title)) && <span className="font-semibold">{m.title}</span>}
                    {i.choose ? (
                      <button type="button" className={link} aria-label={`Choose where ${m.title} is installed`} onClick={() => onOpenMod(m.id)}>Choose</button>
                    ) : (
                      <>
                        <button type="button" className={link} aria-label={`Remove ${m.title}`} onClick={once(() => onRemoveMod(m.id, m.title))}>Remove</button>
                        <button type="button" className={link} aria-label={`Details of ${m.title}`} onClick={() => onOpenMod(m.id)}>Details</button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </>
          ) : i.retry ? (
            <Button size="sm" className="mt-2" onClick={once(() => onRetry([]))}><RefreshCw aria-hidden className="h-4 w-4" /> Try again</Button>
          ) : onFix && (
            <button type="button" className={buttonClass("link", "sm", "max-sm:-my-3 max-sm:py-3")} onClick={() => onFix(i.tab, i.field)}>
              {i.level === "error" ? "Fix" : "Change"} in {STEPS.find((x) => x.id === i.tab)?.label}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The problems that block the kit, or the warnings that do not. With an `id` it takes the focus, so it is read first. */
export function IssueNotice({ level, issues, id, ...actions }: { level: Issue["level"]; issues: Issue[]; id?: string } & IssueActions) {
  if (!issues.length) return null;
  const error = level === "error";
  const Icon = error ? XCircle : AlertTriangle;
  const title = `${level}-notice-title`;
  return (
    <section
      id={id}
      tabIndex={id ? -1 : undefined}
      role={id ? "alert" : undefined}
      aria-labelledby={title}
      className={cx("pixel mb-5 p-4 text-ink", error ? "border-2 border-redstone bg-redstone-soft" : "bg-gold-soft text-sm")}
    >
      <h2 id={title} className={cx("flex items-center gap-2 font-semibold", error ? "text-redstone" : "text-gold")}>
        <Icon aria-hidden className={error ? "h-5 w-5" : "h-4 w-4"} />
        {!error ? "Worth a look" : issues.length === 1 ? "There is a problem" : `There are ${issues.length} problems`}
      </h2>
      <IssueList issues={issues} {...actions} />
    </section>
  );
}
