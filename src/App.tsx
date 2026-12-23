import { useEffect, useRef, useState } from "react";
import { useBuilder, type Renamed } from "./hooks/useBuilder";
import { useMediaQuery } from "./hooks/useMediaQuery";
import { useOptions } from "./hooks/useOptions";
import { hasRun, needsUpdate, onlyForFriends, onlyPlayersChanged, replacesServer } from "./lib/existing";
import { buildPlayerModsZip, buildServerKit, kitNames } from "./lib/kit";
import { saveFile, saveGeneratedFile } from "./lib/download";
import { ApiError, formatSize, type DownloadProgress } from "./lib/modrinth";
import { shareUrl } from "./lib/share";
import { exportBlock, type ExportBlock } from "./lib/status";
import { listNames } from "./lib/text";
import { Header } from "./components/layout/Header";
import { ServerPanel, sheetRowId, type PanelTab } from "./components/layout/InventoryPanel";
import { DOCK_COMPOSE, DOCK_INVENTORY, Dock, Footer, StepNav } from "./components/layout/Chrome";
import { VersionStep, goToVersions } from "./components/steps/VersionStep";
import { ModsStep, forgetSearch } from "./components/steps/ModsStep";
import { ServerStep } from "./components/steps/ServerStep";
import { EULA_ID, ExportStep, PROBLEMS_ID, FAILURE_ID, UPDATE_ID, type Busy, type Failure } from "./components/steps/ExportStep";
import { RunGuideDialog, type Exported } from "./components/dialogs/RunGuideDialog";
import { ImportDialog, ModDialog, OptionsDialog, ResetDialog, SharedDialog } from "./components/dialogs/OtherDialogs";
import { UpdatesDialog } from "./components/dialogs/UpdatesDialog";
import { Button, Dialog, Field, PreviewProvider, TextInput, copyText, cx, useToast } from "./components/ui/core";

type DialogName = "guide" | "import" | "updates" | "options" | "reset" | null;

/** Messages about the server on record: a new one takes the place of the last, whose button is no longer true. */
const SERVER = "server";
/** Chats often stop at 10 or 25 MB. */
const BIG_ZIP = 10 * 2 ** 20;

const opened = (renamed: Renamed, mods: number) => `Opened the setup from the link. Check it, then download the kit.${mods ? " Its mods use their newest versions." : ""}${named(renamed)}`;
const named = (r: Renamed) => (r ? ` Named ${r.to}, so that it does not replace your ${r.from}.` : "");

export default function App() {
  const builder = useBuilder();
  const { state, actions } = builder;
  const [options, setOptions] = useOptions();
  // The panel with the inventory and docker-compose.yml opens on demand: beside the content on wide screens, as a sheet on phones.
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
    toast({ group: SERVER, message: opened(builder.shared.renamed, state.mods.length) });
    actions.dismissShared();
  }, [builder.shared, actions, toast]);

  // The reminder goes away for good once the EULA is accepted, also if the box is unticked later.
  useEffect(() => {
    if (state.eulaAccepted) setEulaError(false);
  }, [state.eulaAccepted]);

  /** Friends' names are personal, so say that they go along. */
  const usernames = !!(state.server.ops.trim() || state.server.whitelist.trim());
  const removeMod = (id: string, title: string) => {
    const undo = actions.removeMod(id);
    toast({ message: `Removed ${title}.`, action: { label: "Undo", onClick: undo } });
  };

  const carries = `It has your mods and settings${usernames ? ", and the usernames you entered" : ""}, but not your EULA choice or passwords.`;
  const share = async () => {
    const url = shareUrl(state);
    if (await copyText(url)) toast({ message: `Share link copied. ${carries}` });
    else setLink(url);
  };
  /** The same link for its owner, who has to get it from the phone to the computer. */
  const sendToComputer = async () => {
    const url = shareUrl(state);
    if ("share" in navigator) {
      try {
        await navigator.share({ title: `Minecraft server setup: ${state.serverName}`, url });
        return;
      } catch (e) {
        // Closed again without choosing anything.
        if ((e as Error).name === "AbortError") return;
      }
    }
    if (await copyText(url)) toast({ message: "Link copied. Send it to yourself by email or chat, open it on the computer and download the kit there." });
    else setLink(url);
  };

  const names = kitNames(state);
  /** The kit in hand is not the first one, and nobody said whether an earlier one runs. */
  const unanswered = state.doubt && !hasRun(state);
  /** Shows "Downloading mods 3/12…" on the button while jars come in from Modrinth. */
  const progressFor = (kind: "kit" | "players") => ({ done, total }: DownloadProgress) =>
    setBusy({ kind, label: done < total ? `Downloading mods ${done}/${total}…` : "Zipping…" });
  /** Said at once, and left next to the button for whoever looked away. */
  const failed = (kind: "kit" | "players", e: unknown) => {
    const message = `Could not build ${kind === "kit" ? "the kit" : "the zip for friends"}. ${e instanceof ApiError ? e.message : "Something went wrong. Try again in a moment."}`;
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
    setTimeout(() => {
      document.getElementById(block === "eula" ? EULA_ID : PROBLEMS_ID)?.focus();
      // The focus only brings the box to tick into view, and the reason is below it.
      if (block === "eula") document.getElementById(EULA_ID)?.closest(".pixel")?.scrollIntoView({ block: "nearest" });
    }, 50);
  };
  /** Gate for every way docker-compose.yml leaves the app. */
  const canExport = () => {
    const block = exportBlock(state, builder.issues);
    if (block) showBlock(block);
    return !block;
  };

  const focusUpdateSteps = () => setTimeout(() => document.getElementById(UPDATE_ID)?.focus(), 50);

  /** The kit against the setup as it is now, for a message that was shown before the last changes. */
  const kitNow = useRef(builder.kit);
  kitNow.current = builder.kit;
  const neverRan = () => {
    actions.neverRan();
    toast({ group: SERVER, message: "Noted: that server never ran, so there is nothing to update." });
    // With the kit for this setup in hand, the next thing is its first start.
    if (kitNow.current !== "current") return;
    setExported("first");
    setDialog("guide");
  };

  const downloadKit = async () => {
    if (busy || !canExport()) return;
    setFailure(null);
    setBusy({ kind: "kit", label: "Crafting…" });
    try {
      const saved = await saveGeneratedFile(names.zip, "application/zip", "Zip archive", [".zip"], () => buildServerKit(state, progressFor("kit")));
      if (!saved) return;
      // Nobody said whether the earlier one runs.
      const again = !!state.deployed && !state.deployed.imported && !hasRun(state);
      setSavedZip({ name: saved, folder: names.folder });
      // What went into the zip, not what the page shows after a long download.
      actions.markDeployed(state, true);
      const guide = () => {
        setExported(state.deployed ? "again" : "first");
        setDialog("guide");
      };
      if (onlyPlayersChanged(state) && !needsUpdate(state)) {
        toast({ group: SERVER, message: `Saved ${saved}. Nothing changes on your server, and your friends need no new mods.` });
      } else if (replacesServer(state) && !needsUpdate(state)) {
        toast({ group: SERVER, message: `Saved ${saved}. Your server runs this kit already.` });
      } else if (replacesServer(state) && !onlyForFriends(state)) {
        // The run guide starts a new server, which would leave this one's world behind or convert it without a backup.
        toast({
          group: SERVER,
          message: `Saved ${saved}. Next, follow “Update your server” in the Export step.`,
          // A server made here may never have been started; then there is nothing to update or to warn about.
          ...(again ? { action: { label: "I never started it", onClick: neverRan } } : {}),
        });
        focusUpdateSteps();
      } else {
        // The Undo of an older message would bring back another setup than the one of this kit.
        toast({ group: SERVER, message: "" });
        guide();
      }
    } catch (e) {
      failed("kit", e);
    } finally {
      setBusy(null);
    }
  };
  const downloadCompose = async () => {
    if (!canExport()) return;
    const saved = await saveFile("docker-compose.yml", new Blob([builder.yaml], { type: "application/yaml" }), "docker-compose.yml", [".yml", ".yaml"]);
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
      let size = 0;
      const saved = await saveGeneratedFile(names.playersZip, "application/zip", "Zip archive", [".zip"], async () => {
        const zip = await buildPlayerModsZip(state, progressFor("players"));
        size = zip?.size ?? 0;
        return zip;
      });
      if (saved) toast({
        message: `Saved ${saved} (${formatSize(size)}). Send it to your friends; ${names.instructions} inside explains the rest.${size > BIG_ZIP ? " If your chat does not take it, put it on Google Drive or a similar service and send the link." : ""}`,
      });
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
  const undoable = (message: string, undo: () => void, group?: string) => toast({ message, group, action: { label: "Undo", onClick: undo } });
  const showGuide = () => {
    // It asks until there is an answer.
    setExported(unanswered && builder.kit === "current" && !hasRun(state) ? "again" : null);
    setDialog("guide");
  };
  const confirmUpdated = () => undoable("Noted: your server runs the last file from this page.", actions.confirmUpdated(), SERVER);
  // An Undo can take the mod away while its details are open; they must not open again with the next time it is picked.
  useEffect(() => {
    if (openMod && !state.mods.some((m) => m.projectId === openMod)) setOpenMod(null);
  }, [openMod, state.mods]);
  // The browser's Back goes to the step before, so what covers the page goes away. The panel beside it is not in the way.
  useEffect(() => {
    const uncover = () => {
      sheet.current = null;
      setDialog(null);
      setOpenMod(null);
      setLink(null);
      document.getElementById("app-menu")?.hidePopover();
      if (!desktop) setPanel(null);
      setTimeout(() => document.activeElement === document.body && document.querySelector<HTMLElement>("main h1")?.focus({ preventScroll: true }), 50);
    };
    window.addEventListener("popstate", uncover);
    return () => window.removeEventListener("popstate", uncover);
  }, [desktop]);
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
              again={unanswered}
              onDownloadKit={downloadKit}
              onDownloadCompose={downloadCompose}
              onDownloadPlayerMods={downloadPlayerMods}
              onShowGuide={showGuide}
              onSendToComputer={sendToComputer}
              onOpenMod={openModDetails}
              onRemoveMod={removeMod}
              onNewServer={() => {
                const { serverName, port, shared, undo } = actions.forgetServer();
                const now = `This is now a new server called ${serverName}, on port ${port}`;
                const one = shared.length === 1;
                undoable(shared.length
                  ? `${now}. ${listNames(shared.map((p) => p.label))} ${one ? "uses the same port" : "use the same ports"} as on the old server (${listNames(shared.map((p) => p.port))}), so both servers cannot run on one computer at the same time. To run both, remove ${one ? "it" : "them"} from one of them.`
                  : `${now}, so that it can run next to the old one.`, undo, SERVER);
              }}
              onNeverRan={neverRan}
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
        onClose={(imported) => {
          setDialog(null);
          // An import goes on in another step, so its title is what to read next.
          setTimeout(() => (imported || document.activeElement === document.body) && document.querySelector<HTMLElement>("main h1")?.focus({ preventScroll: true }), 50);
        }}
        builder={builder}
      />
      <SharedDialog builder={builder} onOpened={({ undo, renamed, mods }) => {
        undoable(opened(renamed, mods), undo, SERVER);
        // It goes on in another step, so its title is what to read next.
        setTimeout(() => document.querySelector<HTMLElement>("main h1")?.focus({ preventScroll: true }), 50);
      }} />
      <UpdatesDialog open={dialog === "updates"} onClose={() => setDialog(null)} builder={builder} onUpdated={undoable} />
      <OptionsDialog open={dialog === "options"} onClose={() => setDialog(null)} options={options} setOptions={setOptions} />
      <ResetDialog
        open={dialog === "reset"}
        onClose={() => setDialog(null)}
        server={!!state.deployed}
        onConfirm={() => {
          forgetSearch();
          setSavedZip(null);
          const { undo, renamed } = actions.reset();
          undoable(`Started over.${named(renamed)}`, undo, SERVER);
        }}
      />
      <Dialog
        open={link !== null}
        onClose={() => setLink(null)}
        size="sm"
        title="Copy this link"
        description="Your browser blocked copying, so select it and copy it yourself."
        footer={<Button variant="primary" onClick={() => setLink(null)}>Done</Button>}
      >
        <Field id="share-link" label="Share link" hint={carries}>
          <TextInput id="share-link" readOnly value={link ?? ""} onFocus={(e) => e.currentTarget.select()} aria-describedby="share-link-hint" />
        </Field>
      </Dialog>
      <ModDialog
        modId={openMod} onClose={closeModDetails} builder={builder} onRemove={removeMod}
        onChooseVersion={() => {
          sheet.current = null;
          setOpenMod(null);
          goToVersions(actions.goTo);
        }}
      />
    </PreviewProvider>
  );
}
