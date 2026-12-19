// SPDX-FileCopyrightText: © 2026 Ciphwren Authors
// SPDX-License-Identifier: GPL-3.0-only

import localforage from "localforage";

// Where the app keeps its data in the browser (the store, the logs): IndexedDB, through localforage.
// It has no fixed size limit and doesn't block the page while it saves. Versions up to 0.3 kept it
// all in localStorage; moveFromLocalStorage() brings that over.

interface Backend {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<unknown>;
  removeItem(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

const inLocalStorage: Backend = {
  getItem: async (key) => localStorage.getItem(key),
  setItem: async (key, value) => localStorage.setItem(key, value),
  removeItem: async (key) => localStorage.removeItem(key),
  keys: async () => Object.keys(localStorage),
};

// (localStorage only for a start where moving the data there failed, so that nothing is lost)
let backend: Backend = localforage as Backend;

// What redux-persist and the logs use
const storage = {
  getItem: (key: string) => backend.getItem(key),
  setItem: async (key: string, value: string) => {
    await backend.setItem(key, value);
  },
  removeItem: (key: string) => backend.removeItem(key),
  getAllKeys: () => backend.keys(),
  multiGet: (keys: string[]) => Promise.all(keys.map(async (key) => [key, await backend.getItem(key)] as const)),
  multiRemove: async (keys: string[]) => {
    await Promise.all(keys.map((key) => backend.removeItem(key)));
  },
};

export default storage;

// Moves what older versions kept in localStorage to IndexedDB, before the store loads. A key there is
// always the newest copy (an older version, or a start where the move failed, wrote it), so it
// replaces what IndexedDB has. localStorage is emptied only once everything was copied and read back
// the same; when that fails (no space, a private window), this start goes on with localStorage and
// the next one tries again. (A second window still open on the old version can write there again;
// its data then wins at the next start.)
export async function moveFromLocalStorage() {
  // (the app's keys: the store's parts and the logs)
  const keys = Object.keys(localStorage).filter((key) => key.startsWith("persist:") || key.startsWith("__logging_"));
  if (keys.length === 0) {
    return;
  }
  try {
    for (const key of keys) {
      const value = localStorage.getItem(key);
      await localforage.setItem(key, value);
      if (await localforage.getItem(key) !== value) {
        throw new Error(`${key} wasn't saved the same`);
      }
    }
  } catch (e) {
    console.warn("Couldn't move the app's data out of localStorage, using it there for now", e);
    backend = inLocalStorage;
    return;
  }
  for (const key of keys) {
    localStorage.removeItem(key);
  }
}

// Asks the browser not to delete the app's data when the disk gets full (it has the changes not
// uploaded yet). Only once logged in: Firefox asks the user.
export function keepStorage() {
  navigator.storage?.persist?.().catch(() => undefined);
}
