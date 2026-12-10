// A merge of contacts waiting for its Undo (pendingDeletes.tsx): Undo before it's written leaves
// everything as it was; once its writing has started, Undo can't stop it, and it's written once, even
// when its time is up and a new merge comes at the same moment. Meanwhile it's still shown as merged.
require("./register");
const test = require("node:test");
const assert = require("node:assert/strict");

const { store } = require("../src/store");
const data = require("../src/pim/data");
const { mergeLater, undoPending, writePending } = require("../src/pendingDeletes");

// (the merges written, instead of writing them; each waits until `finish` is called)
const written = [];
let finish = () => undefined;
data.writeMerge = (_etebase, merge) => {
  written.push(merge);
  return new Promise((resolve) => {
    finish = resolve;
  });
};
const etebase = {};
const merge = (name) => ({
  kept: { collectionUid: "book", itemUid: `${name}-kept`, book: "book", vcard: "BEGIN:VCARD\r\nVERSION:4.0\r\nUID:x\r\nEND:VCARD\r\n" },
  deleted: [{ collectionUid: "book", itemUid: `${name}-other` }],
  groups: [],
});
const pending = () => store.getState().pendingDeletes;

test("Undo before a merge is written leaves it unwritten", async () => {
  written.length = 0;
  await mergeLater(etebase, merge("a"));
  assert.equal(pending().what, "merge");
  undoPending();
  await writePending(etebase);
  assert.deepEqual(written, []);
  assert.notEqual(pending().what, "merge");
});

test("a merge is written once, when its time is up and a new merge comes at once, and Undo can't stop it then", async () => {
  written.length = 0;
  const first = merge("a");
  await mergeLater(etebase, first);
  // Its time is up, and while it's written another merge comes (which writes the waiting one first)
  const timeUp = writePending(etebase);
  const next = mergeLater(etebase, merge("b"));
  assert.equal(pending().merge, first);
  assert.equal(pending().writing, true);
  undoPending();
  assert.equal(pending().merge, first, "still shown as merged while it's written");
  finish();
  await Promise.all([timeUp, next]);
  assert.deepEqual(written, [first]);
  assert.equal(pending().merge.kept.itemUid, "b-kept");
  assert.equal(pending().writing, undefined);

  // The new one, when its time is up
  const second = writePending(etebase);
  finish();
  await second;
  assert.deepEqual(written.map((x) => x.kept.itemUid), ["a-kept", "b-kept"]);
  assert.notEqual(pending().what, "merge");
});
