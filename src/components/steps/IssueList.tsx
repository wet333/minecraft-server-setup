import { AlertTriangle, RefreshCw, XCircle } from "lucide-react";
import type { Issue } from "../../hooks/useBuilder";
import { STEPS } from "../../lib/content";
import type { TabId } from "../../lib/state";
import { Button, buttonClass, cx } from "../ui/core";

export interface IssueActions {
  /** Goes to the setting that causes it. Left out where that is the step already on screen. */
  onFix?: (tab: TabId, field?: string) => void;
  onOpenMod: (id: string) => void;
  onRemoveMod: (id: string, title: string) => void;
  /** Asks Modrinth again about these mods. */
  onRetry: (ids: string[]) => void;
}

const link = buttonClass("link", "sm", "py-1 max-sm:py-3");

/** Problems with a mod are fixed right here; the rest link to the field that causes them. */
function IssueList({ issues, onFix, onOpenMod, onRemoveMod, onRetry }: { issues: Issue[] } & IssueActions) {
  return (
    <ul className="mt-2 flex flex-col gap-3">
      {issues.map((i) => (
        <li key={i.message} className="flex flex-wrap items-baseline gap-x-2">
          <span className="min-w-0 break-words">{i.message}</span>
          {i.mods?.length ? (
            <>
              {i.retry && (
                <Button size="sm" className="mt-2" onClick={() => onRetry(i.mods!.map((m) => m.id))}><RefreshCw aria-hidden className="h-4 w-4" /> Try again</Button>
              )}
              <ul className="flex w-full flex-col">
                {i.mods.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center gap-x-4">
                    {(i.mods!.length > 1 || !i.message.includes(m.title)) && <span className="font-semibold">{m.title}</span>}
                    <button type="button" className={link} aria-label={`Remove ${m.title}`} onClick={() => onRemoveMod(m.id, m.title)}>Remove</button>
                    <button type="button" className={link} aria-label={`Details of ${m.title}`} onClick={() => onOpenMod(m.id)}>Details</button>
                  </li>
                ))}
              </ul>
            </>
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
