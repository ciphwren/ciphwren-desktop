// Writing a merge of contacts (pim/data.ts): the merged contact is saved (in another address book:
// as the new item it was shown as while the merge waited), the contact groups changed and the others
// deleted, as one change of each address book; and a merge that can't be made ready (e.g. its
// contact is gone from the device meanwhile) writes nothing, so nothing is half merged.
require("./register");
const test = require("node:test");
const assert = require("node:assert/strict");
const Etebase = require("etebase");

const { store } = require("../src/store");
const { setCacheCollection } = require("../src/store/actions");
const { SyncManager, saveItemsLocally } = require("../src/sync/SyncManager");
const { prepareMerge, writeMerge } = require("../src/pim/data");

// Items whose cache is their uid, content and whether deleted, as JSON
class FakeItem {
  constructor({ uid, content, isDeleted = false, meta = {} }) {
    Object.assign(this, { uid, content, isDeleted, meta });
  }
  getMeta() {
    return this.meta;
  }
  setMeta(meta) {
    this.meta = meta;
  }
  async setContent(content) {
    this.content = content;
  }
  delete() {
    this.isDeleted = true;
  }
}
let created = 0;
const itemMgr = {
  cacheSave: (item) => new TextEncoder().encode(JSON.stringify({ uid: item.uid, content: item.content, isDeleted: item.isDeleted })),
  cacheLoad: (cache) => new FakeItem(JSON.parse(new TextDecoder().decode(cache))),
  create: async (meta, content) => new FakeItem({ uid: `new-${++created}`, content, meta }),
};
const colMgr = {
  cacheSave: (col) => col.uid,
  cacheLoad: (cache) => ({ uid: cache }),
  getItemManager: () => itemMgr,
};
const etebase = { user: { username: "tester" }, getCollectionManager: () => colMgr };

const item = (colUid, itemUid) => {
  const cached = store.getState().allCache.items.getIn([colUid, itemUid]);
  return cached && { ...itemMgr.cacheLoad(cached.cache), meta: cached.meta };
};

test.before(async () => {
  // (no syncing here, that would need a server)
  SyncManager.prototype.sync = async () => undefined;
  await Etebase.ready;
  for (const uid of ["home", "work"]) {
    await store.dispatch(setCacheCollection(colMgr, { uid, isDeleted: false, getMeta: () => ({ name: uid }), getCollectionType: () => "etebase.vcard" }));
  }
  const add = (colUid, uid, content) => saveItemsLocally(etebase, { uid: colUid }, itemMgr, [new FakeItem({ uid, content, meta: { mtime: 1 } })]);
  await add("home", "a", "A");
  await add("home", "group", "G");
  await add("work", "b", "B");
  await add("work", "c", "C");
});

test("a merge that can't be made ready writes nothing", async () => {
  // (the contact that stays was deleted from the device meanwhile)
  const merge = {
    kept: { collectionUid: "home", itemUid: "gone", book: "home", vcard: "A+B" },
    deleted: [{ collectionUid: "work", itemUid: "b" }],
    groups: [{ collectionUid: "home", itemUid: "group", vcard: "G2" }],
  };
  const before = store.getState().allCache.items;
  await assert.rejects(writeMerge(etebase, merge));
  assert.equal(store.getState().allCache.items, before);
});

test("a merge is saved as one change of each address book: the merged contact, its groups, the others deleted", async () => {
  const merge = {
    kept: { collectionUid: "home", itemUid: "a", book: "home", vcard: "A+B" },
    deleted: [{ collectionUid: "work", itemUid: "b" }],
    // (and a contact group deleted meanwhile, which needs no change)
    groups: [{ collectionUid: "home", itemUid: "group", vcard: "G2" }, { collectionUid: "work", itemUid: "gone", vcard: "G3" }],
  };
  const changed = [store.getState().allCache.items];
  const unsubscribe = store.subscribe(() => changed.push(store.getState().allCache.items));
  await writeMerge(etebase, merge);
  unsubscribe();
  // (one change of each address book's items: never the deletion without the merged contact)
  const changes = changed.filter((x, i) => (i > 0) && (x !== changed[i - 1]));
  assert.equal(changes.length, 2);
  const at = (items, colUid, itemUid) => itemMgr.cacheLoad(items.getIn([colUid, itemUid]).cache);
  assert.deepEqual([at(changes[0], "home", "a").content, at(changes[0], "work", "b").isDeleted], ["A+B", false]);
  assert.deepEqual([item("home", "a").content, item("home", "group").content, item("work", "b").isDeleted, item("work", "c").isDeleted,
    item("work", "gone")], ["A+B", "G2", true, false, undefined]);
  assert.ok(item("home", "a").meta.mtime > 1);
});

test("a contact moved to another address book is saved as the item it was shown as while the merge waited", async () => {
  const merge = await prepareMerge(etebase, {
    kept: { collectionUid: "home", itemUid: "a", book: "work", vcard: "BEGIN:VCARD\r\nVERSION:4.0\r\nUID:x\r\nFN:A\r\nEND:VCARD\r\n" },
    deleted: [{ collectionUid: "work", itemUid: "c" }],
    groups: [],
  });
  const shownAs = merge.kept.moved.itemUid;
  assert.equal(item("work", shownAs), undefined, "nothing is saved before it's written");
  await writeMerge(etebase, merge);
  assert.match(item("work", shownAs).content, /FN:A/);
  assert.deepEqual([item("home", "a").isDeleted, item("work", "c").isDeleted, item("work", shownAs).isDeleted], [true, true, false]);
});
