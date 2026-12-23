// Notebooks changed offline: made (with a note in it), renamed and deleted while the network is cut,
// uploaded when it's back, and seen by another device. Two devices of one account, each with the app's
// own store and sync, against the Etebase test server (E2E_SERVER).
const test = require("node:test");
const assert = require("node:assert/strict");
const { newAccount, devices, serverNotebooks } = require("./lib");

test("a notebook made offline, with a note in it, is uploaded when back online", async (t) => {
  const { net, A, B } = await devices(t, await newAccount("nb-offline"));
  await A.sync(); await B.sync();

  net.cut();
  const uid = await A.createNotebook({ name: "Trip" });
  await A.createNote({ notebook: uid, name: "Packing", content: "socks" });
  assert.equal(await A.sync(), false, "offline, the sync doesn't reach the server");
  assert.equal((await A.state()).pending, 2);

  net.restore();
  assert.equal(await A.sync(), true);
  assert.equal((await A.state()).pending, 0);
  await B.sync();
  assert.deepEqual((await B.state()).notebooks.Trip?.notes, ["Packing"]);
});

// Two devices of a new account, both synced, with a notebook "Base" made on A and seen by B
async function twoDevices(t, prefix) {
  const account = await newAccount(prefix);
  const { net, A, B } = await devices(t, account);
  const uid = await A.createNotebook({ name: "Base" });
  await A.sync(); await B.sync();
  return { account, net, A, B, uid };
}

const names = async (device) => Object.keys((await device.state()).notebooks).sort();

test("a notebook renamed offline is renamed on the other device when back online", async (t) => {
  const { net, A, B, uid } = await twoDevices(t, "nb-rename");
  net.cut();
  await A.renameNotebook({ uid, name: "Renamed" });
  assert.equal((await A.state()).pending, 1);
  net.restore();
  assert.equal(await A.sync(), true);
  assert.equal((await A.state()).pending, 0);
  await B.sync();
  assert.deepEqual(await names(B), ["Renamed"]);
});

test("renamed on both devices: the one that was offline keeps its name, and the other gets it", async (t) => {
  const { net, A, B, uid } = await twoDevices(t, "nb-conflict");
  net.cut();
  await A.renameNotebook({ uid, name: "A's name" });
  // (once the sync the rename started has failed: B's rename gets to the server first)
  assert.equal(await A.sync(), false);
  net.restore();
  await B.renameNotebook({ uid, name: "B's name" });
  assert.equal(await B.sync(), true);
  assert.equal(await A.sync(), true);
  assert.equal((await A.state()).pending, 0);
  await B.sync();
  assert.deepEqual(await names(A), ["A's name"]);
  assert.deepEqual(await names(B), ["A's name"]);
});

test("a notebook deleted offline is gone on the other device when back online", async (t) => {
  const { account, net, A, B, uid } = await twoDevices(t, "nb-delete");
  net.cut();
  await A.deleteNotebook({ uid });
  assert.deepEqual(await names(A), []);
  assert.equal((await A.state()).pending, 1);
  net.restore();
  assert.equal(await A.sync(), true);
  await B.sync();
  assert.deepEqual(await names(B), []);
  assert.deepEqual(await serverNotebooks(account), []);
});

test("a notebook made and deleted offline never reaches the server", async (t) => {
  const { account, net, A, B } = await twoDevices(t, "nb-ghost");
  net.cut();
  const ghost = await A.createNotebook({ name: "Ghost" });
  await A.deleteNotebook({ uid: ghost });
  assert.equal((await A.state()).pending, 0, "nothing waits to be uploaded");
  net.restore();
  assert.equal(await A.sync(), true);
  await B.sync();
  assert.deepEqual(await names(B), ["Base"]);
  assert.deepEqual(await serverNotebooks(account), ["Base"]);
});

test("deleted offline while renamed elsewhere: the notebook comes back with the other name and its notes", async (t) => {
  const { net, A, B, uid } = await twoDevices(t, "nb-restore");
  await A.createNote({ notebook: uid, name: "Kept", content: "keep me" });
  assert.equal(await A.sync(), true);
  await B.sync();
  net.cut();
  await A.deleteNotebook({ uid });
  assert.equal(await A.sync(), false);
  await B.renameNotebook({ uid, name: "B's name" });
  net.restore();
  assert.equal(await B.sync(), true);
  assert.equal(await A.sync(), true);
  assert.equal((await A.state()).pending, 0);
  const state = await A.state();
  assert.deepEqual(state.notebooks, { "B's name": { uid, notes: ["Kept"] } });
  assert.equal((await A.notes({ notebook: uid })).Kept.content, "keep me");
  assert.ok(state.messages.some((x) => x.includes("was changed elsewhere, so it was not deleted")), state.messages.join("\n"));
  await B.sync();
  assert.deepEqual(await names(B), ["B's name"]);
});
