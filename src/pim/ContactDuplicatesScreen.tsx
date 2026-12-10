// SPDX-FileCopyrightText: © 2026 Ciphwren Desktop Authors
// SPDX-License-Identifier: GPL-3.0-only

// The possible duplicates among the contacts (of all address books): each group with its contacts side
// by side, one row per field, the rows whose values differ marked. A group said to be "Not the same
// person" is hidden on this device (until a new contact matches it). Merging them keeps one (with every
// value of all of them, and the picked value of each field that differs, in the chosen writable address
// book) and deletes the others; a contact can be left out of it. A contact in a read-only address book
// always stays, as it is, and is never deleted (so it's merged only with contacts that have nothing it
// doesn't); contact groups that listed a deleted contact list the kept one instead (unless they're in
// a read-only address book). The merge is written when its message
// with Undo goes away (see pendingDeletes.tsx), the contacts shown as merged meanwhile.

import * as React from "react";
import * as Etebase from "etebase";
import { ScrollView, StyleSheet, View } from "react-native";
import { Text, TouchableRipple } from "react-native-paper";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useNavigation } from "@react-navigation/native";
import { useDispatch, useSelector } from "react-redux";

import { useCredentials } from "../credentials";
import { StoreState } from "../store";
import { pushMessage, setSettings } from "../store/actions";
import { useSyncGate } from "../SyncGate";
import LoadingIndicator from "../widgets/LoadingIndicator";
import { fonts, useTheme } from "../theme";
import * as C from "../constants";
import { ContactType } from "./pim-types";
import { usePimCollections, usePimItems } from "./data";
import { mergeLater, useMergedContacts } from "../pendingDeletes";
import { CollectionPicker, EmptyState, OptionPicker } from "./widgets";
import { Button } from "./Dialogs";
import { DateFormats, useDateFormats } from "./format";
import { contactFields } from "./historyFields";
import { contactKey, DuplicateGroup, DuplicateKind, findDuplicates, keptContact, mergeBook, mergeContacts, MergeChoices, MergeField, mergePicks, mergeProblem } from "./duplicates";
import { useCollectionInfos } from "./collections";
import { contactName } from "./ContactsScreen";
import { tint } from "./style";

const kindLabels: { [kind in DuplicateKind]: string } = {
  phone: "Same phone number",
  email: "Same email",
  name: "Same name",
};

const fieldLabels: { [field in MergeField]: string } = {
  name: "Name",
  bday: "Birthday",
  anniversary: "Anniversary",
  org: "Organisation",
  title: "Job title",
  photo: "Photo",
  gender: "Gender",
  note: "Note",
};

function Toggle(props: { role: "checkbox" | "radio", label: string, text: string, checked: boolean, disabled?: boolean, onPress: () => void }) {
  const theme = useTheme();
  const icon = (props.role === "radio") ? ((props.checked) ? "radiobox-marked" : "radiobox-blank") : ((props.checked) ? "checkbox-marked" : "checkbox-blank-outline");
  return (
    <TouchableRipple
      accessibilityRole={props.role}
      accessibilityLabel={props.label}
      accessibilityState={{ checked: props.checked, disabled: !!props.disabled }}
      aria-checked={props.checked}
      disabled={props.disabled}
      onPress={props.onPress}
      style={{ borderRadius: 6, paddingVertical: 3, paddingHorizontal: 2, opacity: (props.disabled) ? 0.5 : 1 }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <MaterialCommunityIcons name={icon} size={18} color={(props.checked) ? theme.colors.accent : theme.colors.textMuted} />
        <Text style={{ color: theme.colors.text, fontSize: 13 }}>{props.text}</Text>
      </View>
    </TouchableRipple>
  );
}

// The rows of a group: each field any of them has (in the order the contacts have them), with each
// contact's value of it, and whether they differ
function rowsOf(contacts: ContactType[], fmt: DateFormats) {
  const fields = contacts.map((contact) => new Map((contactFields(contact.toIcal(), fmt) ?? []).map((x) => [x.label, (x.list ?? [x.value ?? ""]).join("\n")])));
  const labels: string[] = [];
  for (const contactLabels of fields) {
    let at = 0;
    for (const label of contactLabels.keys()) {
      const i = labels.indexOf(label);
      if (i < 0) {
        labels.splice(at, 0, label);
        at++;
      } else {
        at = i + 1;
      }
    }
  }
  return labels.map((label) => {
    const values = fields.map((x) => x.get(label) ?? "");
    return { label, values, differs: values.some((x) => x !== values[0]) };
  });
}

// `readOnly`: the address books that can't be written; `contactGroups`: all contact groups there are
function Group(props: { group: DuplicateGroup, readOnly: string[], contactGroups: ContactType[], onDismiss: () => void }) {
  const theme = useTheme();
  const navigation = useNavigation<any>();
  const dispatch = useDispatch();
  const etebase = useCredentials()!;
  const fmt = useDateFormats();
  const books = usePimCollections(C.contactsType);
  const { contacts, kind } = props.group;
  const rows = rowsOf(contacts, fmt);
  const changed = tint(theme.colors.changed, 0.12);
  const [choices, setChoices] = React.useState<MergeChoices>({});
  const [merging, setMerging] = React.useState(false);
  const all = { ...choices, readOnly: props.readOnly };
  const leftOut = choices.leftOut ?? [];
  const kept = keptContact(contacts, all);
  const keptReadOnly = !!kept && props.readOnly.includes(kept.collectionUid!);
  const picks = mergePicks(contacts, all);
  const writable = books.filter((x) => !props.readOnly.includes(x.colUid));
  const nameOf = (key: string) => contactName(contacts.find((x) => contactKey(x) === key)!);
  const bookName = (colUid: string | undefined) => books.find((x) => x.colUid === colUid)?.name;
  const reason = mergeProblem(contacts, all);

  function toggle(contact: ContactType) {
    const key = contactKey(contact);
    setChoices({ ...choices, leftOut: (leftOut.includes(key)) ? leftOut.filter((x) => x !== key) : [...leftOut, key] });
  }

  async function merge() {
    setMerging(true);
    try {
      // (written when the message with Undo goes away; meanwhile they're shown as merged)
      await mergeLater(etebase, mergeContacts(contacts, all, props.contactGroups));
    } catch (e) {
      dispatch(pushMessage({ message: `The contacts couldn't be merged: ${(e as Error).message}`, severity: "error" }) as any);
    }
    setMerging(false);
  }

  return (
    <View testID="duplicate-group" style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
      <Text style={[styles.cardTitle, { color: theme.colors.textMuted }]}>{kindLabels[kind]} · {contacts.length} contacts</Text>
      <ScrollView horizontal contentContainerStyle={{ flexGrow: 1 }}>
        <View style={{ flex: 1 }}>
          <View style={styles.row}>
            <View style={styles.label} />
            {contacts.map((contact) => {
              const included = !leftOut.includes(contactKey(contact));
              return (
                <View key={contactKey(contact)} style={[styles.cell, { gap: 4 }]}>
                  <TouchableRipple
                    accessibilityRole="button"
                    accessibilityLabel={`Contact ${contactName(contact)}`}
                    onPress={() => navigation.navigate("Contact", { colUid: contact.collectionUid, itemUid: contact.itemUid })}
                    style={{ borderRadius: 6 }}
                  >
                    <View>
                      <Text style={{ color: theme.colors.text, fontFamily: fonts.semibold }}>{contactName(contact)}</Text>
                      <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>
                        {bookName(contact.collectionUid)}{(props.readOnly.includes(contact.collectionUid!)) ? " (read-only)" : ""}
                      </Text>
                    </View>
                  </TouchableRipple>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 12 }}>
                    <Toggle role="checkbox" label={`Merge ${contactName(contact)}`} text="Merge" checked={included} onPress={() => toggle(contact)} />
                    <Toggle role="radio" label={`Keep ${contactName(contact)}`} text="Stays" checked={contact === kept}
                      disabled={!included || (keptReadOnly && contact !== kept)}
                      onPress={() => setChoices({ ...choices, kept: contactKey(contact) })} />
                  </View>
                </View>
              );
            })}
          </View>
          {rows.map((row) => (
            <View key={row.label} testID={`duplicate-field-${row.label}`} style={[styles.row, { borderTopColor: theme.colors.divider, borderTopWidth: StyleSheet.hairlineWidth }]}>
              <View style={styles.label}>
                <Text style={{ color: theme.colors.textMuted, fontSize: 13 }}>{row.label}</Text>
                {row.differs && <Text style={[styles.pill, { backgroundColor: tint(theme.colors.changed, 0.16), color: theme.colors.changed }]}>Differs</Text>}
              </View>
              {row.values.map((value, i) => (
                <View key={i} style={[styles.cell, (row.differs) && { backgroundColor: changed }]}>
                  <Text style={{ color: (value) ? theme.colors.text : theme.colors.textMuted, fontSize: 13 }}>{value || "—"}</Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
      {picks.length > 0 && (
        <View style={{ gap: 6 }}>
          <Text style={{ color: theme.colors.textMuted, fontSize: 13 }}>The merged contact gets:</Text>
          {picks.map((pick) => {
            // (each value with whose it is, unless it's their name)
            const options = pick.options.map((x) => {
              const value = (x.text.length > 60) ? `${x.text.slice(0, 60)}…` : x.text;
              return { value: x.key, label: (x.text === nameOf(x.key)) ? value : `${value} (${nameOf(x.key)})` };
            });
            return (
              <View key={pick.field} style={[styles.row, { alignItems: "center" }]}>
                <Text style={[styles.label, { color: theme.colors.textMuted, fontSize: 13 }]}>{fieldLabels[pick.field]}</Text>
                <OptionPicker
                  label={`${fieldLabels[pick.field]} of the merged contact`}
                  options={(pick.field === "note") ? [{ value: "", label: "All notes, joined" }, ...options] : options}
                  value={pick.chosen ?? ""}
                  onChange={(value) => setChoices({ ...choices, picks: { ...choices.picks, [pick.field]: value || undefined } })}
                  style={{ flex: 1, maxWidth: 480 }}
                />
              </View>
            );
          })}
        </View>
      )}
      {kept && !reason && (keptReadOnly ? (
        <Text testID="duplicate-read-only" style={{ color: theme.colors.textMuted, fontSize: 13 }}>
          {contactName(kept)} is in the read-only address book {bookName(kept.collectionUid)}, so it stays as it is: the others,
          which have nothing it doesn't, are deleted.
        </Text>
      ) : (writable.length > 1) && (
        <View style={[styles.row, { alignItems: "center" }]}>
          <Text style={[styles.label, { color: theme.colors.textMuted, fontSize: 13 }]}>Address book</Text>
          <View style={{ flex: 1, maxWidth: 480 }}>
            <CollectionPicker label="Address book of the merged contact" collections={writable} value={mergeBook(contacts, all)}
              onChange={(book) => setChoices({ ...choices, book })} />
          </View>
        </View>
      ))}
      <View style={styles.actions}>
        {reason && <Text style={{ flex: 1, color: theme.colors.textMuted, fontSize: 13 }}>{reason}</Text>}
        <Button label="Not the same person" icon="account-cancel-outline" onPress={props.onDismiss} />
        <Button label="Merge" icon="call-merge" primary disabled={!!reason || merging} onPress={merge} />
      </View>
    </View>
  );
}

export default function ContactDuplicatesScreen() {
  const etebase = useCredentials()!;
  const syncGate = useSyncGate();
  const contacts = useMergedContacts(usePimItems(etebase, C.contactsType, ContactType.parse));
  const dismissed = useSelector((state: StoreState) => state.settings.dismissedDuplicates);
  const dispatch = useDispatch();
  const groups = React.useMemo(() => findDuplicates(contacts ?? [], dismissed), [contacts, dismissed]);
  const contactGroups = React.useMemo(() => (contacts ?? []).filter((x) => x.group), [contacts]);
  const infos = useCollectionInfos(etebase);
  const readOnly = React.useMemo(() => infos.filter((x) => x.kind === "contacts" && x.accessLevel === Etebase.CollectionAccessLevel.ReadOnly)
    .map((x) => x.colUid), [infos]);

  function dismiss(group: DuplicateGroup) {
    dispatch(setSettings({ dismissedDuplicates: [...dismissed ?? [], group.contacts.map((x) => x.uid)] }) as any);
  }

  if (syncGate) {
    return syncGate;
  }
  if (!contacts) {
    return <LoadingIndicator />;
  }
  if (groups.length === 0) {
    return <EmptyState icon="account-check-outline" title="No possible duplicates" text="No contacts share a phone number, an email or a name." />;
  }
  return (
    <ScrollView>
      <View style={styles.page}>
        {groups.map((group) => (
          <Group key={group.contacts.map(contactKey).join(" ")} group={group} readOnly={readOnly} contactGroups={contactGroups}
            onDismiss={() => dismiss(group)} />
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: {
    width: "100%",
    maxWidth: 1100,
    alignSelf: "center",
    padding: 20,
    gap: 16,
  },
  actions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    gap: 10,
  },
  card: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 16,
    gap: 10,
  },
  cardTitle: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    letterSpacing: 0.7,
    textTransform: "uppercase",
  },
  row: {
    flexDirection: "row",
  },
  label: {
    width: 120,
    paddingVertical: 8,
    paddingRight: 8,
    gap: 4,
    alignItems: "flex-start",
  },
  cell: {
    flex: 1,
    minWidth: 200,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  pill: {
    fontSize: 11,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 1,
    overflow: "hidden",
  },
});
