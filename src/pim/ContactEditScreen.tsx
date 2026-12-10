// SPDX-FileCopyrightText: © 2017 EteSync Authors
// SPDX-License-Identifier: AGPL-3.0-only

// Changes the details of a contact: its name, every phone number, email and address (each with its
// type, `contactRows.ts`), its organization and note. Everything else in the vCard is kept as it is.

import * as React from "react";
import { ScrollView, View } from "react-native";
import { HelperText, IconButton, Text, TouchableRipple } from "react-native-paper";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useDispatch } from "react-redux";
import { RouteProp, useNavigation } from "@react-navigation/native";
import ICAL from "ical.js";
import * as uuid from "uuid";

import { useCredentials } from "../credentials";
import { useSyncGate } from "../SyncGate";
import { pushMessage } from "../store/actions";
import { RootStackParamList } from "../RootStackParamList";
import { goUp } from "../navigation";
import { useTheme } from "../theme";
import LoadingIndicator from "../widgets/LoadingIndicator";
import NotFound from "../widgets/NotFound";
import ConfirmationDialog from "../widgets/ConfirmationDialog";
import AppbarAction from "../widgets/AppbarAction";
import * as C from "../constants";
import { ContactType, utcNow } from "./pim-types";
import { deletePimItem, savePimItem, usePimCollections, usePimItems } from "./data";
import { applyContactRows, ContactRow, contactRows, RowProperty, rowTypes } from "./contactRows";
import { AccentButton, CollectionPicker, Field, FieldInput, OptionPicker, pimStyles } from "./widgets";
import { contactName } from "./ContactsScreen";
import { useMergedContacts, writePendingMerge } from "../pendingDeletes";

interface PropsType {
  route: RouteProp<RootStackParamList, "ContactEdit">;
}

// The values a contact can have several of, with the type a new one gets
const lists: { prop: RowProperty, label: string, newType: string }[] = [
  { prop: "tel", label: "Phone", newType: "cell" },
  { prop: "email", label: "Email", newType: "home" },
  { prop: "adr", label: "Address", newType: "home" },
];

type Rows = { [prop in RowProperty]: ContactRow[] };

// The parts of an address the editor shows, in its order (the post office box and the extended
// address are kept as they are)
const addressParts = [
  { part: 2, label: "Street" },
  { part: 3, label: "City" },
  { part: 5, label: "Postal code" },
  { part: 4, label: "Region" },
  { part: 6, label: "Country" },
];

const fields = [
  { prop: "org", label: "Organization" },
  { prop: "note", label: "Note" },
];

function firstValue(contact: ContactType | undefined, prop: string) {
  const value = contact?.comp.getFirstPropertyValue(prop);
  return (Array.isArray(value)) ? value.join(" ") : String(value ?? "");
}

function newRow(prop: RowProperty, type: string): ContactRow {
  return { value: Array.from({ length: (prop === "adr") ? 7 : 1 }, () => ""), type };
}

// The rows of a contact (an empty phone and email when it has none, to type one in)
function rowsOf(contact: ContactType | undefined) {
  return Object.fromEntries(lists.map(({ prop, newType }) => {
    const rows = (contact) ? contactRows(contact, prop) : [];
    return [prop, (rows.length === 0 && prop !== "adr") ? [newRow(prop, newType)] : rows];
  })) as Rows;
}

// The phone numbers (or emails, or addresses) of the contact, each with its type, and a button to add one
function RowsField(props: { prop: RowProperty, label: string, newType: string, rows: ContactRow[], onChange: (rows: ContactRow[]) => void }) {
  const theme = useTheme();
  const { prop, rows } = props;
  const change = (i: number, row: ContactRow) => props.onChange(rows.map((x, j) => (j === i) ? row : x));
  const setPart = (i: number, part: number, text: string) => change(i, { ...rows[i], value: rows[i].value.map((x, j) => (j === part) ? text : x) });

  return (
    <Field label={props.label}>
      <View style={{ gap: 8 }}>
        {rows.map((row, i) => {
          // (the first is "Phone", the next "Phone 2", and so on)
          const label = (i === 0) ? props.label : `${props.label} ${i + 1}`;
          const options = rowTypes[prop].map((x) => ({ value: x.type, label: x.label }));
          if (!options.some((x) => x.value === row.type)) {
            options.push({ value: row.type, label: row.type.split(",").join(", ") });
          }
          const typePicker = <OptionPicker label={`${label} type`} options={options} value={row.type} onChange={(type) => change(i, { ...row, type })} style={{ width: 140 }} />;
          const remove = (
            <IconButton icon="close" size={18} accessibilityLabel={`Remove ${label.toLowerCase()}`} iconColor={theme.colors.textSecondary} containerColor="transparent"
              onPress={() => props.onChange(rows.filter((_x, j) => j !== i))} style={{ margin: 0 }} />
          );
          const input = (part: number, partLabel: string, style?: object) => (
            <FieldInput
              key={part}
              value={row.value[part]}
              onChangeText={(x) => setPart(i, part, x)}
              accessibilityLabel={(prop === "adr") ? `${label} ${partLabel.toLowerCase()}` : label}
              placeholder={partLabel}
              inputMode={(prop === "tel") ? "tel" : (prop === "email") ? "email" : undefined}
              style={[{ flex: 1 }, style]}
            />
          );
          if (prop !== "adr") {
            return (
              <View key={i} style={[pimStyles.row, { gap: 8, alignItems: "center" }]}>
                {typePicker}
                {input(0, props.label)}
                {remove}
              </View>
            );
          }
          const [street, city, code, region, country] = addressParts;
          return (
            <View key={i} style={{ gap: 6 }} testID="contact-address">
              <View style={[pimStyles.row, { alignItems: "center", justifyContent: "space-between" }]}>
                {typePicker}
                {remove}
              </View>
              {input(street.part, street.label)}
              <View style={[pimStyles.row, { gap: 8 }]}>
                {input(city.part, city.label, { flex: 2 })}
                {input(code.part, code.label)}
              </View>
              <View style={[pimStyles.row, { gap: 8 }]}>
                {input(region.part, region.label)}
                {input(country.part, country.label)}
              </View>
            </View>
          );
        })}
        <TouchableRipple
          accessibilityRole="button"
          accessibilityLabel={`Add ${props.label.toLowerCase()}`}
          onPress={() => props.onChange([...rows, newRow(prop, props.newType)])}
          style={{ alignSelf: "flex-start", borderRadius: 8, paddingVertical: 4, paddingHorizontal: 2 }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <MaterialCommunityIcons name="plus" size={16} color={theme.colors.accentText} />
            <Text style={{ fontSize: 13, color: theme.colors.accentText }}>Add {props.label.toLowerCase()}</Text>
          </View>
        </TouchableRipple>
      </View>
    </Field>
  );
}

export default function ContactEditScreen(props: PropsType) {
  const { colUid, itemUid } = props.route.params ?? {};
  const navigation = useNavigation<any>();
  const dispatch = useDispatch();
  const etebase = useCredentials()!;
  const syncGate = useSyncGate();
  const books = usePimCollections(C.contactsType);
  // (a merge waiting for its Undo is written before the contact is saved or deleted, so it's edited as
  // it'll be)
  const contacts = useMergedContacts(usePimItems(etebase, C.contactsType, ContactType.parse));
  const found = (itemUid) ? contacts?.find((x) => (x.itemUid === itemUid) && (x.collectionUid === colUid)) : undefined;

  const [loaded, setLoaded] = React.useState(false);
  // The contact as it was opened: the rows are its properties, by their order, so saving changes it
  const [existing, setExisting] = React.useState<ContactType>();
  const [name, setName] = React.useState("");
  const [book, setBook] = React.useState<string>();
  const [rows, setRows] = React.useState<Rows>(() => rowsOf(undefined));
  const [values, setValues] = React.useState<{ [prop: string]: string }>({});
  const [error, setError] = React.useState<string>();
  const [deleteShown, setDeleteShown] = React.useState(false);

  React.useEffect(() => {
    if (loaded || !contacts) {
      return;
    }
    setBook(found?.collectionUid ?? colUid ?? books[0]?.colUid);
    if (found) {
      setExisting(found);
      setName(found.fn ?? "");
      setRows(rowsOf(found));
      setValues(Object.fromEntries(fields.map(({ prop }) => [prop, firstValue(found, prop)])));
    }
    setLoaded(true);
  }, [contacts, found, loaded]);

  React.useEffect(() => {
    navigation.setOptions({
      title: (itemUid) ? "Edit Contact" : "New Contact",
      headerRight: () => (itemUid) ? (
        <View style={{ flexDirection: "row" }}>
          <AppbarAction icon="history" accessibilityLabel="History" onPress={() => navigation.navigate("ItemHistory", { colUid, itemUid })} />
          <AppbarAction icon="delete" accessibilityLabel="Delete" onPress={() => setDeleteShown(true)} />
        </View>
      ) : null,
    });
  }, [itemUid]);

  if (syncGate) {
    return syncGate;
  }
  if (!contacts || !loaded) {
    return <LoadingIndicator />;
  }
  if (itemUid && !existing) {
    return <NotFound />;
  }

  async function save() {
    if (!book) {
      setError("Choose an address book");
      return;
    }
    if (!name.trim()) {
      setError("The contact needs a name");
      return;
    }

    let contact: ContactType;
    if (existing) {
      contact = existing.clone();
      contact.collectionUid = existing.collectionUid;
      contact.itemUid = existing.itemUid;
    } else {
      contact = new ContactType(new ICAL.Component(["vcard", [], []]));
      contact.comp.updatePropertyWithValue("version", "4.0");
      contact.uid = uuid.v4();
    }
    const comp = contact.comp;
    comp.updatePropertyWithValue("prodid", "-//Ciphwren//Ciphwren Desktop//EN");
    comp.updatePropertyWithValue("rev", utcNow());
    if (name.trim() !== existing?.fn) {
      comp.updatePropertyWithValue("fn", name.trim());
      // The structured name: last name, first name, middle name(s), prefix, suffix
      const parts = name.trim().split(/\s+/);
      const last = (parts.length > 1) ? parts.pop()! : "";
      comp.updatePropertyWithValue("n", [last, parts.join(" "), "", "", ""]);
    }
    for (const { prop } of lists) {
      applyContactRows(contact, prop, rows[prop]);
    }
    for (const { prop } of fields) {
      const value = (values[prop] ?? "").trim();
      const property = comp.getFirstProperty(prop);
      if (value === firstValue(existing, prop)) {
        continue;
      } else if (!value) {
        if (property) {
          comp.removeProperty(property);
        }
      } else if (property) {
        property.setValue((prop === "org") ? [value] as any : value);
      } else {
        comp.addPropertyWithValue(prop, (prop === "org") ? [value] as any : value);
      }
    }

    try {
      await writePendingMerge(etebase);
      await savePimItem(etebase, book, contact);
      dispatch(pushMessage({ message: (existing) ? "Contact saved" : "Contact created", severity: "success" }) as any);
      goUp(navigation, props.route);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function remove() {
    setDeleteShown(false);
    await writePendingMerge(etebase);
    await deletePimItem(etebase, existing!);
    dispatch(pushMessage({ message: "Contact deleted", severity: "success" }) as any);
    navigation.navigate("Contacts");
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled">
      <View style={pimStyles.form}>
        <Field label="Name">
          <FieldInput autoFocus={!existing} value={name} onChangeText={setName} accessibilityLabel="Name" />
        </Field>
        <Field label="Address book">
          <CollectionPicker label="Address book" collections={books} value={book} onChange={setBook} />
        </Field>
        {lists.map(({ prop, label, newType }) => (
          <RowsField key={prop} prop={prop} label={label} newType={newType} rows={rows[prop]} onChange={(x) => setRows({ ...rows, [prop]: x })} />
        ))}
        {fields.map(({ prop, label }) => (
          <Field key={prop} label={label}>
            <FieldInput
              value={values[prop] ?? ""}
              onChangeText={(x) => setValues({ ...values, [prop]: x })}
              accessibilityLabel={label}
              multiline={prop === "note"}
              style={(prop === "note") ? { minHeight: 90, textAlignVertical: "top" } : undefined}
            />
          </Field>
        ))}
        <HelperText type="error" visible={!!error}>{error}</HelperText>
        <AccentButton label="Save" onPress={save} style={{ alignSelf: "flex-end" }} />
      </View>
      <ConfirmationDialog
        title="Delete Contact"
        visible={deleteShown}
        onOk={remove}
        onCancel={() => setDeleteShown(false)}
      >
        <Text>Delete "{existing && contactName(existing)}"?</Text>
      </ConfirmationDialog>
    </ScrollView>
  );
}
