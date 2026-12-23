// Exporting the notes to a zip and importing one, as the settings do: every notebook a folder and every
// note a Markdown file in it, and importing into notebooks without adding what's there twice. A device
// of a new account, with the app's own store and sync, against the Etebase test server (E2E_SERVER).
// (Reading a zip's files is in test/notesZip.test.js.)
const test = require("node:test");
const assert = require("node:assert/strict");
const { unzipSync, zipSync, strFromU8, strToU8 } = require("fflate");
const { newAccount, network, device, serverNotebooks } = require("./lib");

// One device of a new account, closed when the test ends
async function oneDevice(t, prefix) {
  const account = await newAccount(prefix);
  const net = await network();
  const A = await device(account, net);
  t.after(async () => {
    A.close();
    await net.close();
  });
  return { account, A };
}

// The files of a zip (base64) with their content
function files(zip) {
  const ret = {};
  for (const [path, bytes] of Object.entries(unzipSync(Buffer.from(zip, "base64")))) {
    if (!path.endsWith("/")) {
      ret[path] = strFromU8(bytes);
    }
  }
  return ret;
}

test("the export has every notebook and its notes, without the deleted ones, under file names any system takes", async (t) => {
  const { A } = await oneDevice(t, "export");
  const first = await A.createNotebook({ name: "Export" });
  const second = await A.createNotebook({ name: "Export/other" });
  await A.createNote({ notebook: first, name: "Plain", content: "# Heading\n\nSome **bold** text, ünïcødé 📝\n" });
  await A.createNote({ notebook: first, name: "Twice", content: "the first one" });
  await A.createNote({ notebook: first, name: "twice", content: "the second one" });
  await A.createNote({ notebook: second, name: "What? A: note", content: "a title with characters files can't have" });
  const gone = await A.createNote({ notebook: second, name: "Gone", content: "deleted before the export" });
  await A.deleteNote({ notebook: second, uid: gone });

  const { zip, count } = await A.exportNotes();
  const exported = files(zip);
  assert.equal(count, 4);
  assert.deepEqual(Object.keys(exported).sort(), ["Export/Plain.md", "Export/Twice.md", "Export/twice (2).md", "Export_other/What_ A_ note.md"]);
  assert.equal(exported["Export/Plain.md"], "# Heading\n\nSome **bold** text, ünïcødé 📝\n");
  assert.equal(exported["Export/Twice.md"], "the first one");
  assert.equal(exported["Export/twice (2).md"], "the second one");
  assert.equal(exported["Export_other/What_ A_ note.md"], "a title with characters files can't have");
});

test("an import puts the notes into their notebooks, and importing it again adds nothing", async (t) => {
  const { account, A } = await oneDevice(t, "import");
  const mine = await A.createNotebook({ name: "My Notes" });
  await A.createNote({ notebook: mine, name: "Already here", content: "an existing note" });
  const zip = Buffer.from(zipSync({
    First: { "One.md": strToU8("# One\n\nThe **first** imported note"), "Two.md": strToU8("second") },
    Second: { "Three.md": strToU8("- [ ] a task") },
    "My Notes": { "Into existing.md": strToU8("into a notebook that's there"), "Already here.md": strToU8("an existing note") },
    "Loose.md": strToU8("not in a folder"),
  })).toString("base64");

  assert.deepEqual(await A.importNotes({ zip }), { imported: 5, skipped: 1, notebooksCreated: 3 });
  const { notebooks } = await A.state();
  assert.deepEqual(Object.fromEntries(Object.entries(notebooks).map(([name, x]) => [name, x.notes])), {
    "First": ["One", "Two"],
    "Imported": ["Loose"],
    "My Notes": ["Already here", "Into existing"],
    "Second": ["Three"],
  });
  assert.equal(notebooks["My Notes"].uid, mine);
  const first = notebooks.First.uid;
  assert.equal((await A.notes({ notebook: first })).One.content, "# One\n\nThe **first** imported note");

  assert.deepEqual(await A.importNotes({ zip }), { imported: 0, skipped: 6, notebooksCreated: 0 });
  assert.deepEqual((await A.state()).notebooks["My Notes"].notes, ["Already here", "Into existing"]);

  // The import uploads them by itself, before any sync of the test's
  for (let i = 0; i < 50 && (await serverNotebooks(account)).length < 4; i++) {
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.deepEqual(await serverNotebooks(account), ["First", "Imported", "My Notes", "Second"]);
  assert.equal(await A.sync(), true);
  assert.equal((await A.state()).pending, 0);
  assert.deepEqual(await serverNotebooks(account), ["First", "Imported", "My Notes", "Second"]);
});
