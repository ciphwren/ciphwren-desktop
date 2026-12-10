// Logging out while a note is open (shown, or being edited with typing not saved yet) goes to the login,
// without the error screen, and leaves nothing of the account in the browser
const { launch, session, run, check, newAccount, unique } = require("../lib");
run(async () => {
  const account = await newAccount("logout");
  const colMgr = account.etebase.getCollectionManager();
  const col = await colMgr.create("etebase.md.note", { name: "My Notes" }, "");
  await colMgr.upload(col);
  const name = "Open at logout " + unique();
  const itemMgr = colMgr.getItemManager(col);
  await itemMgr.batch([await itemMgr.create({ name, mtime: Date.now() }, "a note left open")]);

  const b = await launch();
  for (const typing of [false, true]) {
    const what = typing ? "with unsaved typing" : "shown";
    const S = await session(b, what, { width: 1280, height: 800 });
    const errors = [];
    S.p.on("pageerror", (e) => errors.push(e.message));
    await S.login(account);
    await S.open(name);
    if (typing) {
      await S.p.locator('[data-testid="note-viewer"] >> text=a note left open').first().click(); await S.wait(1200);
      await S.p.locator('textarea[aria-label="Content"] >> visible=true').click();
      await S.p.keyboard.press("End");
      await S.p.keyboard.type(" and more"); await S.wait(200);
    }
    await S.p.getByRole("button", { name: "Account menu" }).locator("visible=true").first().click(); await S.wait(800);
    await S.p.getByRole("menuitem", { name: "Logout" }).click(); await S.wait(1000);
    await S.btn(/^(ok|logout)$/i).click(); await S.wait(5000);

    check(`a note ${what}: logging out shows no error`, errors.length === 0 && !(await S.text()).includes("Something went wrong"), errors);
    check(`a note ${what}: it goes to the login`, new URL(S.p.url()).pathname === "/login", S.p.url());
    const stored = await S.p.evaluate(() => Object.values(localStorage).join("\n"));
    check(`a note ${what}: nothing of the account is left in the browser`, !stored.includes(account.username) && !stored.includes(col.uid));
    await S.ctx.close();
  }
  await b.close();
  await account.etebase.logout();
});
