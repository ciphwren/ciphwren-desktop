// SPDX-FileCopyrightText: © 2019 EteSync Authors
// SPDX-License-Identifier: GPL-3.0-only

// Possible duplicates: contact items that may be the same person, found by what they share. The
// rules only (contacts in, groups out), without the app around them.

import { ContactType } from "./pim-types";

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
