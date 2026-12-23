import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ComponentProps, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, X } from "lucide-react";

export function cx(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

/** The button under the pointer can change with the first click; the second one of a double click is not for the new one. */
export const once = (fn: () => void) => (e: MouseEvent) => {
  if (e.detail < 2) fn();
};

/* ---------- Button ---------- */

type Variant = "primary" | "secondary" | "ghost" | "danger" | "link";
/** "icon" and "icon-md" are squares for a button with only an icon, which then needs an aria-label. */
type Size = "sm" | "md" | "lg" | "icon" | "icon-md";

export function buttonClass(variant: Variant = "secondary", size: Size = "md", extra?: string) {
  return cx(
    "inline-flex items-center justify-center gap-2 font-semibold whitespace-nowrap transition select-none",
    "disabled:cursor-not-allowed disabled:opacity-45",
    // A button that is working keeps its focus and stays readable, because it says how far it is.
    "aria-disabled:cursor-progress",
    variant !== "link" && "pixel",
    variant !== "link" && size === "sm" && "h-9 px-3 text-sm max-sm:h-11",
    size === "icon" && "h-9 w-9 shrink-0 max-sm:h-11 max-sm:w-11",
    size === "icon-md" && "h-11 w-11 shrink-0",
    variant !== "link" && size === "md" && "h-11 px-4 text-[15px]",
    variant !== "link" && size === "lg" && "h-14 px-6 text-base",
    variant === "primary" && "btn-primary",
    variant === "secondary" && "btn-secondary",
    variant === "ghost" && "text-muted hover:bg-hover hover:text-ink",
    variant === "danger" && "text-redstone hover:bg-redstone-soft",
    variant === "link" && "text-copper-ink underline decoration-1 underline-offset-[3px] hover:decoration-2",
    extra,
  );
}

export function Button({ variant, size, className, ...props }: ComponentProps<"button"> & { variant?: Variant; size?: Size }) {
  return <button type="button" {...props} className={buttonClass(variant, size, className)} />;
}

/* ---------- Badge ---------- */

export type Tone = "neutral" | "copper" | "teal" | "emerald" | "gold" | "redstone";

const toneClass: Record<Tone, string> = {
  neutral: "bg-slot text-muted",
  copper: "bg-copper-soft text-copper-ink",
  teal: "bg-teal-soft text-teal",
  emerald: "bg-emerald-soft text-emerald",
  gold: "bg-gold-soft text-gold",
  redstone: "bg-redstone-soft text-redstone",
};

export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cx("pixel inline-flex items-center gap-1 px-1.5 py-0.5 text-[13px] leading-tight font-semibold whitespace-nowrap", toneClass[tone], className)}>
      {children}
    </span>
  );
}

/* ---------- Linked preview: hovering a field highlights its line in the compose file ---------- */

const PreviewContext = createContext<{ active: string[]; setActive: (keys: string[]) => void }>({
  active: [],
  setActive: () => {},
});

export function PreviewProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<string[]>([]);
  const value = useMemo(() => ({ active, setActive }), [active]);
  return <PreviewContext.Provider value={value}>{children}</PreviewContext.Provider>;
}

export const usePreview = () => useContext(PreviewContext);

/* ---------- Field ---------- */

export function Field({
  id, label, hint, error, optional, envKey, children, className,
}: {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  optional?: boolean;
  /** Compose/env keys this field writes; shown in mono and highlighted in the preview. */
  envKey?: string | string[];
  children: ReactNode;
  className?: string;
}) {
  const { setActive } = usePreview();
  const keys = envKey === undefined ? [] : Array.isArray(envKey) ? envKey : [envKey];
  return (
    <div
      className={cx("flex flex-col gap-1.5", className)}
      onPointerEnter={() => keys.length && setActive(keys)}
      onPointerLeave={() => keys.length && setActive([])}
      onFocus={() => keys.length && setActive(keys)}
      onBlur={() => keys.length && setActive([])}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <label id={`${id}-label`} htmlFor={id} className="text-[15px] font-semibold text-ink">
          {label}
          {optional && <span className="ml-1.5 font-normal text-faint">(optional)</span>}
        </label>
        {keys.length > 0 && <code className="font-mono text-xs text-faint">{keys[0]}</code>}
      </div>
      {children}
      {error ? (
        <p id={`${id}-error`} className="flex items-start gap-1.5 text-sm font-semibold text-redstone">
          <X aria-hidden className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </p>
      ) : (
        hint && <p id={`${id}-hint`} className="text-sm text-muted">{hint}</p>
      )}
    </div>
  );
}

/**
 * Focuses a form control by id, or the chosen option of a radio group labelled `<id>-label`.
 * One that is in a closed row opens it first.
 */
export function focusField(id: string) {
  const group = `[aria-labelledby="${id}-label"]`;
  const el = document.getElementById(id) ?? document.querySelector<HTMLElement>(`${group} [aria-checked="true"]`) ?? document.querySelector<HTMLElement>(`${group} [role="radio"]`);
  for (let row = el?.closest("details"); row; row = row.parentElement?.closest("details")) row.open = true;
  el?.focus();
}

/** aria-describedby for an input inside <Field>. */
export const describedBy = (id: string, opts: { hint?: boolean; error?: string | null }) =>
  opts.error ? `${id}-error` : opts.hint ? `${id}-hint` : undefined;

const inputBase =
  "pixel border-2 border-field bg-raised px-3 text-[16px] text-ink placeholder:text-faint transition " +
  "hover:border-muted focus:border-copper-line focus:outline-none aria-[invalid=true]:border-redstone";

export function TextInput({ className, ...props }: ComponentProps<"input">) {
  return <input type="text" {...props} className={cx(inputBase, "h-11 w-full", className)} />;
}

export function TextArea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea rows={3} {...props} className={cx(inputBase, "w-full resize-y py-2", className)} />;
}

export function Select({ className, children, compact, ...props }: ComponentProps<"select"> & { /** As wide as its options, for a toolbar. */ compact?: boolean }) {
  return (
    <select {...props} className={cx(inputBase, "cursor-pointer pr-8", compact ? "h-9 w-auto max-sm:h-11" : "h-11 w-full", className)}>
      {children}
    </select>
  );
}

/* ---------- Toggle (switch) ---------- */

export function Toggle({ id, label, hint, checked, onChange, envKey }: {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  envKey?: string;
}) {
  const { setActive } = usePreview();
  return (
    <div
      className={cx("flex justify-between gap-4 py-1", hint ? "items-start" : "items-center")}
      onPointerEnter={() => envKey && setActive([envKey])}
      onPointerLeave={() => envKey && setActive([])}
    >
      <div className="min-w-0">
        <label htmlFor={id} className="cursor-pointer text-[15px] font-semibold text-ink">{label}</label>
        {envKey && <code className="ml-2 font-mono text-xs text-faint">{envKey}</code>}
        {hint && <p id={`${id}-hint`} className="text-sm text-muted">{hint}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onClick={() => onChange(!checked)}
        onFocus={() => envKey && setActive([envKey])}
        onBlur={() => envKey && setActive([])}
        className={cx(
          "pixel relative h-7 w-[52px] shrink-0 border-2 transition",
          // A finger gets 44px; the switch itself stays small.
          "after:absolute after:-inset-2.5 after:content-['']",
          hint && "mt-0.5",
          checked ? "border-copper bg-copper" : "slot border-field",
        )}
      >
        <span className="sr-only">{checked ? "On" : "Off"}</span>
        <span
          aria-hidden
          className={cx(
            "bevel absolute top-[3px] left-[3px] h-[18px] w-[18px] transition-transform",
            checked ? "translate-x-6 bg-on-copper" : "bg-muted",
          )}
        />
      </button>
    </div>
  );
}

/* ---------- Segmented control (radio group) ---------- */

/** On phones four options are two and two: three and one leaves the last one stretched over a row. */
export const segmentRows = (count: number) => (count === 4 ? "grid grid-cols-2 sm:flex sm:flex-wrap" : "flex flex-wrap");

export function Segmented<T extends string>({ value, options, onChange, labelledBy, describedBy: describedById, size = "md" }: {
  /** Null while nothing is chosen. */
  value: T | null;
  options: { value: T; label: string; hint?: string }[];
  onChange: (v: T) => void;
  labelledBy: string;
  describedBy?: string;
  size?: "sm" | "md";
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (index: number) => {
    const next = (index + options.length) % options.length;
    onChange(options[next].value);
    refs.current[next]?.focus();
  };
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} aria-describedby={describedById} className={cx("pixel slot gap-1 bg-slot p-1", segmentRows(options.length))}>
      {options.map((o, i) => {
        const selected = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected || (value === null && i === 0) ? 0 : -1}
            title={o.hint}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowDown") (e.preventDefault(), move(i + 1));
              if (e.key === "ArrowLeft" || e.key === "ArrowUp") (e.preventDefault(), move(i - 1));
            }}
            className={cx(
              "pixel min-w-fit flex-1 px-3 font-semibold transition",
              size === "md" ? "h-9 text-[15px]" : "h-8 text-sm leading-tight",
              "max-sm:h-11",
              selected ? "btn-selected" : "text-muted hover:bg-hover hover:text-ink",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- Slider with an exact number input ---------- */

export function NumberField({ id, value, onChange, min, max, step = 1, unit, labelledBy, describedBy: describedById }: {
  id: string;
  value: number;
  onChange: (n: number) => void;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  labelledBy?: string;
  describedBy?: string;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  // An imported server can be outside the usual range, and that must not pull its value in.
  const [first] = useState(value);
  const low = Math.min(min, first, value);
  const high = Math.max(max, first, value);
  const clamp = (n: number) => Math.min(high, Math.max(low, Math.round(n / step) * step));
  return (
    <div className="flex items-center gap-3">
      <input
        type="range"
        min={low}
        max={high}
        step={step}
        value={value}
        aria-labelledby={labelledBy ?? `${id}-label`}
        aria-describedby={describedById}
        aria-valuetext={unit ? `${value} ${unit}` : undefined}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-6 w-full cursor-pointer accent-[var(--copper)]"
        tabIndex={-1}
      />
      <div className="pixel flex h-11 shrink-0 items-center border-2 border-field bg-raised pr-2 not-focus-within:hover:border-muted focus-within:border-copper-line">
        <input
          id={id}
          inputMode="numeric"
          value={draft}
          aria-describedby={describedById}
          onChange={(e) => {
            setDraft(e.target.value);
            const n = Number(e.target.value);
            // Anything between two steps, like 4.5 GB, is rounded on leaving the field.
            if (e.target.value.trim() && Number.isInteger(n / step) && n >= low && n <= high) onChange(n);
          }}
          onBlur={() => {
            if (draft === String(value)) return;
            const n = Number(draft);
            const next = Number.isFinite(n) && draft.trim() ? clamp(n) : value;
            onChange(next);
            setDraft(String(next));
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp") (e.preventDefault(), onChange(clamp(value + step)));
            if (e.key === "ArrowDown") (e.preventDefault(), onChange(clamp(value - step)));
          }}
          className="w-14 bg-transparent px-2 text-right font-mono text-[16px] tabular-nums outline-none"
        />
        {unit && <span className="text-sm text-muted">{unit}</span>}
      </div>
    </div>
  );
}

/* ---------- Dialog ---------- */

export function Dialog({ open, onClose, title, description, children, footer, size = "md" }: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  /** Selecting text and letting go outside is not a click on the backdrop. */
  const pressed = useRef(false);
  const hostToasts = useContext(ToastHostContext);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
    if (open) return hostToasts(d);
  }, [open, hostToasts]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      // The event comes a frame late: only Escape closes a dialog that should be open, and by then it may be open again.
      onClose={() => open && !ref.current?.open && onClose()}
      onPointerDown={(e) => {
        pressed.current = e.target === ref.current;
      }}
      onClick={(e) => pressed.current && e.target === ref.current && e.detail < 2 && onClose()}
      className={cx(
        "pixel m-auto max-h-[min(88vh,900px)] w-[calc(100vw-1.5rem)] overflow-hidden card p-0 text-ink",
        "backdrop:bg-black/60 backdrop:backdrop-blur-[2px]",
        size === "sm" && "max-w-md",
        size === "md" && "max-w-xl",
        size === "lg" && "max-w-3xl",
      )}
    >
      {open && (
        // In a very low window everything scrolls together, or the buttons would be out of reach.
        <div className="flex max-h-[min(88vh,900px)] flex-col [@media(max-height:30rem)]:overflow-y-auto">
          <div className={cx("flex justify-between gap-4 border-b-2 border-line px-5 py-4", description ? "items-start" : "items-center")}>
            <div className="min-w-0">
              <h2 id={titleId} className="display-heading text-xl font-semibold break-words">{title}</h2>
              {description && <p className="mt-1 text-sm break-words text-muted">{description}</p>}
            </div>
            <button type="button" onClick={onClose} className={buttonClass("ghost", "icon", "-mr-2")} aria-label="Close">
              <X aria-hidden className="h-5 w-5" />
            </button>
          </div>
          <div className="overflow-y-auto px-5 py-5 [@media(max-height:30rem)]:shrink-0 [@media(max-height:30rem)]:overflow-visible">{children}</div>
          {footer && <div className="flex flex-wrap justify-end gap-2 border-t-2 border-line px-5 py-3">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

/* ---------- Toasts (announced to screen readers) ---------- */

interface ToastItem {
  id: number;
  message: string;
  action?: { label: string; onClick: () => void };
  /** A new message takes the place of an older one about the same thing, whose button would no longer be true. An empty one only takes it away. */
  group?: string;
}

const ToastContext = createContext<(t: Omit<ToastItem, "id">) => void>(() => {});
export const useToast = () => useContext(ToastContext);

/** An open dialog covers the page and makes the rest of it inert, so messages move into the dialog. Returns the way back. */
const ToastHostContext = createContext<(dialog: HTMLElement) => () => void>(() => () => {});

/** One message. It waits while someone points at it or has the keyboard on it, and long ones stay longer. */
function ToastCard({ toast: t, onDone }: { toast: ToastItem; onDone: (id: number) => void }) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held) return;
    const timer = setTimeout(() => onDone(t.id), Math.max(t.action ? 12_000 : 4000, t.message.length * 70));
    return () => clearTimeout(timer);
  }, [held, t, onDone]);
  return (
    <div
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      // It can lie over what someone wants to tap next.
      onClick={() => !t.action && onDone(t.id)}
      className="pixel pointer-events-auto flex max-w-md items-center gap-3 border-2 border-line bg-tooltip px-4 py-2.5 text-sm text-ink shadow-lg anim-pop"
    >
      <span className="min-w-0 break-words">{t.message}</span>
      {t.action && (
        <button
          type="button"
          onClick={(e) => {
            const dialog = e.currentTarget.closest("dialog");
            t.action!.onClick();
            onDone(t.id);
            // The button goes away with the message; keep the keyboard on the page, or in the dialog that covers it.
            setTimeout(() => {
              if (document.activeElement !== document.body) return;
              (dialog?.open ? dialog.querySelector("button") : document.getElementById("main"))?.focus({ preventScroll: true });
            }, 50);
          }}
          className="-my-2.5 -mr-2 min-h-11 shrink-0 px-2 font-semibold text-copper-ink underline underline-offset-2"
        >
          {t.action.label}
        </button>
      )}
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const [dialogs, setDialogs] = useState<HTMLElement[]>([]);
  const nextId = useRef(1);
  const host = useCallback((dialog: HTMLElement) => {
    setDialogs((list) => [...list, dialog]);
    return () => setDialogs((list) => list.filter((d) => d !== dialog));
  }, []);
  const show = useCallback((t: Omit<ToastItem, "id">) => {
    const id = nextId.current++;
    setItems((list) => [...list.filter((x) => !t.group || x.group !== t.group).slice(-2), ...(t.message ? [{ ...t, id }] : [])]);
  }, []);
  const done = useCallback((id: number) => setItems((list) => list.filter((x) => x.id !== id)), []);
  const region = (list: ToastItem[]) => (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--dock-h)+12px)] z-50 flex flex-col items-center gap-2 px-4"
    >
      {list.map((t) => <ToastCard key={t.id} toast={t} onDone={done} />)}
    </div>
  );
  const dialog = dialogs.at(-1);
  return (
    <ToastContext.Provider value={show}>
      <ToastHostContext.Provider value={host}>{children}</ToastHostContext.Provider>
      {/* The page's own region is always there: one that appears with its text inside is not announced. */}
      {createPortal(region(dialog ? [] : items), document.body)}
      {dialog && createPortal(region(items), dialog)}
    </ToastContext.Provider>
  );
}

/* ---------- Copy ---------- */

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function CopyButton({ text, label = "Copy", onCopied, guard, className }: {
  text: string;
  /** Runs first; returning false stops the copy (the guard explains why). */
  guard?: () => boolean;
  label?: string;
  onCopied?: () => void;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const toast = useToast();
  return (
    <button
      type="button"
      onClick={async () => {
        if (guard && !guard()) return;
        if (await copyText(text)) {
          setCopied(true);
          onCopied?.();
          setTimeout(() => setCopied(false), 1600);
        } else {
          toast({ message: "Your browser blocked copying. Select the text and copy it yourself." });
        }
      }}
      className={buttonClass("ghost", "sm", cx("min-w-[84px]", className))}
    >
      {copied ? <Check aria-hidden className="h-4 w-4 text-emerald" /> : <Copy aria-hidden className="h-4 w-4" />}
      <span aria-live="polite">{copied ? "Copied" : label}</span>
    </button>
  );
}

export function CodeBlock({ code, onCopied, wrap }: { code: string; onCopied?: () => void; /** For text rather than commands. */ wrap?: boolean }) {
  return (
    // On phones the button goes below: beside it, "up -d" would break into two lines and be typed wrong elsewhere.
    <div className="pixel slot flex items-start gap-1 max-sm:flex-wrap">
      <pre className={cx("min-w-0 flex-1 py-3 pl-4 break-words whitespace-pre-wrap text-ink max-sm:basis-full max-sm:pr-3 max-sm:pb-0", wrap ? "font-sans text-sm" : "font-mono text-[13px] leading-relaxed")}>
        {/* A long command goes on indented, so it does not look like two. */}
        {wrap ? code : code.split("\n").map((line, i) => <span key={i} className="block pl-4 -indent-4">{line}</span>)}
      </pre>
      <CopyButton text={code} onCopied={onCopied} className="m-1.5 shrink-0 max-sm:ml-auto" />
    </div>
  );
}

/** Turns bare URLs in plain text into links, and `commands` into code. */
export function Linkify({ text }: { text: string }) {
  return (
    <>
      {text.split(/(https?:\/\/[^\s]+|`[^`]+`)/g).map((part, i) =>
        /^https?:\/\//.test(part) ? (
          <a key={i} href={part} target="_blank" rel="noreferrer" className="[overflow-wrap:anywhere] text-copper-ink underline underline-offset-2">
            {part.replace(/^https?:\/\//, "").replace(/\/$/, "")}
          </a>
        ) : /^`.+`$/.test(part) ? (
          <code key={i} className="font-mono text-[0.95em] break-words text-ink">{part.slice(1, -1)}</code>
        ) : (
          part
        ),
      )}
    </>
  );
}

/** Clears the linked-preview highlight; fields that unmount never fire pointerleave. */
export function useClearPreviewOn(dep: unknown) {
  const { setActive } = usePreview();
  useEffect(() => setActive([]), [dep, setActive]);
}
