type SaveFilePicker = (opts: {
  suggestedName: string;
  types: { description: string; accept: Record<string, string[]> }[];
  startIn?: string;
}) => Promise<{
  name: string;
  createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }>;
  getFile: () => Promise<File>;
  /** Chromium only. */
  remove?: () => Promise<void>;
}>;

/** Where the commands of the guide look for the kit. */
const START_IN = "downloads";

/**
 * Saves a file. Chromium browsers let the user pick the folder; elsewhere it is a normal download.
 * Returns the saved name, or null when the user cancelled the picker.
 */
export async function saveFile(name: string, blob: Blob, description: string, extensions: string[]): Promise<string | null> {
  const picker = (window as unknown as { showSaveFilePicker?: SaveFilePicker }).showSaveFilePicker;
  if (picker) {
    try {
      const handle = await picker({ suggestedName: name, startIn: START_IN, types: [{ description, accept: { [blob.type]: extensions } }] });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return handle.name;
    } catch (e) {
      if ((e as Error).name === "AbortError") return null;
      // Any other failure (e.g. blocked in an iframe): fall back to a download.
    }
  }
  return downloadBlob(name, blob);
}

/** Plain browser download into the default downloads folder. */
function downloadBlob(name: string, blob: Blob): string {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}

/**
 * Like saveFile, for files that take a while to build (e.g. downloading mods). The save dialog
 * opens first, while the click still counts as a user gesture; the file is built afterwards.
 * Returns the saved name, or null when cancelled or there was nothing to save.
 */
export async function saveGeneratedFile(
  name: string,
  mime: string,
  description: string,
  extensions: string[],
  build: () => Promise<Blob | null>,
): Promise<string | null> {
  const picker = (window as unknown as { showSaveFilePicker?: SaveFilePicker }).showSaveFilePicker;
  let handle: Awaited<ReturnType<SaveFilePicker>> | null = null;
  if (picker) {
    try {
      handle = await picker({ suggestedName: name, startIn: START_IN, types: [{ description, accept: { [mime]: extensions } }] });
    } catch (e) {
      if ((e as Error).name === "AbortError") return null;
      // Picker unavailable here; fall back to a normal download below.
    }
  }
  /** The save dialog already made an empty file, which looks like a kit that does not open. */
  const discard = async () => {
    try {
      if (handle && (await handle.getFile()).size === 0) await handle.remove?.();
    } catch {
      // It stays there, empty.
    }
  };
  let blob: Blob | null;
  try {
    blob = await build();
  } catch (e) {
    await discard();
    throw e;
  }
  if (!blob) {
    await discard();
    return null;
  }
  if (handle) {
    try {
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return handle.name;
    } catch {
      // The chosen place cannot be written to; a normal download still can.
      await discard();
    }
  }
  return downloadBlob(name, blob);
}

export type Os = "windows" | "mac" | "linux";

const touchFirst = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

/** The system of this device, if it is one that can run the server; null on phones and tablets. */
export function detectOs(
  device: Pick<Navigator, "userAgent" | "maxTouchPoints"> & { userAgentData?: { platform?: string } } = navigator,
  /** Whether a finger is the main way to point. A laptop with a touch screen still has its touchpad. */
  coarse = touchFirst(),
): Os | null {
  const platform = `${device.userAgentData?.platform ?? ""} ${device.userAgent}`;
  if (/android|iphone|ipad|ipod|cros|chrome ?os|mobile/i.test(platform)) return null;
  if (/windows|win32|win64/i.test(platform)) return "windows";
  // An iPad says it is a Mac, but no Mac has a touch screen.
  if (/mac/i.test(platform)) return device.maxTouchPoints > 1 ? null : "mac";
  // A large Android tablet asks for the pages of a computer, and says it is Linux.
  return /linux|x11/i.test(platform) && !coarse ? "linux" : null;
}
