// Notes changed on two devices: changes reaching the other device, a conflict copy when both changed
// a note, a deletion and a pin made offline. Two devices of one account, each with the app's own
// store and sync, against the Etebase test server (E2E_SERVER).
const test = require("node:test");
const assert = require("node:assert/strict");
const { newAccount, devices } = require("./lib");

// Two devices of a new account with a note "Shared" in a notebook, both synced
async function sharedNote(t, prefix) {
  const { net, A, B } = await devices(t, await newAccount(prefix));
  const notebook = await A.createNotebook({ name: "Notes" });
  const uid = await A.createNote({ notebook, name: "Shared", content: "first" });
  await A.sync(); await B.sync();
  return { net, A, B, notebook, uid };
}

test("a change shows up on the other device", async (t) => {
  const { A, B, notebook, uid } = await sharedNote(t, "note-change");
  await A.editNote({ notebook, uid, name: "Shared", content: "second" });
  assert.equal(await A.sync(), true);
  await B.sync();
  assert.deepEqual(await B.notes({ notebook }), { Shared: { uid, content: "second", pinned: false } });
});

test("changed offline and elsewhere: the note gets the other version, and a copy keeps this one", async (t) => {
  const { net, A, B, notebook, uid } = await sharedNote(t, "note-conflict");
  await B.editNote({ notebook, uid, name: "Shared", content: "B online" });
  assert.equal(await B.sync(), true);
  // (A hasn't fetched B's version when it changes the note offline)
  net.cut();
  await A.editNote({ notebook, uid, name: "Shared", content: "A offline" });
  assert.equal(await A.sync(), false);
  net.restore();
  assert.equal(await A.sync(), true);
  assert.equal((await A.state()).pending, 0);
  const expected = ["Shared", "Shared (conflict copy)"];
  const onA = await A.notes({ notebook });
  assert.deepEqual(Object.keys(onA).sort(), expected);
  assert.equal(onA.Shared.content, "B online");
  assert.equal(onA["Shared (conflict copy)"].content, "A offline");
  await B.sync();
  assert.deepEqual(Object.keys(await B.notes({ notebook })).sort(), expected);
});

test("changed only in its pin offline, the pin is kept on the other version, without a copy", async (t) => {
  const { net, A, B, notebook, uid } = await sharedNote(t, "note-pin");
  await B.editNote({ notebook, uid, name: "Shared", content: "B online" });
  assert.equal(await B.sync(), true);
  // (A hasn't fetched B's version when it changes the note offline)
  net.cut();
  await A.setPinned({ notebook, uid, pinned: true });
  assert.equal(await A.sync(), false);
  net.restore();
  assert.equal(await A.sync(), true);
  // (the pin is put on B's version, and pushed by the sync after)
  assert.equal(await A.sync(), true);
  assert.equal((await A.state()).pending, 0);
  await B.sync();
  assert.deepEqual(await B.notes({ notebook }), { Shared: { uid, content: "B online", pinned: true } });
});

test("deleted offline, it's gone on the other device when back online", async (t) => {
  const { net, A, B, notebook, uid } = await sharedNote(t, "note-delete");
  net.cut();
  await A.deleteNote({ notebook, uid });
  assert.deepEqual(await A.notes({ notebook }), {});
  assert.equal((await A.state()).pending, 1);
  net.restore();
  assert.equal(await A.sync(), true);
  await B.sync();
  assert.deepEqual(await B.notes({ notebook }), {});
});

test("deleted offline but changed elsewhere, the note comes back with the change", async (t) => {
  const { net, A, B, notebook, uid } = await sharedNote(t, "note-delete-conflict");
  await B.editNote({ notebook, uid, name: "Shared", content: "B online" });
  assert.equal(await B.sync(), true);
  // (A hasn't fetched B's version when it changes the note offline)
  net.cut();
  await A.deleteNote({ notebook, uid });
  assert.equal(await A.sync(), false);
  net.restore();
  assert.equal(await A.sync(), true);
  assert.deepEqual(await A.notes({ notebook }), { Shared: { uid, content: "B online", pinned: false } });
});
