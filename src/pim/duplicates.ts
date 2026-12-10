// SPDX-FileCopyrightText: © 2019 EteSync Authors
// SPDX-License-Identifier: GPL-3.0-only

// Possible duplicates: contact items that may be the same person, found by what they share, and
// merging them into one. The rules only (contacts in, groups or a merged vCard out), without the app
// around them.

import ICAL from "ical.js";

import { ContactType, utcNow } from "./pim-types";

// Why contacts are suggested together: a shared phone number or email (strong), or the same name
// (weak)
export type DuplicateKind = "phone" | "email" | "name";

export interface DuplicateGroup {
  contacts: ContactType[];
  // (the strongest match among them)
  kind: DuplicateKind;
}

// Strongest first
const kinds: DuplicateKind[] = ["phone", "email", "name"];
// (only the weak ones are listed after the others)
const weak = (kind: DuplicateKind) => kind === "name";

// An email as it's compared: in any case
export function normalEmail(email: string) {
  return email.trim().toLowerCase();
}

// A phone number as it's compared: its digits only, and of a long one only the last 9 (so that a
// country prefix or a leading 0 doesn't matter)
export function normalPhone(phone: string) {
  return phone.replace(/\D/g, "").slice(-9);
}

// A name as it's compared: without accents, in any case, with its words in any order and spacing
export function normalName(name: string) {
  return name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .split(/\s+/).filter(Boolean).sort().join(" ");
}

// The name of a contact: its FN, or without one its structured N
function nameOf(contact: ContactType) {
  const fn = contact.fn;
  if (fn?.trim()) {
    return fn;
  }
  const n = contact.comp.getFirstPropertyValue("n");
  return Array.isArray(n) ? n.flat().join(" ") : String(n ?? "");
}

function values(contact: ContactType, property: string) {
  return contact.comp.getAllProperties(property).map((prop) => String(prop.getFirstValue() ?? ""));
}

// What a contact can match others by, each as its kind and a key: contacts with the same key match
function matchKeys(contact: ContactType): { kind: DuplicateKind, key: string }[] {
  return [
    ...values(contact, "tel").map((x) => ({ kind: "phone" as const, key: normalPhone(x) })),
    ...values(contact, "email").map((x) => ({ kind: "email" as const, key: normalEmail(x) })),
    { kind: "name" as const, key: normalName(nameOf(contact)) },
  ].filter((x) => x.key);
}

// Whether a group was dismissed as not the same person: all its contacts are in one dismissed set
// (of vCard UIDs), so a new contact matching them brings the group back
function isDismissed(group: DuplicateGroup, dismissed: string[][]) {
  return dismissed.some((set) => group.contacts.every((x) => set.includes(x.uid)));
}

// The groups of contacts that may be the same person: contacts linked through each other (A shares
// a phone with B, B an email with C) are one group. Contact groups are never in one, nor groups
// dismissed (each set of UIDs in `dismissed` is a group said not to be the same person).
export function findDuplicates(contacts: ContactType[], dismissed: string[][] = []): DuplicateGroup[] {
  const candidates = contacts.filter((x) => !x.group);
  // Each contact's group, as the index of another contact in it (its root), joined as matches are
  // found
  const parent = candidates.map((_x, i) => i);
  const root = (i: number): number => (parent[i] === i) ? i : (parent[i] = root(parent[i]));
  const byKey = new Map<string, number>();
  const links: { kind: DuplicateKind, from: number }[] = [];
  candidates.forEach((contact, i) => {
    for (const { kind, key } of matchKeys(contact)) {
      const id = `${kind}:${key}`;
      const other = byKey.get(id);
      if (other === undefined) {
        byKey.set(id, i);
      } else if (other !== i) {
        parent[root(i)] = root(other);
        links.push({ kind, from: i });
      }
    }
  });

  const groups = new Map<number, DuplicateGroup>();
  candidates.forEach((contact, i) => {
    const r = root(i);
    // (the kind is the weakest until the links say otherwise)
    const group = groups.get(r) ?? { contacts: [], kind: kinds[kinds.length - 1] };
    group.contacts.push(contact);
    groups.set(r, group);
  });
  for (const link of links) {
    const group = groups.get(root(link.from))!;
    if (kinds.indexOf(link.kind) < kinds.indexOf(group.kind)) {
      group.kind = link.kind;
    }
  }
  return Array.from(groups.values())
    .filter((x) => x.contacts.length > 1 && !isDismissed(x, dismissed))
    .sort((a, b) => Number(weak(a.kind)) - Number(weak(b.kind)));
}

// The contacts of imported ones that share a phone number or email with one already there (and so
// may be there already). Contact groups don't count, on either side.
export function possiblyThere(imported: ContactType[], existing: ContactType[]): ContactType[] {
  const keys = new Set(existing.filter((x) => !x.group).flatMap((x) => matchKeys(x).map((m) => `${m.kind}:${m.key}`)));
  return imported.filter((x) => !x.group && matchKeys(x).some((m) => keys.has(`${m.kind}:${m.key}`)));
}

// Merging

// The fields of which a merged contact has one value (of one of the contacts), each as the
// properties it is; and the notes, which are joined unless one contact's are picked
export type MergeField = "name" | "bday" | "anniversary" | "org" | "title" | "photo" | "gender" | "note";

const fieldProperties: { [field in MergeField]: string[] } = {
  name: ["fn", "n"],
  bday: ["bday"],
  anniversary: ["anniversary"],
  org: ["org"],
  title: ["title"],
  photo: ["photo"],
  gender: ["gender"],
  note: ["note"],
};
const mergeFields = Object.keys(fieldProperties) as MergeField[];
const fieldOf = new Map(mergeFields.flatMap((field) => fieldProperties[field].map((name) => [name, field])));
// Properties of which a merged contact has every value of all contacts (once)
const repeatable = ["tel", "email", "adr", "url", "impp", "x-socialprofile", "related", "categories"];
// Properties that are the kept contact's own (REV and PRODID are set anew)
const own = ["version", "uid", "rev", "prodid", "kind"];

// What the user chose for a merge: contacts by their contactKey
export interface MergeChoices {
  // The contact that stays (by default the most recently changed one); it keeps its UID. A contact in
  // a read-only address book always stays (see readOnly).
  kept?: string;
  // The contacts left out of the merge, which stay as they are
  leftOut?: string[];
  // Whose value each field gets (by default the most recently changed contact's that has one; the
  // notes are joined by default)
  picks?: { [field in MergeField]?: string };
  // The address book the merged contact is saved in (a writable one; by default the kept contact's)
  book?: string;
  // The address books that can't be written (shared read-only): a contact in one always stays, as it
  // is, in its book, and is never deleted; contact groups in one are never changed
  readOnly?: string[];
}

// An item of an address book
export interface MergeItem {
  colUid: string;
  itemUid: string;
}

// What a merge writes (only vCard text, so it can wait to be written): the kept contact, changed (and
// saved in `book`, moved there when that's another), the contact groups that listed the others, and
// the others, deleted. A kept contact in a read-only address book has no vCard: it stays as it is.
export interface MergeResult {
  kept: MergeItem & { vcard?: string, book: string };
  deleted: MergeItem[];
  groups: (MergeItem & { vcard: string })[];
}

// A field that differs between the contacts merged, with the values to pick from (each as the key of
// the most recently changed contact that has it) and the one chosen (for notes, none: joined)
export interface MergePick {
  field: MergeField;
  options: { key: string, text: string }[];
  chosen?: string;
}

// A contact as merge choices name it: its item
export function contactKey(contact: ContactType) {
  return `${contact.collectionUid}/${contact.itemUid}`;
}

const changedAt = (contact: ContactType) => contact.lastModified?.toUnixTime() ?? -Infinity;

// The contacts merged, most recently changed first
function included(contacts: ContactType[], choices: MergeChoices) {
  return contacts.filter((x) => !choices.leftOut?.includes(contactKey(x)))
    .map((contact, i) => ({ contact, i }))
    .sort((a, b) => (changedAt(b.contact) - changedAt(a.contact)) || (a.i - b.i))
    .map((x) => x.contact);
}

const readOnlyIn = (contact: ContactType, choices: MergeChoices) => !!choices.readOnly?.includes(contact.collectionUid!);

// The contact that stays: the one in a read-only address book, or the chosen one, or the most
// recently changed one
export function keptContact(contacts: ContactType[], choices: MergeChoices): ContactType | undefined {
  const merged = included(contacts, choices);
  return merged.find((x) => readOnlyIn(x, choices)) ?? merged.find((x) => contactKey(x) === choices.kept) ?? merged[0];
}

// Why the contacts can't be merged as chosen, if they can't
export function mergeProblem(contacts: ContactType[], choices: MergeChoices): string | undefined {
  const merged = included(contacts, choices);
  if (merged.length < 2) {
    return "Choose at least two contacts to merge.";
  } else if (merged.filter((x) => readOnlyIn(x, choices)).length > 1) {
    return "Contacts in read-only address books can't be merged with each other (neither can be changed or deleted): leave out all but one.";
  }
  return undefined;
}

// The address book the merged contact is saved in: the chosen writable one, or the kept contact's
export function mergeBook(contacts: ContactType[], choices: MergeChoices): string {
  const kept = keptContact(contacts, choices)!;
  const writable = choices.book && !readOnlyIn(kept, choices) && !choices.readOnly?.includes(choices.book);
  return (writable) ? choices.book! : kept.collectionUid!;
}

// A property as it's written, without its group (which only ties it to others of its contact)
function ungrouped(prop: ICAL.Property) {
  const [name, params, ...rest] = prop.toJSON();
  const { group: _group, ...other } = params;
  return JSON.stringify([name, other, ...rest]);
}

function fieldProps(contact: ContactType, field: MergeField) {
  return contact.comp.getAllProperties().filter((prop) => fieldOf.get(prop.name) === field);
}

// The text of a value (of a part of an address, which can be a list itself)
function text(value: unknown): string {
  if (Array.isArray(value)) {
    return value.map(text).filter((x) => x).join(", ");
  }
  return String(value ?? "").trim();
}

function fieldText(contact: ContactType, field: MergeField) {
  if (field === "name") {
    return nameOf(contact);
  } else if (field === "photo") {
    return "Photo";
  }
  return fieldProps(contact, field).map((prop) => text(prop.getValues())).join("; ");
}

// The fields that differ between the contacts merged, with whose value each gets (none when the kept
// contact is in a read-only address book: it stays as it is)
export function mergePicks(contacts: ContactType[], choices: MergeChoices): MergePick[] {
  const merged = included(contacts, choices);
  const ret: MergePick[] = [];
  if (readOnlyIn(keptContact(contacts, choices)!, choices)) {
    return ret;
  }
  for (const field of mergeFields) {
    const seen = new Set<string>();
    const options: MergePick["options"] = [];
    for (const contact of merged) {
      const props = fieldProps(contact, field);
      const value = props.map(ungrouped).join("\n");
      if (props.length > 0 && !seen.has(value)) {
        seen.add(value);
        options.push({ key: contactKey(contact), text: fieldText(contact, field) });
      }
    }
    if (options.length > 1) {
      const picked = choices.picks?.[field];
      const chosen = merged.find((x) => (contactKey(x) === picked) && fieldProps(x, field).length > 0);
      ret.push({ field, options, chosen: (chosen) ? picked : (field === "note") ? undefined : options[0].key });
    }
  }
  return ret;
}

// A repeatable value as it's compared: phone numbers and emails as they match, others in any case
// and spacing
function repeatKey(prop: ICAL.Property) {
  const value = text(prop.getFirstValue());
  const phone = (prop.name === "tel") ? normalPhone(value) : "";
  return `${prop.name}:${phone || ((prop.name === "email") ? normalEmail(value) : value.toLowerCase().replace(/\s+/g, " "))}`;
}

const versionOf = (comp: ICAL.Component) => String(comp.getFirstPropertyValue("version") ?? "");

// A copy of a property, in another group, for a vCard of the version (a property of a vCard of
// another version is read again as it's written, so its value is of the kind that version has)
function copy(prop: ICAL.Property, group: string | undefined, version: string) {
  const json = JSON.parse(JSON.stringify(prop.toJSON()));
  json[1].group = group;
  if (!group) {
    delete json[1].group;
  }
  const from = versionOf(prop.parent!);
  if (from === version) {
    return new ICAL.Property(json);
  }
  const written = new ICAL.Component(["vcard", [["version", {}, "text", from], json], []]).toString();
  return ICAL.Component.fromString(written.replace(/^VERSION:.*$/m, `VERSION:${version}`)).getAllProperties()[1];
}

// A member of a contact group as compared with UIDs (which can be `urn:uuid:` ones themselves)
const memberId = (uid: string) => uid.replace(/^urn:uuid:/i, "");

// The contact groups (in writable address books) that listed a deleted contact, listing the kept one
// instead (once), changed now
function rewrittenGroups(kept: ContactType, deleted: ContactType[], groups: ContactType[], choices: MergeChoices) {
  const gone = new Set(deleted.map((x) => memberId(x.uid)));
  gone.delete(memberId(kept.uid));
  const ret: MergeResult["groups"] = [];
  for (const group of groups) {
    if (!group.group || readOnlyIn(group, choices) || !group.members.some((x) => gone.has(memberId(x)))) {
      continue;
    }
    const changed = group.clone();
    const seen = new Set<string>();
    for (const prop of changed.comp.getAllProperties("member")) {
      let id = memberId(String(prop.getFirstValue() ?? ""));
      if (gone.has(id)) {
        id = memberId(kept.uid);
        prop.setValue(`urn:uuid:${id}`);
      }
      if (seen.has(id)) {
        changed.comp.removeProperty(prop);
      }
      seen.add(id);
    }
    changed.comp.updatePropertyWithValue("rev", utcNow());
    ret.push({ colUid: group.collectionUid!, itemUid: group.itemUid!, vcard: changed.toIcal() });
  }
  return ret;
}

// Merges contacts into the one that stays (see MergeChoices): it gets every repeatable value of all
// of them once (with the parameters of the first, the kept contact's first), the picked value of each
// field that has one, the notes joined (or the picked ones), and every other property of all of them
// once. It's changed now, in the chosen address book; the others are deleted, and the contact groups
// (of `contactGroups`, all contact groups there are) that listed them list it instead. Merged into a
// contact in a read-only address book, that contact stays as it is (so only its own values are kept).
export function mergeContacts(contacts: ContactType[], choices: MergeChoices, contactGroups: ContactType[] = []): MergeResult {
  const kept = keptContact(contacts, choices)!;
  const merged = [kept, ...included(contacts, choices).filter((x) => x !== kept)];
  const item = (x: ContactType) => ({ colUid: x.collectionUid!, itemUid: x.itemUid! });
  const deleted = merged.slice(1);
  const book = mergeBook(contacts, choices);
  if (readOnlyIn(kept, choices)) {
    return { kept: { ...item(kept), book }, deleted: deleted.map(item), groups: rewrittenGroups(kept, deleted, contactGroups, choices) };
  }
  const picks = mergePicks(contacts, choices);
  // Whose properties each field gets: the picked contact's, or of the one field nobody differs in
  // (or only one has), the most recently changed one's that has it
  const source = (field: MergeField) => {
    const pick = picks.find((x) => x.field === field);
    if (pick) {
      return pick.chosen;
    }
    return included(contacts, choices).find((x) => fieldProps(x, field).length > 0);
  };
  const sources = new Map(mergeFields.map((field) => {
    const from = source(field);
    return [field, (typeof from === "string") ? merged.find((x) => contactKey(x) === from) : from];
  }));

  const comp = new ICAL.Component(["vcard", [], []]);
  const version = versionOf(kept.comp);
  // (property groups of the contacts that are another's are renamed, so they don't join)
  const groups = new Set<string>();
  const repeats = new Set<string>();
  const written = new Set<string>();
  let categories: ICAL.Property | undefined;
  let notes: ICAL.Property | undefined;
  for (const contact of merged) {
    const props = contact.comp.getAllProperties();
    const renamed = new Map<string, string>();
    for (const prop of props) {
      const group = prop.getParameter("group") as string | undefined;
      if (group && !renamed.has(group.toLowerCase())) {
        let name = group.toLowerCase();
        for (let i = 1; groups.has(name); i++) {
          name = `item${i}`;
        }
        groups.add(name);
        renamed.set(group.toLowerCase(), name);
      }
    }
    const groupOf = (prop: ICAL.Property) => renamed.get(String(prop.getParameter("group") ?? "").toLowerCase());
    // (a group with a repeated value is left out with it, e.g. the label another app gave it)
    const dropped = new Set<string>();
    const values = props.filter((prop) => repeatable.includes(prop.name) && prop.name !== "categories").filter((prop) => {
      const key = repeatKey(prop);
      if (repeats.has(key)) {
        if (groupOf(prop)) {
          dropped.add(groupOf(prop)!);
        }
        return false;
      }
      repeats.add(key);
      return true;
    });

    for (const prop of props) {
      const field = fieldOf.get(prop.name);
      if (field === "note" && !sources.get("note")) {
        // (the notes joined, once each, as the first note)
        if (!notes) {
          const texts = merged.flatMap((x) => fieldProps(x, "note").map((note) => text(note.getFirstValue())));
          notes = comp.addProperty(copy(prop, undefined, version));
          notes.setValue(texts.filter((x, i) => x && texts.indexOf(x) === i).join("\n\n"));
        }
      } else if (field) {
        if (sources.get(field) === contact) {
          comp.addProperty(copy(prop, groupOf(prop), version));
        }
      } else if (prop.name === "categories") {
        // (all categories of all, once each, as the first property)
        if (!categories) {
          categories = comp.addProperty(copy(prop, groupOf(prop), version));
          const all = merged.flatMap((x) => x.comp.getAllProperties("categories").flatMap((y) => y.getValues().map(text)));
          categories.setValues(all.filter((x, i) => x && all.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i));
        }
      } else if (repeatable.includes(prop.name)) {
        if (values.includes(prop)) {
          comp.addProperty(copy(prop, groupOf(prop), version));
        }
      } else if (own.includes(prop.name)) {
        if (contact === kept) {
          comp.addProperty(copy(prop, groupOf(prop), version));
        }
      } else if (!dropped.has(groupOf(prop) ?? "")) {
        const added = copy(prop, groupOf(prop), version);
        const line = added.toICALString();
        if (!written.has(line)) {
          written.add(line);
          comp.addProperty(added);
        }
      }
    }
  }
  comp.updatePropertyWithValue("prodid", "-//Ciphwren//Ciphwren Desktop//EN");
  comp.updatePropertyWithValue("rev", utcNow());

  return {
    kept: { ...item(kept), vcard: comp.toString(), book },
    deleted: deleted.map(item),
    groups: rewrittenGroups(kept, deleted, contactGroups, choices),
  };
}

// The contacts as they are once a merge waiting for its Undo is written (see pendingDeletes.tsx): the
// merged-away ones left out, the one that stays (and the changed groups) as they'll be. Ones not among
// the contacts (e.g. moved to another address book) are added.
export function mergedView(contacts: ContactType[], merge: MergeResult | undefined): ContactType[] {
  if (!merge) {
    return contacts;
  }
  const keyOf = (x: MergeItem) => `${x.colUid}/${x.itemUid}`;
  const deleted = new Set(merge.deleted.map(keyOf));
  // (a kept contact without vCard isn't changed)
  const changed = new Map([merge.kept, ...merge.groups].filter((x) => x.vcard !== undefined).map((x) => [keyOf(x), x]));
  const parsed = (x: MergeItem & { vcard: string }) => {
    const ret = ContactType.parse(x.vcard);
    ret.collectionUid = x.colUid;
    ret.itemUid = x.itemUid;
    return ret;
  };
  const ret = contacts.filter((x) => !deleted.has(contactKey(x))).map((x) => {
    const item = changed.get(contactKey(x));
    changed.delete(contactKey(x));
    return (item) ? parsed(item) : x;
  });
  return [...ret, ...[...changed.values()].map(parsed)];
}
