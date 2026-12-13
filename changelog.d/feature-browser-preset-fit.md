### Added

- **Phone and Tablet in the built-in browser now work like Chrome's device mode.** **Phone width (390px)** is an iPhone 12 Pro (390 × 844, pixel ratio 3) and **Tablet width (768px)** is an iPad Mini (768 × 1024, pixel ratio 2): the site gets the device's user agent and client hints, a mobile layout, the device's screen size and touch input, so sites that choose their phone layout by user agent now show it. Choosing a preset reloads the page once; **Full width** goes back to Erfana's normal browser identity. While you pick an element, touch is switched off so hover menus work, and the screenshot is at the device's size (1170 pixels wide at Phone). The context file names the device, the page's pixel ratio and the image scale (context-file schema version 2). The user guide lists what is not emulated. Spec 025. (#499)
- **Phone landscape (844px)** and **Tablet landscape (1024px)** show the same devices turned sideways (844 × 390 and 1024 × 768); switching between a device's portrait and landscape presets turns it without reloading the page, as Chrome does. (#499)

### Changed

- **A preset that is wider than the panel no longer scrolls the panel sideways.** The page is drawn scaled down to fit the panel, and the width button shows the scale in percent. At Phone and Tablet the whole device is fitted to the panel, as Chrome's "Fit to window" does. (#497, #499)
- **Erfana's own windows and background workers no longer name Electron or Erfana in their user agent.** (#499)
