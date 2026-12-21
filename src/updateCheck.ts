// SPDX-FileCopyrightText: © 2019 EteSync Authors
// SPDX-License-Identifier: GPL-3.0-only

// Whether a newer release is out. The local server (desktop/serve.py, /latest-version) finds the
// latest release's version, so the page only talks to it; it does so only when the user said yes
// (settings.checkUpdates). Builds without such a server (development, the Flatpak) and versions that
// aren't X.Y.Z (development builds, local builds like 0.3.2-4-gabc) never show anything.

import * as React from "react";
import { Platform } from "react-native";
import { useSelector } from "react-redux";

import { StoreState } from "./store";
import { useAppVersion } from "./appVersion";

const releaseVersion = /^\d+\.\d+\.\d+$/;

// Whether latest is a newer release than current (both X.Y.Z, else false)
export function isNewer(latest: string | null | undefined, current: string | null | undefined) {
  if (!latest || !current || !releaseVersion.test(latest) || !releaseVersion.test(current)) {
    return false;
  }
  const a = latest.split(".").map(Number);
  const b = current.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) {
      return a[i] > b[i];
    }
  }
  return false;
}

// The local server's answer: undefined when it has no /latest-version (or can't be reached), else the
// latest version (null when it isn't known). Offline: only what it found already, it fetches nothing.
export async function fetchLatestVersion(offline: boolean): Promise<string | null | undefined> {
  try {
    const response = await fetch("/latest-version" + ((offline) ? "?offline=1" : ""), { cache: "no-store", headers: { "X-Ciphwren-Request": "version" } });
    if (!response.ok) {
      return undefined;
    }
    const latest = (await response.json())?.latest;
    return (typeof latest === "string") ? latest : null;
  } catch (e) {
    return undefined;
  }
}

// How often the app asks the local server again (which itself looks once a day)
const askEvery = 3 * 3600 * 1000;

// Shared by every screen that shows it, so they ask once
let asked: { at: number, offline: boolean, answer: Promise<string | null | undefined> } | undefined;

// (again: the interval's tick, which mustn't find the answer it made itself still fresh)
function ask(offline: boolean, again = false) {
  if (!asked || (Date.now() - asked.at > ((again) ? askEvery / 2 : askEvery)) || (asked.offline && !offline)) {
    asked = { at: Date.now(), offline, answer: fetchLatestVersion(offline) };
  }
  return asked.answer;
}

// For the tests
export function forgetAnswer() {
  asked = undefined;
}

export interface UpdateCheck {
  // Whether this build can check (a release, served by a server that can)
  available: boolean;
  // A newer release's version, when checking is on and one is out
  newer?: string;
}

export function useUpdateCheck(): UpdateCheck {
  const version = useAppVersion();
  const enabled = useSelector((state: StoreState) => state.settings.checkUpdates) === true;
  const [answer, setAnswer] = React.useState<{ available: boolean, latest?: string | null }>({ available: false });
  const release = (Platform.OS === "web") && releaseVersion.test(version);

  React.useEffect(() => {
    if (!release) {
      return undefined;
    }
    let mounted = true;
    const update = (again = false) => ask(!enabled, again).then((x) => mounted && setAnswer({ available: x !== undefined, latest: x }));
    update();
    const interval = (enabled) ? setInterval(() => update(true), askEvery) : undefined;
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, [release, enabled]);

  return {
    available: release && answer.available,
    newer: (enabled && isNewer(answer.latest, version)) ? answer.latest! : undefined,
  };
}
