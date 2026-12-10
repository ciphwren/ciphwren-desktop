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
