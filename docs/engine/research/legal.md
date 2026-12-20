# Licensing and legal – re-check for the own Electron build (Surface Embed, Electron 46)

> **Note (2026-12-20):** Superseded where it differs from [PLAN.md](../PLAN.md) (owner decisions 2026-12-19/20). In particular: no lawyer and no legal gates, and the build repo is renamed `qodeca/erfana-engine`. The lawyer brief and legal items below are history, not open work. This is a research record from 2026-12-19 and is kept as written, apart from redactions for the public repo.

Date: 2026-12-19 · Area: licensing and legal · Scope: ADR 0014 decisions 2, 6, 13, 14, 15, 17, 19 · Not legal advice: this is the brief a lawyer should check, not a replacement for one.

Every claim is tagged:
- **MEASURED** – I ran a command or opened a file today; the source names it.
- **SOURCED** – a public document, with its URL.
- **INFERRED** – my reasoning; a lawyer must confirm.

## 1. Bottom line

1. **The published build already breaks two parts of the plan.** The repository `qodeca/erfana-electron` is public, has **no licence file**, and its release title reads "Electron 46.0.0-beta.5 – Erfana build 1". The OpenJS Foundation trademark policy lists exactly the patterns "<your product name> - <mark>" and "<mark> - <your product name>" as **incorrect**. The binary itself still calls itself "Electron" (`CFBundleName`, bundle id `com.github.Electron`, version `46.0.0-beta.5`). So today the build *does* look like official Electron – the opposite of what the ADR asks.
2. **The source duty is real, but its legal basis is different from what the ADR says.** Qodeca owns Erfana's copyright (CLA § 3), so Erfana's own GPL binds Qodeca only weakly. The firm duties come from the **LGPL-2.1 parts inside Chromium** (WebKit-derived Blink code, FFmpeg) and from the **GPL duty of downstream redistributors**. LGPL-2.1 § 6(d) says the source must be offered "from the same place" – stricter wording than GPL-3 § 6(d), which allows a third-party server. That makes "point at Google's Chromium repositories" a genuine lawyer question, not a formality.
3. **What is published as source today is a recipe, not the source.** The series commit `09065a6` is public. The patched Electron commit the build reports (`f274706d…`) is **not** on GitHub, there is no per-release source tag, and Chromium 160 source is not mirrored. (Chromium 155 *was* mirrored, for the PR test builds.)
4. **Codecs: "same as stock Electron" is true and measured. The risk described is wrong in two ways.** (a) It is broader than "H.264/AAC": the same switch also builds in the OpenH264 *encoder*, HEVC platform decoding and the HLS demuxer. (b) The money figures in the research apply to AVC only. **AAC has no free tier**: USD 0.98 a unit from the first unit, plus a USD 15,000 entry fee (USD 1,000 for small entities). Compiling the build ourselves does **not** create a new codec duty (inferred): the end product, Erfana, already ships the same codecs on stock Electron.
5. **Notices: the release build is fine; the test build is not.** The Erfana-built `v46.0.0-beta.5-erfana.1` zip contains `LICENSE` and a real, generated `LICENSES.chromium.html` (494 entries). The public test build `pr54314-erfana-fixes-1-5-macos-arm64` contains **neither file**.
6. **Export: low risk, and decision 17 helps.** Neither the patches nor the build change any cryptography. US rules exempt publicly available standard-crypto object code *when the matching source is publicly available*, so publishing the full source also supports the export position.
7. **Two legal items are missing from the ADR's lawyer list:** the EU Cyber Resilience Act (its reporting duties have applied since 2026-09-11), and the `ffmpeg-static` binary Erfana already ships (built with `--enable-gpl --enable-nonfree`, plus x264 and x265).

## 2. What must be in place before the first release (ADR decisions 14 and 17)

| # | Item | State today | Basis |
|---|---|---|---|
| L1 | A licence file in the build repository: MIT for the Electron-side patches and scripts, BSD-3-Clause (or MIT) for the Chromium-side patches, with Qodeca copyright | **Missing** – `gh repo view` gives `licenseInfo: null`, and the root has no LICENSE | MEASURED |
| L2 | Complete source for **each** shipped build: a git tag of the fully patched Electron tree (the commit in `BUILD-INFO` → `electron_patched_commit`), the series commit, the build scripts and gn args. A Chromium source archive for the exact Chromium version is pending the lawyer's answer to Q1 | Series and scripts public (`09065a6`). Patched tree commit `f274706d…` **not public** (HTTP 422). No source tag. Chromium 160 not mirrored | MEASURED |
| L3 | Next to every Erfana download (release notes and website), a clear line saying where the matching engine source is | **Missing** – the v0.24.1 release body names no source, licence or Electron | MEASURED |
| L4 | `LICENSES.chromium.html` and the Electron `LICENSE` from **our** release build, inside the packaged Erfana app | The stock build has them (in `Erfana.app/Contents/Resources`). The own build's zip has them. A packaged Erfana built on the own build has not been checked | MEASURED / not yet measured |
| L5 | `THIRD-PARTY-LICENSES.md` entry changed from `electron@44.9.3` (MIT) to "Electron 46.x, modified by Qodeca; source at …" | Still lists `electron@44.9.3` (line 2823) | MEASURED |
| L6 | A rename so nothing presents the build as Electron: repo name, release titles and the `BUILD-INFO` tag text. A runtime marker in the version string or an About line is optional (lawyer). Add "a modified build of Electron® – not affiliated with or endorsed by the OpenJS Foundation" | Repo `erfana-electron`; title "Electron 46.0.0-beta.5 – Erfana build 1"; binary reports `Electron`, `com.github.Electron`, `46.0.0-beta.5` | MEASURED |
| L7 | The lawyer review (decision 14), with the wider scope in § 9 | Not done | ADR |
| L8 | A codec fallback that is ready to use if the lawyer says "no proprietary codecs": build Electron's `ffmpeg` target (`build/args/ffmpeg.gn`) and keep the zip | **Not built** – stock Electron publishes `ffmpeg-v46.0.0-beta.5-<platform>.zip`; our release has none | MEASURED |
| L9 | Old public test builds: add the licence files, or label them as evaluation-only and take them down when no longer needed | `pr54314-erfana-fixes-1-5-macos-arm64` zip has no LICENSE and no LICENSES.chromium.html | MEASURED |
| L10 | An Electron-line retention rule: source stays online for as long as any binary built from it is downloadable (decision 19 already says this) | Planned | SOURCED (GPL-3 § 6d) |

## 3. Source availability per release

### 3.1 Where the duty comes from

| Source of duty | Applies to Qodeca? | Why | Tag |
|---|---|---|---|
| Erfana's own GPL-3.0-only | Weakly | Qodeca is the licensor. CLA § 3 gives Qodeca the right to use contributions "under any other licensing terms Qodeca may choose". A licensor is not bound by its own licence | MEASURED (`CLA.md` § 3) + INFERRED |
| GPL-3 duty of **downstream** redistributors of Erfana | Indirectly | "Corresponding Source" means all the source needed to generate, install and run the object code, except System Libraries. A System Library must belong to a "Major Component" of the OS (kernel, window system, compiler); Electron is none of those. So anyone who redistributes Erfana needs the Electron source too, and Qodeca publishing it is what makes that possible | MEASURED (`LICENSE` lines 123–131, GPL-3 text) + INFERRED |
| LGPL-2.1 code inside Chromium | **Yes** | The generated notices list LGPL-2.1 for `WebKit` (Blink's WebKit-derived code) and for `ffmpeg`, among others. Blink is linked into the Electron framework, so LGPL-2.1 § 6 applies to the binary | MEASURED (credits scan, § 5) + INFERRED (linking) |
| MIT (Electron) and BSD (Chromium) | No source duty | They only require the notice to be kept | SOURCED (licence texts in `LICENSES.chromium.html`) |
| `ffmpeg-static` (GPL-3.0-or-later binary already shipped in Erfana) | **Yes, today** | A third-party GPL binary Qodeca redistributes. Separate from this engine work, but the same "source next to the download" line can cover it | MEASURED (`THIRD-PARTY-LICENSES.md` line 24) |

**What our patches touch.** I checked all files that the Chromium patches modify (copies at Chromium 162.0.8220.0 in `erfana-electron-backup/chromium-files/`). None of them carries an LGPL header. All carry "The Chromium Authors" or "Google Inc." BSD-style headers. So the LGPL-2.1 § 2 duty to *mark modified LGPL files* is not triggered today (MEASURED, header grep). It must be re-checked whenever the patch set grows (INFERRED).

### 3.2 What the licence texts say about *how*

- **GPL-3 § 6(d)** (MEASURED, `LICENSE` lines 275–286): source "in the same way through the same place", **or** on "a different server (operated by you or a third party)" if you "maintain clear directions next to the object code". You "remain obligated to ensure that it is available for as long as needed".
- **LGPL-2.1 § 6(d)** (MEASURED, quoted from the LGPL text in our own `LICENSES.chromium.html`): "offer equivalent access to copy the above specified materials **from the same place**". There is no third-party-server sentence. § 6(c) is the alternative, a written offer valid **at least three years**.
- So for the LGPL parts, a plain link to `chromium.googlesource.com` may not be enough on the literal wording (INFERRED). The safe route, already used once: put the exact Chromium source archive into the same GitHub release, split under 2 GB (`pr54314-source-2026-12-17` holds `chromium-155.0.8046.0.tar.xz` in three parts – MEASURED, repo README). Cost: about 4–5 GB per Chromium version (INFERRED from the 4.4 GB archive for 155).

### 3.3 Is "series + scripts" complete source?

- The ADR and the update process describe a source tag of "the fully patched Electron tree" (`own-electron-update-process.md` step 13). **That has not been done for `v46.0.0-beta.5-erfana.1`** (MEASURED: the patched commit `f274706d885d…` is not reachable on GitHub, and the repo's tags are only the four release tags).
- The macOS build applied two hotfixes **in place** and resumed the build (MEASURED, `build/reports/macos-arm64-v46.0.0-beta.5-erfana.1.md`). The report says the working diff matched the published delta patch "blob-for-blob", and it records the tree hash `d78af046…`. So anyone can check a rebuild of the tree against that hash. Good, but it is a check, not the source itself (INFERRED).
- The build depends on Google's servers for Chromium and on `electron/build-tools` at a pinned commit (MEASURED, `BUILD-INFO-darwin-arm64.json`). Bit-for-bit rebuilds are not required by GPL-3 (SOURCED: GPL FAQ, cited in `own-electron-build-plan.md` § 5 – I could not re-read the FAQ today: gnu.org returned HTTP 429).

### 3.4 How long

- GPL-3: "as long as needed" – in practice for as long as the binary is offered (MEASURED, text above).
- LGPL-2.1 written offer: at least three years (MEASURED).
- Decision 19 keeps the source online as long as old Erfana versions can be downloaded. That matches GPL-3. If Qodeca ever uses a written offer instead, add the three-year minimum (INFERRED).

## 4. Licence notices

| Check | Result | Tag |
|---|---|---|
| Electron makes the real credits file only in an official build. A non-official build copies `components/resources/sample_credits.html` under the same name, `LICENSES.chromium.html` – a trap | Electron `BUILD.gn` at `v46.0.0-beta.5`, lines 46–48 (`generate_chromium_licenses = is_official_build`) and 2132–2135 | SOURCED: https://github.com/electron/electron/blob/v46.0.0-beta.5/BUILD.gn |
| Our release build uses `release.gn` (`is_official_build = true`) | `BUILD-INFO-darwin-arm64.json` `gn_args` | MEASURED |
| Our build's zip contains `LICENSE` (1,096 bytes, Electron MIT) and `LICENSES.chromium.html` (5,812,841 bytes, 494 entries) | `unzip -l` on the downloaded release asset (sha256 `57893c96…` matches the build report) | MEASURED |
| Stock Electron 44.9.3's file, shipped in Erfana 0.24.1, has 779 entries (20 MB). The 46 generator passes `--target-os`, so the list is shorter | `LICENSES.chromium.html` in the installed `Erfana.app/Contents/Resources`; `script/generate-credits.py` | MEASURED / SOURCED |
| electron-builder ships `LICENSE.electron.txt` and `LICENSES.chromium.html` with the app | Present in `Erfana.app/Contents/Resources` (0.24.1) | MEASURED |
| Same behaviour with our build through `electronDist` | Not yet packaged | not measured |
| The public test build (fixes 1–5, `testing.gn`) has no notice files at all | `unzip -l` on that release asset: no `LICENSE*` entries | MEASURED |

**Odd items in the generated list (lawyer pass, decision 14 item 4).** I scanned our 46 file by licence text (MEASURED, a script over `<div class="product">` entries):

| Finding | Entries | What it may mean |
|---|---|---|
| 4-clause BSD "advertising" clause | `Android NDK` | Probably part of an Android-only bundle, not in the desktop binary (INFERRED). The list is a source-tree scan, not a linked-code list (`generate-credits.py` runs `licenses.py credits` over the tree – SOURCED) |
| Apple Public Source License 2.0 | `CF`, `XNU`, `Darwin` | macOS headers or reference code (INFERRED). The FSF treats APSL 2.0 as GPL-incompatible (from memory – lawyer) |
| GPL-3 text present | `JSZip` (dual MIT or GPL-3), `hunspell dictionaries`, `ScreenAI Library` | Dual-licensed or bundled licence texts (MEASURED for JSZip). `ScreenAI Library` points to an internal Google URL and is a 1 MB bundle – check whether it is in the desktop binary at all |
| LGPL | `WebKit`, `ffmpeg`, `glibc`, `gtk`, `Speech Dispatcher` and others | `WebKit` and `ffmpeg` are the ones that matter on macOS and Windows (§ 3.1) |
| "non-commercial" wording | 10 entries | Mostly in licence-explanation text, not restrictions (INFERRED) – needs a human read |

GPL compatibility only matters for the **combined** work as seen by downstream redistributors. Qodeca itself can combine its own code with anything (INFERRED). A GPL-3 § 7 "additional permission" in Erfana's licence, allowing it to run with Electron and Chromium under their own licences, would remove the question for downstream users (INFERRED; it is an owner and lawyer decision, and it changes the project licence text).

## 5. Codecs (H.264, AAC and the rest)

### 5.1 Settings – measured

| File | `v44.9.3` | `v46.0.0-beta.5` | `main` (2026-12-19) |
|---|---|---|---|
| `build/args/all.gn` | `proprietary_codecs = true`, `ffmpeg_branding = "Chrome"` | same (+ `enable_widevine = true`) | same |
| `build/args/release.gn` | `is_component_ffmpeg = true` (comment: for apps "who don't want to ship proprietary codecs" or have "an LGPL requirement") | same | same |
| `build/args/ffmpeg.gn` | `proprietary_codecs = false`, `ffmpeg_branding = "Chromium"` | same | same |

MEASURED: `curl raw.githubusercontent.com/electron/electron/<ref>/build/args/*.gn`. Our build imports `release.gn` unchanged (MEASURED, BUILD-INFO). So decision 14's "same as stock Electron" holds. The shared library is present (`libffmpeg.dylib` in the framework – MEASURED, zip listing), which keeps FFmpeg replaceable as LGPL requires.

### 5.2 What `proprietary_codecs = true` switches on – more than H.264/AAC

On Chromium `main` (SOURCED: https://chromium.googlesource.com/chromium/src/+/refs/heads/main/media/media_options.gni, and webrtc `webrtc.gni`):
- H.264 and AAC **decoding** through FFmpeg (`ffmpeg_branding = "Chrome"`).
- **OpenH264, a software H.264 *encoder*** (`media_use_openh264 = true` unless `!proprietary_codecs`), which WebRTC uses (`rtc_use_h264 = media_use_openh264`). OpenH264 is listed in our credits (MEASURED). Cisco's patent coverage applies only to Cisco's own binary, "separately downloaded" (SOURCED: https://www.openh264.org/BINARY_LICENSE.txt). A copy compiled from source into Chromium is **not** covered.
- HEVC hardware decoding on Windows and macOS (`enable_platform_hevc`), and the HLS demuxer (`enable_hls_demuxer = proprietary_codecs`).
- I read these on `main`, not pinned to Chromium 160.0.8195.20 – re-check at the shipped version (INFERRED that 160 matches).

### 5.3 Patent pools – corrected figures

| Codec | Terms | Source |
|---|---|---|
| AVC/H.264 (Via LA) | Unit = an encoder or a decoder. First 100,000 units a year USD 0; then USD 0.20 a unit to 5 M, USD 0.10 above; annual cap USD 9.75 M. "It is up to each user to determine its own licensing needs." Patent list Attachment 1 updated 2026-11-01 | SOURCED: https://www.via-la.com/licensing-2/avc-h-264/ |
| AAC (Via LA) | **No free tier.** USD 0.98 a unit for units 1–500,000, falling in steps to USD 0.10. One-time fee USD 15,000 (USD 1,000 for ≤15 staff and < USD 1 M revenue). Fees are due from "manufacturers or developers of end-user encoder and/or decoder products". PC-software pricing exists "for products approved by Via LA" (no public rate) | SOURCED: https://www.via-la.com/licensing-2/aac/ |
| HEVC (now VCL Advance, after Access Advance bought the Via LA pool) | First 100,000 units free (renewal terms from 2026-01-01) | SOURCED (secondary): search summary of Streaming Media and Business Wire, 2026 |

**Corrections to the research:**
- `own-electron-build-plan.md` § 5 gives "first 100,000 units a year are free, then USD 0.20" under "Video codecs (H.264/AAC)". That is the AVC rate only. AAC has a fee from unit 1 (SOURCED above).
- The same section says "once we compile it ourselves we are clearly the maker". Patent pools license the **end product**, and Erfana is the end product either way. Erfana already ships H.264/AAC decoding inside stock Electron today, so self-building changes who compiled the code, not who distributes the end product (INFERRED – lawyer).
- I found no Electron statement on who carries the codec licence, and the research found none either (SOURCED: search, 2026-12-19). Chromium's media list says a free implementation does not bring a patent licence (SOURCED: https://groups.google.com/a/chromium.org/g/media-dev/c/80DWocpvn1g/m/9GvJ5obgAwAJ).

### 5.4 Options for the lawyer

| Option | Effect | Cost |
|---|---|---|
| A. Keep stock settings (decision 14) | Sites play video as in Chrome; patent exposure unchanged from today | None now |
| B. Ship the codec-free `libffmpeg` (Electron's `ffmpeg.gn` target) | Removes H.264/AAC *decoding* through FFmpeg; **does not** remove OpenH264 (in the main binary) or platform HEVC | Build the extra target. Many sites lose video (INFERRED) |
| C. Build with `proprietary_codecs = false` | Removes all of § 5.2 | A different build from stock; sites lose H.264/AAC/HEVC |
| D. Hardware/OS decoders only | Not offered by Electron's build flags | Patch work – conflicts with decision 3 (small patch set) |

### 5.5 Already shipping today (outside the engine work, same lawyer)

The `ffmpeg` binary inside Erfana 0.24.1 (`app.asar.unpacked/node_modules/ffmpeg-static/ffmpeg`, FFmpeg 6.0) was configured with `--enable-gpl --enable-version3 --enable-nonfree --enable-libx264 --enable-libx265` (MEASURED, `ffmpeg -buildconf`). FFmpeg's own `configure` says `--enable-nonfree` makes "the resulting libs and binaries … unredistributable" (SOURCED: https://github.com/FFmpeg/FFmpeg/blob/n6.0/configure line 101). None of the three non-free libraries in its list (`decklink`, `libfdk_aac`, `libtls`) is enabled in this binary (MEASURED). So the flag may be over-cautious, but it is the formal label. x264 and x265 are H.264/HEVC **encoders**, which adds encoder patent exposure (INFERRED). Worth one line in the same legal review.

## 6. Trademarks and naming

### 6.1 What the policy says

From the OpenJS Foundation Trademark Policy, adopted 2021-01-12 (SOURCED: https://trademark-policy.openjsf.org → PDF, text extracted 2026-12-19):
- "A trademark must not be used as part of your product name." "…must not be combined with any other mark, hyphenated…" "…must not be used as your domain name or as part of your domain name."
- Correct: "<your product name> for <mark>", "<your product name> compatible with <mark>".
- **Incorrect: "<mark> - <your product name>"** and **"<your product/company name> - <mark>"**.
- Fair use: "true factual statements", but not implying endorsement. Use ® after the first mention of a registered mark.
- "A copyright license, even an open source copyright license, does not include an implied right … to use a trademark."

The OpenJS trademark list (2022-02-14) shows **"Electron ®"** as a word mark and **"Electron Logo. US Reg. #6059038"** (SOURCED: https://trademark-list.openjsf.org → PDF).

### 6.2 Where we stand

| Item | Today | Conflict | Tag |
|---|---|---|---|
| Repo name `qodeca/erfana-electron` | Public | "<product name>-<mark>", hyphenated – the listed incorrect pattern. A repository name is not a product name, so it is a lawyer call. Low cost to change now | MEASURED + SOURCED + INFERRED |
| Release title "Electron 46.0.0-beta.5 – Erfana build 1" | Live pre-release | "<mark> – <product name>", the listed incorrect pattern | MEASURED + SOURCED |
| Release tag `v46.0.0-beta.5-erfana.1` | Live | Mild; version text, not a name (INFERRED) | MEASURED |
| Asset names `electron-v46.0.0-beta.5-<platform>.zip` | Live | Kept for electron-builder's `electronDist` file pattern (`build/BUILD.md` line 13). Technical, factual – lawyer to confirm | MEASURED |
| Binary: `CFBundleName`/`DisplayName` `Electron`, id `com.github.Electron`, `version` file `46.0.0-beta.5`, default `electron.icns` | Same as official | A modified build that reports the official name and version. In the packaged Erfana app, electron-builder replaces the bundle name, id and icon (INFERRED – not yet measured with our build). The **Electron logo** is a registered mark (US #6059038), and the standalone zip ships it | MEASURED (Info.plist) |
| README description "Erfana's custom Electron build" | Public | Descriptive; acceptable if it says "modified build of Electron®", not affiliated (INFERRED) | MEASURED |
| ADR text "naming the build so it does not look like official Electron" | – | Not yet met (rows above) | – |
| Research plans | `own-electron-build-plan.md` decision 8 proposed `qodeca/electron`; `surface-embed-plan.md` row 8 asked for "a neutral name". The ADR chose `erfana-electron`, which is not neutral | stale or conflicting | MEASURED |

**Proposal (owner decision; lawyer to confirm):** rename the repository to a name without "Electron", such as `qodeca/erfana-runtime` or `qodeca/erfana-engine` (GitHub keeps redirects from the old name – from memory, check). Title releases "Erfana engine 46.0.0-beta.5 build 1 – a modified build of Electron® 46.0.0-beta.5". Add an "Electron is a registered trademark of the OpenJS Foundation; this build is not affiliated with or endorsed by it" line to the README and the release bodies. Optionally set `override_electron_version` to something like `46.0.0-beta.5-erfana.1`, but only after testing that electron-builder and `process.versions` consumers accept it (INFERRED).

### 6.3 Chromium and Chrome

- Chromium's BSD licence: the names of Google and the contributors may not be used "to endorse or promote products derived from this software" (SOURCED: BSD-3 text in `LICENSES.chromium.html`). We make no such claim (MEASURED, release bodies).
- `ffmpeg_branding = "Chrome"` is a build flag for codec selection. It puts no Chrome branding in the product (INFERRED).
- No Google API keys are set (MEASURED, BUILD-INFO `gn_args`). Google's keys are not for distribution (SOURCED in `own-electron-build-plan.md`: https://www.chromium.org/developers/how-tos/api-keys – not re-read today).
- Widevine: `enable_widevine = true` compiles only the hook. Electron ships no CDM (SOURCED in research; not re-checked today).

### 6.4 Erfana's own policy

`TRADEMARKS.md` already lists third-party marks (Anthropic, OpenAI, LlamaIndex, Monaco …) but **not Electron or Chromium** (MEASURED). Add one line when the own build ships.

## 7. Export rules

| Regime | Finding | Tag |
|---|---|---|
| Crypto content | Our patches touch Surface Embed, focus, touch emulation, DevTools overlay and webview code – **no cryptography** (file list in `series/chromium/*.patch`) | MEASURED |
| US EAR | Publicly available encryption source code (5D002) is not subject to the EAR. A notice to BIS is needed only for "non-standard cryptography" since 2021-03-29. Publicly available **object code** is not subject to the EAR when its source is publicly available too | SOURCED: https://www.bis.gov/learn-support/encryption-controls/encryption-items-not-subject-to-ear ; https://www.sidley.com/en/insights/newsupdates/2021/04/bis-loosens-controls-on-less-sensitive-mass-market-encryption-items |
| Link to decision 17 | Publishing the **complete** source (§ 3) is also what keeps the binaries in the "publicly available" position | INFERRED |
| EU dual-use (Regulation (EU) 2021/821, Annex I) | Category 5 Part 2 with the General Software Note ("in the public domain") and the Cryptography Note (mass market) should exclude a browser engine with standard TLS | INFERRED – the regulation text was not read today; lawyer |
| EU sanctions (e.g. Russia and Belarus regimes) | Downloads from GitHub reach any country, and GitHub applies its own trade controls | INFERRED – not researched; lawyer, low priority |

## 8. EU Cyber Resilience Act (missing from the ADR)

- Reporting of actively exploited vulnerabilities and severe incidents has applied to manufacturers since **2026-09-11**. The main duties follow from **2027-12-11**. Products already on the market are covered while they are inside their support period (SOURCED: https://commission.europa.eu/news-and-media/news/safer-and-more-secure-digital-products-2026-09-11_en ; https://digital-strategy.ec.europa.eu/en/policies/cra-reporting).
- Whether Qodeca is a "manufacturer" for Erfana depends on whether Erfana is a **commercial activity**. Free open-source software outside a commercial activity is treated differently, and sources conflict on when duties for open-source stewards start (SOURCED: same search; Regulation (EU) 2024/2847 not read today).
- Why it matters here: with its own Chromium, Qodeca becomes the party that must patch the engine. Decision 6's 3/7/14-day limits fit the CRA's direction, but a CRA report is a separate step (INFERRED).

## 9. Lawyer brief (decision 14), widened

| # | Question | Why |
|---|---|---|
| Q1 | For the LGPL-2.1 parts (WebKit-derived Blink, FFmpeg): is a pinned link to Google's Chromium repositories enough, or must we host the exact Chromium source archive "from the same place" (§ 6(d))? | Decides about 4–5 GB per Chromium version in each release |
| Q2 | Is "upstream tag + public patch series + scripts + tree hash" complete source for GPL-3 and LGPL, or must the patched tree itself be published (a git tag)? | The ADR assumes the tag; it is not done |
| Q3 | Codecs: does Qodeca need AVC and AAC pool licences for Erfana **today** (stock Electron), and does the own build change that? Include OpenH264 (compiled from source), HEVC and the `ffmpeg-static` x264/x265 encoders | AAC has no free tier |
| Q4 | Naming: repository name, release titles, asset file names, the "Electron" bundle name and logo in the standalone zip, and the disclaimer text | OpenJS policy lists our current patterns as incorrect |
| Q5 | Licence for Qodeca's own patches and scripts (MIT/BSD vs GPL-3), and whether to add a GPL-3 § 7 additional permission to Erfana for Electron and Chromium | The repo has no licence |
| Q6 | One pass over the generated `LICENSES.chromium.html` items in § 4 (4-clause BSD, APSL, ScreenAI, "non-commercial") | Decision 14 item 4 |
| Q7 | Export: EU dual-use and sanctions position for an EU company; confirm that US EAR needs nothing | Low priority |
| Q8 | CRA: is Erfana a commercial activity, and what reporting process does the own engine need? | Not in the ADR |
| Q9 | `ffmpeg-static` built with `--enable-nonfree`: is it redistributable as shipped? | Pre-existing, found today |

## 10. Claims in the input material that are wrong or stale

| Input claim | Where | Verdict |
|---|---|---|
| "Shipping a modified Electron inside a GPL app means publishing the exact source" | ADR 0014 Consequences; `surface-embed-upstream-and-shipping.md` line 123 | Right outcome, wrong reason: the firm duty is LGPL-2.1 (and downstream GPL), not Qodeca's own GPL (§ 3.1) |
| "Via LA: first 100,000 units a year are free, then USD 0.20" under H.264/AAC | `own-electron-build-plan.md` § 5 | True for AVC only; AAC has no free tier (§ 5.3) |
| "Once we compile it ourselves we are clearly the maker" | same | Stale reasoning: the end product is Erfana either way (INFERRED) |
| Codec scope "H.264/AAC" | ADR decision 14 | Incomplete: OpenH264 encoder, HEVC, HLS too (§ 5.2) |
| Release assets include `ffmpeg-…zip` and `LICENSES.chromium.html` | `own-electron-update-process.md` step 7 | Not done: no ffmpeg zip; the notices are only inside the Electron zip (MEASURED) |
| "Push the fully patched Electron tree as a tag" | same, step 13 | Not done for erfana.1 (MEASURED) |
| Public fork `qodeca/electron` / "neutral name" | `own-electron-build-plan.md` decision 8; `surface-embed-plan.md` row 8 | Superseded by `erfana-electron`, which is not neutral (§ 6.2) |
| "Stay private through shadow mode" | `surface-embed-plan.md` row 8 | Stale: there is no shadow mode (ADR decision 9), and the repo is already public |
| "A scan of the generated licence file … was not done" | `own-electron-build-plan.md` § 5 | Now partly done (§ 4); the human pass is still open |
| Export rules: "No statement found" | same | Found: BIS publicly-available rule (§ 7) |

## 11. Sources

- Repo files: `LICENSE`, `CLA.md`, `TRADEMARKS.md`, `THIRD-PARTY-LICENSES.md`, `electron-builder.yml`; `origin/develop:docs/adrs/0014-…md`; `.local/browser-tab-direction/*.md`; `.local/erfana-electron-backup/{README.md,build/BUILD.md,build/lib/common.sh,build/reports/*,series/,chromium-files/}`.
- Commands (2026-12-19): `gh repo view qodeca/erfana-electron`; `gh release view/download` (`v46.0.0-beta.5-erfana.1`, `pr54314-erfana-fixes-1-5-macos-arm64`); `gh api …/commits/<sha>` and `…/git/refs/tags`; `unzip -l`/`-p`; `plutil -p`; a Python scan of `LICENSES.chromium.html`; `ffmpeg -buildconf` on the shipped Erfana 0.24.1 binary; `curl` of Electron `build/args/*.gn`, `BUILD.gn`, `script/generate-credits.py` and `script/zip_manifests/*` at `v44.9.3`, `v46.0.0-beta.5` and `main`; the stock `SHASUMS256.txt` of v46.0.0-beta.5.
- Web: https://trademark-policy.openjsf.org ; https://trademark-list.openjsf.org ; https://www.via-la.com/licensing-2/avc-h-264/ ; https://www.via-la.com/licensing-2/aac/ ; https://www.openh264.org/BINARY_LICENSE.txt ; https://chromium.googlesource.com/chromium/src/+/refs/heads/main/media/media_options.gni ; https://chromium.googlesource.com/chromium/third_party/ffmpeg/+/refs/heads/master/README.chromium ; https://github.com/FFmpeg/FFmpeg/blob/n6.0/configure ; https://www.bis.gov/learn-support/encryption-controls/encryption-items-not-subject-to-ear ; https://www.sidley.com/en/insights/newsupdates/2021/04/bis-loosens-controls-on-less-sensitive-mass-market-encryption-items ; https://commission.europa.eu/news-and-media/news/safer-and-more-secure-digital-products-2026-09-11_en ; https://digital-strategy.ec.europa.eu/en/policies/cra-reporting ; https://groups.google.com/a/chromium.org/g/media-dev/c/80DWocpvn1g/m/9GvJ5obgAwAJ
- Not re-read today: the GNU GPL FAQ (HTTP 429), the full text of EU Regulation 2021/821 and of Regulation 2024/2847.

## Challenge review

Reviewer: adversarial pass, 2026-12-19. I re-ran the report's checks and tried to refute each key claim with primary sources. Scratch copies live under the session scratchpad; nothing in the repo or on GitHub was changed. Tags follow the report: MEASURED (command named), SOURCED (URL), INFERRED.

### Verdicts on the 17 key claims

| # | Claim (short) | Verdict | Evidence |
|---|---|---|---|
| 1 | `qodeca/erfana-electron` is public, no licence file | Confirmed | MEASURED: `gh repo view` → `visibility PUBLIC`, `licenseInfo null`; root listing has no LICENSE. README has no licence line either (`gh api …/readme`). |
| 2 | Release title and OpenJS "incorrect" patterns; Electron® word mark and logo #6059038 | Confirmed, one nuance | SOURCED: policy PDF (adopted 2021-01-12) lines "Incorrect: <mark> - <your product name>" and "<your product/company name> - <mark>"; list PDF "Electron ®", "Electron Logo. US Reg. #6059038". Nuance: those example lines sit in the paragraph about marks used "to communicate compatibility". The general rules ("must not be used as part of your product name"; "Do not use … more prominently than your own … product … name") are the firmer basis and also catch the title, which leads with "Electron". |
| 3 | Binary reports `Electron`, `com.github.Electron`, `46.0.0-beta.5`, ships `electron.icns` | Confirmed | MEASURED: `unzip -p … Info.plist \| plutil -p -`, `unzip -p … version`. |
| 4 | Release zip has LICENSE 1,096 B and LICENSES.chromium.html 5,812,841 B, 494 entries; fixes-1-5 zip has neither | Confirmed | MEASURED: `unzip -l` (darwin); `grep -c 'class="product"'` = 494; remote zip directory read of the fixes-1-5 zip shows no LICENSE entries. Also MEASURED: linux-x64 (5,828,899 B) and win32-x64 (5,924,523 B) zips carry both files too. |
| 5 | Non-official builds copy `sample_credits.html` as `LICENSES.chromium.html` | Confirmed | SOURCED: Electron `BUILD.gn` at v46.0.0-beta.5 line 48 and the `else` branch at 2132–2135. And it is live on our own repo – see missed item M1. |
| 6 | `proprietary_codecs`/`ffmpeg_branding` at 44.9.3, 46 beta.5, main; `is_component_ffmpeg`; release.gn unchanged | Confirmed | MEASURED: `curl` of `build/args/all.gn`, `release.gn`, `ffmpeg.gn` at all three refs; all three `BUILD-INFO-*.json` import `release.gn` with only `override_electron_version` (plus a snapshot toolchain on mac). |
| 7 | `proprietary_codecs` also turns on OpenH264, platform HEVC, HLS; Cisco cover only for Cisco's binary | Confirmed, one correction | SOURCED: `media_options.gni` at tag `160.0.8195.20` (not only `main`) has the same lines; `webrtc.gni` `rtc_use_h264 = media_use_openh264`; openh264.org BINARY_LICENSE item 1 ("separately downloaded … not integrated"). Correction: at 160, `enable_hevc_parser_and_hw_decoder` also covers **Linux** (`is_win \|\| is_apple \|\| is_android \|\| is_linux`), not only Windows and macOS. |
| 8 | AVC 100k free then USD 0.20; AAC no free tier, USD 0.98, USD 15,000 / 1,000 entry fee | Confirmed | SOURCED: via-la.com AVC and AAC pages, fetched today. Small nuance: the AAC page also mentions an "Alternative Rate Structure" and PC-software pricing "for products approved by Via LA"; the report notes the second, not the first. |
| 9 | Stock Electron publishes codec-free `ffmpeg-v46.0.0-beta.5-*.zip`; our release has none | Confirmed | MEASURED: stock `SHASUMS256.txt` lists 8 ffmpeg zips; `gh release view` asset list has none. |
| 10 | LGPL-2.1 § 6(d) "from the same place" vs GPL-3 § 6(d) third-party server | Weak | The quotes are right, but § 6 is the wrong section to lead with. § 6 covers a "work that uses the Library". Blink's WebKit-derived code and FFmpeg are the Library itself, shipped in object form, so **§ 4** governs: "accompany it with the complete corresponding machine-readable source code", and "offering equivalent access … from the same place satisfies" that. § 4 has **no** written-offer route, so the report's "§ 6(c) three-year written offer" alternative (§ 3.2, § 3.4) may not be available for the Blink/FFmpeg parts (MEASURED: LGPL text in our `LICENSES.chromium.html`; reading INFERRED – lawyer). This makes Q1 stricter, not looser. |
| 11 | Notices list LGPL for WebKit and ffmpeg; files our patches modify are all BSD-style | Confirmed, scope gap | MEASURED: credits scan lists 31 entries with LGPL text, including `WebKit` and `ffmpeg`. Header check reproduced (Chromium Authors / Google / Opera BSD headers). Gaps: the copies checked are at Chromium **162.0.8220.0**, but the shipped build is **160.0.8195.20**; and the PR #54314 Chromium patch (`components/surface_embed/browser/surface_embed_host.cc`) is outside `series/chromium/`, so it was not in the checked set (a Chromium Authors file, so likely BSD – INFERRED). |
| 12 | CLA § 3 lets Qodeca license under any terms, so Erfana's GPL binds Qodeca weakly | Weak | Tagged INFERRED in the table, but § 1 item 2 states as fact "Qodeca owns Erfana's copyright (CLA § 3)". CLA § 3 is a **non-exclusive licence grant**, not a copyright assignment (MEASURED: `CLA.md` line 15, "perpetual, worldwide, non-exclusive … licence"). Contributors keep their copyright. The conclusion (Qodeca may relicense) holds; the wording "owns" does not. |
| 13 | Self-building creates no new codec patent duty, because Erfana already ships the codecs | Weak | INFERRED reasoning that ignores a fact the report itself measured: Qodeca now publishes **standalone** Electron runtimes for three platforms (`electron-v46.0.0-beta.5-{darwin-arm64,linux-x64,win32-x64}.zip`) that anyone can download, each with H.264/AAC decoding and the OpenH264 encoder. That is a codec-bearing distribution separate from Erfana. Whether the pools count it as an end product is a lawyer question, but "the end product is Erfana either way" is not true for those zips. |
| 14 | Publicly available standard-crypto object code is not subject to the EAR when its source is public | Weak | The cited BIS page says object code is not subject to the EAR "when the corresponding source code is also 'publicly available' **and has been notified as specified under Part 742.15(b)**". The "standard crypto needs no notice since 2021" part comes from the Sidley article, not BIS. The BIS page also has **Note 2**: an item "is not considered publicly available merely because it incorporates … publicly available open source code"; "a new item with encryption functionality has been created which would need to be evaluated as a whole". That applies to Erfana and to our Electron zips. Conclusion likely still low risk, but the report overstates what the page says (SOURCED: https://www.bis.gov/learn-support/encryption-controls/encryption-items-not-subject-to-ear). |
| 15 | CRA reporting since 2026-09-11; main duties from 2027-12-11 | Confirmed | SOURCED: Commission news item of 2026-09-11 and digital-strategy CRA reporting page, both fetched today. |
| 16 | Erfana 0.24.1 ships ffmpeg 6.0 with `--enable-gpl --enable-nonfree --enable-libx264 --enable-libx265`; configure says unredistributable; none of its nonfree libs enabled | Confirmed | MEASURED: `ffmpeg -buildconf` on the installed binary; SOURCED: FFmpeg n6.0 `configure` line 101–102 and `EXTERNAL_LIBRARY_NONFREE_LIST` (decklink, libfdk_aac, libtls). I also checked `HWACCEL_LIBRARY_NONFREE_LIST` (cuda_nvcc, cuda_sdk, libnpp): none enabled either. |
| 17 | `THIRD-PARTY-LICENSES.md` lists `electron@44.9.3` with no "modified" note; `TRADEMARKS.md` has no Electron or Chromium | Confirmed | MEASURED: line 2823; `grep -i "electron\|chromium" TRADEMARKS.md` returns nothing. |

Tally: 13 confirmed (4 of them with a nuance, correction or scope gap), 4 weak (claims 10, 12, 13, 14), 0 refuted.

### Missed by the report

- **M1. The placeholder-credits trap is already live, on the release GitHub shows as "Latest".** `pr54314-ci-builds-2026-12-17` (marked `Latest`) hosts eight `*__dist.zip` runtimes. The two I opened (`darwin_arm64`, `win_x64`) carry a **401-byte** `LICENSES.chromium.html` whose text is "This is sample credits page. To get correct credits page, set `generate_about_credits=true`" (MEASURED: remote zip directory read and file read). So those public binaries ship without Chromium's third-party notices. L9 should cover this release, not only the fixes-1-5 build, and "Latest" should point at something else.
- **M2. Three unpublished patched trees, not one.** The `erfana.1` release has three `BUILD-INFO` files with three different `electron_patched_commit` values: darwin `f274706d…`, linux `6b423194…`, windows `ba268fe5…`. All three return HTTP 422 on GitHub (MEASURED). Only the Windows `kit_commit 3ae16f8b…` exists. L2/Q2 must cover each platform's tree.
- **M3. MPL-2.0 is a second source-duty origin.** The credits list MPL-2.0 for `symphonia-*` (13 Rust crates), `AXE-CORE`, `hunspell`, NSS/NSPR and others (MEASURED, credits scan). MPL-2.0 § 3.2(a): when shipping the Executable Form, the Source Code Form "must also be made available" and recipients must be told "how they can obtain a copy". The § 3.1 table lists only GPL and LGPL as source-duty sources.
- **M4. LGPL-2.1 § 4 versus § 6** – see claim 10. The lawyer question Q1 should name § 4.
- **M5. CRA open-source steward date is not in conflict.** The official CRA reporting page says stewards' reporting duties (Article 24(3)) apply from **2027-12-11** (SOURCED: https://digital-strategy.ec.europa.eu/en/policies/cra-reporting). § 8's "sources conflict" can be replaced by this.
- **M6. The standalone runtime zips need their own naming and notice line.** Claim 13 and § 6.2 treat the zips as an internal build input, but they are public downloads with the Electron name, icon and logo. If they stay public, they need the disclaimer and licence line themselves, not only Erfana's release (INFERRED).
- **M7. HEVC on Linux** – see claim 7; option B/C wording in § 5.4 should say Linux too.
- **M8. GPL source for the already-shipped `ffmpeg-static` binary.** § 3.1 says the "source next to the download" line "can cover it", but Erfana's v0.24.1 release body names no source today (report's own L3). This is a current, not future, gap for a GPL-3 binary (MEASURED in report; INFERRED gap).

### Sources used in this review

- Commands: `gh repo view`, `gh api …/contents`, `…/git/refs/tags`, `…/commits/<sha>` for all three patched commits, `gh release list/view/download` (BUILD-INFO files), a Python HTTP-range zip reader over the linux, windows, CI-build and fixes-1-5 assets, `unzip`, `plutil`, a credits scan of the local `LICENSES.chromium.html` copy, `ffmpeg -buildconf`, `curl` of Electron `build/args/*.gn` and `BUILD.gn`, Chromium `media_options.gni` at `refs/tags/160.0.8195.20`, WebRTC `webrtc.gni`, FFmpeg n6.0 `configure`.
- Web: https://trademark-policy.openjsf.org (PDF, extracted with PDFKit); https://trademark-list.openjsf.org ; https://www.via-la.com/licensing-2/avc-h-264/ ; https://www.via-la.com/licensing-2/aac/ ; https://www.openh264.org/BINARY_LICENSE.txt ; https://www.bis.gov/learn-support/encryption-controls/encryption-items-not-subject-to-ear ; https://commission.europa.eu/news-and-media/news/safer-and-more-secure-digital-products-2026-09-11_en ; https://digital-strategy.ec.europa.eu/en/policies/cra-reporting
