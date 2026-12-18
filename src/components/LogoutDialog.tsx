// SPDX-FileCopyrightText: © 2019 EteSync Authors
// SPDX-License-Identifier: GPL-3.0-only

import { Paragraph } from "react-native-paper";

import { persistor } from "../store";
import { logout } from "../store/actions";
import { resetNoteIndex } from "../search";

import ConfirmationDialog from "../widgets/ConfirmationDialog";

import { useCredentials } from "../credentials";
import { useDispatch } from "react-redux";

export default function LogoutDialog(props: { visible: boolean, onDismiss: (loggedOut: boolean) => void }) {
  const dispatch = useDispatch();
  const etebase = useCredentials()!;

  return (
    <ConfirmationDialog
      key={props.visible.toString()}
      title="Are you sure?"
      visible={props.visible}
      onOk={async () => {
        // Here we log out regardless if we actually have an etesync
        dispatch(logout(etebase) as any);
        resetNoteIndex();

        persistor.persist();
        // (written before the app is reloaded, which would drop the writes still waiting, and so
        // still be logged in)
        await persistor.flush();

        props.onDismiss(true);
      }}
      onCancel={() => props.onDismiss(false)}
    >
      <Paragraph>
        Are you sure you would like to log out?
        Logging out will remove your account and all of its data from your device, and unsynced changes WILL be lost.
      </Paragraph>
    </ConfirmationDialog>
  );
}
