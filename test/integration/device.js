// One device of the sync tests: the app's own store and sync (a module singleton, so one process per
// device), driven by the test over IPC (lib.js's device()). Its changes go through the functions the
// screens call, and what it has is read from its store the way the screens read it.
require("../register");
const Etebase = require("etebase");
const { store, asyncDispatch } = require("../../src/store");
const { login } = require("../../src/store/actions");
const { credentialsSelector } = require("../../src/credentials");
const { SyncManager, saveItemsLocally } = require("../../src/sync/SyncManager");
const { createCollection, saveCollection, deleteCollection } = require("../../src/pim/collections");
const { loadCollection } = require("../../src/cached");
const { setPinned } = require("../../src/notes");
const { deleteLater, writePending } = require("../../src/pendingDeletes");
const C = require("../../src/constants");
const { exportNotes } = require("../../src/import-export/exportNotes");
const { readNotesZip, importNotes } = require("../../src/import-export/importNotes");

const etebase = async () => (await credentialsSelector(store.getState()));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const commands = {
  async login({ username, password, serverUrl }) {
    const account = await Etebase.Account.login(username, password, serverUrl);
    await asyncDispatch(login(account));
  },

  createNotebook: async ({ name }) => createCollection(await etebase(), "notes", { name }),
  renameNotebook: async ({ uid, name }) => saveCollection(await etebase(), uid, { name }),
  deleteNotebook: async ({ uid }) => deleteCollection(await etebase(), uid),

  // As the note editor makes one
  async createNote({ notebook, name, content }) {
    const account = await etebase();
    const { col, itemMgr } = loadCollection(account, notebook);
    const item = await itemMgr.create({ name, mtime: Date.now() }, content);
    await saveItemsLocally(account, col, itemMgr, [item]);
    return item.uid;
  },

  // Saved as the note editor saves one (its name and content). Unlike the editor, which leaves the
  // upload to the next sync, it starts a sync (saveItemsLocally): the tests wait for it with sync().
  async editNote({ notebook, uid, name, content }) {
    const account = await etebase();
    const { col, itemMgr } = loadCollection(account, notebook);
    const item = itemMgr.cacheLoad(store.getState().allCache.items.get(notebook).get(uid).cache);
    item.setMeta({ ...item.getMeta(), name, mtime: Date.now() });
    await item.setContent(content);
    await saveItemsLocally(account, col, itemMgr, [item]);
  },

  // Deleted as the screens do, once its Undo is over
  async deleteNote({ notebook, uid }) {
    const account = await etebase();
    await deleteLater(account, "note", [`${notebook}/${uid}`]);
    await writePending(account);
  },

  setPinned: async ({ notebook, uid, pinned }) => setPinned(await etebase(), [`${notebook}/${uid}`], pinned),

  // The notes of a notebook by name: their content, and whether they're pinned
  async notes({ notebook }) {
    const account = await etebase();
    const { itemMgr } = loadCollection(account, notebook);
    const notes = {};
    for (const [uid, cached] of store.getState().allCache.items.get(notebook) ?? []) {
      if (!cached.isDeleted) {
        const item = itemMgr.cacheLoad(cached.cache);
        notes[cached.meta.name] = { uid, content: await item.getContent(Etebase.OutputFormat.String), pinned: !!cached.meta.pinned };
      }
    }
    return notes;
  },

  // The export of the settings: the zip (base64) and how many notes are in it
  async exportNotes() {
    const { data, count } = await exportNotes(await etebase(), store.getState());
    return { zip: Buffer.from(data).toString("base64"), count };
  },

  // The import of the settings, of a zip (base64): what it counts for its message
  importNotes: async ({ zip }) => importNotes(await etebase(), store.getState(), readNotesZip(new Uint8Array(Buffer.from(zip, "base64")))),

  // A sync of its own, after the one running (e.g. started by a change) has ended; whether it reached
  // the server (a sync that can't, offline, gives null)
  async sync() {
    const manager = SyncManager.getManager(await etebase());
    while (manager.isSyncing) {
      await sleep(50);
    }
    return (await manager.sync()) !== null;
  },

  // What the device has: its notebooks by name, with the names of their notes, how many changes wait
  // to be uploaded, and the messages it shows
  state() {
    const { allCache, sync, messages } = store.getState();
    const notebooks = {};
    for (const [uid, col] of allCache.collections) {
      if (col.collectionType === C.colType) {
        const items = allCache.items.get(uid);
        notebooks[col.meta.name] = { uid, notes: (items) ? [...items.values()].filter((x) => !x.isDeleted).map((x) => x.meta.name).sort() : [] };
      }
    }
    const pending = sync.pendingCollections.size + [...sync.items.values()].reduce((n, x) => n + x.size, 0);
    return { notebooks, pending, messages: [...messages].map((x) => x.message) };
  },
};

process.on("message", async ({ id, command, args }) => {
  try {
    process.send({ id, result: await commands[command](args ?? {}) });
  } catch (e) {
    process.send({ id, error: `${e.name}: ${e.message}` });
  }
});
