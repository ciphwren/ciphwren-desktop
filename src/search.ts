// SPDX-FileCopyrightText: © 2019 EteSync Authors
// SPDX-License-Identifier: GPL-3.0-only

import * as React from "react";
import * as Etebase from "etebase";
import MiniSearch, { Options, SearchResult } from "minisearch";
import { useSelector } from "react-redux";

import { useCredentials } from "./credentials";
import { untitled } from "./notes";
import { StoreState } from "./store";

type NoteData = { name: string, content: string, id: string };
type Cache = StoreState["cache"];

const msOptions: Options = {
  fields: ["name", "content"],
  // (the content is kept once, in `contents`, not again in the index)
  storeFields: ["name"],
  searchOptions: {
    boost: { name: 2 },
    prefix: true,
    fuzzy: 0.2,
    combineWith: "AND",
  },
};

// One index of all of the notes, shared by every search and kept for the session: each note is
// decrypted when it's first searched, and again only when it changed. It's made when something is
// first searched, not before.
const index = new MiniSearch<NoteData>(msOptions);
// The content of each indexed note ("colUid:itemUid"), and the cached item it was read from (a
// changed note has a new one)
const contents = new Map<string, string>();
const indexedFrom = new Map<string, Uint8Array>();
// The account the index is for (logging in to another one starts it again)
let indexedFor: Etebase.Account | undefined;
// Changes when the index changed, so that the results follow
let version = 0;
const listeners = new Set<() => void>();
// Updating: the one running, and what to update to next (the newest notes asked for meanwhile)
let updating = false;
let next: { etebase: Etebase.Account, collections: Cache["collections"], items: Cache["items"] } | undefined;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getVersion = () => version;

// Forgets the notes read for searching (on logging out: they're the decrypted contents)
export function resetNoteIndex() {
  next = undefined;
  index.removeAll();
  contents.clear();
  indexedFrom.clear();
  indexedFor = undefined;
  version++;
  listeners.forEach((listener) => listener());
}

// Brings the index up to date with the notes: adds the new ones, reads again the changed ones, and
// drops the ones that are gone. One update runs at a time; asking during one updates again after it.
async function updateIndex(etebase: Etebase.Account, collections: Cache["collections"], items: Cache["items"]) {
  next = { etebase, collections, items };
  if (updating) {
    return;
  }
  updating = true;
  try {
    while (next) {
      const current = next;
      next = undefined;
      if (indexedFor && (current.etebase !== indexedFor)) {
        index.removeAll();
        contents.clear();
        indexedFrom.clear();
      }
      indexedFor = current.etebase;
      const colMgr = current.etebase.getCollectionManager();
      const seen = new Set<string>();
      let changed = false;
      for (const [colUid, itemsList] of current.items.entries()) {
        const cachedCol = current.collections.get(colUid);
        if (!cachedCol) {
          continue;
        }
        const itemMgr = colMgr.getItemManager(colMgr.cacheLoad(cachedCol.cache));
        for (const [uid, cachedItem] of itemsList.entries()) {
          if (cachedItem.isDeleted) {
            continue;
          }
          const id = `${colUid}:${uid}`;
          seen.add(id);
          if (indexedFrom.get(id) === cachedItem.cache) {
            continue;
          }
          let content: string;
          try {
            // FIXME We need to remove the markdown formatting and the repeated new lines to have nicer results
            content = await itemMgr.cacheLoad(cachedItem.cache).getContent(Etebase.OutputFormat.String);
          } catch (e) {
            // (a note that can't be read isn't searched; the others still are)
            console.warn("Can't read a note for searching", id, e);
            continue;
          }
          if (indexedFor !== current.etebase) {
            // (logged out meanwhile)
            break;
          }
          const doc = { name: cachedItem.meta.name || untitled, content, id };
          if (indexedFrom.has(id)) {
            index.replace(doc);
          } else {
            index.add(doc);
          }
          contents.set(id, content);
          indexedFrom.set(id, cachedItem.cache);
          changed = true;
        }
      }
      if (!next && (indexedFor === current.etebase)) {
        for (const id of [...indexedFrom.keys()]) {
          if (!seen.has(id)) {
            index.discard(id);
            contents.delete(id);
            indexedFrom.delete(id);
            changed = true;
          }
        }
      }
      if (changed) {
        version++;
        listeners.forEach((listener) => listener());
      }
    }
  } finally {
    updating = false;
  }
}

// Searches the titles and contents of all of the notes, while enabled. The results have the note as
// id ("colUid:itemUid"), and its name and content.
export function useNoteSearch(query: string, enabled = true) {
  const cacheCollections = useSelector((state: StoreState) => state.cache.collections);
  const cacheItems = useSelector((state: StoreState) => state.cache.items);
  const etebase = useCredentials();
  const indexVersion = React.useSyncExternalStore(subscribe, getVersion);

  React.useEffect(() => {
    if (enabled && etebase) {
      updateIndex(etebase, cacheCollections, cacheItems).catch((e) => {
        console.warn("Can't index the notes for searching", e);
      });
    }
  }, [enabled, etebase, cacheCollections, cacheItems]);

  return React.useMemo(() => (
    (enabled && query && (indexedFor === etebase) && (index.documentCount > 0))
      ? index.search(query).map((result) => ({ ...result, content: contents.get(result.id) ?? "" }))
      : []
  ), [query, enabled, etebase, indexVersion]) as SearchResult[];
}
