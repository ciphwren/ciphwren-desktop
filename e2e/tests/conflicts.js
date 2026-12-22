// Typing in a note while syncs run uploads it all, without conflict copies, and another device gets it.
// Changes on two devices, conflict copies and deleting offline are checked without a browser:
// test/integration/notes.test.js.
const { launch, session, run, check, unique } = require("../lib");
run(async () => {
  const b = await launch();
  const A = await session(b, "A"); const B = await session(b, "B");
  await A.login(); await B.login();
  const copies = async (S) => ((await S.text()).split("(conflict copy)").length - 1);
  const copiesBefore = await copies(A);

  // Edits while syncs are running must not create conflict copies
  const name = "Shared " + unique();
  await A.createNote(name);
  const editor = await A.editor();
  for (const chunk of ["one ", "two ", "three ", "four "]) {
    await editor.pressSequentially(chunk, { delay: 40 }); await A.wait(1300);
  }
  await A.back(); await A.settle(4000);
  check("edits while syncing are all uploaded", (await A.syncLabel()) === "Sync", await A.syncLabel());
  check("without conflict copies", (await copies(A)) === copiesBefore);

  await B.sync();
  await B.open(name);
  check("the other device gets the note", (await B.noteText()) === "one two three four ");

  await b.close();
});
