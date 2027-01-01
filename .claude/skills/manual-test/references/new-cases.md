# New cases

How a new feature or a repaired fault gets into `docs/testing/manual/`. The rules for a row are in its `README.md` › How to read a case and › Change these pages. This page adds what goes wrong most.

- **Where a case comes from:** the issue with its acceptance criteria, the user guide and the design card. Do not open the code for it: a case made from the code only proves that the code does what it does. When no source says what is right, put the question into the plan question.
- **What the criteria do not say:** empty and very large, the first and the second time, cancel in the middle, the file changed outside, two windows, keyboard only, and what is different on each of the three systems.
- **Name what a stranger needs:** the exact words of the button, the wait, where the focus is, and the file with its first state. Write keys as macOS / Windows.
- **OS:** `any` only when the steps and the result are the same on all systems. A dialog of the system, the shell, the trash, the menu bar, a permission and a path with a drive letter are not.
- **Who:** `Agent` only when `npm run manual -- do` can do each step. A password, a camera, a drop from the file manager, a second display or a real AI agent is `Person`.
- A new feature also needs its row in `docs/user-guide/feature-inventory.md`, and its test files in `scripts/manual-test/projects/`.
- A case is wrong only because of a rule, a page of the guide or a card, never because the app does it in another way. Write a `note`: the old text, the new text, the source. Before the round is there, keep it for the plan question and write the `note` after `round`.
- After a change: `npm run manual -- lint`.

Name every case that you added or changed in the plan question and in the last message. The owner reads the change in git and decides if it is committed. It is not part of the commit of the report.
