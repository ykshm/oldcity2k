// City files on the device: choose one, and save one.
import { FILE_ERRORS } from './texts';

/** Much more than any city of the original size. */
const LARGEST = 4 * 1024 * 1024;

/** Let the player choose a file. Nothing happens when they choose none. It has no
 * `accept`: Safari then makes files gray whose type it does not know. */
export function chooseFile(chosen: (file: File) => void): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.addEventListener('change', () => input.files?.[0] && chosen(input.files[0]));
  input.click();
}

export async function readFile(file: File): Promise<ArrayBuffer> {
  if (file.size > LARGEST) throw new Error('This is not a city file of the original format');
  return file.arrayBuffer();
}

/** A copied file often has another name than its city, and only the name of the file can be Japanese. */
export const cityName = (file: File): string => file.name.replace(/\.[^.]*$/, '').normalize('NFC');

/** Why a file did not open, from the errors of native/web/src/save.rs and the reader below it. */
export function fileError(error: unknown): string {
  if (!(error instanceof Error)) return FILE_ERRORS.unread;
  if (error instanceof DOMException) return FILE_ERRORS.unread;
  if (error.cause) return FILE_ERRORS.stops;
  if (error.message.includes('original format')) return FILE_ERRORS.kind;
  if (error.message.includes('original size')) return FILE_ERRORS.size;
  return FILE_ERRORS.damaged;
}

/** Give a file to the device. Call it right in a click. False when the player left the dialog. */
export async function exportFile(bytes: Uint8Array<ArrayBuffer>, name: string): Promise<boolean> {
  const file = new File([bytes], `${name.replace(/[\\/:*?"<>|]/g, '_') || 'city'}.sc2`, { type: 'application/octet-stream' });

  // on the Home Screen there is no list of downloads: the share sheet can save the file
  if (matchMedia('(display-mode: standalone)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return false;
      throw error;
    }
  }

  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  return true;
}
