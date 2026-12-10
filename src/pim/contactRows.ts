// SPDX-FileCopyrightText: © 2026 Ciphwren Desktop Authors
// SPDX-License-Identifier: GPL-3.0-only

// The phone numbers, emails and addresses of a contact as the contact editor shows them: a row for
// each, with its type, and what saving the rows changes in the vCard. Only what was changed in a row
// is written; the rest of the property (its other parameters, e.g. PREF, and its group) and the
// properties the editor doesn't show stay as they are. And the values of a contact as the other
// screens show them.

import ICAL from "ical.js";

import { ContactType } from "./pim-types";

export type RowProperty = "tel" | "email" | "adr";

export interface ContactRow {
  // Which of the contact's properties of the kind it is (by their order), none for a new one
  index?: number;
  // The value's parts: one for phones and emails; seven for addresses (post office box, extended
  // address, street, city, region, postal code, country)
  value: string[];
  // The types that tell what it is, e.g. "cell", "work" or "fax,work" ("" for none)
  type: string;
}

// Types that don't tell one value from another (e.g. "voice" for a phone, "internet" for an email),
// which the type of a row leaves out and changing it keeps
const attributes = ["pref", "voice", "internet", "x-internet"];

function typesOf(prop: ICAL.Property): string[] {
  const type = prop.getParameter("type") as string | string[] | undefined;
  return ((Array.isArray(type)) ? type : (type) ? [type] : []).flatMap((x) => String(x).split(",")).map((x) => x.trim()).filter((x) => x);
}

function rowType(types: string[]) {
  return types.map((x) => x.toLowerCase()).filter((x) => !attributes.includes(x)).sort().join(",");
}

// The text of a value, or of a part of an address (which can be a list itself)
function text(value: unknown): string {
  if (Array.isArray(value)) {
    return value.map(text).filter((x) => x).join(", ");
  }
  return String(value ?? "").trim();
}

function rowValue(name: RowProperty, prop: ICAL.Property) {
  const value = prop.getFirstValue();
  if (name === "adr") {
    const parts = (Array.isArray(value)) ? value : [value];
    return Array.from({ length: 7 }, (_x, i) => text(parts[i]));
  }
  return [text(value).replace(/^tel:/, "")];
}

export function contactRows(contact: ContactType, name: RowProperty): ContactRow[] {
  return contact.comp.getAllProperties(name).map((prop, index) => ({ index, value: rowValue(name, prop), type: rowType(typesOf(prop)) }));
}

// The values of a property of a contact as the screens show them (e.g. each of their phone numbers,
// an address as one line), with their types; a property in a group (e.g. "item1.TEL") is one too
export function contactValues(contact: ContactType, name: string): { value: string, type?: string }[] {
  return contact.comp.getAllProperties(name).map((prop) => {
    let value = prop.getFirstValue();
    if (Array.isArray(value)) {
      // (e.g. addresses: post office box, extended, street, city, region, code, country)
      value = value.filter((x) => x).join(", ");
    } else if (value && (typeof value === "object")) {
      value = value.toString();
    }
    const type = prop.getParameter("type");
    return { value: String(value ?? "").replace(/^tel:/, "").trim(), type: (Array.isArray(type)) ? type.join(", ") : type };
  }).filter((x) => x.value);
}

// Writes the rows to the contact (as the editor shows them, in order): changed rows change their
// property, the ones gone are removed, new ones are added. Rows with nothing in them are left out.
export function applyContactRows(contact: ContactType, name: RowProperty, rows: ContactRow[]) {
  const comp = contact.comp;
  const props = comp.getAllProperties(name);
  // (vCards before 4.0 have their types in capitals)
  const capitals = String(comp.getFirstPropertyValue("version")) !== "4.0";
  const shown = rows.filter((row) => row.value.some((x) => x.trim()));
  const setType = (prop: ICAL.Property, kept: string[], type: string) => {
    const types = [...kept, ...type.split(",").filter((x) => x).map((x) => (capitals) ? x.toUpperCase() : x)];
    if (types.length > 0) {
      prop.setParameter("type", types);
    } else {
      prop.removeParameter("type");
    }
  };

  props.forEach((prop, index) => {
    const row = shown.find((x) => x.index === index);
    if (!row) {
      comp.removeProperty(prop);
      return;
    }
    const before = rowValue(name, prop);
    const value = row.value.map((x) => x.trim());
    if (value.some((x, i) => x !== before[i])) {
      const raw = prop.getFirstValue();
      if (name === "adr") {
        // (parts that weren't changed are kept as they were, e.g. a list of streets)
        const parts = (Array.isArray(raw)) ? raw : [raw];
        prop.setValue(value.map((x, i) => (x === before[i]) ? (parts[i] ?? "") : x));
      } else {
        // (a phone number written as a link stays one, which has no spaces)
        prop.setValue((String(raw).startsWith("tel:")) ? `tel:${value[0].replace(/\s+/g, "-")}` : value[0]);
      }
    }
    const types = typesOf(prop);
    if (row.type !== rowType(types)) {
      setType(prop, types.filter((x) => attributes.includes(x.toLowerCase())), row.type);
    }
  });

  for (const row of shown) {
    if ((row.index === undefined) || !props[row.index]) {
      const value = row.value.map((x) => x.trim());
      const prop = comp.addPropertyWithValue(name, (name === "adr") ? value : value[0]);
      setType(prop, [], row.type);
    }
  }
}

// The types the editor offers for each, with their names; a contact's other types are shown as they
// are (e.g. "x-custom")
export const rowTypes: { [name in RowProperty]: { type: string, label: string }[] } = {
  tel: [
    { type: "cell", label: "Mobile" },
    { type: "home", label: "Home" },
    { type: "work", label: "Work" },
    { type: "cell,work", label: "Work mobile" },
    { type: "fax,home", label: "Home fax" },
    { type: "fax,work", label: "Work fax" },
    { type: "pager", label: "Pager" },
    { type: "", label: "Other" },
  ],
  email: [
    { type: "home", label: "Home" },
    { type: "work", label: "Work" },
    { type: "", label: "Other" },
  ],
  adr: [
    { type: "home", label: "Home" },
    { type: "work", label: "Work" },
    { type: "", label: "Other" },
  ],
};
