// Finding possible duplicate contacts: which contacts are suggested together (contacts in, groups
// out), and why (the match kind).
require("./register");
const test = require("node:test");
const assert = require("node:assert/strict");

const { ContactType } = require("../src/pim/pim-types");
const { findDuplicates } = require("../src/pim/duplicates");

const vcard = (uid, name, ...lines) => ContactType.parse(
  ["BEGIN:VCARD", "VERSION:4.0", `UID:${uid}`, `FN:${name}`, ...lines, "END:VCARD", ""].join("\r\n"));
// The groups as the UIDs of their contacts, with their kind
const found = (contacts, dismissed) => findDuplicates(contacts, dismissed)
  .map((group) => ({ kind: group.kind, uids: group.contacts.map((x) => x.uid).sort() }));

test("the same phone number written differently is a match", () => {
  assert.deepEqual(found([
    vcard("a", "Maria P", "TEL;TYPE=cell:+30 210 1111111"),
    vcard("b", "M. Papadopoulou", "TEL:2101111111"),
  ]), [{ kind: "phone", uids: ["a", "b"] }]);
});

test("emails match ignoring case", () => {
  assert.deepEqual(found([
    vcard("a", "Maria", "EMAIL:Maria@Example.com"),
    vcard("b", "Maria P", "EMAIL;TYPE=work:maria@example.COM"),
  ]), [{ kind: "email", uids: ["a", "b"] }]);
});

test("contacts linked through each other are one group of the strongest kind", () => {
  // A and B share a phone, B and C an email
  assert.deepEqual(found([
    vcard("a", "Anna", "TEL:+49 30 5550 1377"),
    vcard("c", "Anna K.", "EMAIL:anna@example.com"),
    vcard("b", "Anna Kowalski", "TEL:030-5550-1377", "EMAIL:ANNA@example.com"),
  ]), [{ kind: "phone", uids: ["a", "b", "c"] }]);
});

test("contact groups are never suggested", () => {
  assert.deepEqual(found([
    vcard("g", "Family", "KIND:group", "EMAIL:family@example.com", "MEMBER:urn:uuid:a"),
    vcard("a", "Anna", "EMAIL:family@example.com"),
  ]), []);
});

test("nothing is suggested when nothing is shared", () => {
  assert.deepEqual(found([
    vcard("a", "Anna", "TEL:+30 210 1111111", "EMAIL:anna@example.com"),
    vcard("b", "Ben", "TEL:+30 210 2222222", "EMAIL:ben@example.com"),
    vcard("c", "Carl"),
  ]), []);
});

test("short numbers compare whole, and a vCard 4 tel: link is its number", () => {
  assert.deepEqual(found([
    vcard("a", "Taxi", "TEL;VALUE=uri:tel:1888"),
    vcard("b", "Taxi office", "TEL:18 88"),
    vcard("c", "Other", "TEL:188"),
  ]), [{ kind: "phone", uids: ["a", "b"] }]);
});

test("separate groups stay apart, phone and email groups before others", () => {
  assert.deepEqual(found([
    vcard("e1", "Eva", "EMAIL:eva@example.com"),
    vcard("e2", "Eva B", "EMAIL:eva@example.com"),
    vcard("p1", "Paul", "TEL:6971234567"),
    vcard("p2", "Paul B", "TEL:+30 697 123 4567"),
  ]), [{ kind: "email", uids: ["e1", "e2"] }, { kind: "phone", uids: ["p1", "p2"] }]);
});

test("imported contacts that share a phone or email with one already there are counted", () => {
  const { possiblyThere } = require("../src/pim/duplicates");
  const there = [
    vcard("a", "Maria P", "TEL:+30 210 1111111"),
    vcard("b", "Anna", "EMAIL:anna@example.com"),
    vcard("g", "Family", "KIND:group", "TEL:+30 210 9999999"),
  ];
  const imported = [
    vcard("new-1", "Maria Papadopoulou", "TEL:2101111111"),
    vcard("new-2", "Anna K.", "EMAIL:ANNA@example.com", "TEL:+30 210 1111111"),
    // (shares only with another imported one, or with a group, or only a name)
    vcard("new-3", "Kostas", "TEL:+30 210 2222222"),
    vcard("new-4", "Kostas B", "TEL:2102222222"),
    vcard("new-5", "Uncle", "TEL:2109999999"),
    vcard("new-6", "Maria P"),
  ];
  assert.deepEqual(possiblyThere(imported, there).map((x) => x.uid), ["new-1", "new-2"]);
  assert.deepEqual(possiblyThere(imported.slice(2), there), []);
  assert.deepEqual(possiblyThere(imported, []), []);
});

test("a group dismissed as not the same person is no longer suggested", () => {
  const contacts = [
    vcard("a", "Anna", "TEL:+30 210 1111111"),
    vcard("b", "Anna B", "TEL:2101111111"),
    vcard("e1", "Eva", "EMAIL:eva@example.com"),
    vcard("e2", "Eva B", "EMAIL:eva@example.com"),
  ];
  assert.deepEqual(found(contacts, [["b", "a"]]), [{ kind: "email", uids: ["e1", "e2"] }]);
  // (members dismissed in different sets are still suggested together)
  assert.deepEqual(found(contacts, [["a", "e1"], ["b", "e2"]]).length, 2);
});

test("a new matching contact brings a dismissed group back, with it", () => {
  assert.deepEqual(found([
    vcard("a", "Anna", "TEL:+30 210 1111111"),
    vcard("b", "Anna B", "TEL:2101111111"),
    vcard("c", "A. B.", "TEL:210 111 1111"),
  ], [["a", "b"]]), [{ kind: "phone", uids: ["a", "b", "c"] }]);
});

test("names match ignoring Greek accents, case, extra spaces and word order", () => {
  assert.deepEqual(found([
    vcard("a", "Μαρία Παπαδοπούλου"),
    vcard("b", "  παπαδοπουλου   ΜΑΡΙΑ "),
    vcard("c", "Maria Papadopoulou"),
    vcard("d", "Papadopoulou  maria"),
  ]), [{ kind: "name", uids: ["a", "b"] }, { kind: "name", uids: ["c", "d"] }]);
});

test("without FN, the structured name is compared", () => {
  const noFn = (uid, n) => ContactType.parse(
    ["BEGIN:VCARD", "VERSION:4.0", `UID:${uid}`, `N:${n}`, "END:VCARD", ""].join("\r\n"));
  assert.deepEqual(found([
    noFn("a", "Papadopoulou;Maria;;;"),
    vcard("b", "Maria Papadopoulou"),
  ]), [{ kind: "name", uids: ["a", "b"] }]);
});

test("a same-name-only group is weak and listed after strong groups", () => {
  assert.deepEqual(found([
    vcard("n1", "Nikos K"),
    vcard("n2", "nikos k"),
    vcard("p1", "Paul", "TEL:6971234567"),
    vcard("p2", "Paul B", "TEL:+30 697 123 4567"),
  ]), [{ kind: "phone", uids: ["p1", "p2"] }, { kind: "name", uids: ["n1", "n2"] }]);
});

test("a group linked by name and by phone is strong", () => {
  assert.deepEqual(found([
    vcard("a", "Anna K", "TEL:6971234567"),
    vcard("b", "Anna Kowalski", "TEL:+30 697 123 4567"),
    vcard("c", "anna kowalski"),
  ]), [{ kind: "phone", uids: ["a", "b", "c"] }]);
});

// Merging: the contacts of a group into the one that stays (contacts and choices in, the kept vCard
// and the items to delete out)
const { mergeContacts, mergePicks, contactKey } = require("../src/pim/duplicates");

// A contact in an address book (as the app has them), changed at `rev` (e.g. "20240101T000000Z")
const stored = (uid, name, rev, ...lines) => {
  const contact = vcard(uid, name, ...((rev) ? [`REV:${rev}`] : []), ...lines);
  contact.collectionUid = "book";
  contact.itemUid = `item-${uid}`;
  return contact;
};
const valuesOf = (contact, name) => contact.comp.getAllProperties(name).map((prop) => String(prop.getFirstValue()));

test("a merge keeps every phone and email of all contacts, without repeats, in the most recently changed one", () => {
  const older = stored("a", "Maria P", "20200101T000000Z", "TEL;TYPE=home:+30 210 1111111", "EMAIL:maria@example.com");
  const newer = stored("b", "Maria P", "20240101T000000Z", "TEL;TYPE=cell:2101111111", "TEL:+30 697 1234567", "EMAIL:MARIA@example.com");
  const before = Date.now();
  const result = mergeContacts([older, newer], {});
  const kept = ContactType.parse(result.kept.vcard);
  assert.deepEqual({ collectionUid: result.kept.collectionUid, itemUid: result.kept.itemUid }, { collectionUid: "book", itemUid: "item-b" });
  assert.equal(kept.uid, "b");
  assert.deepEqual(valuesOf(kept, "tel"), ["2101111111", "+30 697 1234567"]);
  // (the type of a repeated value is that of the first)
  assert.equal(kept.comp.getFirstProperty("tel").getParameter("type"), "cell");
  assert.deepEqual(valuesOf(kept, "email"), ["MARIA@example.com"]);
  assert.deepEqual(result.deleted, [{ collectionUid: "book", itemUid: "item-a" }]);
  // (changed now)
  const rev = kept.lastModified.toJSDate().getTime();
  assert.ok(rev >= before - 1000 && rev <= Date.now() + 1000, String(kept.lastModified));
});

test("addresses, links, messengers, social profiles, related people and categories are all kept, once", () => {
  const a = stored("a", "Anna", "20200101T000000Z",
    "ADR;TYPE=home:;;Main St 1;Athens;;10551;Greece", "URL:https://anna.example.com", "IMPP:xmpp:anna@example.com",
    "X-SOCIALPROFILE;TYPE=mastodon:https://social.example/@anna", "RELATED;TYPE=spouse:urn:uuid:x", "CATEGORIES:Family,Friends");
  const b = stored("b", "Anna", "20240101T000000Z",
    "ADR;TYPE=work:;;main st  1;ATHENS;;10551;Greece", "ADR:;;Office 2;Athens;;10552;Greece", "URL:https://anna.example.org",
    "IMPP:xmpp:anna@example.com", "RELATED;TYPE=friend:urn:uuid:y", "CATEGORIES:friends,Work");
  const kept = ContactType.parse(mergeContacts([a, b], {}).kept.vcard);
  assert.deepEqual(kept.comp.getAllProperties("adr").map((x) => x.getFirstValue()[2]), ["main st  1", "Office 2"]);
  assert.deepEqual(valuesOf(kept, "url"), ["https://anna.example.org", "https://anna.example.com"]);
  assert.deepEqual(valuesOf(kept, "impp"), ["xmpp:anna@example.com"]);
  assert.deepEqual(valuesOf(kept, "x-socialprofile"), ["https://social.example/@anna"]);
  assert.deepEqual(valuesOf(kept, "related"), ["urn:uuid:y", "urn:uuid:x"]);
  assert.deepEqual(kept.comp.getAllProperties("categories").map((x) => x.getValues()), [["friends", "Work", "Family"]]);
});

test("each field that differs gets the most recently changed contact's value, or the picked one", () => {
  const a = stored("a", "Maria Papadopoulou", "20200101T000000Z", "N:Papadopoulou;Maria;;;", "BDAY:19800502", "ORG:Acme", "TITLE:Engineer", "GENDER:F");
  const b = stored("b", "M. Papadopoulou", "20240101T000000Z", "BDAY:19800501", "ORG:Acme");
  const c = stored("c", "Maria P", undefined, "ANNIVERSARY:20100606");
  const contacts = [a, b, c];
  const picks = mergePicks(contacts, {});
  assert.deepEqual(picks.map((x) => ({ field: x.field, keys: x.options.map((y) => y.key), chosen: x.chosen })), [
    // (a name with or without N is another value)
    { field: "name", keys: ["book/item-b", "book/item-a", "book/item-c"], chosen: "book/item-b" },
    { field: "bday", keys: ["book/item-b", "book/item-a"], chosen: "book/item-b" },
  ]);
  assert.deepEqual(picks[0].options.map((x) => x.text), ["M. Papadopoulou", "Maria Papadopoulou", "Maria P"]);

  // Fields only one has, or all the same, are kept; the newest values otherwise
  let kept = ContactType.parse(mergeContacts(contacts, {}).kept.vcard);
  assert.deepEqual([valuesOf(kept, "fn"), valuesOf(kept, "n"), valuesOf(kept, "bday"), valuesOf(kept, "org"), valuesOf(kept, "title"),
    valuesOf(kept, "gender"), valuesOf(kept, "anniversary")],
  [["M. Papadopoulou"], [], ["1980-05-01"], ["Acme"], ["Engineer"], ["F"], ["2010-06-06"]]);

  // Picked: the name of one (FN and N), the birthday of the other, whichever stays
  const choices = { kept: "book/item-c", picks: { name: "book/item-a", bday: "book/item-a" } };
  const result = mergeContacts(contacts, choices);
  kept = ContactType.parse(result.kept.vcard);
  assert.equal(kept.uid, "c");
  assert.deepEqual(result.deleted.map((x) => x.itemUid).sort(), ["item-a", "item-b"]);
  assert.deepEqual([valuesOf(kept, "fn"), kept.comp.getFirstPropertyValue("n"), valuesOf(kept, "bday")],
    [["Maria Papadopoulou"], ["Papadopoulou", "Maria", "", "", ""], ["1980-05-02"]]);
  assert.equal(mergePicks(contacts, choices)[0].chosen, "book/item-a");
});

test("notes are joined, or the picked contact's kept", () => {
  const a = stored("a", "Anna", "20200101T000000Z", "NOTE:Met at work");
  const b = stored("b", "Anna", "20240101T000000Z", "NOTE:Likes tea");
  const c = stored("c", "Anna", "20220101T000000Z", "NOTE:Met at work");
  assert.deepEqual(valuesOf(ContactType.parse(mergeContacts([a, b, c], {}).kept.vcard), "note"), ["Likes tea\n\nMet at work"]);
  const pick = mergePicks([a, b, c], {}).find((x) => x.field === "note");
  assert.deepEqual([pick.options.map((x) => x.key), pick.chosen], [["book/item-b", "book/item-c"], undefined]);
  assert.deepEqual(valuesOf(ContactType.parse(mergeContacts([a, b, c], { picks: { note: "book/item-a" } }).kept.vcard), "note"), ["Met at work"]);
});

test("the properties the app doesn't know are kept from every contact, exact repeats once", () => {
  const a = stored("a", "Anna", "20200101T000000Z", "X-ANDROID-CUSTOM:vnd.android.cursor.item/nickname;Annie", "X-SHARED:1",
    "NICKNAME:Annie", "item1.TEL:+30 210 1111111", "item1.X-ABLABEL:Office", "item2.EMAIL:anna@example.com", "item2.X-ABLABEL:Old");
  const b = stored("b", "Anna", "20240101T000000Z", "X-SHARED:1", "X-PHONETIC-FIRST-NAME:Ana",
    "item1.TEL:+30 697 1234567", "item1.X-ABLABEL:Private", "item2.EMAIL:ANNA@example.com", "item2.X-ABLABEL:New");
  const kept = ContactType.parse(mergeContacts([a, b], {}).kept.vcard);
  assert.deepEqual(valuesOf(kept, "x-shared"), ["1"]);
  assert.deepEqual(valuesOf(kept, "x-phonetic-first-name"), ["Ana"]);
  assert.deepEqual(valuesOf(kept, "x-android-custom"), ["vnd.android.cursor.item/nickname;Annie"]);
  assert.deepEqual(valuesOf(kept, "nickname"), ["Annie"]);
  // Each phone keeps its label (another app's, in a group with it); a repeated email goes with its own
  const labelled = kept.comp.getAllProperties("tel").map((tel) => [tel.getFirstValue(),
    kept.comp.getAllProperties("x-ablabel").find((x) => x.getParameter("group") === tel.getParameter("group")).getFirstValue()]);
  assert.deepEqual(labelled, [["+30 697 1234567", "Private"], ["+30 210 1111111", "Office"]]);
  assert.deepEqual(valuesOf(kept, "x-ablabel").sort(), ["New", "Office", "Private"]);
});

test("a contact left out of the merge stays as it is", () => {
  const a = stored("a", "Anna", "20200101T000000Z", "TEL:+30 210 1111111");
  const b = stored("b", "Anna", "20240101T000000Z", "TEL:+30 697 1234567");
  const c = stored("c", "Anna", "20250101T000000Z", "TEL:+30 699 0000000", "X-OWN:c");
  const result = mergeContacts([a, b, c], { leftOut: ["book/item-c"], kept: "book/item-c" });
  const kept = ContactType.parse(result.kept.vcard);
  assert.equal(result.kept.itemUid, "item-b");
  assert.deepEqual(result.deleted, [{ collectionUid: "book", itemUid: "item-a" }]);
  assert.deepEqual(valuesOf(kept, "tel"), ["+30 697 1234567", "+30 210 1111111"]);
  assert.deepEqual(valuesOf(kept, "x-own"), []);
  assert.deepEqual(mergePicks([a, b, c], { leftOut: ["book/item-c"] }), []);
});

// Across address books, read-only ones, and contact groups
const { keptContact, mergeProblem } = require("../src/pim/duplicates");

const inBook = (book, contact) => {
  contact.collectionUid = book;
  return contact;
};

test("the merged contact is saved in the chosen writable address book, by default the kept one's", () => {
  const a = inBook("home", stored("a", "Anna", "20200101T000000Z", "TEL:+30 210 1111111"));
  const b = inBook("work", stored("b", "Anna", "20240101T000000Z", "TEL:+30 697 1234567"));
  let result = mergeContacts([a, b], {});
  assert.deepEqual([result.kept.collectionUid, result.kept.itemUid, result.kept.book], ["work", "item-b", "work"]);
  assert.deepEqual(result.deleted, [{ collectionUid: "home", itemUid: "item-a" }]);

  result = mergeContacts([a, b], { book: "home" });
  // (still the kept contact's item, which is moved there)
  assert.deepEqual([result.kept.collectionUid, result.kept.itemUid, result.kept.book], ["work", "item-b", "home"]);
  assert.equal(ContactType.parse(result.kept.vcard).uid, "b");
  assert.deepEqual(result.deleted, [{ collectionUid: "home", itemUid: "item-a" }]);

  // A read-only book isn't one to save in
  assert.equal(mergeContacts([a, b], { book: "shared", readOnly: ["shared"] }).kept.book, "work");
  assert.equal(mergeProblem([a, b], {}), undefined);
});

test("a contact in a read-only address book is always the one that stays, as it is, merged with others that have nothing it doesn't", () => {
  const a = inBook("shared", stored("a", "Anna Ro", "20200101T000000Z", "N:Ro;Anna;;;", "TEL;TYPE=cell:+30 210 1111111",
    "item1.EMAIL:anna@example.com", "item1.X-ABLABEL:Private", "CATEGORIES:Family,Work", "NOTE:Met at work", "X-OWN:1", "BDAY:19800502"));
  // (the same values written otherwise, fewer of them, another UID and REV, a label going with a repeated email)
  const b = inBook("home", stored("b", "Anna Ro", "20240101T000000Z", "TEL:2101111111", "item2.EMAIL:ANNA@example.com",
    "item2.X-ABLABEL:Old", "CATEGORIES:family", "NOTE:Met at work", "X-OWN:1"));
  const choices = { kept: "home/item-b", book: "home", readOnly: ["shared"], picks: { note: "home/item-b" } };
  assert.equal(keptContact([a, b], choices), a);
  assert.equal(mergeProblem([a, b], choices), undefined);
  const result = mergeContacts([a, b], choices);
  assert.deepEqual(result.kept, { collectionUid: "shared", itemUid: "item-a", book: "shared" });
  assert.deepEqual(result.deleted, [{ collectionUid: "home", itemUid: "item-b" }]);
  // (nothing to pick: nothing is written to it)
  assert.deepEqual(mergePicks([a, b], choices), []);
});

test("a contact in a read-only address book isn't merged with others that have something it doesn't; without it the others are", () => {
  const a = inBook("shared", stored("a", "Anna Ro", "20200101T000000Z", "TEL:+30 210 1111111", "NOTE:Met at work", "X-OWN:1", "BDAY:19800502"));
  const other = (uid, ...lines) => inBook("home", stored(uid, "Anna Ro", "20240101T000000Z", ...lines));
  const choices = { readOnly: ["shared"] };
  const adds = {
    "a phone number": other("b", "TEL:+30 697 1234567"),
    "an email": other("b", "EMAIL:anna@example.com"),
    "another birthday": other("b", "BDAY:19800501"),
    "a structured name": other("b", "N:Ro;Anna;;;"),
    "another note": other("b", "NOTE:Likes tea"),
    "a property the app doesn't know": other("b", "X-OTHER:1"),
    "another value of one": other("b", "X-OWN:2"),
    "a category": other("b", "CATEGORIES:Family"),
    "a photo": other("b", "PHOTO:https://example.com/anna.jpg"),
  };
  for (const [what, b] of Object.entries(adds)) {
    const problem = mergeProblem([a, b], choices);
    assert.match(problem ?? "", /Anna Ro is in a read-only address book.*would be lost.*leave it out/, what);
  }
  const c = other("c", "TEL:+30 699 0000000");
  const all = [a, adds["a phone number"], c];
  assert.match(mergeProblem(all, choices), /would be lost/);
  const without = { ...choices, leftOut: ["shared/item-a"] };
  assert.equal(mergeProblem(all, without), undefined);
  const kept = ContactType.parse(mergeContacts(all, without).kept.vcard);
  assert.deepEqual(valuesOf(kept, "tel").sort(), ["+30 697 1234567", "+30 699 0000000"]);
});

test("two contacts in read-only address books can't both be merged", () => {
  const a = inBook("shared", stored("a", "Anna", "20200101T000000Z"));
  const b = inBook("other", stored("b", "Anna", "20240101T000000Z"));
  const c = inBook("home", stored("c", "Anna", "20220101T000000Z"));
  const readOnly = ["shared", "other"];
  assert.match(mergeProblem([a, b, c], { readOnly }), /read-only/);
  assert.equal(mergeProblem([a, b, c], { readOnly, leftOut: ["other/item-b"] }), undefined);
  assert.match(mergeProblem([a, b, c], { leftOut: ["other/item-b", "home/item-c"] }), /at least two/);
});

test("contact groups that listed a deleted contact list the kept one instead, once; groups in read-only books stay as they are", () => {
  const a = inBook("home", stored("a", "Anna", "20200101T000000Z"));
  const b = inBook("work", stored("b", "Anna", "20240101T000000Z"));
  const c = inBook("home", stored("urn:uuid:c", "Anna", "20220101T000000Z"));
  const group = (uid, book, ...members) => inBook(book, stored(uid, `Group ${uid}`, "20200101T000000Z", "KIND:group",
    ...members.map((x) => `MEMBER:urn:uuid:${x}`)));
  const both = group("g1", "home", "a", "b", "x");
  const one = group("g2", "work", "c");
  const shared = group("g3", "shared", "a");
  const other = group("g4", "home", "x");
  const before = Date.now();
  const result = mergeContacts([a, b, c], { readOnly: ["shared"] }, [both, one, shared, other]);
  assert.deepEqual(result.groups.map((x) => [x.collectionUid, x.itemUid]), [["home", "item-g1"], ["work", "item-g2"]]);
  const [g1, g2] = result.groups.map((x) => ContactType.parse(x.vcard));
  assert.deepEqual(valuesOf(g1, "member"), ["urn:uuid:b", "urn:uuid:x"]);
  assert.deepEqual(valuesOf(g2, "member"), ["urn:uuid:b"]);
  assert.equal(g1.uid, "g1");
  assert.ok(g1.lastModified.toJSDate().getTime() >= before - 1000, String(g1.lastModified));

  // Merged into the read-only contact: its UID is the one listed
  const ro = inBook("shared", stored("r", "Anna", "20100101T000000Z"));
  const into = mergeContacts([ro, b], { readOnly: ["shared"] }, [both]);
  assert.deepEqual(valuesOf(ContactType.parse(into.groups[0].vcard), "member"), ["urn:uuid:a", "urn:uuid:r", "urn:uuid:x"]);
});

// While a merge waits for its Undo, the contacts are shown as they'll be once it's written
const { mergedView } = require("../src/pim/duplicates");

test("while a merge waits, the merged-away contacts are gone and the one that stays is merged", () => {
  const a = stored("a", "Anna", "20200101T000000Z", "TEL:+30 210 1111111");
  const b = stored("b", "Anna", "20240101T000000Z", "TEL:+30 697 1234567");
  const c = stored("c", "Anna", "20250101T000000Z", "TEL:+30 699 0000000", "EMAIL:anna@example.com");
  const d = stored("d", "Bob", undefined, "TEL:+30 210 2222222");
  const result = mergeContacts([a, b, c], { leftOut: ["book/item-c"] });
  const shown = mergedView([a, b, c, d], result);
  assert.deepEqual(shown.map((x) => [x.uid, x.collectionUid, x.itemUid]), [["b", "book", "item-b"], ["c", "book", "item-c"], ["d", "book", "item-d"]]);
  assert.deepEqual(valuesOf(shown[0], "tel"), ["+30 697 1234567", "+30 210 1111111"]);
  assert.equal(shown[1], c);
  // (the ones left out are still suggested with the merged one)
  assert.deepEqual(found(shown), [{ kind: "name", uids: ["b", "c"] }]);
  assert.equal(mergedView([a, b], undefined).length, 2);
});

test("while a merge waits, the one that stays is shown in the chosen address book (as the item it'll be there), and a read-only one as it is", () => {
  const a = inBook("home", stored("a", "Anna", "20200101T000000Z", "TEL:+30 210 1111111"));
  const b = inBook("work", stored("b", "Anna", "20240101T000000Z", "TEL:+30 697 1234567"));
  const merge = mergeContacts([a, b], { book: "home" });
  // (the new item it's moved to, made while the merge waits)
  merge.kept.moved = { itemUid: "item-b2", cache: "" };
  let shown = mergedView([a, b], merge);
  assert.deepEqual(shown.map((x) => [x.uid, x.collectionUid, x.itemUid]), [["b", "home", "item-b2"]]);
  assert.deepEqual(valuesOf(shown[0], "tel"), ["+30 697 1234567", "+30 210 1111111"]);
  // Once written (the new item there, the others gone), it looks the same
  const written = inBook("home", ContactType.parse(merge.kept.vcard));
  written.itemUid = "item-b2";
  assert.deepEqual(mergedView([written], merge), [written]);

  const ro = inBook("shared", stored("r", "Anna", "20100101T000000Z", "TEL:+30 697 1234567"));
  shown = mergedView([ro, b], mergeContacts([ro, b], { readOnly: ["shared"] }));
  assert.deepEqual(shown, [ro]);
});
