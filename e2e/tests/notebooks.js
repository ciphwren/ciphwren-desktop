// A notebook and a note in it made offline, through the screens, are uploaded when back online and
// shown on another device. Renaming and deleting offline, conflicting renames and a notebook made and
// removed offline are checked without a browser: test/integration/notebooks.test.js.
const { launch, session, run, check, unique } = require("../lib");
run(async () => {
  const b = await launch();
  const A = await session(b, "A"); const B = await session(b, "B");
  await A.login(); await B.login();
  const n = unique();
  const nb = "NB " + n;

  await A.ctx.setOffline(true); await A.settle(800);
  await A.createNotebook(nb);
  check("a notebook created offline waits to be uploaded", (await A.syncLabel()).includes("1 not uploaded"), await A.syncLabel());
  await A.home(); await A.tab("Notes");
  await A.createNote("note in " + nb, nb);
  await (await A.editor()).fill("inside offline notebook"); await A.wait(300);
  await A.back(); await A.home(); await A.openNotebook(nb);
  check("a note in it is listed", await A.has("note in " + nb));
  check("both wait to be uploaded", (await A.syncLabel()).includes("2 not uploaded"), await A.syncLabel());

  await A.ctx.setOffline(false); await A.uploaded();
  check("back online, they're uploaded", (await A.syncLabel()) === "Sync", await A.syncLabel());
  await B.sync(); await B.tab("Notebooks");
  check("the other device has the notebook", await B.has(nb));
  await B.openNotebook(nb);
  check("and the note in it", await B.has("note in " + nb));

  await b.close();
});
