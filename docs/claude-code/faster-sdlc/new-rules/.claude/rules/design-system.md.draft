---
paths:
  - "src/renderer/**/*.{tsx,css}"
  - "docs/design-system/**"
  - "docs/designs/**"
---

# Design system

Contract: [docs/design-system/README.md](../../docs/design-system/README.md). Cards:
`docs/design-system/index.html`, open it in a browser.

## Before you change a screen

- Read the card for every part you change. `decided` is binding. `proposed` is a direction, not a rule.
- A part that no card covers gets a new `proposed` card in the same pull request. You may create and edit
  `proposed` cards. If you correct a fact, link or typo in a `decided` card, say so in the pull request; the
  owner re-dates its `reviewed` field. What a card requires is the owner's decision.
- Draw a new feature in `docs/designs/<functionality>/` and list the cards it uses. When the owner asks for
  the trial, use one dated file instead ([docs/designs/README.md](../../docs/designs/README.md)). A feature
  design never decides a rule for the whole app.

## Code

- Use the tokens: `var(--color-*)`, `var(--space-*)`, `var(--text-*)`. Corners are square: `border-radius: 0`.
- Lint checks colours, `z-index`, `border-radius` and the `erf-` class prefix. In `src/` it does **not**
  check spacing and font sizes, so check them yourself.
- Style a component with a plain CSS file next to it (`import './Dialog.css'`). `*.module.css` is rare.
- To depart from a card, write `/* deviates: docs/design-system/<card>.html – why */` at the place and add
  a row to that card's Exceptions. `docs/design-system/deviations.html` lists them all.
- An app defect that a card names goes on the defects list in the design-system README.
- Text selection and the dark-only look are decided by the
  [Theme card](../../docs/design-system/system/foundations/theme.html). Put no visual rule in `docs/ui-style-guide.md`.

## Design pages (`docs/design-system/`, `docs/designs/`)

- HTML, CSS and images only, no JavaScript. Every page starts its `<head>` with the
  `Content-Security-Policy` meta (`script-src 'none'`). Show interaction with CSS or with one frame per state.
- Tokens only, for spacing, sizes, durations, colours and type. Body text is at least `--text-base` (13px);
  only a mockup at real scale may be smaller.
- Do not type a number that the app defines. Use a bake target (`data-claim`, `data-token`, `data-contrast`
  with `data-min`, `data-icon`) and let `npm run design` fill it in. A new number needs an entry in
  `docs/design-system/claims.json`.
- Cards live in `system/foundations/`, `system/components/` or `system/patterns/`. The folder sets the group.

## Check

After a change to tokens, synced component CSS, icons, a card or a `deviates` marker, run `npm run design`
and commit what it writes. `npm run check:fast` runs the design checks when such a file changed. Ignore
`check-design.mjs` of the `erfana:design` plugin: it does not fit these pages.
