// Possible duplicate contacts: contact items that share a phone number (written differently) are
// suggested together, and the contacts list says so only when there are any; the group shows them side
// by side, one row per field, with the differences marked.
// It uses an account of its own (made for each run), so the other tests' contacts are not touched.
const { launch, session, run, check, unique, newAccount, collectionOf } = require("../lib");

async function addContact(etebase, col, uid, ...lines) {
  const itemMgr = etebase.getCollectionManager().getItemManager(col);
  const content = ["BEGIN:VCARD", "VERSION:4.0", `UID:${uid}`, ...lines, "END:VCARD", ""].join("\r\n");
  const item = await itemMgr.create({ name: uid, mtime: Date.now() }, content);
  await itemMgr.batch([item]);
}

run(async () => {
  const n = unique();
  const { etebase, ...account } = await newAccount("desktop-dups");

  const b = await launch();
  const A = await session(b, "A", { width: 1400, height: 900 });
  const { p, wait, settle } = A;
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

  await b.close();
  await etebase.logout();
});
