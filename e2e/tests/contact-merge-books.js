// Merging possible duplicate contacts across address books: the merged contact ends up as one item in
// the address book chosen (while the merge waits for its Undo, the screens already link to that item,
// and saving it in the editor writes the merge first), and contact groups that listed a deleted
// contact list the kept one. With an address book shared read-only by another account: its contact is
// always the one that stays, two of its contacts can't be merged with each other, a contact that has
// something it doesn't isn't merged into it (leaving it out merges the others), and nothing in it is
// written (nor its contact group).
// It uses accounts of its own (made for each run), so the other tests' contacts are not touched.
// (the merge may be written only once an Undo bar is gone, so the server is asked for a while)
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
    ret[item.uid] = { deleted: item.isDeleted, etag: item.etag, content: await item.getContent(Etebase.OutputFormat.String) };
  }
  return ret;
}

// The items not deleted with a vCard UID
const withUid = (items, uid) => Object.values(items).filter((x) => !x.deleted && x.content.includes(`\r\nUID:${uid}\r\n`));
const members = (content) => content.split("\r\n").filter((x) => x.startsWith("MEMBER:")).map((x) => x.slice(7));

run(async () => {
  const n = unique();
  const { etebase, ...account } = await newAccount("desktop-merge-books");
  const { etebase: owner } = await newAccount("desktop-merge-owner");

  const b = await launch();
  const A = await session(b, "A", { width: 1400, height: 900 });
  const { p, vis, btn, wait, settle } = A;
  const sidebar = p.locator('[data-testid="sidebar"] >> visible=true');
  const sideRow = (label) => sidebar.getByRole("button", { name: label, exact: true });
  const entry = () => p.getByRole("button", { name: /^Possible duplicates/ }).locator("visible=true");

  await A.login(account);
  await A.finish();
  const col = await collectionOf(etebase, "etebase.vcard");
  const home = col.getMeta().name;
  const colMgr = etebase.getCollectionManager();
  const work = await colMgr.create("etebase.vcard", { name: `Work ${n}`, mtime: Date.now() }, "");
  await colMgr.upload(work);

  // An address book of another account, shared read-only, with two contacts of one person and a
  // contact group listing a contact of this account
  const ownerMgr = owner.getCollectionManager();
  const shared = await ownerMgr.create("etebase.vcard", { name: `Shared ${n}`, mtime: Date.now() }, "");
  await ownerMgr.upload(shared);
  const ro1 = await addContact(owner, shared, `bo-r1-${n}`, `FN:Bo Ro ${n}`, "REV:20200101T000000Z", "TEL:+30 211 5555555");
  const ro2 = await addContact(owner, shared, `bo-r2-${n}`, `FN:Bo Rho ${n}`, "REV:20210101T000000Z", "TEL:2115555555", "NOTE:second");
  const roGroup = await addContact(owner, shared, `grp-ro-${n}`, `FN:Shared group ${n}`, "KIND:group", `MEMBER:urn:uuid:bo-q-${n}`);
  const invites = owner.getInvitationManager();
  const profile = await invites.fetchUserProfile(account.username);
  await invites.invite(shared, account.username, profile.pubkey, Etebase.CollectionAccessLevel.ReadOnly);
  const incoming = (await etebase.getInvitationManager().listIncoming()).data;
  await etebase.getInvitationManager().accept(incoming[0]);
  const sharedStoken = (await ownerMgr.fetch(shared.uid)).stoken;

  // One person in both books of this account (the newer one in Work), and a contact group listing
  // the older one; and this account's own copies of the shared person: two changed later than those,
  // with values they don't have, and one with no name and only their phone number
  const older = await addContact(etebase, col, `cy-a-${n}`, `FN:Cy Ann ${n}`, "REV:20200101T000000Z", "TEL:+30 210 3333333", "X-ORIGIN:home");
  const newer = await addContact(etebase, work, `cy-b-${n}`, `FN:Cy Ann ${n}`, "REV:20240101T000000Z", "TEL:2103333333", `EMAIL:cy${n}@example.invalid`);
  const group = await addContact(etebase, col, `grp-${n}`, `FN:Friends ${n}`, "KIND:group", `MEMBER:urn:uuid:cy-a-${n}`,
    `MEMBER:urn:uuid:cy-b-${n}`, "MEMBER:urn:uuid:someone-else");
  const own = await addContact(etebase, col, `bo-q-${n}`, `FN:Bo Roh ${n}`, "REV:20250101T000000Z", "TEL:+30 211 5555555", "X-ORIGIN:own");
  const own2 = await addContact(etebase, col, `bo-q2-${n}`, `FN:Bo Q Roh ${n}`, "REV:20230101T000000Z", "TEL:211 5555555", `EMAIL:bo${n}@example.invalid`);
  const copy = await addContact(etebase, col, `bo-c-${n}`, "REV:20260101T000000Z", "TEL:0030 211 5555555");

  await sideRow("Contacts").click(); await settle(2000);
  await A.sync();
  await waitFor(async () => await entry().count() === 1, 15);
  await entry().first().click(); await settle(2500);
  const cards = p.locator('[data-testid="duplicate-group"] >> visible=true');
  const card = (name) => cards.filter({ hasText: name }).first();
  check("both people are suggested", await cards.count() === 2, await A.text());

  // Across two writable books, saved in the one chosen (not the kept contact's)
  const cy = card(`Cy Ann ${n}`);
  const picker = cy.getByRole("button", { name: /^Address book of the merged contact: / });
  check("the merged contact goes to the kept contact's book by default", await picker.count() === 1 &&
    (await picker.getAttribute("aria-label")).endsWith(`: Work ${n}`), await cy.innerText());
  await picker.click(); await wait(500);
  await p.getByRole("menuitem", { name: home }).click(); await wait(500);
  await cy.getByRole("button", { name: "Merge", exact: true }).click(); await settle(800);

  // While it waits, the contact list and the editor show it as the item it'll be in that book, and
  // saving it there writes the merge first and then changes that item
  const undo = p.getByRole("button", { name: "Undo" });
  await sideRow("Contacts").click(); await settle(1200);
  await p.getByRole("button", { name: `Contact Cy Ann ${n}` }).locator("visible=true").first().click(); await settle(800);
  await btn(/^edit contact$/i).click(); await settle(1200);
  const editing = new URL(p.url()).searchParams;
  const shownAs = editing.get("itemUid");
  check("while the merge waits, the editor opens the merged contact in the chosen book", await undo.count() === 1 && editing.get("colUid") === col.uid &&
    await vis('input[aria-label="Name"]').inputValue() === `Cy Ann ${n}` && await vis('input[aria-label="Email"]').inputValue() === `cy${n}@example.invalid`,
  `${p.url()}\n${await A.text()}`);
  await vis('textarea[aria-label="Note"]').fill("edited");
  await btn(/^save$/i).click(); await settle(1500);

  let homeItems; let workItems;
  const moved = await waitFor(async () => {
    homeItems = await serverItems(etebase, col);
    workItems = await serverItems(etebase, work);
    return homeItems[older.uid]?.deleted && workItems[newer.uid]?.deleted && homeItems[shownAs]?.content.includes("NOTE:edited");
  }, 30);
  check("one item is left, in the chosen book, with the kept UID: the one the screens showed, changed in the editor", moved &&
    withUid(workItems, `cy-b-${n}`).length === 0 && withUid(homeItems, `cy-a-${n}`).length === 0 && withUid(homeItems, `cy-b-${n}`).length === 1 &&
    !homeItems[shownAs].deleted && homeItems[shownAs].content.includes(`\r\nUID:cy-b-${n}\r\n`), JSON.stringify({ shownAs, homeItems, workItems }, null, 1));
  const merged = homeItems[shownAs]?.content ?? "";
  check("with the values of both", merged.includes(`EMAIL:cy${n}@example.invalid`) && merged.includes("X-ORIGIN:home"), merged);
  const rewritten = await waitFor(async () => {
    const items = await serverItems(etebase, col);
    return members(items[group.uid]?.content ?? "").includes(`urn:uuid:cy-b-${n}`) &&
      !members(items[group.uid].content).includes(`urn:uuid:cy-a-${n}`);
  }, 20);
  const groupNow = (await serverItems(etebase, col))[group.uid];
  check("the contact group lists the kept contact instead, once", rewritten && !groupNow.deleted &&
    JSON.stringify(members(groupNow.content)) === JSON.stringify([`urn:uuid:cy-b-${n}`, "urn:uuid:someone-else"]), groupNow.content);

  // With the read-only book: two of its contacts can't both be merged
  await sideRow("Contacts").click(); await settle(1500);
  await entry().first().click(); await settle(2500);
  const bo = card(`Bo Rho ${n}`);
  const merge = bo.getByRole("button", { name: "Merge", exact: true });
  const disabled = async () => await merge.getAttribute("aria-disabled") === "true";
  const include = (name) => bo.getByRole("checkbox", { name: `Merge ${name}`, exact: true });
  check("two read-only contacts can't be merged, and it says why", await disabled() && /read-only address books can't be merged/i.test(await bo.innerText()),
    await bo.innerText());
  await include(`Bo Rho ${n}`).click(); await wait(500);
  const keep = (name) => bo.getByRole("radio", { name: `Keep ${name}`, exact: true });
  check("the read-only contact is the one that stays, though this account's are newer", await keep(`Bo Ro ${n}`).getAttribute("aria-checked") === "true" &&
    await keep(`Bo Roh ${n}`).getAttribute("aria-disabled") === "true" &&
    await bo.getByRole("button", { name: /^Address book of the merged contact/ }).count() === 0, await bo.innerText());
  check("contacts with values it doesn't have can't be merged into it, and it says to leave it out", await disabled() &&
    /read-only address book.*would be lost.*leave it out/i.test(await bo.innerText()), await bo.innerText());

  // A contact with nothing it doesn't have is merged into it: deleted, the read-only one as it is
  await include(`Bo Roh ${n}`).click(); await wait(300);
  await include(`Bo Q Roh ${n}`).click(); await wait(500);
  check("a contact with nothing it doesn't have can be", !await disabled() && /stays as it is/i.test(await bo.innerText()), await bo.innerText());
  const roVisible = await bo.innerText();
  await merge.click(); await settle(1500);

  // Without the read-only ones, the others are merged as usual
  await include(`Bo Ro ${n}`).click(); await wait(300);
  await include(`Bo Rho ${n}`).click(); await wait(500);
  check("without the read-only contacts, this account's are merged as usual", !await disabled() &&
    !/stays as it is|would be lost/i.test(await bo.innerText()), await bo.innerText());
  await merge.click();

  let ownItems;
  const deleted = await waitFor(async () => {
    ownItems = await serverItems(etebase, col);
    return ownItems[copy.uid]?.deleted && ownItems[own2.uid]?.deleted && ownItems[own.uid]?.content.includes(`EMAIL:bo${n}@example.invalid`);
  }, 30);
  check("the copy with nothing new is deleted, and the other two merged", deleted && !ownItems[own.uid].deleted &&
    ownItems[own.uid].content.includes("X-ORIGIN:own"), JSON.stringify(ownItems, null, 1));
  await wait(3000);
  const sharedItems = await serverItems(owner, shared);
  check("nothing in the read-only book is written", (await ownerMgr.fetch(shared.uid)).stoken === sharedStoken &&
    [ro1, ro2, roGroup].every((x) => !sharedItems[x.uid].deleted && sharedItems[x.uid].content === x.content),
  JSON.stringify({ sharedItems, roVisible }, null, 1));

  await b.close();
  await etebase.logout();
  await owner.logout();
});
