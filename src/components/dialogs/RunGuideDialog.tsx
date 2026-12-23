import { useRef, useState, type ReactNode } from "react";
import { AlertTriangle, Check, CheckCircle2, ChevronRight, Circle, Loader2, Package, PartyPopper } from "lucide-react";
import type { Builder } from "../../hooks/useBuilder";
import { serviceName } from "../../lib/compose";
import { detectOs } from "../../lib/download";
import { hasRun, isUpdating, needsUpdate, replacesServer, stepsToUpdate } from "../../lib/existing";
import {
  EVERYDAY_COMMANDS, EVERYDAY_WHERE, FRIEND_PATHS, PLATFORMS, PRIVATE_NETWORK, TROUBLESHOOTING, forService, friendAddress, friendSteps, inviteMessage, joinSteps, startSteps, withPort,
  type FriendPath, type GuideStep, type Platform,
} from "../../lib/guide";
import { joinContext, kitNames } from "../../lib/kit";
import { plural } from "../../lib/text";
import { FailureNote, busyProps, type Busy, type Failure } from "../steps/ExportStep";
import { Button, CodeBlock, Dialog, Field, Linkify, Segmented, TextInput, cx, segmentRows } from "../ui/core";

function PlatformTabs({ value, onChange }: { value: Platform; onChange: (p: Platform) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (i: number) => {
    const next = (i + PLATFORMS.length) % PLATFORMS.length;
    onChange(PLATFORMS[next].id);
    refs.current[next]?.focus();
  };
  return (
    <div role="tablist" aria-label="Your system" className={cx("pixel slot gap-1 p-1", segmentRows(PLATFORMS.length))}>
      {PLATFORMS.map((p, i) => (
        <button
          key={p.id}
          ref={(el) => {
            refs.current[i] = el;
          }}
          id={`tab-${p.id}`}
          role="tab"
          type="button"
          aria-selected={value === p.id}
          aria-controls="platform-panel"
          tabIndex={value === p.id ? 0 : -1}
          onClick={() => onChange(p.id)}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") (e.preventDefault(), move(i + 1));
            if (e.key === "ArrowLeft") (e.preventDefault(), move(i - 1));
          }}
          className={cx("pixel h-9 flex-1 px-3 text-sm font-semibold max-sm:h-11", value === p.id ? "btn-selected" : "text-muted hover:bg-hover hover:text-ink")}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}

/** Numbered steps to tick off. Copying the command of one ticks it too. */
function StepList({ builder, steps, group }: { builder: Builder; steps: GuideStep[]; group: string }) {
  const { state, actions } = builder;
  return (
    <ol className="mt-4 flex flex-col gap-5">
      {steps.map((step, i) => {
        const key = `${group}:${step.title}`;
        const done = state.guideDone.includes(key);
        return (
          <li key={key} className="flex gap-3">
            <button
              type="button"
              role="checkbox"
              aria-checked={done}
              aria-label={`Mark “${step.title}” as done`}
              onClick={() => actions.tickGuide(key)}
              className="relative mt-0.5 h-7 w-7 shrink-0 text-faint after:absolute after:-inset-2 after:content-[''] hover:text-ink"
            >
              {done ? <CheckCircle2 aria-hidden className="h-7 w-7 text-emerald" /> : <Circle aria-hidden className="h-7 w-7" />}
            </button>
            <div className="min-w-0 flex-1">
              <h4 className={cx("font-semibold", done && "text-muted line-through decoration-2")}>{i + 1}. {step.title}</h4>
              <p className="mt-0.5 text-sm text-muted"><Linkify text={step.body} /></p>
              {step.caution && (
                <p className="pixel mt-2 flex items-start gap-2 bg-gold-soft px-3 py-2 text-sm text-gold">
                  <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" /> <span className="min-w-0"><Linkify text={step.caution} /></span>
                </p>
              )}
              {step.code && <div className="mt-2"><CodeBlock code={forService(step.code, serviceName(state))} onCopied={() => actions.tickGuide(key, true)} /></div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Help for later: one line until someone needs it. */
function Later({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group/later border-t-2 border-line py-3 last:pb-0">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-lg font-semibold max-sm:py-2">
        <ChevronRight aria-hidden className="h-4 w-4 shrink-0 transition-transform group-open/later:rotate-90" /> {title}
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

/** The kit that opened the guide, if one did. */
export type Exported = "first" | "again" | null;

interface GuideProps {
  builder: Builder;
  exported: Exported;
  busy: Busy;
  failure: Failure;
  /** The name the kit was saved under, when it was another one. */
  savedZip: string | null;
  onDownloadPlayerMods: () => void;
  /** The running server got the last file. */
  onUpdated: () => void;
}

/** From the downloaded kit to friends playing. Mounted while the dialog is open. */
function Guide({ builder, exported, busy, failure, savedZip, onDownloadPlayerMods, onUpdated }: GuideProps) {
  const { state, actions, friends } = builder;
  const names = kitNames(state);
  const updates = replacesServer(state);
  // Someone who started a server with another kit has one for this kit to go to. The ticks of an update stay until the next file.
  const [updating] = useState(() => needsUpdate(state) || updates || isUpdating(state));
  // After starting this kit there is nothing to ask.
  const [started] = useState(() => hasRun(state) && !updating);
  const [chosen, setMode] = useState<"new" | "update">(exported !== "first" && updating ? "update" : "new");
  // A share link can replace the setup while this is open, and then no server is left to update.
  const mode = state.deployed ? chosen : "new";
  const [platform, setPlatform] = useState<Platform>(() => state.host ?? detectOs() ?? "windows");
  // On a phone nobody has said it, so the choice here is the answer. A first tap can still be corrected.
  const [unknown] = useState(state.host === null);
  const [path, setPath] = useState<FriendPath>("wifi");
  /** One for each way in: the address at home does not work from the internet. */
  const [addresses, setAddresses] = useState<Partial<Record<FriendPath, string>>>({});
  const address = addresses[path] ?? "";
  // The systems can only be chosen for a new server.
  const join = { ...joinContext(state), host: mode === "new" ? platform : state.host };
  const own = (text: string) => forService(text, serviceName(state));

  return (
    <>
      {exported === "first" && mode === "new" && (
        <p className="pixel mb-5 flex items-center gap-2 bg-emerald-soft px-3 py-2 text-sm text-emerald">
          <PartyPopper aria-hidden className="h-4 w-4 shrink-0" /> Crafted. Three parts to go: start it, join it, let your friends in.
        </p>
      )}

      {state.deployed && exported !== "first" && !started && (
        <div className="mb-6">
          <p id="guide-mode-label" className="mb-2 text-sm font-semibold">What is this kit for?</p>
          <Segmented
            labelledBy="guide-mode-label"
            value={mode}
            onChange={setMode}
            options={[{ value: "update", label: "The server I have" }, { value: "new", label: "A new server" }]}
          />
        </div>
      )}

      {mode === "new" ? (
        <section aria-labelledby="guide-start">
          <h3 id="guide-start" className="mb-3 text-lg font-semibold">Start the server</h3>
          {updates && (
            <p className="pixel mb-4 flex items-start gap-2 bg-gold-soft px-3 py-2 text-sm text-gold">
              <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" /> This makes a server with an empty world. To give it its own name first, choose “Set up a new one” in the Export step.
            </p>
          )}
          {state.host === null && <p className="mb-2 text-sm text-muted">Choose the computer that will run the server.</p>}
          <PlatformTabs
            value={platform}
            onChange={(p) => {
              setPlatform(p);
              if (unknown) actions.setHost(p);
            }}
          />
          <div id="platform-panel" role="tabpanel" aria-labelledby={`tab-${platform}`}>
            <StepList
              builder={builder} group={platform}
              steps={startSteps(platform, { zip: savedZip ?? names.zip, folder: names.folder, port: join.port, storage: state.server.storage, memory: state.server.memory })}
            />
          </div>
        </section>
      ) : (
        <section aria-labelledby="guide-update">
          <h3 id="guide-update" tabIndex={-1} className="text-lg font-semibold focus:outline-none">Update the server</h3>
          <StepList builder={builder} group="update" steps={stepsToUpdate(state.deployed!, state)} />
          {state.pending && (
            <div className="pixel mt-5 flex flex-wrap items-center gap-3 bg-copper-soft px-3 py-2 text-sm">
              <p className="min-w-56 flex-1">Once your server runs the new file, say so here. The warnings about it go away.</p>
              <Button size="sm" onClick={() => (onUpdated(), document.getElementById("guide-update")?.focus())}><Check aria-hidden className="h-4 w-4" /> It runs the new file</Button>
            </div>
          )}
        </section>
      )}

      {mode === "new" && (
        <section aria-labelledby="guide-join" className="mt-8">
          <h3 id="guide-join" className="text-lg font-semibold">Join it yourself</h3>
          <StepList builder={builder} group="join" steps={joinSteps(join)} />
        </section>
      )}

      <section aria-labelledby="guide-friends-label" className="mt-8">
        <h3 id="guide-friends-label" className="text-lg font-semibold">Let friends in</h3>
        <p className="mt-0.5 mb-3 text-sm text-muted">{FRIEND_PATHS.find((p) => p.id === path)!.when}</p>
        <Segmented labelledBy="guide-friends-label" value={path} onChange={setPath} options={FRIEND_PATHS.map((p) => ({ value: p.id, label: p.label }))} />
        <StepList builder={builder} group={path} steps={friendSteps(path, join)} />
        {path !== "wifi" && <p className="mt-4 text-sm text-muted"><Linkify text={PRIVATE_NETWORK} /></p>}

        <div className="mt-6 flex flex-col gap-4 border-t-2 border-line pt-5">
          <h4 className="font-semibold">Invite them</h4>
          {friends.all.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <p className="min-w-56 flex-1 text-muted">
                {friends.needed.length ? `They need ${plural(friends.needed.length, "mod")} to join.` : "They can join without mods, but these make it better."}
                {friends.extra.length > 0 && friends.needed.length > 0 && ` ${plural(friends.extra.length, "more is", "more are")} recommended.`} The zip has them all, with instructions.
              </p>
              <Button size="sm" onClick={onDownloadPlayerMods} {...busyProps(busy, "players")}>
                {busy?.kind === "players" ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <Package aria-hidden className="h-4 w-4" />}
                <span aria-live="polite">{busy?.kind === "players" ? busy.label : "Download the zip for friends"}</span>
              </Button>
              <FailureNote failure={failure} kind="players" />
              <details className="w-full">
                <summary className="cursor-pointer font-semibold max-sm:py-3">See the {plural(friends.all.length, "mod")}</summary>
                <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                  {friends.all.map((m) => (
                    <li key={m.projectId}>
                      <a href={`https://modrinth.com/mod/${m.slug}`} target="_blank" rel="noreferrer" className="text-copper-ink underline underline-offset-2">{m.title}</a>{" "}
                      <span className="font-mono text-xs text-faint">{m.versionNumber}</span>
                    </li>
                  ))}
                </ul>
              </details>
            </div>
          )}
          <Field id="guide-address" label="Your server's address" optional hint="From the steps above. It goes into the message and is not saved.">
            <TextInput id="guide-address" autoComplete="off" spellCheck={false} placeholder={path === "tunnel" ? "example.joinmc.link" : withPort("192.168.1.20", join.port)} value={address} onChange={(e) => setAddresses((a) => ({ ...a, [path]: e.target.value }))} aria-describedby="guide-address-hint" />
          </Field>
          <CodeBlock wrap code={inviteMessage({ ...join, server: state.serverName.trim() || "Minecraft server", address: friendAddress(path, address, join.port), zip: names.playersZip })} />
        </div>
      </section>

      <div className="mt-8">
        <Later title="Everyday commands">
          <p className="mb-3 text-sm text-muted">{EVERYDAY_WHERE}</p>
          <dl className="flex flex-col gap-3">
            {EVERYDAY_COMMANDS.map((c) => (
              <div key={c.command}>
                <dt className="text-sm text-muted">{c.what}</dt>
                <dd className="mt-1"><CodeBlock code={own(c.command)} /></dd>
              </div>
            ))}
          </dl>
        </Later>
        <Later title="If something goes wrong">
          <div className="flex flex-col gap-1.5">
            {TROUBLESHOOTING.map((t) => (
              <details key={t.symptom} className="pixel group border-2 border-line px-3 py-2 max-sm:py-0">
                <summary className="flex cursor-pointer list-none items-start gap-2 text-sm font-semibold max-sm:py-3">
                  <ChevronRight aria-hidden className="mt-0.5 h-4 w-4 shrink-0 transition-transform group-open:rotate-90" /> {t.symptom}
                </summary>
                <p className="mt-1.5 pl-6 text-sm text-muted max-sm:mt-0 max-sm:pb-3"><Linkify text={own(t.fix)} /></p>
              </details>
            ))}
          </div>
        </Later>
      </div>
    </>
  );
}

export function RunGuideDialog({ open, onClose, ...props }: { open: boolean; onClose: () => void } & GuideProps) {
  const { state, kit } = props.builder;
  const zip = props.savedZip ?? kitNames(state).zip;
  const ahead = !props.exported && kit === "none" && !state.deployed;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={props.exported ? "Your kit is ready" : "From the kit to playing"}
      description={props.exported ? `Downloaded ${zip}. Your ticks are saved, so you can close this and come back.` : ahead ? "You get the kit in the last step, Export. This is what you will do with it." : `For the kit ${zip}. Your ticks are saved.`}
    >
      <Guide {...props} />
    </Dialog>
  );
}
