// New versions: a release (version.txt, here 1.0.0 given by the test) asks once, after logging in,
// whether to check for new versions, and asks the local server nothing that would contact GitHub until
// the user said yes. Then it shows the newer version (serve.js's stand-in answers 99.0.0) in the
// sidebar and About, with the release notes and the update command. "Later" hides it for a few days (it's
// back once that time is over), and dismissing it hides it for that version. "No thanks" and a
// development build (no version.txt) show nothing. It uses an account of its own.
const { launch, session, run, check, config, newAccount } = require("../lib");

const asked = async () => (await fetch(config.appUrl + "/latest-version-asked")).json();

run(async () => {
  const account = await newAccount("updates");
  const b = await launch();

  // A development build: nothing
  const D = await session(b, "D", { width: 1440, height: 900 });
  await D.login(account, 6000);
  check("a development build doesn't ask", await D.p.getByTestId("update-ask").count() === 0);

  const A = await session(b, "A", { width: 1440, height: 900 });
  const { p, ctx, settle } = A;
  await ctx.route("**/version.txt", (route) => route.fulfill({ status: 200, contentType: "text/plain", body: "1.0.0\n" }));
  const before = await asked();
  await A.login(account, 8000);
  const ask = p.getByTestId("update-ask").locator("visible=true");
  check("a release asks once whether to check for new versions", await ask.count() === 1, await A.text());
  check("and nothing was looked up before the answer", (await asked()) === before, await asked());

  await ask.getByRole("button", { name: "Check daily" }).click(); await settle(2000);
  const notice = p.getByTestId("update-notice").locator("visible=true");
  check("after yes, the newer version is shown", (await notice.count() === 1) && (await notice.innerText()).includes("Ciphwren Desktop 99.0.0 is out"), await A.text());
  check("looked up once", (await asked()) === before + 1, await asked());

  await p.reload(); await settle(4000);
  check("not asked again after a reload", await p.getByTestId("update-ask").count() === 0);
  await p.goto(config.appUrl + "/settings/about"); await settle(2000);
  check("About shows it too", (await p.getByTestId("update-notice").locator("visible=true").count()) >= 1, await A.text());

  await notice.first().getByRole("button", { name: "Later" }).click(); await settle(1000);
  check("later hides it", await p.getByTestId("update-notice").locator("visible=true").count() === 0, await A.text());
  await p.reload(); await settle(4000);
  check("also after a reload", await p.getByTestId("update-notice").locator("visible=true").count() === 0, await A.text());
  // Its days are over (the saved time is moved back, as the test can't wait days)
  const settings = JSON.parse((await A.idb())["persist:settings"]);
  const laterUpdate = JSON.parse(settings.laterUpdate);
  check("for a few days", (laterUpdate.version === "99.0.0") && (laterUpdate.until - Date.now() > 2.9 * 24 * 3600 * 1000), laterUpdate);
  settings.laterUpdate = JSON.stringify({ ...laterUpdate, until: Date.now() - 1000 });
  await A.idb({ "persist:settings": JSON.stringify(settings) });
  await p.reload(); await settle(4000);
  check("and back after them", await notice.count() >= 1, await A.text());

  await notice.first().getByRole("button", { name: "Dismiss" }).click(); await settle(1000);
  check("dismissing hides it for that version", await p.getByTestId("update-notice").locator("visible=true").count() === 0, await A.text());
  await p.reload(); await settle(4000);
  check("also after a reload", await p.getByTestId("update-notice").locator("visible=true").count() === 0, await A.text());

  // Saying no: nothing shown, nothing looked up
  const N = await session(b, "N", { width: 1440, height: 900 });
  await N.ctx.route("**/version.txt", (route) => route.fulfill({ status: 200, contentType: "text/plain", body: "1.0.0\n" }));
  await N.login(account, 8000);
  const lookedUp = await asked();
  await N.p.getByTestId("update-ask").locator("visible=true").getByRole("button", { name: "No thanks" }).click(); await N.settle(2000);
  check("after no thanks, nothing is shown", (await N.p.getByTestId("update-ask").count() === 0) && (await N.p.getByTestId("update-notice").count() === 0), await N.text());
  check("nor looked up", (await asked()) === lookedUp, await asked());

  await b.close();
  await account.etebase.logout().catch(() => undefined);
});
