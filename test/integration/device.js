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
const C = require("../../src/constants");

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

  // A sync of its own, after the one running (e.g. started by a change) has ended; whether it reached
  // the server (a sync that can't, offline, gives null)
  async sync() {
    const manager = SyncManager.getManager(await etebase());
    while (manager.isSyncing) {
      await sleep(50);
    }
    return (await manager.sync()) !== null;
  },

  // What the device has: its notebooks by name, with the names of their notes, and how many changes
  // wait to be uploaded
  state() {
    const { allCache, sync } = store.getState();
    const notebooks = {};
    for (const [uid, col] of allCache.collections) {
      if (col.collectionType === C.colType) {
        const items = allCache.items.get(uid);
        notebooks[col.meta.name] = { uid, notes: (items) ? [...items.values()].filter((x) => !x.isDeleted).map((x) => x.meta.name).sort() : [] };
      }
    }
    const pending = sync.pendingCollections.size + [...sync.items.values()].reduce((n, x) => n + x.size, 0);
    return { notebooks, pending };
  },
};

process.on("message", async ({ id, command, args }) => {
  try {
    process.send({ id, result: await commands[command](args ?? {}) });
  } catch (e) {
    process.send({ id, error: `${e.name}: ${e.message}` });
  }
});
