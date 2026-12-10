// SPDX-FileCopyrightText: © 2026 Ciphwren Desktop Authors
// SPDX-License-Identifier: GPL-3.0-only

// Deleting notes or bookmarks doesn't ask: they're hidden at once (the notes view and the bookmarks
// selector show them as deleted, see `shownAsDeleted`), "Note deleted" is shown with Undo, and they're
// only deleted when that goes away, after 8 seconds. Undo just shows them again, as nothing was
// changed (so they keep their history). Deleting more while some wait deletes the ones that wait
// first. When the app is closed before, they aren't deleted.
// Merging contacts works the same way ("2 contacts merged"): nothing is written until the message
// goes away, the contacts screens show them as merged meanwhile (see `useMergedContacts`), Undo leaves
// them as they were, and a merge or deletion while one waits (or saving a contact in the editor)
// writes the waiting one first.
// What waits is written once: once its writing starts, the message goes away (Undo can't stop it
// anymore), and whatever else wants it written waits for that.

import * as React from "react";
import * as Etebase from "etebase";
import { useSelector } from "react-redux";

import { StoreState, store } from "./store";
import { popMessage, pushMessage, setPendingDeletes } from "./store/actions";
import { isNothingPending, nothingPending, PendingDeletes } from "./store/reducers";
import { deleteNotes } from "./notes";
import { deleteBookmark } from "./bookmarks";
import { useCredentials } from "./credentials";
import { prepareMerge, writeMerge } from "./pim/data";
import { ContactType } from "./pim/pim-types";
import { contactKey, MergeResult, mergedView } from "./pim/duplicates";
import Snackbar from "./widgets/Snackbar";

// Items given as "colUid/itemUid"
export async function deleteLater(etebase: Etebase.Account, what: "note" | "bookmark", items: Iterable<string>) {
  await waitWith(etebase, { what, items: [...items] });
}

// A merge of contacts, written when the message with Undo goes away
export async function mergeLater(etebase: Etebase.Account, merge: MergeResult) {
  await writePending(etebase);
  await waitWith(etebase, { what: "merge", merge: await prepareMerge(etebase, merge) });
}

async function waitWith(etebase: Etebase.Account, pending: PendingDeletes) {
  await writePending(etebase);
  // The Undo takes the place of the app's messages (e.g. "Bookmark saved"), which would cover it
  for (let i = store.getState().messages.size; i > 0; i--) {
    store.dispatch(popMessage());
  }
  store.dispatch(setPendingDeletes(pending));
}

// The writing of what waited, while it's written
let writing: Promise<void> = Promise.resolve();

// Writes what waits for its Undo, if anything does (and it isn't being written already: then it waits
// for that)
export async function writePending(etebase: Etebase.Account) {
  const pending = store.getState().pendingDeletes;
  if (pending.writing) {
    await writing;
    return;
  } else if (isNothingPending(pending)) {
    return;
  }
  // (it stays in the state while it's written, so that what it hides doesn't show for a moment)
  const marked = { ...pending, writing: true };
  store.dispatch(setPendingDeletes(marked));
  writing = write(etebase, pending).finally(() => {
    if (store.getState().pendingDeletes === marked) {
      store.dispatch(setPendingDeletes(nothingPending));
    }
  });
  await writing;
}

// Writes the waiting merge, if one waits (before a contact is changed some other way)
export async function writePendingMerge(etebase: Etebase.Account) {
  if (store.getState().pendingDeletes.what === "merge") {
    await writePending(etebase);
  }
}

async function write(etebase: Etebase.Account, pending: PendingDeletes) {
  if (pending.what === "merge") {
    try {
      await writeMerge(etebase, pending.merge);
    } catch (e) {
      store.dispatch(pushMessage({ message: `The contacts couldn't be merged: ${(e as Error).message}`, severity: "error" }));
    }
  } else if (pending.what === "note") {
    await deleteNotes(etebase, pending.items);
  } else {
    for (const key of pending.items) {
      const [colUid, uid] = key.split("/");
      await deleteBookmark(etebase, { colUid, uid });
    }
  }
}

// Undo: what waits is left as it was (unless its writing has started)
export function undoPending() {
  if (!store.getState().pendingDeletes.writing) {
    store.dispatch(setPendingDeletes(nothingPending));
  }
}

// The contacts as they are once the merge waiting for its Undo is written
export function useMergedContacts(contacts: ContactType[] | undefined) {
  const merge = useSelector((state: StoreState) => (state.pendingDeletes.what === "merge") ? state.pendingDeletes.merge : undefined);
  return React.useMemo(() => contacts && mergedView(contacts, merge), [contacts, merge]);
}

export function PendingDeletesBar() {
  const etebase = useCredentials();
  const pending = useSelector((state: StoreState) => state.pendingDeletes);
  const keys = (pending.what === "merge") ? pending.merge.deleted.map(contactKey) : pending.items;
  const text = (pending.what === "merge") ? `${keys.length + 1} contacts merged` :
    (keys.length === 1) ? ((pending.what === "note") ? "Note deleted" : "Bookmark deleted") : `${keys.length} ${pending.what}s deleted`;

  return (
    <Snackbar
      // (a new deletion is a new message, shown for the whole time again)
      key={keys.join(" ")}
      visible={!isNothingPending(pending) && !pending.writing}
      duration={8000}
      // (when the time is up: Undo empties the list, which hides it)
      onDismiss={() => etebase && writePending(etebase)}
      zIndex={10}
      countdown
      action={{ label: "Undo", onPress: undoPending }}
    >
      {text}
    </Snackbar>
  );
}
