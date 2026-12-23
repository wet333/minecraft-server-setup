// What the step bar says about each step, and whether docker-compose.yml may leave the app.
import type { Issue } from "../hooks/useBuilder";
import { otherModSources } from "./importCompose";
import type { BuilderState, TabId } from "./state";
import { plural } from "./text";

export type StepTone = "error" | "warning" | null;

export interface StepStatus {
  text: string;
  /** Drives the corner marker; the text always says the same in words. */
  tone: StepTone;
}

const count = (issues: Issue[], level: Issue["level"]) => issues.filter((i) => i.level === level && !i.pending && !i.note).length;

/** Problems first, then the plain summary of the step. Export looks at the whole setup. */
export function stepStatus(state: BuilderState, issues: Issue[], id: TabId): StepStatus {
  const own = id === "export" ? issues : issues.filter((i) => i.tab === id);
  const errors = count(own, "error");
  if (errors) return { text: `${errors} to fix`, tone: "error" };
  if (own.some((i) => i.pending)) return { text: "Checking…", tone: null };
  if (id === "export" && !state.eulaAccepted) return { text: "Accept EULA", tone: null };
  const warnings = count(own, "warning");
  if (warnings) return { text: `${warnings} to review`, tone: "warning" };
  switch (id) {
    case "version":
      return { text: state.mcVersion, tone: null };
    case "mods":
      return { text: state.mods.length === 0 ? (otherModSources(state.carried?.source).length ? "None listed" : "None yet") : plural(state.mods.length, "mod"), tone: null };
    case "server":
      return { text: `${state.server.memory} GB memory`, tone: null };
    case "export":
      return { text: "Ready", tone: null };
  }
}

/** "pending" clears by itself in a few seconds. */
export type ExportBlock = "issues" | "pending" | "eula" | null;

/**
 * Why docker-compose.yml cannot be handed out yet. Every way out of the app (kit, single file, copy)
 * asks this, because a file with problems or without the EULA gives a server that does not start.
 */
export function exportBlock(state: BuilderState, issues: Issue[]): ExportBlock {
  if (count(issues, "error")) return "issues";
  if (issues.some((i) => i.pending)) return "pending";
  return state.eulaAccepted ? null : "eula";
}
