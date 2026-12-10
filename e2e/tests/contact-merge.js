// Merging possible duplicate contacts: two contacts of one person with different phone numbers become
// one item on the server with both numbers (and what only one had), the other item is deleted; a
// contact left out of the merge stays as it is, and contacts of another address book can't be merged
// with them.
// It uses an account of its own (made for each run), so the other tests' contacts are not touched.
const { launch, session, run, check, unique, newAccount, collectionOf, waitFor, Etebase } = require("../lib");

async function addContact(etebase, col, uid, ...lines) {
  const itemMgr = etebase.getCollectionManager().getItemManager(col);
  const content = ["BEGIN:VCARD", "VERSION:4.0", `UID:${uid}`, ...lines, "END:VCARD", ""].join("\r\n");
  const item = await itemMgr.create({ name: uid, mtime: Date.now() }, content);
  await itemMgr.batch([item]);
  return { uid: item.uid, content };
}

// The items of an address book on the server, by their item UID: whether deleted, and the content
async function serverItems(etebase, col) {
  const items = await etebase.getCollectionManager().getItemManager(col).list({ limit: 200 });
  const ret = {};
  for (const item of items.data) {
    ret[item.uid] = { deleted: item.isDeleted, content: await item.getContent(Etebase.OutputFormat.String) };
  }
  return ret;
}

run(async () => {
  const n = unique();
  const { etebase, ...account } = await newAccount("desktop-merge");

  const b = await launch();
  const A = await session(b, "A", { width: 1400, height: 900 });
  const { p, wait } = A;
  const sidebar = p.locator('[data-testid="sidebar"] >> visible=true');
  const sideRow = (label) => sidebar.getByRole("button", { name: label, exact: true });
  const entry = () => p.getByRole("button", { name: /^Possible duplicates/ }).locator("visible=true");

  await A.login(account);
  await A.finish();
  const col = await collectionOf(etebase, "etebase.vcard");
  const colMgr = etebase.getCollectionManager();
  const work = await colMgr.create("etebase.vcard", { name: `Work ${n}`, mtime: Date.now() }, "");
  await colMgr.upload(work);

  // Two contacts of one person (same name, different phones; the second changed later), one sharing
  // an email with the second, and one in the other address book sharing a phone with the first
  const older = await addContact(etebase, col, `ana-a-${n}`, `FN:Ana Lima ${n}`, "REV:20200101T000000Z", "TEL;TYPE=home:+30 210 1111111",
    "X-ORIGIN:phone", "NOTE:Met at work");
  const newer = await addContact(etebase, col, `ana-b-${n}`, `FN:Ana Lima ${n}`, "REV:20240101T000000Z", "TEL;TYPE=cell:+30 697 1234567",
    `EMAIL:ana${n}@example.invalid`);
  const other = await addContact(etebase, col, `ana-c-${n}`, `FN:A. Lima ${n}`, "TEL:+30 699 0000000", `EMAIL:ANA${n}@example.invalid`);
  const elsewhere = await addContact(etebase, work, `ana-d-${n}`, `FN:Ana L. ${n}`, "TEL:2101111111");

  await sideRow("Contacts").click(); await wait(2000);
  await A.sync();
  await waitFor(async () => await entry().count() === 1, 15);
  await entry().first().click(); await wait(2500);
  const group = p.locator('[data-testid="duplicate-group"] >> visible=true');
  check("the four contacts are one group", await group.count() === 1 && /4 contacts/i.test(await group.first().innerText()), await A.text());
  const merge = group.first().getByRole("button", { name: "Merge", exact: true });
  const disabled = async () => await merge.getAttribute("aria-disabled") === "true";
  const leaveOut = (name) => group.first().getByRole("checkbox", { name: `Merge ${name}`, exact: true }).click();
  check("contacts of two address books can't be merged", await disabled() && /only contacts in one address book/i.test(await group.first().innerText()),
    await group.first().innerText());

  await leaveOut(`Ana L. ${n}`); await wait(500);
  check("without the one in the other book, they can", !await disabled() && !/only contacts in one address book/i.test(await group.first().innerText()),
    await group.first().innerText());
  await leaveOut(`A. Lima ${n}`); await wait(500);
  await merge.click();

  // (it's written when the message with Undo goes away, after 8 seconds: see merge-undo.js)
  await wait(10000);
  let items;
  const merged = await waitFor(async () => {
    items = await serverItems(etebase, col);
    return items[older.uid]?.deleted;
  }, 20);
  check("the other contact is deleted on the server", merged, JSON.stringify(items, null, 1));
  const kept = items[newer.uid] ?? {};
  check("the one that stays keeps its UID and has both numbers", !kept.deleted && kept.content.includes(`UID:ana-b-${n}`) &&
    kept.content.includes("+30 697 1234567") && kept.content.includes("+30 210 1111111"), kept.content);
  check("and what only the other had", kept.content.includes(`EMAIL:ana${n}@example.invalid`) && kept.content.includes("X-ORIGIN:phone") &&
    kept.content.includes("NOTE:Met at work"), kept.content);
  check("and is changed now", !kept.content.includes("20240101T000000Z"), kept.content);
  check("the contact left out stays as it was", items[other.uid] && !items[other.uid].deleted && items[other.uid].content === other.content,
    JSON.stringify(items[other.uid]));
  const workItems = await serverItems(etebase, work);
  check("and so does the one in the other book", !workItems[elsewhere.uid]?.deleted && workItems[elsewhere.uid]?.content === elsewhere.content,
    JSON.stringify(workItems));

  // The ones left out aren't said to be another person: they're still suggested with the merged one
  await wait(1500);
  check("the ones left out are still suggested, with the merged one", await group.count() === 1 && /3 contacts/i.test(await group.first().innerText()),
    await A.text());
  await sideRow("Contacts").click(); await wait(1500);
  check("the merged contact is listed once", await p.getByRole("button", { name: `Contact Ana Lima ${n}` }).locator("visible=true").count() === 1, await A.text());

  await b.close();
  await etebase.logout();
});
