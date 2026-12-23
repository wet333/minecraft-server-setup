import { useEffect, useRef, useState } from "react";
import { useBuilder } from "./hooks/useBuilder";
import { useMediaQuery } from "./hooks/useMediaQuery";
import { useOptions } from "./hooks/useOptions";
import { replacesServer } from "./lib/existing";
import { buildPlayerModsZip, buildServerKit, kitNames } from "./lib/kit";
import { saveFile, saveGeneratedFile } from "./lib/download";
import { ApiError, type DownloadProgress } from "./lib/modrinth";
import { shareUrl } from "./lib/share";
import { exportBlock, type ExportBlock } from "./lib/status";
import { Header } from "./components/layout/Header";
import { ServerPanel, sheetRowId, type PanelTab } from "./components/layout/InventoryPanel";
import { DOCK_COMPOSE, DOCK_INVENTORY, Dock, Footer, StepNav } from "./components/layout/Chrome";
import { VersionStep } from "./components/steps/VersionStep";
import { ModsStep, forgetSearch } from "./components/steps/ModsStep";
import { ServerStep } from "./components/steps/ServerStep";
import { EULA_ID, ExportStep, PROBLEMS_ID, FAILURE_ID, UPDATE_ID, type Busy, type Failure } from "./components/steps/ExportStep";
import { RunGuideDialog, type Exported } from "./components/dialogs/RunGuideDialog";
import { ImportDialog, ModDialog, OptionsDialog, ResetDialog, SharedDialog } from "./components/dialogs/OtherDialogs";
import { UpdatesDialog } from "./components/dialogs/UpdatesDialog";
import { Button, Dialog, Field, PreviewProvider, TextInput, copyText, cx, useToast } from "./components/ui/core";

type DialogName = "guide" | "import" | "updates" | "options" | "reset" | null;

export default function App() {
  const builder = useBuilder();
  const { state, actions } = builder;
  const [options, setOptions] = useOptions();
  // The inventory/compose panel opens on demand: beside the content on wide screens, as a sheet on phones.
  const desktop = useMediaQuery("(min-width: 64rem)");
  const toast = useToast();
  const [dialog, setDialog] = useState<DialogName>(null);
  const [openMod, setOpenMod] = useState<string | null>(null);
  const [exported, setExported] = useState<Exported>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [failure, setFailure] = useState<Failure>(null);
  /** The name a kit was saved under, and the folder in it: after a rename the next kit has another one. */
  const [savedZip, setSavedZip] = useState<{ name: string; folder: string } | null>(null);
  /** A share link that could not be copied, to copy by hand. */
  const [link, setLink] = useState<string | null>(null);
  const [panel, setPanel] = useState<PanelTab | null>(null);
  const [eulaError, setEulaError] = useState(false);

  useEffect(() => {
    if (builder.shared?.kind !== "opened") return;
    toast({ message: "Opened the shared setup. Its mods come at their newest versions." });
    actions.dismissShared();
  }, [builder.shared, actions, toast]);

  // The reminder goes away for good once the EULA is accepted, also if the box is unticked later.
  useEffect(() => {
    if (state.eulaAccepted) setEulaError(false);
  }, [state.eulaAccepted]);

  /** Friends' names are personal, so say that they go along. */
  const named = !!(state.server.ops.trim() || state.server.whitelist.trim());
  const removeMod = (id: string, title: string) => {
    const undo = actions.removeMod(id);
    toast({ message: `Removed ${title}.`, action: { label: "Undo", onClick: undo } });
  };

  const carries = `It carries your mods and settings${named ? ", with the usernames you entered" : ""}. Never your EULA choice or passwords.`;
  const share = async () => {
    const url = shareUrl(state);
    if (await copyText(url)) toast({ message: `Share link copied. ${carries}` });
    else setLink(url);
  };

  const names = kitNames(state);
  /** Shows "Downloading mods 3/12…" on the button while jars come in from Modrinth. */
  const progressFor = (kind: "kit" | "players") => ({ done, total }: DownloadProgress) =>
    setBusy({ kind, label: done < total ? `Downloading mods ${done}/${total}…` : "Zipping…" });
  /** Said at once, and left next to the button for whoever looked away. */
  const failed = (kind: "kit" | "players", e: unknown) => {
    const message = `Could not build ${kind === "kit" ? "the kit" : "the zip for your friends"}. ${e instanceof ApiError ? e.message : "Something went wrong. Try again in a moment."}`;
    setFailure({ kind, message });
    // On phones the button is in the dock, away from the note.
    if (kind === "kit") setTimeout(() => document.getElementById(FAILURE_ID)?.scrollIntoView({ block: "nearest" }), 50);
    toast({ message });
  };

  /** Shows what blocks an export, in the Export step, and moves focus there. */
  const showBlock = (block: NonNullable<ExportBlock>) => {
    // The guide can start a download too, and would cover what is missing.
    setDialog(null);
    if (block === "eula") setEulaError(true);
    if (!desktop) setPanel(null);
    if (block === "pending") {
      toast({ message: builder.issues.find((i) => i.pending)?.message ?? "Try again in a few seconds." });
      return;
    }
    if (state.tab !== "export") actions.goTo("export");
    // After the step has rendered and the phone sheet has given focus back.
    setTimeout(() => document.getElementById(block === "eula" ? EULA_ID : PROBLEMS_ID)?.focus(), 50);
  };
  /** Gate for every way the compose file leaves the app. */
  const canExport = () => {
    const block = exportBlock(state, builder.issues);
    if (block) showBlock(block);
    return !block;
  };

  const focusUpdateSteps = () => setTimeout(() => document.getElementById(UPDATE_ID)?.focus(), 50);

  const downloadKit = async () => {
    if (busy || !canExport()) return;
    setFailure(null);
    setBusy({ kind: "kit", label: "Crafting…" });
    try {
      const saved = await saveGeneratedFile(names.zip, "application/zip", "Zip archive", [".zip"], () => buildServerKit(state, progressFor("kit")));
      if (!saved) return;
      setSavedZip({ name: saved, folder: names.folder });
      // What went into the zip, not what the page shows after a long download.
      actions.markDeployed(state, true);
      const guide = () => {
        setExported(state.deployed ? "again" : "first");
        setDialog("guide");
      };
      if (replacesServer(state)) {
        // The run guide starts a new server, which would leave this one's world behind or convert it without a backup.
        toast({
          message: `Saved ${saved}. Follow the steps below to put it on your server.`,
          // A server made here may never have been started; then there is nothing to update or to warn about.
          ...(state.deployed?.imported ? {} : { action: { label: "It never ran", onClick: () => (actions.neverRan(), guide()) } }),
        });
        focusUpdateSteps();
      } else guide();
    } catch (e) {
      failed("kit", e);
    } finally {
      setBusy(null);
    }
  };
  const downloadCompose = async () => {
    if (!canExport()) return;
    const saved = await saveFile("docker-compose.yml", new Blob([builder.yaml], { type: "application/yaml" }), "Docker Compose file", [".yml", ".yaml"]);
    if (saved) actions.markDeployed(state);
  };
  const downloadPlayerMods = async () => {
    if (busy) return;
    // Friends' mods do not depend on the EULA, only on the mods being sorted out.
    const block = exportBlock(state, builder.issues);
    if (block && block !== "eula") return showBlock(block);
    setFailure(null);
    setBusy({ kind: "players", label: "Preparing…" });
    try {
      const saved = await saveGeneratedFile(names.playersZip, "application/zip", "Zip archive", [".zip"], () => buildPlayerModsZip(state, progressFor("players")));
      if (saved) toast({ message: `Saved ${saved}. Send it to your friends; ${names.instructions} inside explains the rest.` });
    } catch (e) {
      failed("players", e);
    } finally {
      setBusy(null);
    }
  };

  /** The sheet to go back to after looking at a mod from it. */
  const sheet = useRef<PanelTab | null>(null);
  const openModDetails = (id: string) => {
    // On phones the sheet closes so the details dialog is not stacked on top of it.
    sheet.current = desktop ? null : panel;
    if (!desktop) setPanel(null);
    setOpenMod(id);
  };
  const openUpdates = () => {
    if (!desktop) setPanel(null);
    setDialog("updates");
  };
  const undoable = (message: string, undo: () => void) => toast({ message, action: { label: "Undo", onClick: undo } });
  const showGuide = () => {
    setExported(null);
    setDialog("guide");
  };
  const confirmUpdated = () => undoable("Your server is up to date with this page.", actions.confirmUpdated());
  const closeModDetails = () => {
    setOpenMod(null);
    const back = sheet.current;
    sheet.current = null;
    if (back) {
      // Back to the same place in the list, or next to a mod that was removed.
      const at = state.mods.findIndex((m) => m.projectId === openMod);
      const rows = [state.mods[at], state.mods[at + 1], state.mods[at - 1]].flatMap((m) => (m ? sheetRowId(m.projectId) : []));
      // The details give focus back to the page first, so the sheet knows where to return it.
      setTimeout(() => {
        setPanel(back);
        setTimeout(() => rows.map((id) => document.getElementById(id)).find(Boolean)?.focus(), 50);
      });
      return;
    }
    // Fixing or removing a mod can take away the Export notice that opened this dialog; without it
    // the browser would drop focus to the page.
    setTimeout(() => {
      if (document.activeElement === document.body) (document.getElementById("kit-title") ?? document.getElementById(DOCK_INVENTORY))?.focus({ preventScroll: true });
    }, 50);
  };
  const panelContent = (fill: boolean) =>
    panel && (
      <ServerPanel
        builder={builder}
        tab={panel}
        onTab={setPanel}
        onClose={fill ? () => {
          document.getElementById(panel === "compose" ? DOCK_COMPOSE : DOCK_INVENTORY)?.focus();
          setPanel(null);
        } : undefined}
        onLeave={() => !fill && setPanel(null)}
        onOpenMod={openModDetails}
        onCheckUpdates={openUpdates}
        onCopied={() => actions.markDeployed(state)}
        onDownloadCompose={downloadCompose}
        canExport={canExport}
        fill={fill}
      />
    );

  return (
    <PreviewProvider>
      <a href="#main" onClick={(e) => (e.preventDefault(), document.getElementById("main")?.focus())} className="pixel btn-primary fixed top-2 left-2 z-50 -translate-y-20 px-4 py-2 font-semibold focus:translate-y-0">
        Skip to content
      </a>
      <a
        href="#dock"
        // As a real link it would add a step to the browser's history.
        onClick={(e) => (e.preventDefault(), document.getElementById("dock")?.focus())}
        className="pixel btn-primary fixed top-2 left-2 z-50 -translate-y-20 px-4 py-2 font-semibold focus:translate-y-0"
      >
        Skip to your mods and the next step
      </a>
      <Header
        builder={builder}
        onShowGuide={showGuide}
        onShare={share}
        onImport={() => setDialog("import")}
        onOptions={() => setDialog("options")}
        onReset={() => setDialog("reset")}
      />

      <div className={cx("mx-auto grid max-w-[1320px] gap-8 px-4 pt-8 sm:px-6", desktop && panel && "grid-cols-[minmax(0,1fr)_420px]")}>
        <main id="main" tabIndex={-1} className="@container min-w-0 focus:outline-none">
          {state.tab === "version" && <VersionStep builder={builder} onImport={() => setDialog("import")} />}
          {state.tab === "mods" && <ModsStep builder={builder} onOpenMod={openModDetails} onRemove={removeMod} onCheckUpdates={openUpdates} />}
          {state.tab === "server" && <ServerStep builder={builder} />}
          {state.tab === "export" && (
            <ExportStep
              builder={builder}
              busy={busy}
              failure={failure}
              eulaError={eulaError}
              onDownloadKit={downloadKit}
              onDownloadCompose={downloadCompose}
              onDownloadPlayerMods={downloadPlayerMods}
              onShowGuide={showGuide}
              onShare={share}
              onOpenMod={openModDetails}
              onRemoveMod={removeMod}
              onNewServer={() => {
                const { serverName, undo } = actions.forgetServer();
                undoable(`This is now a new server called ${serverName}. If the old one runs on the same computer, give this one another port.`, undo);
              }}
              onUpdated={confirmUpdated}
            />
          )}
          <StepNav builder={builder} />
        </main>
        {desktop && panel && (
          <aside
            aria-label="Your server"
            className="pixel sticky top-[calc(var(--header-h)+16px)] h-[calc(100vh-var(--header-h)-var(--dock-h)-32px)] overflow-hidden card"
          >
            {panelContent(true)}
          </aside>
        )}
      </div>

      <Footer />
      <Dock builder={builder} panel={panel} busy={busy} onPanel={setPanel} onOpenMod={openModDetails} onDownloadKit={downloadKit} onShowGuide={showGuide} />

      {!desktop && (
        <Dialog open={!!panel} onClose={() => setPanel(null)} title="Your server">
          <div className="-mx-5 -my-5">{panelContent(false)}</div>
        </Dialog>
      )}
      <RunGuideDialog open={dialog === "guide"} onClose={() => setDialog(null)} builder={builder} exported={exported} busy={busy} failure={failure} savedZip={savedZip?.folder === names.folder ? savedZip.name : null} onDownloadPlayerMods={downloadPlayerMods} onUpdated={confirmUpdated} />
      <ImportDialog
        open={dialog === "import"}
        onClose={() => {
          setDialog(null);
          // After an import the link that opened it may be gone with its step.
          setTimeout(() => document.activeElement === document.body && document.querySelector<HTMLElement>("main h1")?.focus({ preventScroll: true }), 50);
        }}
        builder={builder}
      />
      <SharedDialog builder={builder} onOpened={(undo) => undoable("Opened the shared setup. Its mods come at their newest versions.", undo)} />
      <UpdatesDialog open={dialog === "updates"} onClose={() => setDialog(null)} builder={builder} onUpdated={undoable} />
      <OptionsDialog open={dialog === "options"} onClose={() => setDialog(null)} options={options} setOptions={setOptions} />
      <ResetDialog
        open={dialog === "reset"}
        onClose={() => setDialog(null)}
        onConfirm={() => {
          forgetSearch();
          setSavedZip(null);
          undoable("Started over.", actions.reset());
        }}
      />
      <Dialog
        open={link !== null}
        onClose={() => setLink(null)}
        size="sm"
        title="Copy this link"
        description="Your browser blocked copying, so copy it from here."
        footer={<Button variant="primary" onClick={() => setLink(null)}>Done</Button>}
      >
        <Field id="share-link" label="Share link" hint={carries}>
          <TextInput id="share-link" readOnly value={link ?? ""} onFocus={(e) => e.currentTarget.select()} aria-describedby="share-link-hint" />
        </Field>
      </Dialog>
      <ModDialog modId={openMod} onClose={closeModDetails} builder={builder} onRemove={removeMod} />
    </PreviewProvider>
  );
}
