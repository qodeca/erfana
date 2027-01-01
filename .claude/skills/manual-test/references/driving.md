# Driving Erfana

How to use the real mouse and keyboard without lying to yourself. Most rules come from a session of 122 scripts on Windows, in which each of these went wrong. The words of `do` are in the help of `npm run manual`. What differs per system: [the three systems](platforms.md).

## Contents

- [Rhythm](#rhythm)
- [Names and places](#names-and-places)
- [Keys and text](#keys-and-text)
- [Windows and dialogs](#windows-and-dialogs)
- [Places in Erfana that mislead](#places-in-erfana-that-mislead)
- [Repairs](#repairs)

## Rhythm

- **Look, press, look.** A good chain ends with `look`: `do click "Settings" see "General" look settings`.
- **Wait for a thing, not for a time:** `see "Unsaved changes" gone "Unsaved changes"` proves a save better than `wait 4`. `wait` is for what no word shows.
- **A stop is information.** The part before the stop did happen. Read the message, look, and only then go on; do not send the same chain again.
- **A press that did something else than you meant is an incident.** Write it down with `incident`, look at what it did, and repair it in the test project.
- **"Nothing happened" needs a second proof:** the same kind of input must work at another place.
- **Time matters** in a case with **Batch.**: put the whole row in one chain with `look` at its end.

## Names and places

- `click` takes the whole name only, as the list of controls has it. `list "save"` shows the names that hold a word; `list all` shows everything.
- A name that fits two controls is refused. Add `+role=treeitem`, `+role=button` or `+nth=2` after you looked at both places.
- `tap`, `drag`, `scroll`, `hover`, `tip` and `hoverclick` take pixels of the newest full picture. After a panel, tab or window moved, an old place hits something else: in one session it opened a wrong project two times, and closed a window.
- The text of the editor and the terminal is not in the list of controls. `tap` into it, and read it in the picture.
- A hidden panel stays in the list of controls. Only the picture shows if it is open.
- A row far down in the tree: scroll to it first. After a click on a file, look at the tab, because a click that missed is silent.

## Keys and text

- `mod` is Cmd on macOS and Ctrl elsewhere. Zoom in is `mod+shift+=`.
- Keys go where the focus is. A click on a file moves it into the tab, so Ctrl+C then does not copy the file; go to the row with the arrow keys instead. Say in a finding where the focus was: two faults showed only with the focus in the terminal.
- After a `tap` in the terminal, `wait 1` and look before Enter: the first letter can get lost.
- Texts with quotes, `$`, backslashes or a leading `/` are changed by a shell. Use `do --file <round folder>/input/chain.json` (JSON files that you write go into `input/`), a list of the same words: `["type", "C:\\x", "key", "enter"]`.
- What `do` types is kept in the journal of the round. Type only invented things.
- The clipboard of the computer is one for all programs. The Erfana under test can read what the owner copied.

## Windows and dialogs

- Only the start of a chain brings Erfana to the front. If another program comes to the front later, the chain stops: a person can be typing there.
- A chain begins in the main window of Erfana. The line `NOTE another window` names dialogs of the system. To work in one: `do window "Select Project" look dialog`.
- **The path in a system dialog:** [the three systems](platforms.md#all-systems) has the keys. Look before the last Enter. Look after it too: the first one can only go into the folder, and the dialog stays.
- A picture of the window misses what lies outside it: lists that drop down over the edge, some menus, message boxes. `screen name` takes the whole display. It can show private windows, so use it only when `look` is not enough. `save-report` leaves it out of the public copy: add a `look` of the same place to the finding, and say in `actual` what the other picture shows.
- What changes under the pointer: `hover x y name`. It rests the pointer and takes the picture at once. Close menus first. A tooltip is a small window of the system, so only `tip x y name` shows it: it takes the whole display, with the limits of `screen`.
- A link in the terminal needs a resting pointer: `hoverclick x y`. Over Remote Desktop it can press only left or `+right`.

## Places in Erfana that mislead

- **A click on a Markdown file opens its preview.** To type, click **Open as source**. Both tabs have the same name.
- **The echo agent** shows each prompt two times on the screen. Count in the file `prompt.log`.
- **Once in a session** some questions come. To see one again, `app stop` and `app start`.
- **The home folder** of the test Erfana is `home` in the folder of the round. When a case reads `~/.erfana` in the shell, read it there. The test shell shows only `$`, so that no name gets into a picture.
- **The crash page:** `app start --crash`, with the build in `out/`.
- **Waits that are normal:** the import of an Office file 18 to 24 seconds, the message about a frozen page up to 90 seconds, the first local transcription needs a download.

## Repairs

Each one time. Then the case is `NOT RUN`, and you go on.

| What you see | Do |
|---|---|
| "the window of another program is in front", or "lies over this place" | Nothing was sent. Most likely a person uses the computer, or a message came up. Wait one minute, try again. The second time: `pause`, and tell the owner. Never move or close that window |
| "no control has exactly the name" | `list "<a part of it>"`, and a picture. The button can be in **More actions** (…), in another window, or the list is not ready: wait 2 seconds |
| The list of controls is empty | On Linux: [the service of the desktop is off](platforms.md#linux). Else start the test Erfana again |
| The app does not react | Look, `wait 5`, look. Read the end of `app.log` of the round. An app that stands still is a finding: write down what you did before you stop it |
| "another command has the mouse" | A chain still runs. Wait for its end |
| `ui-driver` does not start | The message says which version is missing. The owner installs it; do not change the pinned version |
| The picture is black, or from an old moment | A locked screen or a minimized Remote Desktop window can give no picture. Write a `note`, do what needs no picture (the second look, the report), then tear down |
