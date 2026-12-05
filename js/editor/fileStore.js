/**
 * Desktop File I/O adapter for map JSON.
 * Prefer File System Access API (localhost / https); fall back to <input> / download.
 */

const MAP_ACCEPT = {
  description: 'Map JSON',
  accept: { 'application/json': ['.json'] },
};

/** @returns {boolean} */
export function canUseFilePicker() {
  return (
    typeof window !== 'undefined' &&
    typeof window.showOpenFilePicker === 'function' &&
    typeof window.showSaveFilePicker === 'function'
  );
}

/**
 * Trigger a hidden file input and resolve with the chosen File (or null).
 * @param {{ accept?: string }} [opts]
 * @returns {Promise<File|null>}
 */
export function pickFileViaInput(opts) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = (opts && opts.accept) || 'application/json,.json';
    input.style.display = 'none';
    const cleanup = () => {
      input.removeEventListener('change', onChange);
      input.removeEventListener('cancel', onCancel);
      if (input.parentNode) input.parentNode.removeChild(input);
    };
    const onChange = () => {
      const file = input.files && input.files[0] ? input.files[0] : null;
      cleanup();
      resolve(file);
    };
    const onCancel = () => {
      cleanup();
      resolve(null);
    };
    input.addEventListener('change', onChange);
    // Chromium fires cancel when the picker is dismissed with no file.
    input.addEventListener('cancel', onCancel);
    document.body.appendChild(input);
    input.click();
  });
}

/**
 * Open a map JSON file.
 * @returns {Promise<{ text: string, name: string, handle: FileSystemFileHandle|null, file: File|null }|null>}
 */
export async function openMapFile() {
  if (canUseFilePicker()) {
    try {
      const handles = await window.showOpenFilePicker({
        multiple: false,
        types: [MAP_ACCEPT],
        excludeAcceptAllOption: false,
      });
      const handle = handles && handles[0] ? handles[0] : null;
      if (!handle) return null;
      const file = await handle.getFile();
      const text = await file.text();
      return { text, name: file.name || 'map.json', handle, file };
    } catch (err) {
      // User cancelled picker.
      if (err && (err.name === 'AbortError' || err.name === 'NotAllowedError')) {
        return null;
      }
      throw err;
    }
  }

  const file = await pickFileViaInput();
  if (!file) return null;
  const text = await file.text();
  return { text, name: file.name || 'map.json', handle: null, file };
}

/**
 * Download text as a file (fallback Save / Export).
 * @param {string} text
 * @param {string} [fileName]
 */
export function downloadText(text, fileName) {
  const blob = new Blob([text], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName || 'map.json';
  link.click();
  URL.revokeObjectURL(link.href);
}

/**
 * Write text into an existing FileSystemFileHandle.
 * @param {FileSystemFileHandle} handle
 * @param {string} text
 */
export async function writeToHandle(handle, text) {
  const writable = await handle.createWritable();
  await writable.write(text);
  await writable.close();
  return handle;
}

/**
 * Save As via picker, or download fallback.
 * @param {string} text
 * @param {string} [suggestedName]
 * @returns {Promise<{ handle: FileSystemFileHandle|null, name: string, downloaded: boolean }|null>}
 */
export async function saveMapFileAs(text, suggestedName) {
  const name = suggestedName || 'map.json';
  if (canUseFilePicker()) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: name.endsWith('.json') ? name : name + '.json',
        types: [MAP_ACCEPT],
        excludeAcceptAllOption: false,
      });
      await writeToHandle(handle, text);
      return { handle, name: handle.name || name, downloaded: false };
    } catch (err) {
      if (err && (err.name === 'AbortError' || err.name === 'NotAllowedError')) {
        return null;
      }
      throw err;
    }
  }
  downloadText(text, name.endsWith('.json') ? name : name + '.json');
  return { handle: null, name, downloaded: true };
}

/**
 * Save to existing handle, or Save As if missing / permission fails.
 * @param {string} text
 * @param {FileSystemFileHandle|null} handle
 * @param {string} [suggestedName]
 * @returns {Promise<{ handle: FileSystemFileHandle|null, name: string, downloaded: boolean }|null>}
 */
export async function saveMapFile(text, handle, suggestedName) {
  if (handle && canUseFilePicker()) {
    try {
      const opts = { mode: 'readwrite' };
      if (handle.queryPermission) {
        let perm = await handle.queryPermission(opts);
        if (perm !== 'granted' && handle.requestPermission) {
          perm = await handle.requestPermission(opts);
        }
        if (perm !== 'granted') {
          return saveMapFileAs(text, suggestedName || handle.name);
        }
      }
      await writeToHandle(handle, text);
      return {
        handle,
        name: handle.name || suggestedName || 'map.json',
        downloaded: false,
      };
    } catch (err) {
      if (err && (err.name === 'AbortError' || err.name === 'NotAllowedError')) {
        return null;
      }
      // Stale handle / permission — fall through to Save As.
      return saveMapFileAs(text, suggestedName || (handle && handle.name));
    }
  }
  return saveMapFileAs(text, suggestedName);
}

/** Strip path / keep basename for display. */
export function baseFileName(name) {
  if (!name) return '';
  const s = String(name);
  const slash = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  return slash >= 0 ? s.slice(slash + 1) : s;
}
