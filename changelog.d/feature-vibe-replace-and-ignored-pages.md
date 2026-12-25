### Fixed

- **Replace no longer deletes the item that you are moving.** Cutting a folder and pasting it over a folder
  that contains it deleted both. Erfana now refuses the paste before it deletes anything, and says why. The
  same check stops a replace with the same file in other letter case, and a folder pasted into itself.
- **An HTML page that Git ignores opens as source again.** Erfana called `git check-ignore` with an option
  that Git refuses, so it treated every ignored page as a normal one and ran it.
