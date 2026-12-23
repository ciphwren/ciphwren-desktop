// A notebook and a note in it made offline, through the screens, are uploaded when back online and
// shown on another device. Renaming and deleting offline, conflicting renames and a notebook made and
// removed offline are checked without a browser: test/integration/notebooks.test.js.
// Then, on a narrow screen: the chips above the notes filter them by notebook, the choice is
// remembered, and new notes go into it.
const { launch, session, run, check, api, unique, config } = require("../lib");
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

  await B.ctx.close();

  // The notebook filter, on a narrow screen (A is back online)
  const other = "Filter " + n;
  await api.addNote("My Notes", "In my notes " + n, "x");
  await api.addNote(other, "In the other " + n, "y");
  await A.p.setViewportSize({ width: 400, height: 800 });
  // (the notes were added on the server after A logged in: a sync gets them)
  await A.p.goto(config.appUrl + "/notes"); await A.settle(6000); await A.sync();
  const chips = () => A.p.evaluate(() => [...document.querySelectorAll('[aria-label^="Filter: "]')].filter((e) => e.offsetParent).map((e) => e.getAttribute("aria-label").slice(8)));
  const chip = async (name) => { await A.p.getByLabel("Filter: " + name, { exact: true }).locator("visible=true").first().click(); await A.settle(1200); };
  const listed = async (name) => (await A.p.getByLabel(name, { exact: true }).locator("visible=true").count()) > 0;

  // (the first part left the list filtered to its notebook, which is remembered)
  await chip("All");
  const all = await chips();
  check("filter: there are chips for All and the notebooks", all[0] === "All" && all.includes("My Notes") && all.includes(other), all);
  check("filter: All lists the notes of both notebooks", await listed("In my notes " + n) && await listed("In the other " + n));
  await chip(other);
  check("filter: a notebook's chip lists only its notes", !(await listed("In my notes " + n)) && await listed("In the other " + n));
  await A.btn(/^new$/i).click(); await A.settle(2500);
  check("filter: a new note is in the filtered notebook", (await A.notebookOfNote()) === other, await A.notebookOfNote());
  await A.back();
  await A.p.reload(); await A.settle(6000);
  check("filter: the filter is remembered after a reload", !(await listed("In my notes " + n)) && await listed("In the other " + n));
  await chip(other);
  check("filter: tapping the chip again shows all notes", await listed("In my notes " + n) && await listed("In the other " + n));
  await b.close();
});
