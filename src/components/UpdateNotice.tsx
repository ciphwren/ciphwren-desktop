// SPDX-FileCopyrightText: © 2019 EteSync Authors
// SPDX-License-Identifier: GPL-3.0-only

// A quiet notice (no dialog, it doesn't take the focus) about new versions: first whether to check for
// them once a day (asked once), then, when a newer release is out, its version with the release notes,
// the command that updates the app, and ways to put it off for a few days or dismiss it for that version.

import { Linking, StyleSheet, View } from "react-native";
import { Button, Text } from "react-native-paper";
import { useDispatch, useSelector } from "react-redux";

import { StoreState } from "../store";
import { pushMessage, setSettings } from "../store/actions";
import { useUpdateCheck } from "../updateCheck";
import * as C from "../constants";
import { useTheme } from "../theme";

// How long "Later" hides the notice of a version
const laterFor = 3 * 24 * 3600 * 1000;

export default function UpdateNotice(props: { ask?: boolean }) {
  const dispatch = useDispatch();
  const theme = useTheme();
  const checkUpdates = useSelector((state: StoreState) => state.settings.checkUpdates);
  const dismissed = useSelector((state: StoreState) => state.settings.dismissedUpdate);
  const later = useSelector((state: StoreState) => state.settings.laterUpdate);
  const { available, newer } = useUpdateCheck();

  if (!available) {
    return null;
  }
  const box = [styles.box, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }];
  const button = { compact: true, textColor: theme.colors.accentText, labelStyle: styles.buttonLabel };

  if ((checkUpdates === undefined) && props.ask) {
    return (
      <View style={box} testID="update-ask">
        <Text style={[styles.text, { color: theme.colors.textBody }]}>Check for new versions of {C.appName} once a day? (It asks GitHub, like the installer.)</Text>
        <View style={styles.buttons}>
          <Button {...button} onPress={() => dispatch(setSettings({ checkUpdates: true }) as any)}>Check daily</Button>
          <Button {...button} textColor={theme.colors.textMuted} onPress={() => dispatch(setSettings({ checkUpdates: false }) as any)}>No thanks</Button>
        </View>
      </View>
    );
  }
  // (the notice is drawn again when the check is asked again, every few hours, so it comes back)
  if (!newer || (dismissed === newer) || ((later?.version === newer) && (Date.now() < later.until))) {
    return null;
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(C.updateCommand);
      dispatch(pushMessage({ message: `Copied the command: run it in ${C.updateCommand.startsWith("irm") ? "PowerShell" : "a terminal"} to update`, severity: "success" }) as any);
    } catch (e) {
      dispatch(pushMessage({ message: `The command couldn't be copied: ${C.updateCommand}`, severity: "error" }) as any);
    }
  }

  return (
    <View style={box} testID="update-notice">
      <Text style={[styles.text, { color: theme.colors.textBody }]}>{C.appName} {newer} is out</Text>
      <View style={styles.buttons}>
        <Button {...button} onPress={() => Linking.openURL(C.releaseNotes(newer))}>What's new</Button>
        <Button {...button} onPress={copy}>Copy update command</Button>
        <Button {...button} textColor={theme.colors.textMuted} onPress={() => dispatch(setSettings({ laterUpdate: { version: newer, until: Date.now() + laterFor } }) as any)}>Later</Button>
        <Button {...button} textColor={theme.colors.textMuted} onPress={() => dispatch(setSettings({ dismissedUpdate: newer }) as any)}>Dismiss</Button>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 2,
    marginHorizontal: 10,
    marginVertical: 6,
  },
  text: {
    fontSize: 13,
  },
  buttons: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginLeft: -8,
  },
  buttonLabel: {
    fontSize: 12,
    marginHorizontal: 8,
  },
});
