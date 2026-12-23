// Importing notes from the settings: choosing a zip imports its notes, says how many, uploads them,
// and the app shows them. Which notes a zip has (folders as notebooks, a byte order mark, loose and
// other files) is checked without a browser: test/notesZip.test.js; importing into notebooks that are
// there and importing again: test/integration/importExport.test.js.
const { launch, session, run, check, api, unique, config, Etebase, waitFor } = require("../lib");
const { zipSync, strToU8 } = require("fflate");

// The notes of a notebook on the server, by name (without the deleted ones), or undefined without it
async function serverNotes(notebook) {
  const etebase = await api.login();
  const col = (await api.notebooks(etebase)).find((x) => !x.isDeleted && x.getMeta().name === notebook);
  let ret;
  if (col) {
    ret = {};
    for (const item of await api.items(etebase, col)) {
      if (!item.isDeleted) {
        ret[item.getMeta().name] = await item.getContent(Etebase.OutputFormat.String);
      }
    }
  }
  await etebase.logout();
  return ret;
}

run(async () => {
  const n = unique();
  const first = `Import ${n}`;
  await api.addNote("My Notes", "Already here " + n, "an existing note");
  const zip = Buffer.from(zipSync({
    [first]: {
      [`One ${n}.md`]: strToU8("# One\n\nThe **first** imported note"),
      [`Two ${n}.md`]: strToU8("second"),
    },
    "My Notes": { [`Already here ${n}.md`]: strToU8("an existing note") },
  }));

  const b = await launch();
  const A = await session(b, "A");
  await A.login();
  await A.p.goto(config.appUrl + "/settings"); await A.settle(5000);
  const [chooser] = await Promise.all([
    A.p.waitForEvent("filechooser", { timeout: 15000 }),
    A.p.getByText("Import Notes", { exact: true }).locator("visible=true").first().click(),
  ]);
  await chooser.setFiles({ name: "notes.zip", mimeType: "application/zip", buffer: zip });
  await A.wait(3000);
  const message = ((await A.p.innerText("body")).match(/Imported \d+ notes?[^\n]*/) || [""])[0];
  check("it says how many notes were imported", message === "Imported 2 notes, 1 new notebook, 1 already there", message);
  // (the import uploads them by itself)
  await waitFor(async () => Object.keys((await serverNotes(first)) ?? {}).length === 2);
  check("the notes are on the server", JSON.stringify(Object.keys(await serverNotes(first)).sort()) === JSON.stringify([`One ${n}`, `Two ${n}`]));

  // The app shows them
  await A.p.goto(config.appUrl + "/notes"); await A.settle(6000);
  await A.open(`One ${n}`);
  check("an imported note opens and shows its text", (await A.viewerText()).includes("The first imported note"));
  await b.close();
});
