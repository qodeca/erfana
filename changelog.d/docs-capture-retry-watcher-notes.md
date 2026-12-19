### Fixed

- **A pick in Select mode no longer fails on Linux when the first screenshot is refused.** Linux
  sometimes refuses to copy the page (`UnknownVizError`). Erfana now tries once more, as it already
  did for an empty screenshot, instead of showing "Couldn't capture this element". (#585)
- **An open file no longer misses a change made just after its watch restarts.** After a delete in
  the project tree, a watcher error, a project-switch resume or a wake from sleep, Erfana now waits
  until the new watch is ready before it says the watch is back, so a write in that moment still
  reaches the tab. (#579)
