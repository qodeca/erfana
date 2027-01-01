# Categories

The kinds of test that the owner can choose, one or many for a round. `npm run manual -- categories` prints them with the number of cases on this system.

**How the parts fit:** a category has written cases, a session without written steps, or both. `plan --category <name>` puts the cases into the plan, and for the session an entry such as `X-POKE-AROUND`. That entry needs a result like a case, so a category that nobody ran stands as open in the report. A session lasts at most 45 minutes. More sessions of one kind: `X-POKE-AROUND-2`, and so on. The plan knows only the first, so save a second one that was agreed and not done as `NOT RUN`.

**A `PASS` of a session** means: the goal below was tried, its parts are named, and no fault showed. Write in the result what you tried. Each fault, doubt and remark is a finding of its own.

## The menu

One call of `AskUserQuestion` with four questions, each with `multiSelect`. Say in the first one that a question can stay empty. Use the words of the tables below, and put the number of cases behind each.

| Header | Question | Choices |
|---|---|---|
| Known cases | What do we already know how to test? | `smoke` (recommended), `regression`, `stories`, `changes` |
| Unknown | Where do we look for faults that nobody wrote down? | `poke-around`, `break-it`, `long-use`, `gaps` |
| The user | What do we look at with the eyes of a user? | `look-and-feel`, `first-time`, `access`, `guide` |
| Risk | Which risk do we check? | `data-safety`, `security`, `installed`, `system` |

`smoke` runs first in each round, also when the owner did not choose it: 16 cases, and without them nobody knows if the build is worth a longer test. Say so in the plan.

## Known cases

| Name | The owner gets | How |
|---|---|---|
| `smoke` | In a short time: does the main job of each part work? | The 16 cases |
| `regression` | What worked before still works | All cases of priority 1. For a release add `--p 2`. For one part add its IDs: `plan TERM CC PT --category regression`. Look with `git log --stat` at what changed since the last report, and run the chapters of those parts first |
| `stories` | Whole jobs of a user work from the first step to the last, through several parts | The cases `STORY`, each story from top to bottom |
| `changes` | A new feature does what was agreed, and a repaired fault is gone | The owner names the issues, or take the merged pull requests since the last report. For each: its cases or [new ones](new-cases.md), the steps of the issue in your own words, and the old cases of the same feature (`plan --feature TREE-13`). One `X-CHANGES` holds the list of issues with what you saw for each |

## Unknown faults

| Name | The owner gets | How |
|---|---|---|
| `poke-around` | Faults that nobody thought of | A [free session](judging.md#free-sessions): one kind of user, one goal, and the next step follows from what you see. Use the missions in `docs/testing/manual/missions.md` |
| `break-it` | What happens with odd files, wrong timing, a full disk and a cancel in the middle | The cases, then the missions "Somebody in a hurry" and "Somebody who presses everything" |
| `long-use` | Does Erfana stay fast and right after hours, with many tabs and large projects? | The cases, then work for 45 minutes without a restart. Write at the start and at the end: memory and processor time of your Erfana, and how long a tab change, typing and a search take. Only a slower second value is a finding |
| `gaps` | A list of what no written case shows | See [Find gaps](#find-gaps). It tests the test book, not Erfana |

## The user

| Name | The owner gets | How |
|---|---|---|
| `look-and-feel` | Where Erfana looks wrong, or not the same in two places | The cases, then "Screens and states" and "A strict reader" of the missions, beside the cards of the design system |
| `first-time` | Where a new user stops and does not know what to do | Be somebody who knows only the screen and `docs/user-guide/first-ten-minutes.md`. Write down each "what now?" with its picture |
| `access` | What cannot be done without a mouse, with large text, or with a screen reader | The cases, then the mission "Somebody who uses only the keyboard, or large text". A real screen reader needs a person |
| `guide` | Where the user guide says something that is not true | Take the pages of `docs/user-guide/` one by one. Do what each sentence says, with its exact words. A difference is a doubt until the issue or the design card shows which side is wrong |

## Risk and system

| Name | The owner gets | How |
|---|---|---|
| `data-safety` | No text, file or setting gets lost | The cases. Read the disk after each one |
| `security` | A page, a file, a link or a prompt cannot do what it must not, and nothing private comes out | The cases, then the mission "Somebody curious". Only harmless effects and addresses on this computer. Each fault has `"safety": true`, and stands in the report like all others |
| `installed` | The app that users get: install, update, icon, file types, windows | `app start --installed <program>`. Install and remove need a virtual machine or a person |
| `system` | What is special on macOS, Windows or Linux: permissions, displays, sleep, keyboard, language | The cases that only this system has. Many need a person: collect them for one time |

## Find gaps

The result is a list of things that no case shows, each with the place that says it exists. Nothing is a gap because you feel so.

1. **Features:** hold `docs/user-guide/feature-inventory.md` against `npm run manual -- cases --feature <ID>`. A row with a case can still have a part that no case shows.
2. **The screen:** open each menu, right-click menu, toolbar and page of the settings. Is there something that no row of the inventory names?
3. **States:** for each screen in `missions.md` › Screens and states, is there a case for empty, error, waiting, very large and cancel?
4. **Old faults:** closed issues with the label `bug`. Would a case find the fault again?
5. **Systems:** a case for `any` whose result differs on one system; a difference in the guide with no case.
6. **Documents:** sentences of the user guide that no case proves.

Keep each one at once: `npm run manual -- gap TREE "no case renames a folder while a file in it is unsaved" --source "issue 742"`. The report lists them in `missing-cases.md`. At the end name the five that matter most, and write cases only after the owner's yes ([new cases](new-cases.md)). `X-GAPS` is a `PASS` only when all six places were looked at. Else it is `NOT RUN`, with the places that are missing.
