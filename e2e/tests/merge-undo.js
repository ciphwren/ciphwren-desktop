// Undoing a merge of possible duplicate contacts: after Merge an Undo bar shows for 8 seconds and
// nothing is written until it's gone, the contacts meanwhile shown as merged. Undo leaves the server
// items as they were; without it the merge is written when the bar goes away. Merging another group
// while one waits writes the waiting one first.
// It uses an account of its own (made for each run), so the other tests' contacts are not touched.
const { launch, session, run, check, unique, newAccount, collectionOf, waitFor, sleep, Etebase } = require("../lib");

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
  const { etebase, ...account } = await newAccount("desktop-merge-undo");

  const b = await launch();
  const A = await session(b, "A", { width: 1400, height: 900 });
  const { p, wait, settle } = A;
  const sidebar = p.locator('[data-testid="sidebar"] >> visible=true');
  const sideRow = (label) => sidebar.getByRole("button", { name: label, exact: true });
  const entry = () => p.getByRole("button", { name: /^Possible duplicates/ }).locator("visible=true");
  const groups = p.locator('[data-testid="duplicate-group"] >> visible=true');
  const groupOf = (name) => groups.filter({ hasText: name });
  const undo = p.getByRole("button", { name: "Undo" });

  await A.login(account);
  await A.finish();
  const col = await collectionOf(etebase, "etebase.vcard");

  // Two people with two contacts each (same name, different phones)
  const ana = [
    await addContact(etebase, col, `ana-a-${n}`, `FN:Ana Lima ${n}`, "REV:20200101T000000Z", "TEL:+30 210 1111111"),
    await addContact(etebase, col, `ana-b-${n}`, `FN:Ana Lima ${n}`, "REV:20240101T000000Z", "TEL:+30 697 1234567"),
  ];
  const bob = [
    await addContact(etebase, col, `bob-a-${n}`, `FN:Bob Reis ${n}`, "REV:20200101T000000Z", "TEL:+30 210 2222222"),
    await addContact(etebase, col, `bob-b-${n}`, `FN:Bob Reis ${n}`, "REV:20240101T000000Z", "TEL:+30 697 7654321"),
  ];
  const unchanged = async (contacts) => {
    const items = await serverItems(etebase, col);
    return contacts.every((x) => items[x.uid] && !items[x.uid].deleted && items[x.uid].content === x.content);
  };
  const mergedOnServer = async ([older, newer]) => {
    const items = await serverItems(etebase, col);
    return items[older.uid]?.deleted && !items[newer.uid]?.deleted && items[newer.uid].content.includes("+30 697") &&
      items[newer.uid].content.includes("+30 210");
  };

  await sideRow("Contacts").click(); await settle(2000);
  await A.sync();
  await waitFor(async () => await entry().count() === 1, 15);
  await entry().first().click(); await settle(2500);
  check("both people are suggested", await groups.count() === 2, await A.text());

  // Merge, then Undo
  await groupOf(`Ana Lima ${n}`).getByRole("button", { name: "Merge", exact: true }).click(); await settle(1000);
  check("after Merge an Undo bar shows", await undo.count() === 1 && (await A.text()).includes("2 contacts merged"), await A.text());
  check("and the group is shown as merged", await groupOf(`Ana Lima ${n}`).count() === 0 && await groups.count() === 1, await A.text());
  await sideRow("Contacts").click(); await settle(1000);
  check("the contacts list shows the person once", await p.getByRole("button", { name: `Contact Ana Lima ${n}` }).locator("visible=true").count() === 1,
    await A.text());
  check("nothing is written yet", await unchanged([...ana, ...bob]));
  await undo.click(); await settle(1000);
  check("Undo shows both contacts again", await p.getByRole("button", { name: `Contact Ana Lima ${n}` }).locator("visible=true").count() === 2,
    await A.text());
  await entry().first().click(); await settle(1500);
  check("and the group again", await groupOf(`Ana Lima ${n}`).count() === 1 && await groups.count() === 2, await A.text());
  await sleep(10000);
  check("after Undo the server items stay as they were", await unchanged([...ana, ...bob]), JSON.stringify(await serverItems(etebase, col), null, 1));

  // Merge one group and then the other: the first is written at once, the second waits
  await groupOf(`Ana Lima ${n}`).getByRole("button", { name: "Merge", exact: true }).click(); await settle(1000);
  check("nothing is written while the bar shows", await unchanged([...ana, ...bob]));
  await groupOf(`Bob Reis ${n}`).getByRole("button", { name: "Merge", exact: true }).click();
  check("merging another group writes the waiting merge first", await waitFor(() => mergedOnServer(ana), 5),
    JSON.stringify(await serverItems(etebase, col), null, 1));
  check("and the other waits", await unchanged(bob) && await undo.count() === 1, await A.text());
  check("no group is left", /No possible duplicates/i.test(await A.text()), await A.text());

  // Without Undo, it's written when the bar goes away
  check("the bar goes away after 8 seconds", await waitFor(async () => await undo.count() === 0, 12), await A.text());
  check("and the merge is written then", await waitFor(() => mergedOnServer(bob), 15), JSON.stringify(await serverItems(etebase, col), null, 1));
  await sideRow("Contacts").click(); await settle(1500);
  check("each merged person is listed once", await p.getByRole("button", { name: `Contact Bob Reis ${n}` }).locator("visible=true").count() === 1 &&
    await p.getByRole("button", { name: `Contact Ana Lima ${n}` }).locator("visible=true").count() === 1, await A.text());

  await b.close();
  await etebase.logout();
});
