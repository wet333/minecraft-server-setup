import { useEffect, useState } from "react";
import { Check, Loader2, Plus } from "lucide-react";
import type { Builder } from "../../hooks/useBuilder";
import { STARTERS } from "../../lib/content";
import { splitByBuild, type ProjectSummary } from "../../lib/modrinth";
import { listNames } from "../../lib/text";
import { cx, once, useToast } from "../ui/core";

type Pick = (typeof STARTERS)[number] & { fits: ProjectSummary[] };

const few = (titles: string[]) => (titles.length > 3 ? `${titles.slice(0, 2).join(", ")} + ${titles.length - 2} more` : listNames(titles));

/** What each button added, so that another tap leaves alone what was there before it. The row goes away while someone searches or is in another step. */
const addedBy: Record<string, string[]> = {};

/**
 * Mods to start with, by what they do, for people who know none by name. One tap adds them, another
 * takes them away. Only what supports the chosen version is offered; without an answer from
 * Modrinth there is no row, because the search says what went wrong.
 */
export function Starters({ builder: { state, actions }, attempt }: { builder: Builder; /** Changes when someone asks Modrinth again. */ attempt: number }) {
  const toast = useToast();
  const { mcVersion } = state;
  const [found, setFound] = useState<{ version: string; picks: Pick[] } | null>(null);
  const [busy, setBusy] = useState<string[]>([]);

  useEffect(() => {
    if (!mcVersion) return;
    let current = true;
    splitByBuild(STARTERS.flatMap((s) => s.mods), mcVersion)
      .then(({ fits }) => current && setFound({
        version: mcVersion,
        picks: STARTERS.map((s) => ({ ...s, fits: fits.filter((p) => s.mods.includes(p.slug)) })).filter((s) => s.fits.length > 0),
      }))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [mcVersion, attempt]);

  const has = (p: ProjectSummary) => state.mods.some((m) => m.projectId === p.id);
  const toggle = async (pick: Pick, added: boolean) => {
    if (busy.includes(pick.label)) return;
    if (added) {
      const own = addedBy[pick.label];
      const brought = pick.fits.filter((p) => own?.includes(p.id));
      const mine = brought.length ? brought : pick.fits;
      const undo = actions.setVersion(mcVersion, mine.map((p) => p.id));
      toast({ message: `Removed ${listNames(mine.map((p) => p.title))}.`, action: { label: "Undo", onClick: undo } });
      return;
    }
    setBusy((b) => [...b, pick.label]);
    const fresh = pick.fits.filter((p) => !has(p));
    try {
      await actions.addBySlugs(pick.fits.map((p) => p.slug));
      addedBy[pick.label] = fresh.map((p) => p.id);
      const when = !pick.world ? "" : state.deployed
        ? ` ${fresh.length === 1 ? "It changes" : "They change"} only places where nobody has been yet.`
        : ` Decide before you start the server for the first time: ${fresh.length === 1 ? "it shapes" : "they shape"} the new world.`;
      toast({ message: `Added ${listNames(fresh.map((p) => p.title))}.${when}` });
    } catch (e) {
      toast({ message: `Nothing was added. ${(e as Error).message}` });
    } finally {
      setBusy((b) => b.filter((label) => label !== pick.label));
    }
  };

  if (found?.version !== mcVersion || !found.picks.length) return null;
  return (
    // One row to swipe on phones, so that the first mod of the list stays on the first screen. It is
    // positioned, or the hidden texts of the buttons outside of it would widen the page.
    <section aria-labelledby="starters" className="relative mb-4 flex items-center gap-2 max-sm:-mx-4 max-sm:mb-3 max-sm:overflow-x-auto max-sm:px-4 max-sm:pb-0.5 sm:flex-wrap lg:[&_button]:scroll-mt-48">
      <h2 id="starters" className="shrink-0 text-sm font-semibold text-muted sm:mr-1">Popular</h2>
      {found.picks.map((pick) => {
        const added = pick.fits.every(has);
        const names = pick.fits.map((p) => p.title);
        return (
          <button
            key={pick.label}
            type="button"
            aria-pressed={added}
            aria-disabled={busy.includes(pick.label) || undefined}
            title={`${pick.what}: ${listNames(names)}`}
            onClick={once(() => toggle(pick, added))}
            className={cx(
              "pixel flex min-h-11 shrink-0 items-center gap-2 border-2 px-3 py-1 text-left leading-tight transition",
              added ? "border-copper-line bg-copper-soft" : "card hover:border-field",
            )}
          >
            {busy.includes(pick.label)
              ? <Loader2 aria-hidden className="h-4 w-4 shrink-0 animate-spin" />
              : added ? <Check aria-hidden className="h-4 w-4 shrink-0 text-emerald" /> : <Plus aria-hidden className="h-4 w-4 shrink-0 text-copper-ink" />}
            <span>
              <span className="block text-sm font-semibold">{pick.label}<span className="sr-only">. {pick.what}: {listNames(names)}</span></span>
              <span aria-hidden className="block text-xs text-muted max-sm:hidden">{few(names)}</span>
            </span>
          </button>
        );
      })}
    </section>
  );
}
