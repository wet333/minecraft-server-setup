import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ExternalLink, FileUp, Layers, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { FileError, type Builder, type Renamed } from "../../hooks/useBuilder";
import type { DisplayOptions } from "../../hooks/useOptions";
import { ApiError } from "../../lib/modrinth";
import { otherModSources } from "../../lib/importCompose";
import { PLACEMENT_TEXT, kindOf } from "../../lib/sides";
import type { BuilderState, SideOverride } from "../../lib/state";
import { listNames, plural } from "../../lib/text";
import { Badge, Button, Dialog, Segmented, TextArea, Toggle, buttonClass, once } from "../ui/core";
import { ModIcon, Slot } from "../ui/slot";
import { modStatusText } from "../layout/InventoryPanel";
import { PlacementBadge } from "../steps/ModsStep";

export function ModDialog({ modId, onClose, builder, onRemove, onChooseVersion }: {
  modId: string | null;
  onClose: () => void;
  builder: Builder;
  onRemove: (id: string, title: string) => void;
  /** Leaves the details for the list of Minecraft versions. */
  onChooseVersion: () => void;
}) {
  const mod = builder.state.mods.find((m) => m.projectId === modId) ?? null;
  const status = useRef<HTMLParagraphElement>(null);
  const auto = mod ? kindOf({ ...mod, id: mod.projectId, sideOverride: null }) : "server";
  const unknown = !!mod && auto !== "recommended" && (mod.clientSide === "unknown" || mod.serverSide === "unknown");
  const { mcVersion } = builder.state;
  const absent = mod?.status === "ok" ? mod.requiredDeps.filter((d) => !d.versionId).map((d) => d.title) : [];
  // The server could do without some of these, but this page puts them there, and then every player needs them.
  const says = mod?.clientSide === "required" && mod.serverSide === "optional" && auto === "both"
    ? "needed in the players' game, optional on the server. This page installs it in both, and then every player needs it."
    : PLACEMENT_TEXT[auto].long;
  return (
    <Dialog
      open={!!mod}
      onClose={onClose}
      title={mod?.title ?? ""}
      footer={
        mod && (
          <>
            <Button variant="danger" onClick={() => (onRemove(mod.projectId, mod.title), onClose())}>
              <Trash2 aria-hidden className="h-4 w-4" /> Remove
            </Button>
            <Button variant="primary" onClick={onClose}>Done</Button>
          </>
        )
      }
    >
      {mod && (
        <div className="flex flex-col gap-5">
          <div className="flex items-start gap-4">
            <Slot size="lg" aria-hidden><ModIcon url={mod.iconUrl} /></Slot>
            <div className="min-w-0">
              <p className="text-sm text-muted">{mod.description}</p>
              <p ref={status} tabIndex={-1} className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-sm focus:outline-none">
                {modStatusText(mod, builder.state.mcVersion)}
                {mod.status === "ok" && mod.versionType !== "release" && <Badge tone="gold">{mod.versionType}</Badge>}
              </p>
              <a href={`https://modrinth.com/mod/${mod.slug}`} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-sm text-copper-ink underline underline-offset-2">
                View on Modrinth <ExternalLink aria-hidden className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>

          {mod.status === "error" && (
            <div className="pixel flex flex-wrap items-center gap-3 bg-redstone-soft p-3 text-sm text-redstone">
              Could not check this mod with Modrinth.
              <Button size="sm" onClick={() => (builder.actions.retryMod(mod.projectId), status.current?.focus())}><RefreshCw aria-hidden className="h-4 w-4" /> Try again</Button>
            </div>
          )}
          {mod.status === "incompatible" && (
            <div className="pixel flex flex-wrap items-center gap-3 bg-gold-soft p-3 text-sm text-gold">
              <p className="flex min-w-56 flex-1 items-start gap-2">
                <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" /> It does not support {mcVersion}. It stays here, but is not installed until you pick a version it supports.
              </p>
              <Button size="sm" onClick={onChooseVersion}><Layers aria-hidden className="h-4 w-4" /> Choose another version</Button>
            </div>
          )}

          <div>
            <p id="placement-label" className="font-semibold">Where it is installed</p>
            <p className="mb-2 text-sm text-muted">
              {unknown
                ? `Modrinth does not say. Until you choose, it counts as “${PLACEMENT_TEXT[auto].short}”. Look at the mod page, then choose here.`
                : auto === "recommended"
                  ? `${PLACEMENT_TEXT[auto].long} Change it if you want it somewhere else.`
                  : `Modrinth says: ${says} Mod pages are sometimes wrong; change it if you know better.`}
            </p>
            <Segmented<SideOverride | "auto">
              labelledBy="placement-label"
              size="sm"
              value={mod.sideOverride ?? "auto"}
              onChange={(v) => builder.actions.setSideOverride(mod.projectId, v === "auto" ? null : v)}
              options={[
                { value: "auto", label: auto === "recommended" ? PLACEMENT_TEXT.recommended.short : unknown ? "Not set" : "As Modrinth says" },
                { value: "both", label: "Server + players" },
                { value: "server", label: "Server only" },
                { value: "client", label: "Players only" },
              ]}
            />
            <div className="mt-2"><PlacementBadge kind={kindOf({ ...mod, id: mod.projectId })} /></div>
          </div>

          {mod.requiredDeps.length > 0 && (
            <div>
              <p className="font-semibold">Needs {mod.requiredDeps.length === 1 ? "this library" : "these libraries"}</p>
              {absent.length > 0 ? (
                <p className="text-sm text-redstone">
                  {listNames(absent)} {absent.length === 1 ? "does" : "do"} not support {mcVersion}, so {mod.title} cannot run. Remove {mod.title} or{" "}
                  <button type="button" className={buttonClass("link", "sm", "text-sm")} onClick={onChooseVersion}>choose another version</button>.
                </p>
              ) : <p className="text-sm text-muted">Added for you, in {mod.requiredDeps.length === 1 ? "a version" : "versions"} that {mod.requiredDeps.length === 1 ? "works" : "work"} with it.</p>}
              <ul className="mt-2 flex flex-col gap-1 text-sm">
                {mod.requiredDeps.map((d) => (
                  <li key={d.id} className="flex flex-wrap justify-between gap-2">
                    <span>{d.title}</span>
                    {d.versionId ? (
                      <span className="font-mono text-xs text-faint">{d.versionNumber}{d.versionType !== "release" && ` (${d.versionType})`}</span>
                    ) : (
                      <Badge tone="redstone">does not support {mcVersion}</Badge>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}

export function ImportDialog({ open, onClose, builder }: { open: boolean; /** `imported`: the page behind it is another one now. */ onClose: (imported: boolean) => void; builder: Builder }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<(Omit<Awaited<ReturnType<Builder["actions"]["readFile"]>>, "apply"> & { undo: () => void }) | null>(null);
  // Closing the dialog while the mods are looked up cancels the import.
  const run = useRef(0);
  const summary = useRef<HTMLDivElement>(null);
  // The form is gone, and with it the place of the keyboard; the result is what to read next.
  useEffect(() => {
    if (result) summary.current?.focus();
  }, [result]);

  // What was pasted stays for the next time, unless it was imported: a stray Escape must not lose it.
  // The browser's Back closes the dialog too, without asking here.
  useEffect(() => {
    if (open) return;
    run.current++;
    setBusy(false);
    setError(null);
    setResult(null);
  }, [open]);
  const close = () => onClose(!!result);
  const start = async () => {
    if (busy) return;
    const id = ++run.current;
    setBusy(true);
    setError(null);
    try {
      const { apply, ...summary } = await builder.actions.readFile(text);
      if (id !== run.current) return;
      setResult({ ...summary, undo: apply() });
      setText("");
    } catch (e) {
      if (id !== run.current) return;
      setError(e instanceof FileError ? e.message : `The mods in the file could not be looked up, so nothing was changed. ${e instanceof ApiError ? e.message : "Try again in a moment."}`);
    } finally {
      if (id === run.current) setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title={!result ? "Import docker-compose.yml" : result.server ? "Your server is imported" : "Settings imported"}
      description={result ? undefined : "For a server that runs the Docker image itzg/minecraft-server (see the line that starts with “image:” in the file). Versions that the file leaves open are set; the rest stays as it is until you change it here. The import replaces the setup on this page."}
      footer={
        result ? (
          <>
            <Button variant="ghost" onClick={() => (result.undo(), close())}>Undo import</Button>
            <Button variant="primary" onClick={once(close)}>Continue</Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={close}>Cancel</Button>
            <Button variant="primary" onClick={start} disabled={!text.trim()} aria-disabled={busy || undefined}>
              {busy && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />} Import
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div ref={summary} tabIndex={-1} role="group" aria-labelledby="import-summary" className="flex flex-col gap-4 focus:outline-none">
          <p id="import-summary">
            Minecraft {result.mcVersion} with {result.mods ? plural(result.mods, "mod") : builder.unseen.length ? "no mods that this page can list" : "no mods"}
            {result.libraries > 0 && ` and ${plural(result.libraries, "library", "libraries")}`}.{result.server && " Nothing changes on your server until you replace its file."}
          </p>
          {result.warnings.length > 0 && (
            <section aria-labelledby="import-notes" className="pixel bg-gold-soft p-4 text-sm">
              <h3 id="import-notes" className="flex items-center gap-2 font-semibold text-gold"><AlertTriangle aria-hidden className="h-4 w-4" /> Worth a look</h3>
              <ul className="mt-2 flex flex-col gap-2">{result.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            </section>
          )}
          <p className="text-sm text-muted">Mods that only run in the players' game are not in docker-compose.yml. If your friends use any, add them again.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <label className="pixel relative flex cursor-pointer items-center justify-center gap-2 border-2 border-dashed border-field p-4 text-sm font-semibold hover:border-copper-line has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-(color:--focus)">
            <FileUp aria-hidden className="h-4 w-4" /> <span>Choose a file<span className="max-sm:hidden"> or drop it here</span></span>
            {/* It covers the box, because a file input takes a dropped file by itself. */}
            <input
              type="file"
              accept=".yml,.yaml,text/yaml"
              aria-label="Choose a docker-compose.yml file"
              className="absolute inset-0 cursor-pointer opacity-0"
              onChange={async (e) => {
                const input = e.target;
                const file = input.files?.[0];
                if (file) setText(await file.text());
                // The browser says nothing about the same file again, which may be a corrected one.
                input.value = "";
              }}
            />
          </label>
          <label htmlFor="import-text" className="text-sm text-muted">…or paste it here</label>
          <TextArea id="import-text" rows={10} value={text} onChange={(e) => setText(e.target.value)} className="font-mono text-[13px]" spellCheck={false} aria-describedby={error ? "import-error" : undefined} />
          {error && <p id="import-error" role="alert" className="text-sm font-semibold text-redstone">{error}</p>}
        </div>
      )}
    </Dialog>
  );
}

/** "my-server: Minecraft 1.21.1, 12 mods" */
const describe = (s: Partial<BuilderState>) => `Minecraft ${s.mcVersion || "version not chosen"}, ${s.mods?.length ? plural(s.mods.length, "mod") : otherModSources(s.carried?.source).length ? "no mods listed here" : "no mods"}`;

/** For whoever has a server on record, made here or imported: only this page forgets it. */
const FORGETS = "The page also forgets the server that your setup is for. The server itself is not touched; to change it later, import its docker-compose.yml.";

/** A share link never replaces a setup by itself. */
export function SharedDialog({ builder, onOpened }: { builder: Builder; onOpened: (opened: { undo: () => void; renamed: Renamed; mods: number }) => void }) {
  const { shared, state, actions } = builder;
  const setup = shared?.kind === "ask" ? shared.setup : null;
  return (
    <Dialog
      open={!!setup || shared?.kind === "damaged"}
      onClose={actions.dismissShared}
      size="sm"
      title={setup ? "Open the shared setup?" : "This link does not work"}
      footer={
        setup ? (
          <>
            <Button variant="ghost" onClick={actions.dismissShared}>Keep mine</Button>
            <Button variant="primary" onClick={() => onOpened(actions.openShared(setup))}>Open it</Button>
          </>
        ) : (
          <Button variant="primary" onClick={actions.dismissShared}>Close</Button>
        )
      }
    >
      {setup ? (
        <>
          <p>It replaces the setup saved in this browser.{state.deployed && ` ${FORGETS}`}</p>
          <dl className="mt-4 flex flex-col gap-3">
            {[{ label: "In the link", s: setup }, { label: "Yours, to be replaced", s: state }].map(({ label, s }) => (
              <div key={label} className="pixel bg-slot px-3 py-2">
                <dt className="text-sm text-muted">{label}</dt>
                <dd className="font-semibold break-words">{s.serverName || "Unnamed server"}</dd>
                <dd className="text-sm">{describe(s)}</dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <p>It is damaged or incomplete: chat apps sometimes cut long links. Ask for it again. Your own setup was not changed.</p>
      )}
    </Dialog>
  );
}

export function OptionsDialog({ open, onClose, options, setOptions }: {
  open: boolean;
  onClose: () => void;
  options: DisplayOptions;
  setOptions: (o: Partial<DisplayOptions>) => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} size="sm" title="Display options" footer={<Button variant="primary" onClick={onClose}>Done</Button>}>
      <div className="flex flex-col gap-5">
        <Toggle id="reduce-motion" label="Reduce motion" hint="Turns off animations. Your system setting is always respected." checked={options.reduceMotion} onChange={(reduceMotion) => setOptions({ reduceMotion })} />
      </div>
    </Dialog>
  );
}

export function ResetDialog({ open, onClose, onConfirm, server }: { open: boolean; onClose: () => void; onConfirm: () => void; /** This page knows a server. */ server: boolean }) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title="Start over?"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => (onConfirm(), onClose())}>Clear everything</Button>
        </>
      }
    >
      <p className="text-muted">This clears the version, your mods and every setting. Files you already downloaded are not affected.{server && ` ${FORGETS}`}</p>
    </Dialog>
  );
}
