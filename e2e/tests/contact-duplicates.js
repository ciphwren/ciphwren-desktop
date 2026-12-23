// Possible duplicate contacts, in four parts, each with an account of its own (made for each run, so
// duplicates, which are found across all address books, can't come from another part or test) in its
// own browser session (a separate device), one browser for all:
// - dups: contact items that share a phone number (written differently) are suggested together, and
//   the contacts list says so only when there are any; the group shows them side by side, one row per
//   field, with the differences marked; a weaker same-name group comes below; "Not the same person"
//   hides a group on this device, also after a reload, until a new contact matches it.
// - merge: two contacts of one person with different phone numbers become one item on the server with
//   both numbers (and what only one had), the other item is deleted; the contacts left out of the
//   merge (one in another address book) stay as they are.
// - undo: after Merge an Undo bar shows for 8 seconds and nothing is written until it's gone, the
//   contacts meanwhile shown as merged. Undo leaves the server items as they were; without it the
//   merge is written when the bar goes away. Merging another group while one waits writes the
//   waiting one first.
// - import: after importing a .vcf, the summary says how many of the imported contacts share a phone
//   number or email with a contact in any address book, with a link to the possible duplicates;
//   nothing is merged, and an import that shares nothing has no such hint.
const { launch, session, run, check: checkAll, unique, newAccount, collectionOf, waitFor, sleep, Etebase } = require("../lib");

const vcard = (uid, ...lines) => ["BEGIN:VCARD", "VERSION:4.0", `UID:${uid}`, ...lines, "END:VCARD", ""].join("\r\n");

async function addContact(etebase, col, uid, ...lines) {
  const itemMgr = etebase.getCollectionManager().getItemManager(col);
  const content = vcard(uid, ...lines);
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

// The (not deleted) contents of an address book's items on the server, by the vCard's UID
async function contents(etebase, col) {
  const items = await etebase.getCollectionManager().getItemManager(col).list({ limit: 200 });
  const ret = {};
  for (const item of items.data.filter((x) => !x.isDeleted)) {
    const content = await item.getContent(Etebase.OutputFormat.String);
    ret[/^UID:(.*)$/m.exec(content)[1].trim()] = content;
  }
  return ret;
}

async function duplicates(b) {
  const check = (name, ...rest) => checkAll(`dups: ${name}`, ...rest);
  const n = unique();
  const { etebase, ...account } = await newAccount("desktop-dups");

  const A = await session(b, "A", { width: 1400, height: 900 });
  const { p, settle } = A;
  const sidebar = p.locator('[data-testid="sidebar"] >> visible=true');
  const sideRow = (label) => sidebar.getByRole("button", { name: label, exact: true });
  const entry = () => p.getByRole("button", { name: /^Possible duplicates/ }).locator("visible=true");

  await A.login(account);
  await A.finish();
  const col = await collectionOf(etebase, "etebase.vcard");

  // Nothing shared: no entry
  await addContact(etebase, col, `ann-${n}`, `FN:Ann ${n}`, "TEL:+30 210 3333333", `EMAIL:ann${n}@example.invalid`);
  await addContact(etebase, col, `bob-${n}`, `FN:Bob ${n}`, "TEL:+30 210 4444444", `EMAIL:bob${n}@example.invalid`);
  await sideRow("Contacts").click(); await settle(2000);
  await A.sync();
  check("the contacts are listed", await A.has(`Ann ${n}`) && await A.has(`Bob ${n}`), await A.text());
  check("with nothing shared, there is no possible duplicates entry", await entry().count() === 0, await A.text());

  // Two contacts with one phone number, written differently
  await addContact(etebase, col, `maria-${n}`, `FN:Maria Papadopoulou ${n}`, "TEL;TYPE=cell:+30 210 1111111", "ORG:Acme");
  await addContact(etebase, col, `mp-${n}`, `FN:M. Papadopoulou ${n}`, "TEL:2101111111", "ORG:Acme", `EMAIL:mp${n}@example.invalid`);
  await A.sync();
  check("contacts sharing a phone number give a possible duplicates entry", await entry().count() === 1 &&
    (await entry().first().innerText()).includes("Possible duplicates (1)"), await A.text());
  await entry().first().click(); await settle(2500);
  check("which opens the duplicates screen", new URL(p.url()).pathname === "/contacts/duplicates", p.url());
  const group = p.locator('[data-testid="duplicate-group"] >> visible=true');
  check("with one group", await group.count() === 1, await A.text());
  const groupText = await group.first().innerText();
  check("of the two contacts, side by side", groupText.includes(`Maria Papadopoulou ${n}`) && groupText.includes(`M. Papadopoulou ${n}`) &&
    !groupText.includes(`Ann ${n}`) && !groupText.includes(`Bob ${n}`), groupText);
  check("marked as sharing a phone number", /same phone/i.test(groupText), groupText);
  const row = (label) => group.first().locator(`[data-testid="duplicate-field-${label}"]`);
  check("the phone row has both numbers", (await row("Phone").innerText()).includes("+30 210 1111111") && (await row("Phone").innerText()).includes("2101111111"), await row("Phone").innerText());
  check("the names differ, and are marked so", /differs/i.test(await row("Name").innerText()), await row("Name").innerText());
  check("an email only one has is marked too", /differs/i.test(await row("Email").innerText()), await row("Email").innerText());
  check("the same organisation isn't marked", (await row("Organisation").innerText()).includes("Acme") && !/differs/i.test(await row("Organisation").innerText()), await row("Organisation").innerText());


  // Two contacts with only the name in common (accents, case, word order): a weaker group, below
  await addContact(etebase, col, `eleni-${n}`, `FN:Ελένη Κ${n}`, "TEL:+30 210 5555555");
  await addContact(etebase, col, `eleni2-${n}`, `FN:κ${n}  ΕΛΕΝΗ`, `EMAIL:eleni${n}@example.invalid`);
  await sideRow("Contacts").click(); await settle(2000);
  await A.sync();
  check("the entry counts both groups", (await entry().first().innerText()).includes("Possible duplicates (2)"), await A.text());
  await entry().first().click(); await settle(2500);
  check("there are two groups", await group.count() === 2, await A.text());
  const second = await group.nth(1).innerText();
  check("the phone group comes first", /same phone/i.test(await group.first().innerText()), await group.first().innerText());
  check("the same-name group is below it, marked same name", /same name/i.test(second) &&
    second.includes(`Ελένη Κ${n}`) && second.includes("ΕΛΕΝΗ"), second);

  // "Not the same person": the group is hidden on this device, also after a reload, until a new
  // contact matches it
  const groupWith = (name) => group.filter({ hasText: name });
  await addContact(etebase, col, `eva-${n}`, `FN:Eva ${n}`, `EMAIL:eva${n}@example.invalid`);
  await addContact(etebase, col, `eb-${n}`, `FN:Eva B ${n}`, `EMAIL:EVA${n}@example.invalid`);
  await sideRow("Contacts").click(); await settle(1500);
  await A.sync();
  await entry().first().click(); await settle(2500);
  check("another pair is another group", await group.count() === 3, await A.text());
  await groupWith(`Maria Papadopoulou ${n}`).getByRole("button", { name: "Not the same person" }).click(); await settle(1500);
  check("not the same person hides the group", await group.count() === 2 && await groupWith(`Eva B ${n}`).count() === 1 &&
    await groupWith(`Maria Papadopoulou ${n}`).count() === 0, await A.text());
  await sideRow("Contacts").click(); await settle(1500);
  check("and the possible duplicates count leaves it out", (await entry().first().innerText()).includes("Possible duplicates (2)"), await A.text());
  await p.reload(); await settle(6000);
  check("still left out after a reload", await entry().count() === 1 && (await entry().first().innerText()).includes("Possible duplicates (2)"), await A.text());
  await entry().first().click(); await settle(2500);
  check("and still hidden on the duplicates screen", await group.count() === 2 && await groupWith(`Maria Papadopoulou ${n}`).count() === 0, await A.text());

  await addContact(etebase, col, `mpp-${n}`, `FN:Maria P. ${n}`, "TEL:+30 210 111 1111");
  await sideRow("Contacts").click(); await settle(1500);
  await A.sync();
  check("a new matching contact counts again", (await entry().first().innerText()).includes("Possible duplicates (3)"), await A.text());
  await entry().first().click(); await settle(2500);
  const back = groupWith(`Maria Papadopoulou ${n}`);
  check("and brings the group back, with it", await group.count() === 3 && await back.count() === 1 &&
    (await back.first().innerText()).includes(`Maria P. ${n}`) && (await back.first().innerText()).includes(`M. Papadopoulou ${n}`), await A.text());

  await A.ctx.close();
  await etebase.logout();
}

async function merge(b) {
  const check = (name, ...rest) => checkAll(`merge: ${name}`, ...rest);
  const n = unique();
  const { etebase, ...account } = await newAccount("desktop-merge");

  const A = await session(b, "A", { width: 1400, height: 900 });
  const { p, wait, settle } = A;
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

  await sideRow("Contacts").click(); await settle(2000);
  await A.sync();
  await waitFor(async () => await entry().count() === 1, 15);
  await entry().first().click(); await settle(2500);
  const group = p.locator('[data-testid="duplicate-group"] >> visible=true');
  check("the four contacts are one group", await group.count() === 1 && /4 contacts/i.test(await group.first().innerText()), await A.text());
  const merge = group.first().getByRole("button", { name: "Merge", exact: true });
  const disabled = async () => await merge.getAttribute("aria-disabled") === "true";
  const leaveOut = (name) => group.first().getByRole("checkbox", { name: `Merge ${name}`, exact: true }).click();
  check("contacts of two address books can be merged", !await disabled(), await group.first().innerText());

  await leaveOut(`Ana L. ${n}`); await wait(500);
  await leaveOut(`A. Lima ${n}`); await wait(500);
  await merge.click();

  // (it's written when the message with Undo goes away, after 8 seconds: see the merge undo part)
  let items;
  const merged = await waitFor(async () => {
    items = await serverItems(etebase, col);
    return items[older.uid]?.deleted;
  }, 30);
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
  await sideRow("Contacts").click(); await settle(1500);
  check("the merged contact is listed once", await p.getByRole("button", { name: `Contact Ana Lima ${n}` }).locator("visible=true").count() === 1, await A.text());

  await A.ctx.close();
  await etebase.logout();
}

async function mergeUndo(b) {
  const check = (name, ...rest) => checkAll(`undo: ${name}`, ...rest);
  const n = unique();
  const { etebase, ...account } = await newAccount("desktop-merge-undo");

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
  await undo.click(); await wait(1000);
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

  await A.ctx.close();
  await etebase.logout();
}

async function importDuplicates(b) {
  const check = (name, ...rest) => checkAll(`import: ${name}`, ...rest);
  const n = unique();
  const { etebase, ...account } = await newAccount("desktop-import-dups");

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

  await A.ctx.close();
  await etebase.logout();
}

run(async () => {
  const b = await launch();
  await duplicates(b);
  await merge(b);
  await mergeUndo(b);
  await importDuplicates(b);
  await b.close();
});
