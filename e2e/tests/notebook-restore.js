// A notebook renamed while the server can't be reached waits to be uploaded, also after a reload. (A
// notebook deleted offline while it's renamed elsewhere is restored: test/integration/notebooks.test.js)
const { launch, session, run, check, unique, config } = require("../lib");
run(async () => {
  const b = await launch();
  const A = await session(b, "A"); const B = await session(b, "B");
  await A.login(); await B.login();
  const nb = "NB2 " + unique();
  await A.createNotebook(nb);
  await A.home(); await A.uploaded();
  await B.sync(); await B.tab("Notebooks");
  check("the other device has the notebook", await B.has(nb));

  // Renamed while the server can't be reached (the page itself still loads), then reloaded
  const server = new RegExp(new URL(config.serverUrl).host.replace(/[.]/g, "\\."));
  await A.ctx.route(server, (r) => r.abort());
  await A.renameNotebook(nb, nb + " final"); await A.home();
  check("renamed while the server is unreachable, it waits to be uploaded", (await A.syncLabel()).includes("1 not uploaded"), await A.syncLabel());
  await A.p.reload(); await A.settle(6000); A.inNotebook = false; await A.tab("Notebooks");
  check("after a reload it still has the new name", await A.has(nb + " final"));
  check("and still waits to be uploaded", (await A.syncLabel()).includes("1 not uploaded"), await A.syncLabel());
  await A.ctx.unroute(server);
  await A.sync(); await A.settle(3000); await B.sync();
  check("once the server is back it's uploaded", (await A.syncLabel()) === "Sync", await A.syncLabel());
  check("and the other device has the new name", await B.has(nb + " final"));
  await b.close();
});
