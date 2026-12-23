import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Loader2, RefreshCw } from "lucide-react";
import type { Builder } from "../../hooks/useBuilder";
import { listNames, plural } from "../../lib/text";
import { LOADER, checkUpdates, planUpdates, playersNeedNewMods, type UpdateCheck, type UpdateRow } from "../../lib/updates";
import { Button, Dialog, cx } from "../ui/core";

function Versions({ from, to }: { from: string | null; to: string }) {
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 font-mono text-xs text-muted">
      {from ?? "not installed"} <ArrowRight aria-label="to" className="h-3 w-3" /> <span className="text-ink">{to}</span>
    </span>
  );
}

function Rows({ rows, onToggle }: { rows: UpdateRow[]; onToggle: (id: string, on: boolean) => void }) {
  return (
    <ul className="flex flex-col divide-y-2 divide-line">
      {rows.map((r) => (
        <li key={r.id}>
          <label className={cx("flex items-center gap-3 py-2.5", !r.locked && "cursor-pointer")}>
            <input type="checkbox" checked={r.on} disabled={r.locked} onChange={() => onToggle(r.id, !r.on)} className="h-5 w-5 shrink-0 accent-[var(--copper)]" />
            <span className="min-w-0">
              <span className="block font-semibold">{r.title}{r.locked && <span className="text-sm font-normal text-muted"> · needed by the updates</span>}</span>
              <Versions from={r.from} to={r.to} />
            </span>
          </label>
        </li>
      ))}
    </ul>
  );
}

/** Shows which mods, libraries and loader have newer builds, and changes only what stays ticked. */
export function UpdatesDialog({ open, onClose, builder, onUpdated }: {
  open: boolean;
  onClose: () => void;
  builder: Builder;
  onUpdated: (message: string, undo: () => void) => void;
}) {
  const { state, actions } = builder;
  const [check, setCheck] = useState<UpdateCheck | null>(null);
  const [error, setError] = useState(false);
  /** What the user ticked or unticked; the rest follows the defaults below. */
  const [ticks, setTicks] = useState<Map<string, boolean>>(new Map());
  const run = useRef(0);
  const current = useRef(state);
  current.current = state;

  const start = useCallback(() => {
    const id = ++run.current;
    setCheck(null);
    setError(false);
    setTicks(new Map());
    checkUpdates(current.current)
      .then((r) => id === run.current && setCheck(r))
      .catch(() => id === run.current && setError(true));
  }, []);
  useEffect(() => {
    if (open) start();
    else run.current++;
  }, [open, start]);

  const plan = check && planUpdates(state, check, ticks);
  const rows = plan?.mods ?? [];
  const libraryRows = plan?.libraries ?? [];
  const anything = rows.length > 0 || libraryRows.length > 0;
  const amount = [...rows, ...libraryRows].filter((r) => r.on).length;

  const toggle = (id: string, on: boolean) => setTicks((t) => new Map(t).set(id, on));
  const apply = () => {
    if (!check || !plan) return;
    const names = [...rows, ...libraryRows].filter((r) => r.on).map((r) => (r.id === LOADER ? "the Fabric loader" : r.title));
    const undo = actions.update(check, plan.chosen, plan.loader);
    onClose();
    onUpdated(`Updated ${names.length > 3 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : listNames(names)}.`, undo);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Check for updates"
      description={`Newest builds for Minecraft ${state.mcVersion}.`}
      footer={
        anything ? (
          <>
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button variant="primary" onClick={apply} disabled={amount === 0}>Update {amount || ""}</Button>
          </>
        ) : (
          <Button variant={check ? "primary" : "ghost"} onClick={onClose}>{check ? "Done" : "Cancel"}</Button>
        )
      }
    >
      <div role="status">
        {!check && !error && <p className="flex items-center gap-2 text-muted"><Loader2 aria-hidden className="h-4 w-4 animate-spin" /> Asking Modrinth…</p>}
        {check && !anything && !check.failed.length && (
          <p className="flex items-center gap-2">
            <Check aria-hidden className="h-4 w-4 text-emerald" /> Everything is up to date.
          </p>
        )}
        {anything && <p className="sr-only">{plural(rows.length + libraryRows.length, "update")} found.</p>}
      </div>
      {error && (
        <div role="alert" className="pixel flex flex-wrap items-center gap-3 bg-redstone-soft p-3 text-sm text-redstone">
          Modrinth did not answer, so nothing was checked.
          <Button size="sm" onClick={start}><RefreshCw aria-hidden className="h-4 w-4" /> Try again</Button>
        </div>
      )}
      {!!check?.failed.length && (
        <div role="alert" className="pixel mt-3 flex flex-wrap items-center gap-3 bg-gold-soft p-3 text-sm first:mt-0">
          <span className="min-w-0 flex-1">Could not check {listNames([...new Set(check.failed)])}.{!anything && " Nothing else to update."}</span>
          <Button size="sm" onClick={start}><RefreshCw aria-hidden className="h-4 w-4" /> Try again</Button>
        </div>
      )}
      {anything && (
        <div className="mt-3 flex flex-col gap-5">
          {rows.length > 0 && (
            <Rows rows={rows} onToggle={toggle} />
          )}
          {libraryRows.length > 0 && (
            <section aria-labelledby="library-updates">
              <h3 id="library-updates" className="text-sm font-semibold text-muted">Libraries your mods use</h3>
              <Rows rows={libraryRows} onToggle={toggle} />
            </section>
          )}
          <p className="text-sm text-muted">
            Back up the world before you update a server that people play on.
            {plan && playersNeedNewMods(state, plan.after) && " Your friends need the new mods folder too."}
          </p>
        </div>
      )}
    </Dialog>
  );
}
