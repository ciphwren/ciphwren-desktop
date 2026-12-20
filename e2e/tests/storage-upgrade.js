// An install of a version that kept its data in localStorage, with a note written while the server
// couldn't be reached: the new version moves it all to IndexedDB, starts still logged in with the
// note there, and uploads it once the server is back
const { launch, session, run, check, unique, config, api } = require("../lib");
run(async () => {
  const b = await launch();
  const A = await session(b, "A", { width: 1400, height: 900 });
  await A.login();
  // (only the server is out of reach: the app itself still loads)
  const server = config.serverUrl.replace(/\/$/, "") + "/**";
  await A.ctx.route(server, (route) => route.abort());
  const name = "Kept over the upgrade " + unique();
  await A.createNote(name, "My Notes");
  await (await A.editor()).fill("written before the upgrade");
  await A.wait(300);
  await A.back(); await A.settle(2000);
  check("the note waits to be uploaded", (await A.syncLabel()).includes("1 not uploaded"), await A.syncLabel());

  // Away from the app (to an empty page of the same site, so the app can't save anything meanwhile),
  // its data is put where older versions kept it
  const blank = config.appUrl + "/blank-page-of-the-test";
  await A.ctx.route(blank, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>blank</title>" }));
  await A.p.goto(blank);
  const saved = await A.idb();
  const keys = Object.keys(saved).filter((k) => k.startsWith("persist:"));
  await A.p.evaluate((entries) => entries.forEach(([k, v]) => localStorage.setItem(k, v)), keys.map((k) => [k, saved[k]]));
  await A.idb({}, true);
  check("the old install has its session, cache and waiting change in localStorage",
    ["persist:credentials", "persist:sync", "persist:cache"].every((k) => keys.includes(k)), keys);

  await A.p.goto(config.appUrl + "/notes"); await A.settle(7000);
  check("the new version starts logged in", new URL(A.p.url()).pathname !== "/login", A.p.url());
  check("with the note", await A.listed(name));
  check("still waiting to be uploaded", (await A.syncLabel()).includes("1 not uploaded"), await A.syncLabel());
  const left = await A.p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("persist:")));
  check("localStorage has none of it anymore", left.length === 0, left);
  const moved = Object.keys(await A.idb()).filter((k) => k.startsWith("persist:"));
  check("it's all in IndexedDB", keys.every((k) => moved.includes(k)), moved);

  await A.ctx.unroute(server);
  await A.sync(); await A.settle(3000);
  check("once the server is back, the note is uploaded", (await A.syncLabel()) === "Sync", await A.syncLabel());
  const content = await api.noteContent("My Notes", name);
  check("with its content", content === "written before the upgrade", content);
  await b.close();
});
