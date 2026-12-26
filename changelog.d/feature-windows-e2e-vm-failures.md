### Fixed

- **On Windows, Enter no longer comes too early after a long prompt of about 5,000 to 20,000
  characters.** The Windows console hands a long paste over in small pieces, so Enter could land before
  the last one and the agent did not get the prompt. Erfana now waits longer the longer the prompt is:
  about 6 seconds for 14,000 characters. (#692)
- **Erfana finishes a settings save before it closes.** A setting changed just before quitting could be
  lost when the disk was slow. (#694)

### Internal

- **The Windows test machine gets the commit under test,** so the latency tests can write their
  results there. (#691)
- **The logs folder test no longer opens a real folder window,** which stayed in front of Erfana on
  Windows and took the mouse clicks of later tests. (#693)
