// Importing contacts that may be there already: after importing a .vcf, the summary says how many of
// the imported contacts share a phone number or email with a contact in any address book, with a link
// to the possible duplicates; nothing is merged (the server has every contact as it was imported), and
// an import that shares nothing has no such hint.
// It uses an account of its own (made for each run), so the other tests' contacts are not touched.
const { launch, session, run, check, Etebase, unique, newAccount, collectionOf, waitFor } = require("../lib");

const vcard = (uid, ...lines) => ["BEGIN:VCARD", "VERSION:4.0", `UID:${uid}`, ...lines, "END:VCARD", ""].join("\r\n");

// The (not deleted) contents of an address book's items on the server, by UID
async function contents(etebase, col) {
  const items = await etebase.getCollectionManager().getItemManager(col).list({ limit: 200 });
  const ret = {};
  for (const item of items.data.filter((x) => !x.isDeleted)) {
    const content = await item.getContent(Etebase.OutputFormat.String);
    ret[/^UID:(.*)$/m.exec(content)[1].trim()] = content;
  }
  return ret;
}

run(async () => {
  const n = unique();
  const { etebase, ...account } = await newAccount("desktop-import-dups");

  const b = await launch();
  const A = await session(b, "A", { width: 1400, height: 900 });
  const { p, wait, settle } = A;
  const sidebar = p.locator('[data-testid="sidebar"] >> visible=true');
  const sideRow = (label) => sidebar.getByRole("button", { name: label, exact: true });

  await A.login(account);
  await A.finish();
  const mine = await collectionOf(etebase, "etebase.vcard");

  // A contact in another address book than the one imported into
  const colMgr = etebase.getCollectionManager();
  const work = await colMgr.create("etebase.vcard", { name: `Work ${n}`, mtime: Date.now() }, "");
  await colMgr.upload(work);
  const there = vcard(`maria-${n}`, `FN:Maria Papadopoulou ${n}`, "TEL;TYPE=cell:+30 210 1111111");
  const itemMgr = colMgr.getItemManager(work);
  await itemMgr.batch([await itemMgr.create({ name: `maria-${n}`, mtime: Date.now() }, there)]);

  await sideRow("Contacts").click(); await settle(2000);
  await A.sync();
  check("the contact there already is listed", await A.has(`Maria Papadopoulou ${n}`), await A.text());

  async function importFile(name, vcf) {
    await sidebar.getByRole("button", { name: "My Contacts options" }).click({ force: true }); await wait(600);
    await p.getByRole("menuitem", { name: "Import into this address book…" }).click(); await settle(800);
    const dialog = p.locator('[data-testid="import-dialog"] >> visible=true');
    const [chooser] = await Promise.all([p.waitForEvent("filechooser"), dialog.getByRole("button", { name: "Choose files…" }).click()]);
    await chooser.setFiles([{ name, mimeType: "text/vcard", buffer: Buffer.from(vcf) }]); await settle(1500);
    await dialog.getByRole("button", { name: /^Import \d+ items?$/ }).click();
    await dialog.locator('[data-testid="import-done"]').waitFor({ timeout: 30000 });
    return dialog;
  }

  // One contact sharing the phone number (written differently), one sharing nothing
  const mp = vcard(`mp-${n}`, `FN:M. Papadopoulou ${n}`, "TEL:2101111111", `EMAIL:mp${n}@example.invalid`);
  const kostas = vcard(`kostas-${n}`, `FN:Kostas ${n}`, "TEL:+30 210 2222222");
  let dialog = await importFile(`people-${n}.vcf`, mp + kostas);
  const hint = dialog.locator('[data-testid="import-possible-duplicates"]');
  check("the summary says one is possibly there already", await hint.count() === 1 && (await hint.innerText()).includes("1 possibly already there"), await dialog.innerText());

  let onServer = {};
  check("both are on the server as they were imported, and the one there before is unchanged (nothing merged)", await waitFor(async () => {
    onServer = { ...await contents(etebase, mine), ...await contents(etebase, work) };
    return Object.keys(onServer).length === 3 && onServer[`maria-${n}`] === there &&
      /^TEL:2101111111$/m.test(onServer[`mp-${n}`] ?? "") && /^EMAIL:mp/m.test(onServer[`mp-${n}`] ?? "") &&
      /^FN:Kostas/m.test(onServer[`kostas-${n}`] ?? "");
  }), JSON.stringify(onServer, null, 1));

  await hint.getByRole("link", { name: "Show possible duplicates" }).click(); await settle(2500);
  check("its link opens the possible duplicates", new URL(p.url()).pathname === "/contacts/duplicates", p.url());
  check("and the dialog is closed", await p.locator('[data-testid="import-dialog"] >> visible=true').count() === 0);
  const group = p.locator('[data-testid="duplicate-group"] >> visible=true');
  const groupText = (await group.count()) ? await group.first().innerText() : await A.text();
  check("which show the imported contact with the one there before", await group.count() === 1 &&
    groupText.includes(`Maria Papadopoulou ${n}`) && groupText.includes(`M. Papadopoulou ${n}`) && !groupText.includes(`Kostas ${n}`), groupText);

  // Nothing shared: no hint
  await sideRow("Contacts").click(); await settle(1500);
  dialog = await importFile(`others-${n}.vcf`, vcard(`eleni-${n}`, `FN:Eleni ${n}`, "TEL:+30 210 5555555", `EMAIL:eleni${n}@example.invalid`));
  check("an import sharing nothing with what's there has no hint", (await dialog.innerText()).includes("1 items imported") &&
    await dialog.locator('[data-testid="import-possible-duplicates"]').count() === 0, await dialog.innerText());
  await dialog.getByRole("button", { name: "Close" }).click(); await wait(500);

  // Importing the same file again: they're skipped (same UIDs), so nothing new may be there already
  dialog = await importFile(`people-${n}.vcf`, mp + kostas);
  check("importing the same file again (skipped by their UIDs) has no hint", await dialog.locator('[data-testid="import-possible-duplicates"]').count() === 0, await dialog.innerText());

  await b.close();
  await etebase.logout();
});
