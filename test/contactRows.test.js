// The phone numbers, emails and addresses the contact editor shows (each with its type), and what
// saving them writes: exactly the rows shown, with everything the editor doesn't show kept as it was.
// And the values the other screens show, also of properties in a group.
require("./register");
const test = require("node:test");
const assert = require("node:assert/strict");

const { ContactType } = require("../src/pim/pim-types");
const { applyContactRows, contactRows } = require("../src/pim/contactRows");

const vcard = (...lines) => ContactType.parse(["BEGIN:VCARD", "VERSION:4.0", "UID:c1", "FN:Maya Kowalski", ...lines, "END:VCARD", ""].join("\r\n"));

test("every phone, email and address, with its type", () => {
  const contact = vcard(
    "TEL;TYPE=cell:+49 30 5550 1377", "TEL;VALUE=uri;TYPE=\"work,voice\";PREF=1:tel:+49-30-5550-1300",
    "EMAIL;TYPE=home:maya@home.example", "EMAIL:maya@studio-k.example",
    "ADR;TYPE=work:;;Torstraße 1;Berlin;;10119;Germany",
  );
  assert.deepEqual(contactRows(contact, "tel").map(({ value, type }) => ({ value, type })), [
    { value: ["+49 30 5550 1377"], type: "cell" },
    { value: ["+49-30-5550-1300"], type: "work" },
  ]);
  assert.deepEqual(contactRows(contact, "email").map(({ value, type }) => ({ value, type })), [
    { value: ["maya@home.example"], type: "home" },
    { value: ["maya@studio-k.example"], type: "" },
  ]);
  assert.deepEqual(contactRows(contact, "adr").map(({ value, type }) => ({ value, type })), [
    { value: ["", "", "Torstraße 1", "Berlin", "", "10119", "Germany"], type: "work" },
  ]);
});

// The vCard's lines between BEGIN and END
const lines = (contact) => contact.toIcal().split("\r\n").filter((x) => x && !/^(BEGIN|END):VCARD$/.test(x));

test("saving the rows as they were changes nothing, also what the editor doesn't show", () => {
  const contact = vcard(
    "item1.TEL;TYPE=cell:+49 30 5550 1377", "item1.X-ABLabel:Studio", "TEL;VALUE=uri;TYPE=\"work,voice\";PREF=1:tel:+49-30-5550-1300",
    "EMAIL;TYPE=home:maya@home.example", "IMPP:xmpp:maya@chat.example", "X-SPOUSE;X-SOURCE=phone:Jan",
    "ADR;TYPE=home:PO 7;Floor 2;Main St 1,Back door;Berlin;;10119;Germany",
  );
  const before = contact.toIcal();
  for (const name of ["tel", "email", "adr"]) {
    applyContactRows(contact, name, contactRows(contact, name));
  }
  assert.equal(contact.toIcal(), before);
});

test("a phone in a group keeps it, with the label another app gave it", () => {
  const contact = vcard("item1.TEL;TYPE=cell:+49 30 5550 1377", "item1.X-ABLabel:Studio");
  const tel = contactRows(contact, "tel");
  assert.deepEqual(tel.map((x) => x.value), [["+49 30 5550 1377"]]);
  applyContactRows(contact, "tel", [{ ...tel[0], value: ["+49 151 2345 6789"] }]);
  assert.deepEqual(lines(contact).slice(3), ["ITEM1.TEL;TYPE=cell:+49 151 2345 6789", "ITEM1.X-ABLABEL:Studio"]);
});

test("changed, removed and added rows are what's saved; the other properties stay", () => {
  const contact = vcard(
    "TEL;TYPE=cell:+49 30 5550 1377", "TEL;TYPE=work,voice;PREF=1:+49 30 5550 1300", "TEL;TYPE=home:+49 30 5550 1399",
    "EMAIL;TYPE=home:maya@home.example", "EMAIL:maya@studio-k.example", "IMPP:xmpp:maya@chat.example", "X-SPOUSE:Jan",
  );
  const tel = contactRows(contact, "tel");
  applyContactRows(contact, "tel", [
    { ...tel[0], value: ["+49 151 2345 6789"] },
    { ...tel[1], type: "fax,work" },
    { value: ["+30 210 555 0100"], type: "home" },
    { value: [" "], type: "cell" },
  ]);
  const email = contactRows(contact, "email");
  applyContactRows(contact, "email", [{ ...email[1], type: "work" }]);
  assert.deepEqual(lines(contact), [
    "VERSION:4.0", "UID:c1", "FN:Maya Kowalski",
    "TEL;TYPE=cell:+49 151 2345 6789", "TEL;TYPE=voice,fax,work;PREF=1:+49 30 5550 1300",
    "EMAIL;TYPE=work:maya@studio-k.example", "IMPP:xmpp:maya@chat.example", "X-SPOUSE:Jan",
    "TEL;TYPE=home:+30 210 555 0100",
  ]);
});

test("a type set to none, a phone written as a tel: link, and a changed address keep the rest", () => {
  const contact = vcard(
    "TEL;VALUE=uri;TYPE=cell:tel:+49-30-5550-1377", "EMAIL;TYPE=home,internet:maya@home.example",
    "ADR;TYPE=home:PO 7;Floor 2;Main St 1,Back door;Berlin;;10119;Germany",
  );
  applyContactRows(contact, "tel", [{ ...contactRows(contact, "tel")[0], value: ["+49 30 5550 1300"] }]);
  applyContactRows(contact, "email", [{ ...contactRows(contact, "email")[0], type: "" }]);
  const adr = contactRows(contact, "adr")[0];
  applyContactRows(contact, "adr", [{ ...adr, value: adr.value.map((x, i) => (i === 3) ? "Potsdam" : x) }]);
  assert.deepEqual(lines(contact).slice(3), [
    "TEL;TYPE=cell:tel:+49-30-5550-1300",
    "EMAIL;TYPE=internet:maya@home.example",
    "ADR;TYPE=home:PO 7;Floor 2;Main St 1,Back door;Potsdam;;10119;Germany",
  ]);
});

test("in a vCard 3.0 types are written in capitals, as such vCards have them", () => {
  const contact = ContactType.parse(["BEGIN:VCARD", "VERSION:3.0", "UID:c2", "FN:Jan", "TEL;TYPE=CELL,VOICE:+49 30 5550 1377", "END:VCARD", ""].join("\r\n"));
  assert.equal(contactRows(contact, "tel")[0].type, "cell");
  applyContactRows(contact, "tel", [{ ...contactRows(contact, "tel")[0], type: "work" }, { value: ["+49 30 5550 1300"], type: "fax,home" }]);
  assert.deepEqual(lines(contact).slice(3), ["TEL;TYPE=VOICE,WORK:+49 30 5550 1377", "TEL;TYPE=FAX,HOME:+49 30 5550 1300"]);
});

// Phones and emails in a property group ("item1.TEL", as other apps write them with a label) are read
// like the others everywhere contacts are shown, searched and compared
const { contactValues } = require("../src/pim/contactRows");
const { contactFields } = require("../src/pim/historyFields");
const { dateFormats } = require("../src/pim/format");
const { findDuplicates } = require("../src/pim/duplicates");

test("phones and emails in a property group are shown, searched and compared like the others", () => {
  const contact = vcard("item1.TEL;TYPE=cell:+49 30 5550 1377", "item1.X-ABLABEL:Studio", "item2.EMAIL:maya@studio-k.example",
    "item2.X-ABLABEL:_$!<Work>!$_", "ITEM3.ADR:;;Torstraße 1;Berlin;;10119;Germany");
  // The contact list and details
  assert.deepEqual(contactValues(contact, "tel"), [{ value: "+49 30 5550 1377", type: "cell" }]);
  assert.deepEqual(contactValues(contact, "email"), [{ value: "maya@studio-k.example", type: undefined }]);
  assert.deepEqual(contactValues(contact, "adr"), [{ value: "Torstraße 1, Berlin, 10119, Germany", type: undefined }]);
  // The search (of the contacts screen: the vCard's text; of everything: its first email or phone)
  assert.ok(contact.toIcal().toLowerCase().includes("+49 30 5550 1377"));
  assert.equal(contact.comp.getFirstPropertyValue("email"), "maya@studio-k.example");
  // The history
  const fields = Object.fromEntries(contactFields(contact.toIcal(), dateFormats("en-gb")).map((x) => [x.label, x.list ?? x.value]));
  assert.deepEqual([fields.Phone, fields.Email], [["+49 30 5550 1377 · cell"], ["maya@studio-k.example"]]);
  // Possible duplicates
  const other = ContactType.parse(["BEGIN:VCARD", "VERSION:4.0", "UID:c2", "FN:M. K.", "EMAIL:Maya@Studio-K.example", "END:VCARD", ""].join("\r\n"));
  assert.deepEqual(findDuplicates([contact, other]).map((x) => [x.kind, x.contacts.length]), [["email", 2]]);
  // (and written back in their groups)
  assert.match(contact.toIcal(), /^item1\.TEL;TYPE=cell:\+49 30 5550 1377\r$/mi);
});
