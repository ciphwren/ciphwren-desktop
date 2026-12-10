// SPDX-FileCopyrightText: © 2019 EteSync Authors
// SPDX-License-Identifier: GPL-3.0-only

// The possible duplicates among the contacts (of all address books): each group with its contacts side
// by side, one row per field, the rows whose values differ marked. A group said to be "Not the same
// person" is hidden on this device (until a new contact matches it).

import * as React from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Text, TouchableRipple } from "react-native-paper";
import { useNavigation } from "@react-navigation/native";
import { useDispatch, useSelector } from "react-redux";

import { useCredentials } from "../credentials";
import { StoreState } from "../store";
import { setSettings } from "../store/actions";
import { useSyncGate } from "../SyncGate";
import LoadingIndicator from "../widgets/LoadingIndicator";
import { fonts, useTheme } from "../theme";
import * as C from "../constants";
import { ContactType } from "./pim-types";
import { usePimCollections, usePimItems } from "./data";
import { EmptyState } from "./widgets";
import { Button } from "./Dialogs";
import { DateFormats, useDateFormats } from "./format";
import { contactFields } from "./historyFields";
import { DuplicateGroup, DuplicateKind, findDuplicates } from "./duplicates";
import { contactName } from "./ContactsScreen";
import { tint } from "./style";

const kindLabels: { [kind in DuplicateKind]: string } = {
  phone: "Same phone number",
  email: "Same email",
  name: "Same name",
};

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

function Group(props: { group: DuplicateGroup, onDismiss: () => void }) {
  const theme = useTheme();
  const navigation = useNavigation<any>();
  const fmt = useDateFormats();
  const books = usePimCollections(C.contactsType);
  const { contacts, kind } = props.group;
  const rows = rowsOf(contacts, fmt);
  const changed = tint(theme.colors.changed, 0.12);

  return (
    <View testID="duplicate-group" style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
      <Text style={[styles.cardTitle, { color: theme.colors.textMuted }]}>{kindLabels[kind]} · {contacts.length} contacts</Text>
      <ScrollView horizontal contentContainerStyle={{ flexGrow: 1 }}>
        <View style={{ flex: 1 }}>
          <View style={styles.row}>
            <View style={styles.label} />
            {contacts.map((contact) => (
              <TouchableRipple
                key={`${contact.collectionUid}/${contact.itemUid}`}
                accessibilityRole="button"
                accessibilityLabel={`Contact ${contactName(contact)}`}
                onPress={() => navigation.navigate("Contact", { colUid: contact.collectionUid, itemUid: contact.itemUid })}
                style={styles.cell}
              >
                <View>
                  <Text style={{ color: theme.colors.text, fontFamily: fonts.semibold }}>{contactName(contact)}</Text>
                  <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>{books.find((x) => x.colUid === contact.collectionUid)?.name}</Text>
                </View>
              </TouchableRipple>
            ))}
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
      <View style={styles.actions}>
        <Button label="Not the same person" icon="account-cancel-outline" onPress={props.onDismiss} />
      </View>
    </View>
  );
}

export default function ContactDuplicatesScreen() {
  const etebase = useCredentials()!;
  const syncGate = useSyncGate();
  const contacts = usePimItems(etebase, C.contactsType, ContactType.parse);
  const dismissed = useSelector((state: StoreState) => state.settings.dismissedDuplicates);
  const dispatch = useDispatch();
  const groups = React.useMemo(() => findDuplicates(contacts ?? [], dismissed), [contacts, dismissed]);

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
    return <EmptyState icon="account-check-outline" title="No possible duplicates" text="No contacts share a phone number or an email." />;
  }
  return (
    <ScrollView>
      <View style={styles.page}>
        {groups.map((group) => (
          <Group key={group.contacts.map((x) => `${x.collectionUid}/${x.itemUid}`).join(" ")} group={group} onDismiss={() => dismiss(group)} />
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
