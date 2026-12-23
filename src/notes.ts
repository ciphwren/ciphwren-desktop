// SPDX-FileCopyrightText: © 2019 EteSync Authors
// SPDX-License-Identifier: GPL-3.0-only

import * as Etebase from "etebase";

import { asyncDispatch, store } from "./store";
import { CachedCollection, CachedItem } from "./store/reducers";
import { setCacheItem, unsetCacheItem, unsetSyncItem } from "./store/actions";
import { saveItemsLocally } from "./sync/SyncManager";
import { findCollection } from "./cached";
import { newNotes, openInEditor } from "./newNotes";
import { NoteMetadata } from "./helpers";

export const untitled = "Untitled";

// The name of a note without a title: its first line, without the markdown that starts it
export function nameFromContent(content: string) {
  const line = content.split("\n").map((x) => x.trim()).find((x) => x !== "") ?? "";
  const name = line
    .replace(/^(#{1,6}|>|[-*+](?=\s|$)(\s+\[[ xX]\])?|\d+\.)\s*/, "")
    .replace(/(\*\*|__|~~|`)/g, "")
    .trim();
  return (name.length > 60) ? name.slice(0, 60).trimEnd() + "…" : name;
}

// The name a note is saved with: its title, or else its first line
export function noteName(title: string, content: string) {
  return title.trim() || nameFromContent(content) || untitled;
}

// Moves a note to another notebook, and returns its uid there. A note can't change its notebook,
// so it's copied to the other one and deleted in the one it was in. A note that never reached the
// server (e.g. a new one) is just replaced on the device, so the server doesn't get a note to delete.
export async function moveNote(etebase: Etebase.Account, from: CachedCollection, fromUid: string, cachedItem: CachedItem, to: CachedCollection, queued: boolean) {
  const colMgr = etebase.getCollectionManager();
  const oldCol = colMgr.cacheLoad(from.cache);
  const oldItemMgr = colMgr.getItemManager(oldCol);
  const oldItem = oldItemMgr.cacheLoad(cachedItem.cache);
  const newCol = colMgr.cacheLoad(to.cache);
  const newItemMgr = colMgr.getItemManager(newCol);

  const meta = oldItem.getMeta();
  meta.mtime = (new Date()).getTime();
  const content = await oldItem.getContent();
  const newItem = await newItemMgr.create(meta, content);

  // Whether it never reached the server, and isn't being uploaded right now (which may make it reach it after all)
  const state = store.getState();
  const neverUploaded = (oldItem.encryptedItem.lastEtag === null) && (state.syncCount === 0);
  if (neverUploaded) {
    if (queued) {
      await saveItemsLocally(etebase, newCol, newItemMgr, [newItem]);
    } else {
      // Not even queued to be uploaded yet (it's still empty)
      await asyncDispatch(setCacheItem(newCol, newItemMgr, newItem));
    }
    store.dispatch(unsetSyncItem(fromUid, oldItem.uid) as any);
    store.dispatch(unsetCacheItem(fromUid, oldItem.uid) as any);
  } else {
    await saveItemsLocally(etebase, newCol, newItemMgr, [newItem]);
    oldItem.setMeta(meta);
    oldItem.delete(true);
    await saveItemsLocally(etebase, oldCol, oldItemMgr, [oldItem]);
  }

  // A new note stays new where it was moved to, so it's still thrown away if it's left empty
  if (newNotes.delete(oldItem.uid)) {
    newNotes.add(newItem.uid);
  }
  return newItem.uid;
}

// The open editors, by the uid of their note: saving what was typed and isn't saved yet, and whether
// the note is being edited (rather than viewed)
export const openEditors = new Map<string, { save: () => Promise<void>, editing: () => boolean }>();

// Moves notes, given as "colUid/itemUid", to another notebook (the ones that are in it already stay
// as they are), saving first what was typed in them and isn't saved yet. Returns the notes' new keys.
export async function moveNotes(etebase: Etebase.Account, notes: Iterable<string>, toUid: string) {
  const moved = new Map<string, string>();
  for (const note of notes) {
    const [colUid, itemUid] = note.split("/");
    if (colUid === toUid) {
      continue;
    }
    const editor = openEditors.get(itemUid);
    await editor?.save();
    const state = store.getState();
    const cachedItem = state.cache.items.get(colUid)?.get(itemUid);
    const from = state.cache.collections.get(colUid);
    const to = state.cache.collections.get(toUid);
    if (!cachedItem || cachedItem.isDeleted || !from || !to) {
      continue;
    }
    const queued = state.sync.items.hasIn([colUid, itemUid]);
    const newUid = await moveNote(etebase, from, colUid, cachedItem, to, queued);
    // (a note that was being edited stays in the editor when it's opened where it was moved to)
    if (editor?.editing()) {
      openInEditor.add(newUid);
    }
    moved.set(note, `${toUid}/${newUid}`);
  }
  return moved;
}

// Changes notes, given as "colUid/itemUid", and saves the ones it changed (the change returns whether
// it changed one), one notebook at a time. Deleted notes are left out. (It reads `allCache`: `cache`
// shows the notes waiting to be deleted as deleted already.)
async function changeNotes(etebase: Etebase.Account, notes: Iterable<string>, change: (item: Etebase.Item, cached: CachedItem) => boolean) {
  const state = store.getState();
  const byNotebook = new Map<string, string[]>();
  for (const note of notes) {
    const [colUid, itemUid] = note.split("/");
    byNotebook.set(colUid, [...(byNotebook.get(colUid) ?? []), itemUid]);
  }
  for (const [colUid, itemUids] of byNotebook) {
    const loaded = findCollection(etebase, colUid);
    if (!loaded) {
      continue;
    }
    const { col, itemMgr } = loaded;
    const items: Etebase.Item[] = [];
    for (const itemUid of itemUids) {
      const cachedItem = state.allCache.items.get(colUid)?.get(itemUid);
      if (!cachedItem || cachedItem.isDeleted) {
        continue;
      }
      const item = itemMgr.cacheLoad(cachedItem.cache);
      if (change(item, cachedItem)) {
        items.push(item);
      }
    }
    if (items.length > 0) {
      await saveItemsLocally(etebase, col, itemMgr, items);
    }
  }
}

// Deletes notes, given as "colUid/itemUid", the way deleting one in its screen does: they're marked
// as deleted on the device, and the deletion is uploaded
export async function deleteNotes(etebase: Etebase.Account, notes: Iterable<string>) {
  await changeNotes(etebase, notes, (item) => {
    item.setMeta({ ...item.getMeta(), mtime: (new Date()).getTime() });
    item.delete(true);
    return true;
  });
}

export function isPinned(item: CachedItem) {
  return !!(item.meta as Partial<NoteMetadata>).pinned;
}

// Pins notes (or unpins them), given as "colUid/itemUid". It doesn't change when they were changed,
// so they keep their place among the notes when they're unpinned. The same as in EteSync Notes, which
// opens the same notes: "pinned: true" in the meta, and no "pinned" at all when unpinned.
export async function setPinned(etebase: Etebase.Account, notes: Iterable<string>, pinned: boolean) {
  await changeNotes(etebase, notes, (item, cached) => {
    if (isPinned(cached) === pinned) {
      return false;
    }
    const meta = item.getMeta<{ pinned?: boolean }>();
    if (pinned) {
      meta.pinned = true;
    } else {
      delete meta.pinned;
    }
    item.setMeta(meta);
    return true;
  });
}
