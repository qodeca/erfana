### Internal

- **The monthly check of the signing logins runs again.** Its Mac job used the `macos-14` machine, which GitHub no longer offers, so the job ended before its first step. ([#500](https://github.com/qodeca/erfana/issues/500))
- **The build of the speech-to-text program moves to `macos-15`** for the same reason. The program still starts on macOS 14: the build now says so itself, and stops if the result differs.
- **A test clicks a busy toolbar button** and checks that nothing starts and that the button keeps the focus.
