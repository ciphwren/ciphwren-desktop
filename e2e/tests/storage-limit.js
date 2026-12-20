// More data than localStorage could hold (about 5 million characters a site; 3,000 contacts come to
// some 5.5 million): it's all saved in IndexedDB, and after a reload with the server out of reach
// it's all still there. Uses an account of its own (made for each run).
const { launch, session, run, check, unique, newAccount, waitFor, config } = require("../lib");

const count = 3000;

run(async () => {
  const n = unique();
  const { username, password, etebase } = await newAccount("desktop-limit");
  const colMgr = etebase.getCollectionManager();
  const col = await colMgr.create("etebase.vcard", { name: "Many " + n, mtime: Date.now() }, "");
  await colMgr.upload(col);
  const itemMgr = colMgr.getItemManager(col);
  for (let start = 0; start < count; start += 200) {
    const items = [];
    for (let i = start; i < Math.min(start + 200, count); i++) {
      const uid = `limit-${n}-${i}`;
      const vcard = `BEGIN:VCARD\r\nVERSION:4.0\r\nUID:${uid}\r\nFN:Person ${i}\r\nEMAIL:person${i}@example.com\r\nTEL:+3069${String(i).padStart(8, "0")}\r\nEND:VCARD\r\n`;
      items.push(await itemMgr.create({ name: uid, mtime: Date.now() }, vcard));
    }
    await itemMgr.batch(items);
  }

  const b = await launch();
  const A = await session(b, "A", { width: 1400, height: 900 });
  const errors = [];
  A.p.on("pageerror", (e) => errors.push(e.message));
  A.p.on("console", (m) => /quota/i.test(m.text()) && errors.push(m.text()));
  await A.login({ username, password }, 9000);
  if (A.landedOn === "/account-wizard") {
    await A.finish();
  }

  // The contacts saved in the browser, and how big the saved cache is
  const saved = async () => {
    const cache = (await A.idb())["persist:cache"];
    return { contacts: (cache) ? Object.keys(JSON.parse(JSON.parse(cache).items)[col.uid] ?? {}).length : 0, size: cache?.length ?? 0 };
  };
  await waitFor(async () => (await saved()).contacts === count, 240);
  const first = await saved();
  check(`all ${count} contacts are saved in the browser`, first.contacts === count, first);
  check("more than localStorage would hold", first.size > 5300000, first.size);

  await A.ctx.route(config.serverUrl.replace(/\/$/, "") + "/**", (route) => route.abort());
  await A.p.reload(); await A.settle(8000);
  check("after a reload, still logged in", new URL(A.p.url()).pathname !== "/login", A.p.url());
  const after = await saved();
  check("and all of them are still there", after.contacts === count, after);
  check("no errors, nor any about the storage quota", errors.length === 0, errors.slice(0, 5));
  await b.close();
  await etebase.logout();
});
