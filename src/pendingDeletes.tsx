// SPDX-FileCopyrightText: © 2026 Ciphwren Desktop Authors
// SPDX-License-Identifier: GPL-3.0-only

// Deleting notes or bookmarks doesn't ask: they're hidden at once (the notes view and the bookmarks
// selector show them as deleted, see `shownAsDeleted`), "Note deleted" is shown with Undo, and they're
// only deleted when that goes away, after 8 seconds. Undo just shows them again, as nothing was
// changed (so they keep their history). Deleting more while some wait deletes the ones that wait
// first. When the app is closed before, they aren't deleted.
// Merging contacts works the same way ("2 contacts merged"): nothing is written until the message
// goes away, the contacts screens show them as merged meanwhile (see `useMergedContacts`), Undo leaves
// them as they were, and a merge or deletion while one waits writes the waiting one first.

import * as React from "react";
import * as Etebase from "etebase";
import { useSelector } from "react-redux";

import { StoreState, store } from "./store";
import { popMessage, pushMessage, setPendingDeletes } from "./store/actions";
import { PendingDeletes } from "./store/reducers";
import { deleteNotes } from "./notes";
import { deleteBookmark } from "./bookmarks";
import { useCredentials } from "./credentials";
import { writeMerge } from "./pim/data";
import { ContactType } from "./pim/pim-types";
import { MergeResult, mergedView } from "./pim/duplicates";
import Snackbar from "./widgets/Snackbar";

// Items given as "colUid/itemUid"
export async function deleteLater(etebase: Etebase.Account, what: "note" | "bookmark", items: Iterable<string>) {
  await waitWith(etebase, { what, items: [...items] });
}

// A merge of contacts, written when the message with Undo goes away
export async function mergeLater(etebase: Etebase.Account, merge: MergeResult) {
  await waitWith(etebase, { what: "merge", items: merge.deleted.map((x) => `${x.colUid}/${x.itemUid}`), merge });
}

async function waitWith(etebase: Etebase.Account, pending: PendingDeletes) {
  await deletePending(etebase);
  // The Undo takes the place of the app's messages (e.g. "Bookmark saved"), which would cover it
  for (let i = store.getState().messages.size; i > 0; i--) {
    store.dispatch(popMessage());
  }
  store.dispatch(setPendingDeletes(pending));
}

async function deletePending(etebase: Etebase.Account) {
  const pending = store.getState().pendingDeletes;
  if (pending.items.length === 0) {
    return;
  }
  // (they're deleted before they're taken out of the list, so that they don't show for a moment)
  if (pending.what === "merge") {
    try {
      await writeMerge(etebase, pending.merge!);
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
  if (store.getState().pendingDeletes === pending) {
    store.dispatch(setPendingDeletes({ what: pending.what, items: [] }));
  }
}

// The contacts as they are once the merge waiting for its Undo is written
export function useMergedContacts(contacts: ContactType[] | undefined) {
  const merge = useSelector((state: StoreState) => state.pendingDeletes.merge);
  return React.useMemo(() => contacts && mergedView(contacts, merge), [contacts, merge]);
}

export function PendingDeletesBar() {
  const etebase = useCredentials();
  const { what, items } = useSelector((state: StoreState) => state.pendingDeletes);
  const text = (what === "merge") ? `${items.length + 1} contacts merged` :
    (items.length === 1) ? ((what === "note") ? "Note deleted" : "Bookmark deleted") : `${items.length} ${what}s deleted`;

  return (
    <Snackbar
      // (a new deletion is a new message, shown for the whole time again)
      key={items.join(" ")}
      visible={items.length > 0}
      duration={8000}
      // (when the time is up: Undo empties the list, which hides it)
      onDismiss={() => etebase && deletePending(etebase)}
      zIndex={10}
      countdown
      action={{ label: "Undo", onPress: () => store.dispatch(setPendingDeletes({ what, items: [] })) }}
    >
      {text}
    </Snackbar>
  );
}
