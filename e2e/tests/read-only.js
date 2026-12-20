// An account the server doesn't take changes from (read only on the server, e.g. when its
// subscription ended): the app says so once, not again after every sync (thousands of the same error
// piled up in a window left open), keeps the changes made here waiting, still gets what's new on the
// server, and exports everything. Once the server takes changes again, they're uploaded. It uses an
// account of its own, and the server's internal API (ETEBASE_INTERNAL_API_SECRET) to make it read only.
const { launch, session, run, check, api, unique, config, Etebase, waitFor } = require("../lib");
const fs = require("fs");
const { unzipSync, strFromU8 } = require("fflate");

const secret = process.env.E2E_INTERNAL_SECRET || "e2e-internal-secret-of-the-test-server";
async function internal(method, path, body) {
  const res = await fetch(`${config.serverUrl}/internal/v1${path}`, {
    method,
    headers: { Authorization: `Internal ${secret}`, "Content-Type": "application/json" },
    body: (body) ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    throw new Error(`the server's internal API (${method} ${path}) answered ${res.status}: ${await res.text()}`);
  }
  return (res.status === 204) ? undefined : res.json();
}

run(async () => {
  const n = unique();
  config.username = `ro-${n}`;
  config.password = "read-only-tester-password";
  await (await Etebase.Account.signup({ username: config.username, email: `${config.username}@example.invalid` }, config.password, config.serverUrl)).logout();
  const { user_id: userId } = await internal("GET", `/users/by-username/${config.username}/`);
  const setReadOnly = (readOnly) => internal("PUT", `/users/${userId}/limits/`, { read_only: readOnly });
  const before = "Before " + n, waiting = "Waiting " + n, elsewhere = "Elsewhere " + n;
  await api.addNote("My Notes", before, "written before");

  const b = await launch();
  const A = await session(b, "A");
  await A.login();
  if (A.landedOn === "/account-wizard") {
    await A.finish();
  }
  await setReadOnly(true);

  const title = "Changes can't be uploaded";
  const dialogs = () => A.p.getByText(title, { exact: true }).locator("visible=true").count();
  const errors = async () => /Error \(|remaining|PermissionDenied/.test(await A.text());

  // A note written now can't be uploaded
  await A.createNote(waiting);
  await (await A.editor()).fill("written while read only");
  await A.wait(300);
  await A.back();
  check("the app says the server doesn't take changes", await waitFor(async () => await dialogs() === 1), await A.text());
  check("with the server's reason", await A.has("This account can't be changed at the moment."), await A.text());
  check("and no other error", !(await errors()), await A.text());
  await A.btn(/^ok$/i).click(); await A.settle(1000);
  check("OK closes it", await dialogs() === 0);

  for (let i = 1; i <= 3; i++) {
    await A.sync();
    check(`sync ${i} doesn't say it again`, (await dialogs() === 0) && !(await errors()), await A.text());
  }
  check("the sync button says why", (await A.syncLabel()).includes("the server doesn't accept changes"), await A.syncLabel());
  check("the note is kept on the device", await A.listed(waiting));
  check("and it isn't on the server", !(await api.noteNames()).includes(waiting));

  // What's new on the server still comes, while the change waits
  await setReadOnly(false);
  await api.addNote("My Notes", elsewhere, "from another device");
  await setReadOnly(true);
  await A.sync();
  check("a note added elsewhere still shows up", await A.listed(elsewhere));
  check("still without saying it again", (await dialogs() === 0) && !(await errors()), await A.text());

  // Opened again, it's said once more, and everything can be exported
  await A.p.goto(config.appUrl + "/settings"); await A.settle(6000);
  check("opening the app again says it once", await waitFor(async () => await dialogs() === 1), await A.text());
  await A.btn(/^ok$/i).click(); await A.settle(1000);
  const [download] = await Promise.all([
    A.p.waitForEvent("download", { timeout: 30000 }),
    A.p.getByText("Export Notes", { exact: true }).locator("visible=true").first().click(),
  ]);
  const zip = unzipSync(fs.readFileSync(await download.path()));
  const read = (name) => (zip[`My Notes/${name}.md`] ? strFromU8(zip[`My Notes/${name}.md`]) : undefined);
  check("the export has the notes from before", read(before) === "written before", Object.keys(zip));
  check("the one from elsewhere", read(elsewhere) === "from another device", Object.keys(zip));
  check("and the one waiting to be uploaded", read(waiting) === "written while read only", Object.keys(zip));

  // Once the server takes changes again, the waiting note is uploaded
  await setReadOnly(false);
  await A.p.goto(config.appUrl + "/notes"); await A.settle(4000);
  check("then the note is uploaded", await waitFor(async () => (await api.noteNames()).includes(waiting)), await api.noteNames());
  const etebase = await api.login();
  const uploaded = (await api.items(etebase, await api.notebook(etebase, "My Notes"))).find((x) => !x.isDeleted && x.getMeta().name === waiting);
  const content = await uploaded?.getContent(Etebase.OutputFormat.String);
  await etebase.logout();
  check("with its content", content === "written while read only", content);
  await A.sync();
  check("and the sync button is back to normal", (await A.syncLabel()) === "Sync", await A.syncLabel());
  check("and nothing more was said", (await dialogs() === 0) && !(await errors()), await A.text());
  await b.close();
});
