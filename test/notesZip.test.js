// Reading the notes out of a zip to import them (readNotesZip): a folder for every notebook, Markdown
// files as notes named after the files, and everything else left out. Exporting and importing them
// into an account is in test/integration/importExport.test.js.
require("./register");
const test = require("node:test");
const assert = require("node:assert/strict");
const { zipSync, strToU8 } = require("fflate");
const { readNotesZip } = require("../src/import-export/importNotes");

test("a folder is a notebook, and its Markdown files its notes, named after the files", () => {
  const zip = zipSync({
    Work: { "Plan.md": strToU8("# Plan\n\nsome **text**"), "Ideas.md": strToU8("- [ ] a task") },
    Home: { "List.MD": strToU8("milk") },
  });
  assert.deepEqual(readNotesZip(zip), [
    { notebook: "Home", name: "List", content: "milk" },
    { notebook: "Work", name: "Ideas", content: "- [ ] a task" },
    { notebook: "Work", name: "Plan", content: "# Plan\n\nsome **text**" },
  ]);
});

test("a byte order mark at the start is taken out, and the rest is kept as it is", () => {
  const zip = zipSync({ Notes: { "Bom.md": strToU8("\uFEFFwith a mark ünïcødé 📝\uFEFF") } });
  assert.deepEqual(readNotesZip(zip), [{ notebook: "Notes", name: "Bom", content: "with a mark ünïcødé 📝\uFEFF" }]);
});

test("files that aren't in a folder go into the notebook \"Imported\"", () => {
  const zip = zipSync({ "Loose.md": strToU8("not in a folder") });
  assert.deepEqual(readNotesZip(zip), [{ notebook: "Imported", name: "Loose", content: "not in a folder" }]);
});

test("files in a folder of a notebook's folder are in that notebook", () => {
  const zip = zipSync({ Work: { Old: { "Deep.md": strToU8("deep") } } });
  assert.deepEqual(readNotesZip(zip), [{ notebook: "Work", name: "Deep", content: "deep" }]);
});

test("other files, hidden files and macOS's __MACOSX folder are left out", () => {
  const zip = zipSync({
    Work: { "Note.md": strToU8("a note"), "not a note.txt": strToU8("left out"), ".hidden.md": strToU8("hidden"), "image.md.png": new Uint8Array([1]) },
    __MACOSX: { Work: { "._Note.md": strToU8("junk") } },
  });
  assert.deepEqual(readNotesZip(zip), [{ notebook: "Work", name: "Note", content: "a note" }]);
});

test("names are kept with their characters, and notes of the same name in other notebooks are all there", () => {
  const zip = zipSync({
    "A_B notebook": { "What_ A_ note (2).md": strToU8("one") },
    Other: { "What_ A_ note (2).md": strToU8("two") },
  });
  assert.deepEqual(readNotesZip(zip), [
    { notebook: "A_B notebook", name: "What_ A_ note (2)", content: "one" },
    { notebook: "Other", name: "What_ A_ note (2)", content: "two" },
  ]);
});

test("a zip without Markdown files has no notes", () => {
  assert.deepEqual(readNotesZip(zipSync({ "a.txt": strToU8("x"), Empty: {} })), []);
});
