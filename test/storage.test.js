// Moving the data older versions kept in localStorage to IndexedDB: it's all copied and then taken
// out of localStorage, what IndexedDB has already is kept, other sites' keys are left alone, and when
// copying fails nothing is lost: localStorage stays as it was and the app goes on using it.
require("./register");
const test = require("node:test");
const assert = require("node:assert/strict");

// localStorage as browsers have it: the values are the object's own keys
const local = {};
Object.defineProperties(local, {
  getItem: { value: (key) => (Object.prototype.hasOwnProperty.call(local, key) ? local[key] : null) },
  setItem: { value: (key, value) => { local[key] = String(value); } },
  removeItem: { value: (key) => { delete local[key]; } },
});
Object.defineProperty(globalThis, "localStorage", { value: local, configurable: true });

// (IndexedDB, through localforage: a stand-in in memory, see register.js)
const idb = require("localforage");
const { default: storage, moveFromLocalStorage } = require("../src/storage");

const reset = async () => {
  await idb.clear();
  for (const key of Object.keys(local)) {
    delete local[key];
  }
};

test("with nothing in localStorage, the data is saved in IndexedDB", async () => {
  await reset();
  await moveFromLocalStorage();
  await storage.setItem("persist:settings", "s");
  assert.equal(await idb.getItem("persist:settings"), "s");
  assert.deepEqual(Object.keys(local), []);
});

test("the store's parts and the logs are moved, and other keys stay in localStorage", async () => {
  await reset();
  Object.assign(local, { "persist:cache": "c", "persist:sync": "queued changes", "__logging_1": "log", "other": "x" });
  await moveFromLocalStorage();
  assert.equal(await idb.getItem("persist:cache"), "c");
  assert.equal(await idb.getItem("persist:sync"), "queued changes");
  assert.equal(await idb.getItem("__logging_1"), "log");
  assert.equal(await idb.getItem("other"), null);
  assert.deepEqual(Object.keys(local), ["other"]);
  assert.equal(await storage.getItem("persist:sync"), "queued changes");
});

test("what's in IndexedDB already is kept, and the older copy in localStorage is dropped", async () => {
  await reset();
  await idb.setItem("persist:cache", "newer");
  Object.assign(local, { "persist:cache": "older", "persist:settings": "s" });
  await moveFromLocalStorage();
  assert.equal(await idb.getItem("persist:cache"), "newer");
  assert.equal(await idb.getItem("persist:settings"), "s");
  assert.deepEqual(Object.keys(local), []);
});

test("when copying fails, localStorage keeps everything and is used until the next start", async () => {
  await reset();
  Object.assign(local, { "persist:cache": "c", "persist:sync": "queued changes" });
  const setItem = idb.setItem;
  let writes = 0;
  idb.setItem = async (key, value) => {
    if (++writes === 2) {
      throw new Error("QuotaExceededError");
    }
    return setItem(key, value);
  };
  const warn = console.warn;
  console.warn = () => undefined;
  try {
    await moveFromLocalStorage();
  } finally {
    idb.setItem = setItem;
    console.warn = warn;
  }
  assert.deepEqual({ ...local }, { "persist:cache": "c", "persist:sync": "queued changes" });
  assert.equal(await storage.getItem("persist:sync"), "queued changes");
  await storage.setItem("persist:sync", "more changes");
  assert.equal(local["persist:sync"], "more changes");
  assert.deepEqual((await storage.getAllKeys()).sort(), ["persist:cache", "persist:sync"]);
});
