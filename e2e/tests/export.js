// Exporting the notes from the settings: the button downloads a zip named after the app and the day,
// and says how many notes are in it. What the zip has (a folder for every notebook, the notes' files,
// their names and content, without the deleted ones) is checked without a browser:
// test/integration/importExport.test.js.
const { launch, session, run, check, api, unique, config } = require("../lib");
const fs = require("fs");
const { unzipSync } = require("fflate");

run(async () => {
  const n = unique();
  await api.addNote(`Export ${n}`, "Plain " + n, "# Heading\n\nSome text\n");

  const b = await launch();
  const A = await session(b, "A");
  await A.login();

  await A.p.goto(config.appUrl + "/settings"); await A.settle(6000);
  const [download] = await Promise.all([
    A.p.waitForEvent("download", { timeout: 30000 }),
    A.p.getByText("Export Notes", { exact: true }).locator("visible=true").first().click(),
  ]);
  check("the file is named after the app and the day", /^ciphwren-desktop-\d{4}-\d{2}-\d{2}\.zip$/.test(download.suggestedFilename()), download.suggestedFilename());
  const files = Object.keys(unzipSync(fs.readFileSync(await download.path()))).filter((x) => !x.endsWith("/"));
  check("the note is in it", files.includes(`Export ${n}/Plain ${n}.md`), files);
  await A.wait(1000);
  const message = (await A.text()).match(/Exported (\d+) notes? to ciphwren-desktop-[\d-]+\.zip/);
  check("it says how many notes were exported", message && Number(message[1]) === files.length, [message && message[0], files.length]);
  await b.close();
});
