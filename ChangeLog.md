# Changelog
*NOTE:* may be removed in the future in favor of the fastlane changelog.

## Unreleased
* The app keeps its data in the browser's IndexedDB instead of its local storage, which held only about 5 MB: large accounts are no longer cut short, and saving doesn't hold up the window. The data of earlier versions is moved over on the first start
* The app uses the Ciphwren server (api.ciphwren.com) by default; your own server can be set under "Advanced settings" when logging in or signing up
* Signing up with the default server opens the sign-up page on ciphwren.com (an own server still signs up in the app)
* Links to the website, www.ciphwren.com, and its FAQ
* The contact editor shows and edits every phone number, email and address of a contact, each with its type (it showed only the first phone and email)
* Possible duplicate contacts: contacts that share a phone number or an email, or have the same name, are listed together above the contacts, side by side, and can be merged into one that keeps every value of all of them (with Undo), or marked "Not the same person"
* Importing a `.vcf` says how many of its contacts may already be there, with a link to the possible duplicates
* The source code link points at the new home of the project, github.com/ciphwren/ciphwren-desktop
* Logging out while a note is open no longer ends on the "Something went wrong!" screen
* Keyboard shortcuts for the formatting bar in the note editor (Ctrl+B bold, Ctrl+I italic, …), and "`" puts the selected text in code
* Text pasted with its formatting (from a web page or a document) is put in the note as Markdown
* A right click on a note in the notes column pins or unpins it
* Logging in again after the account was deleted and made again on the server (same name) no longer crashes: the device's data of the old account is removed and the new one's synced
* Pinned notes are shown one per row, as wide as the other notes (two per row is still a button away)
* Escape closes dialogs, such as the keyboard shortcuts list
* "Logout & Reload" (and "Enable Logging & Reload") on the error screen save the change before reloading, instead of sometimes coming back logged in
* Code in notes stands out more in the viewer: a darker background, a border around code blocks, and inline code in its own color
* Text copied from the note viewer keeps its formatting but not the theme's colours (it was pasted elsewhere as light text on a dark background), and Ctrl+A in the viewer selects the note's text instead of the whole page
* The Ciphwren brand: its colours (teal on the light theme, cyan on deep navy on the dark one), Inter instead of IBM Plex Sans, and the bird as the app's logo, its icon in the applications menu and its tab icon
* A task of high priority is marked in red and one of medium priority in amber (they were orange and yellow), and so are a password that is too short and one that is okay when signing up
* A right click on a task has "Edit" and "Delete"
* A note written to do so can no longer make the viewer take very long to show it (markdown-it 14.3.3)
* Searching notes reads them once, and only when you search; logging out forgets them, and a note that can't be read is skipped instead of stopping the search
* The navigation follows the app's theme colours
* The notes column of wide screens is made wider or narrower by dragging its edge, like the sidebar, and keeps its width
* Messages at the bottom (e.g. "Bookmark deleted" with Undo) are a bar at most 560 pixels wide, centred, instead of across the whole window on wide screens, and on the dark theme they're dark navy with a cyan button instead of a light bar
* A message with Undo has a line along its bottom that shrinks while the time to undo runs out
* "Dismiss" on a message no longer also closes the message after it
* Deleting a note doesn't ask anymore: it leaves at once and "Note deleted" is shown with Undo, and it's only deleted after 8 seconds. Bookmarks work the same, and Undo now leaves a bookmark exactly as it was instead of saving it again as a new one
* Notes has its own address, `/notes`, like the other sections
* The app opens on the calendar: `/` (what the launcher opens) and logging in go to it
* New versions: the app asks once whether to check for them once a day (through the local server, which asks GitHub like the installer does; Settings → General turns it on or off). A newer release is shown in the sidebar and About with its release notes and the command that updates the app, and "Later" (three days) or "Dismiss" (that version) hide it
* The "Download Updates" item of Settings → Debugging, which could never find an update, is gone
* Uses etebase-js 0.44.4, from github.com/ciphwren/etebase-js
* An install from before the rename (`~/.local/share/etesync-desktop`) is moved to `~/.local/share/ciphwren-desktop` by the update, its window's profile included; close the app's window before updating

## Version 1.9.0
* New notes open right away: the title is written in the bar at the top, and the notebook is chosen next to it (or under it on phones). This replaces the screens to edit the properties of a note and to move it
* A note without a title is named after its first line
* On wide screens, a sidebar with the notebooks and their notes, which can be resized and hidden
* On wide screens, the actions are buttons in the bar instead of a menu
* The menu shows the server the account is on
* Links to other sites don't tell them where they came from

## Version 1.8.1
* Saved notes open in the viewer, new notes in the editor
* New notes that are left empty are thrown away

## Version 1.8.0
* Notes and notebooks are stored on the device: the app works offline and syncs when the connection is back
* When a note was changed in two places both versions are kept
* Show the notes as cards with a preview, and filter them by notebook
* The back button always goes one level up
* Encrypt the saved login session, and don't include the app's data in backups
* Only accept servers without https on the local network
* Images from the internet in notes are only loaded when tapped
* Upgrade to Expo SDK 57 / React Native 0.86

## Version 1.7.0
* A lot of cosmetic improvements
* Web: Do heavy cryptographic operations in a web worker
* Set up linking for web and add 404 page
* Add a font setting for editor and viewer
* Handle better refresh token errors
* Add setting for default view mode
* Sort notebooks by name
* Replace the note edit dialog with a screen
* Upgrade react native deps
* Add feature to share a note
* Add offline support for PWA
* Make ConfirmationDialog scrollable in case content is too long
* Improve light/dark themes' contrast for accessibility
* Use darker color for splash screen

## Version 1.6.0
* Add task (checkbox) support to note preview (including toggling them)
* Make the Android icon adaptive (much nicer looking)
* Fix FAB positioning on the web

## Version 1.5.1
* Markdown: fix lists not wrapping at the end of screen
* Fix editing the bottom of notes on iOS
* Note editing: fix padding issues

## Version 1.5.0
* Main page: fix the "home" title flashing on launch.
* LoginForm: make it more clear that people should use usernames, not emails.
* Allow clear-text traffic (HTTP).
* Fix automatic sync when apps move to foreground + launch
* Update etebase dep.
* Settings: add font size setting.

## Version 1.4.4
* Login: add an error when trying to use EteSync 1.0 accounts with EteSync Notes

## Version 1.4.3
* Remove mistakingly added extra permissions (due to Expo being added as a dev dep)

## Version 1.4.2
* Make it possible to set dark mode from settings
* Android: fix update checking

## Version 1.4.1
* Orientation: don't lock the screen orientation to portrait.
* Improve the drawer layout in landscape mode
* Fix text input issues in note name creation/editing on Android
* Autorefresh: fix to only happen in the main notes list screen.
* Note editing: fix scrolling when keyboard is open to not hide content.
* Markdown display: fix inline code in browsers.
* Logout: fix navigation to login screen on logout.
* Collection deletion: fix empty collection list after removing collections.
* Signup page: add a notice about signing up for trial.
* Fix flashing Drawer on launch on Android

## Version 1.4.0
* Update etebase dep - improves support for self-hosting + new collection type changes

## Version 1.3.1
* Improve look and feel
* Make it possible to delete notes
* iOS: enable expo-updates for OTA updates

## Version 1.3.0
* Improve look and feel
* Disable Expo-updates.
* Signup: show field-specific errors
* Set mtime when creating collections

## Version 1.2.0
* Remove Expo dependency as it was pulling a lot of unneeded stuff
* Change the title of the "all notes" page to "All Notes".
* Fix collection deletion

## Version 1.1.0
* First version released to Google Play and Apple App Store
