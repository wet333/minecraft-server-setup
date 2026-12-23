import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Check, Download, ExternalLink, Gauge, Heart, Loader2, Plus, RefreshCw, Search, Server, UserCheck, Users, X } from "lucide-react";
import type { Builder } from "../../hooks/useBuilder";
import { PERFORMANCE_PACK } from "../../lib/content";
import { LOADER_CATEGORIES, formatCount, searchMods, splitByBuild, type ProjectSummary, type SearchHit, type SortIndex } from "../../lib/modrinth";
import { PLACEMENT_TEXT, kindOf, type PlacementKind } from "../../lib/sides";
import { listNames } from "../../lib/text";
import { Badge, Button, Segmented, Select, buttonClass, cx, useToast } from "../ui/core";
import { ModIcon, Slot } from "../ui/slot";
import { CategoryFilter, categoryLabel } from "./CategoryFilter";
import { IssueNotice } from "./IssueList";
import { StepHeader } from "./VersionStep";

const PAGE = 20;

const SORTS: { value: SortIndex; label: string }[] = [
  { value: "relevance", label: "Best match" },
  { value: "downloads", label: "Most downloaded" },
  { value: "follows", label: "Most followed" },
  { value: "updated", label: "Recently updated" },
  { value: "newest", label: "Newest" },
];

const PLACEMENT_ICON: Record<PlacementKind, typeof Server> = { both: Users, server: Server, recommended: Server, players: UserCheck };
const PLACEMENT_TONE = { both: "teal", server: "emerald", recommended: "emerald", players: "neutral" } as const;

export function PlacementBadge({ kind }: { kind: PlacementKind }) {
  const Icon = PLACEMENT_ICON[kind];
  return (
    <Badge tone={PLACEMENT_TONE[kind]}>
      <Icon aria-hidden className="h-3.5 w-3.5" /> {PLACEMENT_TEXT[kind].short}
    </Badge>
  );
}

/** Wraps occurrences of the query in <mark>. */
function highlight(text: string, query: string): ReactNode {
  const q = query.trim();
  if (q.length < 2) return text;
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i === -1) return text;
  return (
    <>
      {text.slice(0, i)}
      <mark className="bg-copper-soft text-inherit">{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

/** The search stays while other steps are open; it is not worth saving for the next visit. */
const NO_SEARCH = { query: "", sort: "relevance" as SortIndex, scope: "server" as "server" | "all", categories: [] as string[] };
let kept = NO_SEARCH;
export const forgetSearch = () => {
  kept = NO_SEARCH;
};

/** The button under the pointer changes with the first click; the second one of a double click is not for the new one. */
const once = (fn: () => void) => (e: MouseEvent) => {
  if (e.detail < 2) fn();
};

const notReady = (names: string[], version: string) => `${listNames(names)} ${names.length === 1 ? "has" : "have"} no build for ${version} yet.`;

export function ModsStep({ builder, onOpenMod, onRemove, onCheckUpdates }: {
  builder: Builder;
  onOpenMod: (id: string) => void;
  onRemove: (id: string, title: string) => void;
  onCheckUpdates: () => void;
}) {
  const { state, actions } = builder;
  const toast = useToast();
  const [query, setQuery] = useState(kept.query);
  const [debounced, setDebounced] = useState(kept.query);
  const [sort, setSort] = useState(kept.sort);
  const [scope, setScope] = useState(kept.scope);
  const [categories, setCategories] = useState(kept.categories);
  useEffect(() => {
    kept = { query, sort, scope, categories };
  }, [query, sort, scope, categories]);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [packBusy, setPackBusy] = useState(false);
  /** Which mods of the performance pack have a build for this version; null until known. */
  const [pack, setPack] = useState<{ version: string; fits: ProjectSummary[]; without: ProjectSummary[] } | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 250);
    return () => clearTimeout(t);
  }, [query]);

  // A pack must not offer a mod that would then be left out. If the check fails, adding checks again.
  useEffect(() => {
    if (!state.mcVersion) return;
    let current = true;
    splitByBuild(PERFORMANCE_PACK, state.mcVersion)
      .then((r) => current && setPack({ version: state.mcVersion, ...r }))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [state.mcVersion]);

  // Someone who types a name wants that mod, wherever it runs; the filters are for browsing.
  const searching = debounced.trim() !== "";
  const hideClientOnly = scope === "server" && !searching;
  const filtering = searching || categories.length > 0;
  const hideLibraries = !filtering;
  // Another order is for narrowing something down; the plain list starts with what most people use.
  const order = filtering ? sort : "relevance";

  useEffect(() => setOffset(0), [debounced, order, scope, categories, state.mcVersion]);

  useEffect(() => {
    if (!state.mcVersion) return;
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    searchMods({ query: debounced, mcVersion: state.mcVersion, hideClientOnly, hideLibraries, sort: order, offset, categories, limit: PAGE, signal: ctrl.signal })
      .then((r) => {
        setHits((prev) => (offset === 0 ? r.hits : [...prev, ...r.hits]));
        setTotal(r.total_hits);
        setLoading(false);
      })
      .catch((e: Error) => {
        if (e.name === "AbortError") return;
        // What is on the page answers another search, unless this was for more of the same.
        if (offset === 0) {
          setHits([]);
          setTotal(0);
        }
        setError(e.message);
        setLoading(false);
      });
    return () => ctrl.abort();
  }, [debounced, order, hideClientOnly, hideLibraries, categories, offset, state.mcVersion, attempt]);

  // "Show more" goes away or moves down, so the keyboard goes on at the first new mod.
  const list = useRef<HTMLUListElement>(null);
  const showFrom = useRef<number | null>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const from = showFrom.current;
    showFrom.current = null;
    // Not for someone who went on to something else while it loaded.
    if (from === null || (document.activeElement !== document.body && document.activeElement !== moreButton.current)) return;
    list.current?.querySelectorAll<HTMLElement>("h3")[from]?.focus({ preventScroll: true });
  }, [hits]);
  const [packFailed, setPackFailed] = useState(false);
  const packDone = useRef<HTMLParagraphElement>(null);
  const packButton = useRef<HTMLButtonElement>(null);
  /** For buttons that go away. Not the search field, where a phone would open its keyboard over the results. */
  const statusLine = useRef<HTMLParagraphElement>(null);
  const focusStatus = () => statusLine.current?.focus();

  const picked = new Set(state.mods.map((m) => m.projectId));
  /** Installed already because a picked mod needs them. */
  const included = new Set([...builder.serverProjects, ...builder.players].map((p) => p.projectId));
  const packNow = pack?.version === state.mcVersion ? pack : null;
  const packSlugs = packNow ? packNow.fits.map((p) => p.slug) : PERFORMANCE_PACK;
  const packMissing = packSlugs.filter((slug) => !state.mods.some((m) => m.slug === slug)).length;
  const packNames = packNow?.fits.length ? listNames(packNow.fits.map((p) => p.title)) : "Lithium, FerriteCore and Krypton";
  /** Without a version there is nothing to search for, and it will not come by itself. */
  const noVersion = !state.mcVersion && !!builder.versionsError;
  const firstLoad = loading && offset === 0 && hits.length === 0 && !noVersion;
  const refreshing = loading && offset === 0 && hits.length > 0;

  const addPack = async () => {
    if (packBusy) return;
    setPackBusy(true);
    setPackFailed(false);
    const focused = document.activeElement === packButton.current;
    try {
      const { added, without } = await actions.addBySlugs(PERFORMANCE_PACK);
      // Cached by now; covers a first check that failed, so the card stops offering what cannot be added.
      const version = state.mcVersion;
      splitByBuild(PERFORMANCE_PACK, version).then((r) => setPack({ version, ...r })).catch(() => {});
      const left = without.length ? ` ${notReady(without, state.mcVersion)}` : "";
      toast({ message: (added ? `Added ${added} performance mod${added === 1 ? "" : "s"}.` : "Nothing to add.") + left });
    } catch {
      setPackFailed(true);
      toast({ message: "Could not reach Modrinth. Try again in a moment." });
    } finally {
      setPackBusy(false);
      if (focused) setTimeout(() => packDone.current?.focus(), 50);
    }
  };

  const inCategories = categories.length ? ` in ${categories.map(categoryLabel).join(" + ")}` : "";
  const status = noVersion || (error && offset === 0)
    ? "" // The alert below says it.
    : firstLoad || refreshing
      ? "Searching…"
      : total === 0
        ? `No mods${debounced.trim() ? ` match “${debounced.trim()}”` : ""}${inCategories}.`
        : `${total.toLocaleString()} mod${total === 1 ? "" : "s"}${inCategories} for Fabric ${state.mcVersion}${
            debounced.trim() ? ` matching “${debounced.trim()}”` : order === "relevance" ? ", most downloaded first" : ""
          }.${hideLibraries && hideClientOnly
            ? " Libraries and players-only mods are hidden."
            : hideLibraries
              ? " Libraries are hidden: mods bring the ones they need."
              : hideClientOnly
                ? " Players-only mods are hidden."
                : ""}`;

  const issues = builder.issues.filter((i) => i.tab === "mods" && !i.pending);
  const issueActions = {
    onOpenMod,
    // The buttons go away with the problem.
    onRemoveMod: (id: string, title: string) => (onRemove(id, title), focusStatus()),
    onRetry: (ids: string[]) => (ids.forEach(actions.retryMod), focusStatus()),
  };
  const failure = noVersion ? (
    <div role="alert" className="pixel mb-4 flex flex-wrap items-center gap-3 bg-redstone-soft p-4 text-redstone">
      <span className="min-w-0 flex-1 basis-56">The Minecraft versions did not load, so mods cannot be searched. {builder.versionsError}</span>
      <Button size="sm" onClick={() => (actions.retryVersions(), focusStatus())}><RefreshCw aria-hidden className="h-4 w-4" /> Try again</Button>
    </div>
  ) : error && (
    <div role="alert" className="pixel mb-4 flex flex-wrap items-center gap-3 bg-redstone-soft p-4 text-redstone">
      <span className="min-w-0 flex-1 basis-56">Could not search Modrinth. {error}</span>
      <Button
        size="sm"
        onClick={() => {
          focusStatus();
          setAttempt((n) => n + 1);
        }}
      >
        <RefreshCw aria-hidden className="h-4 w-4" /> Try again
      </Button>
    </div>
  );

  return (
    <div>
      <StepHeader id="mods" brief />

      <IssueNotice level="error" issues={issues.filter((i) => i.level === "error")} {...issueActions} />
      <IssueNotice level="warning" issues={issues.filter((i) => i.level === "warning")} {...issueActions} />

      {state.deployed && state.mods.length > 0 && (
        <p className="mb-4 text-sm text-muted">
          Your mods stay at the versions {state.deployed.imported ? "your server has" : "you downloaded"}.{" "}
          <button type="button" className={buttonClass("link", "sm", "text-sm")} onClick={onCheckUpdates}>Check for updates</button>
        </p>
      )}

      <div className="pixel z-20 card p-3 backdrop-blur sm:p-4 lg:sticky lg:top-[calc(var(--header-h)+8px)]">
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-faint" />
          <label htmlFor="mod-search" className="sr-only">Search mods</label>
          <input
            id="mod-search"
            type="search"
            autoComplete="off"
            placeholder={state.mcVersion ? `Search Fabric mods for ${state.mcVersion}` : "Search Fabric mods"}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="pixel h-12 w-full border-2 border-field bg-raised pr-3 pl-11 text-[17px] text-ink placeholder:text-faint hover:border-muted focus:border-copper-line focus:outline-none"
          />
        </div>
        <div className="mt-3">
          {searching ? (
            <p className="flex min-h-13 items-center sm:min-h-10 text-sm text-muted">Searching every mod, also the ones that only run in the players' game.</p>
          ) : (
            <div className="sm:w-80">
              <span id="scope-label" className="sr-only">Which mods to show</span>
              <Segmented
                size="sm"
                labelledBy="scope-label"
                value={scope}
                onChange={setScope}
                options={[
                  { value: "server", label: "Runs on server", hint: "Hide mods that only work in the players' game" },
                  { value: "all", label: "Everything", hint: "Include client-only mods; they go in the players' mods folder" },
                ]}
              />
            </div>
          )}
        </div>
        <div className="mt-2">
          <CategoryFilter selected={categories} onChange={setCategories} />
        </div>
      </div>

      {/* Not in the search card: there it would push the chips down under the pointer. */}
      <div className="mt-4 mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p ref={statusLine} tabIndex={-1} role="status" className="min-w-0 flex-1 focus:outline-none lg:scroll-mt-48 basis-56 text-sm text-muted">{status}</p>
        {filtering && (
          <div className="flex shrink-0 items-center gap-2">
            <label htmlFor="sort" className="text-sm text-muted">Sort</label>
            <Select compact id="sort" className="lg:scroll-mt-48" value={sort} onChange={(e) => setSort(e.target.value as SortIndex)}>
              {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </Select>
          </div>
        )}
      </div>

      {(noVersion || offset === 0) && failure}

      {!filtering && state.mcVersion && (
        // On phones the button goes next to the name, so that the first mod is on the first screen.
        <div className="pixel mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-2 border-dashed border-line p-3 sm:flex sm:gap-3 sm:p-4 lg:[&_button]:scroll-mt-48">
          <Slot size="lg" className="max-sm:hidden" aria-hidden><Gauge className="h-6 w-6 text-copper-ink" /></Slot>
          <div className="contents sm:block sm:flex-1">
            <p className="font-semibold">Performance pack</p>
            <p className="text-sm text-muted max-sm:order-3 max-sm:col-span-2">
              {packNow && !packNow.fits.length ? "" : <>{packNames}: a faster server<span className="max-sm:hidden">, and players still join with plain Minecraft</span>. </>}
              {!!packNow?.without.length && <span className={cx(packNow.fits.length > 0 && "max-sm:hidden")}>{notReady(packNow.without.map((p) => p.title), state.mcVersion)}</span>}
              {packFailed && packMissing > 0 && <span className="text-redstone"> Could not reach Modrinth. Try again.</span>}
            </p>
          </div>
          {packNow && !packNow.fits.length ? null : packMissing === 0 ? (
            <p ref={packDone} tabIndex={-1} className="flex items-center gap-1.5 text-sm font-semibold text-emerald focus:outline-none"><Check aria-hidden className="h-4 w-4" /> In your inventory</p>
          ) : (
            <Button ref={packButton} onClick={addPack} aria-disabled={packBusy || undefined}>
              {packBusy ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <Plus aria-hidden className="h-4 w-4" />}
              {packMissing < packSlugs.length ? `Add ${packMissing} more` : packMissing === 1 ? "Add it" : `Add ${packMissing === 2 ? "both" : "all three"}`}
            </Button>
          )}
        </div>
      )}

      {firstLoad && (
        <ul aria-busy="true" aria-label="Loading results" className="grid grid-cols-1 gap-2 @4xl:grid-cols-2">
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="pixel flex gap-4 card p-3">
              <div className="pixel skeleton h-14 w-14" />
              <div className="flex flex-1 flex-col gap-2 py-1"><div className="pixel skeleton h-4 w-1/3" /><div className="pixel skeleton h-3 w-4/5" /></div>
            </li>
          ))}
        </ul>
      )}

      {!loading && !error && !noVersion && total === 0 && (
        <div className="pixel card p-5">
          <p className="font-semibold">{status}</p>
          <ul className="mt-2 list-inside list-disc text-sm text-muted">
            {debounced.trim() && <li>Check the spelling, or try a shorter word.</li>}
            {categories.length > 0 && (
              <li>
                {categories.length > 1 ? "Mods must match every category you pick." : "The category may be too narrow."}{" "}
                <button type="button" className={buttonClass("link")} onClick={() => (setCategories([]), focusStatus())}>Clear categories</button>
              </li>
            )}
            {hideClientOnly && (
              <li>
                It may be a client-only mod.{" "}
                <button type="button" className={buttonClass("link")} onClick={() => (setScope("all"), focusStatus())}>Show everything</button>
              </li>
            )}
            <li>The mod may not support Fabric {state.mcVersion} yet. Try another version in step 1.</li>
          </ul>
        </div>
      )}

      <h2 className="sr-only">Search results</h2>
      {/* The margin keeps a focused button clear of the search card, which covers the top from lg on. */}
      <ul ref={list} className={cx("grid grid-cols-1 gap-2 transition-opacity @4xl:grid-cols-2 lg:[&_:is(a,button,h3)]:scroll-mt-48", refreshing && "opacity-60")}>
        {hits.map((hit) => {
          const added = picked.has(hit.project_id);
          const auto = !added && included.has(hit.project_id);
          const neededBy = listNames(builder.reasons.get(hit.project_id) ?? []);
          const kind = kindOf({ id: hit.project_id, slug: hit.slug, clientSide: hit.client_side, serverSide: hit.server_side });
          const tags = hit.categories.filter((c) => !LOADER_CATEGORIES.has(c)).slice(0, 2);
          return (
            <li
              key={hit.project_id}
              className={cx(
                "pixel flex gap-3 border-2 p-3 transition sm:gap-4",
                added ? "border-copper-line bg-copper-soft" : "card hover:border-field",
              )}
            >
              <Slot size="lg" aria-hidden><ModIcon url={hit.icon_url} /></Slot>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <h3 tabIndex={-1} className="min-w-0 font-semibold break-words text-ink focus:outline-none">{highlight(hit.title, debounced)}</h3>
                  <span className="text-sm text-faint">by {hit.author}</span>
                </div>
                <p className="mt-0.5 line-clamp-2 text-sm text-muted">{highlight(hit.description, debounced)}</p>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] text-faint">
                  <PlacementBadge kind={kind} />
                  <span className="inline-flex items-center gap-1"><Download aria-hidden className="h-3.5 w-3.5" />{formatCount(hit.downloads)}<span className="sr-only"> downloads</span></span>
                  <span className="inline-flex items-center gap-1"><Heart aria-hidden className="h-3.5 w-3.5" />{formatCount(hit.follows)}<span className="sr-only"> follows</span></span>
                  {tags.map((t) => <span key={t} className="capitalize">{t}</span>)}
                  <a
                    href={`https://modrinth.com/mod/${hit.slug}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-ink max-sm:-my-3 max-sm:py-3"
                  >
                    Modrinth <ExternalLink aria-hidden className="h-3 w-3" /><span className="sr-only">(opens {hit.title} in a new tab)</span>
                  </a>
                </div>
              </div>
              <div className="flex shrink-0 items-start">
                {added ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Added: ${hit.title}. Remove`}
                    onClick={once(() => onRemove(hit.project_id, hit.title))}
                    className="group/added hover:text-redstone"
                  >
                    {/* Pointing at it says what a click does. Both words keep their place, so the button does not change size. */}
                    <span className="grid">
                      <span className="col-start-1 row-start-1 flex items-center gap-2 text-emerald group-hover/added:invisible"><Check aria-hidden className="h-4 w-4" /> Added</span>
                      <span aria-hidden className="invisible col-start-1 row-start-1 flex items-center gap-2 group-hover/added:visible"><X className="h-4 w-4" /> Remove</span>
                    </span>
                  </Button>
                ) : auto ? (
                  // Still a button, so a library can be picked by hand, e.g. to choose where it is installed.
                  <Button
                    size="sm"
                    variant="ghost"
                    title={`Already included for ${neededBy}. Click to pick it yourself.`}
                    aria-label={`${hit.title} is already included for ${neededBy}. Pick it yourself`}
                    onClick={once(() => actions.addMod(hit))}
                  >
                    <Check aria-hidden className="h-4 w-4" /> Included
                  </Button>
                ) : (
                  <Button size="sm" aria-label={`Add ${hit.title}`} onClick={once(() => actions.addMod(hit))}>
                    <Plus aria-hidden className="h-4 w-4" /> Add
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {hits.length < total && (!error || offset > 0) && (
        <div className="mt-4 flex flex-col items-center gap-3">
          {error && <p role="alert" className="text-sm text-redstone">Could not load more mods. {error}</p>}
          <Button
            ref={moreButton}
            aria-disabled={loading || undefined}
            onClick={() => {
              if (loading) return;
              showFrom.current = hits.length;
              if (error) setAttempt((n) => n + 1);
              else setOffset(hits.length);
            }}
          >
            {loading && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />} Show more ({(total - hits.length).toLocaleString()} left)
          </Button>
        </div>
      )}
    </div>
  );
}
