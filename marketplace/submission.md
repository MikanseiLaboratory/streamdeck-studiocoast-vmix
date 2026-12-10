# Marketplace submission kit

Everything Elgato asks for in [Become a Maker](https://docs.elgato.com/marketplace/become-a-maker/),
[Submitting Products](https://docs.elgato.com/maker-console/submitting-products/) and the
[Plugin](https://docs.elgato.com/guidelines/stream-deck/plugins/) and
[Product](https://docs.elgato.com/guidelines/products/) guidelines, mapped to this repository.

Run `node tools/marketplace/check-marketplace.mjs` to re-verify the machine-checkable rows.

## 0. Compatibility

| Field | Value |
| --- | --- |
| Stream Deck | 7.1 or later |
| Windows | 10 or 11, 64-bit |
| macOS | 13 Ventura or later |
| vMix | 22 or later, TCP API on port 8099 |

Stream Deck 6.9 and later already require macOS 13, so the manifest declares 13 and not the
10.15 the plugin used to list. Windows stays at 10, which Stream Deck 7.1 still supports.

## 1. Plugin package

| Requirement | Where | Status |
| --- | --- | --- |
| `.streamDeckPlugin` passes `streamdeck validate` and `streamdeck pack` | release workflow, `streamdeck pack` | done |
| UUID is reverse DNS with author and product | `manifest.json` → `dev.mikanseilaboratory.vmix` | done |
| Action UUIDs are prefixed with the plugin UUID | `manifest.json` | done |
| Name is unique, ≤30 chars, English, no maker name, no special characters | `vMix Remote` | done, confirm availability in Maker Console |
| Author matches the Marketplace organization | `MikanseiLaboratory` | set the same organization name in Maker Console |
| Category set, distinct from other plugins, no maker name | `vMix Remote` | done |
| Plugin icon is PNG 256×256 and 512×512 | `images/plugin.png`, `images/plugin@2x.png` | done |
| Category icon is monochrome white on transparent, 28×28 and 56×56 | `images/category.png`, `@2x` | done |
| Action icons are monochrome white on transparent, 20×20 and 40×40 | `images/actions/*.png`, `@2x` | done |
| Key images are 72×72 / 144×144 or SVG | `images/keys/*.svg` (144, SVG) | done |
| Action names stay short and descriptive, tooltips provided | `manifest.json` | done |
| `showAlert` when a command fails | `crates/vmix-plugin/src/state.rs` `feedback` | done |
| Property inspector saves on change, has no Save button, validates input | `pi/src` | done |
| Logging for support | `tracing`, log path in README | done |
| 2–30 actions in the actions list | 61 registered, 45 visible | see note 1 |

**Note 1 — action count.** The plugin exposes 45 visible actions; the guideline recommends 30 or
fewer. Sixteen of the original 61 were duplicates of **Shortcut** (they differed only in the
preselected shortcut category) and are now hidden with `VisibleInActionsList: false`. Every remaining
action is a distinct vMix function, so they were kept visible rather than hidden purely to reach the
number. Consolidating the four audio dials and four transport dials into two mode-selector dials
would take it to 37 and is a sensible follow-up, but it changes settings for existing users, so it
is not part of this release.

**DRM.** Enabled. `SDKVersion: 3` plus `Software.MinimumVersion: "7.1"` is the pair Maker Console
needs; the package is encrypted and integrity-checked when it is uploaded, not when it is packed
locally, so the file you upload is plain and the file users install is not.

The two conditions DRM puts on a plugin were both open before this release:

| Condition | Status |
| --- | --- |
| Files are immutable — nothing is written into the plugin directory | was already true; logs go to `%APPDATA%\Elgato\StreamDeck\logs` / `~/Library/Logs/ElgatoStreamDeck` |
| The manifest is not read at runtime | the framework read `manifest.json` on start to compare action UUIDs; `main` now runs `skip_manifest_check()`, and `crates/vmix-plugin/tests/manifest_actions.rs` does that comparison at test time instead |

**Test the protected build before publishing.** Maker Console → the product → **Versions** → the new
version has a DRM-protected download. Install that build on both platforms and add a couple of keys
before submitting; if the plugin starts, the encryption path works.

## 2. Listing media

All files are in `marketplace/`, 1920×960 PNG unless stated.

| Slot | File | Content |
| --- | --- | --- |
| App icon (288×288 PNG) | `app-icon-288.png` | wordmark over the purple glow |
| Thumbnail | `thumbnail-1920x960.png` | name, claim, Stream Deck XL key layout |
| Gallery 1 | `gallery-1-program-preview-1920x960.png` | program/preview state on the keys |
| Gallery 2 | `gallery-2-dials-1920x960.png` | dial values and bars |
| Gallery 3 | `gallery-3-functions-1920x960.png` | the action set as key faces |

Regenerate with `node tools/marketplace/build-listing.mjs` after changing the glyphs in
`crates/vmix-plugin/src/render.rs`. The photographic backdrops in `tools/marketplace/backdrop/` were
generated with Gemini image generation and are composited under artwork drawn from the plugin's own
rendering code.

## 3. Text fields

- **Name** — `vMix Remote`
- **Description** — `marketplace/description.md` (1,209 characters; first 250 characters are prose)
- **Release notes** — `marketplace/release-notes.md`
- **Price** — Free.
- **Tags** — Stream Deck, Windows, macOS, Stream Deck XL, Stream Deck +, video, live production
- **Additional links** — repository, issue tracker
- **AI usage** — declare the image generation, see the note at the end of `description.md`

## 4. Submit

1. **Package — done.** The local checkout can only build Windows, so the macOS binary comes from CI:

   ```sh
   git tag v0.4.0.0
   git push origin v0.4.0.0
   ```

   The `release` workflow assembles `bin/plugin.exe`, the universal `bin/plugin` (`lipo` of arm64 and
   x64) and the property inspector, runs `streamdeck pack`, and attaches
   `dev.mikanseilaboratory.vmix.streamDeckPlugin` to the GitHub release.

   Tagged and published: <https://github.com/MikanseiLaboratory/streamdeck-studiocoast-vmix/releases/tag/v0.4.0.0>
   — `dev.mikanseilaboratory.vmix.streamDeckPlugin`, 6.0 MB. Verified after download: `bin/plugin.exe`
   is a PE binary, `bin/plugin` starts with `ca fe ba be` (universal Mach-O), and the packaged
   `manifest.json` reports `vMix Remote` 0.4.0.0, `SDKVersion` 3, `Software.MinimumVersion` 7.1, 61 actions with
   45 visible.

2. **Maker Console** — <https://maker.elgato.com>
   - Create the organization `MikanseiLaboratory` and sign the Maker Agreement (one time).
   - **Create product** → product type *Stream Deck plugin* → upload the `.streamDeckPlugin`.
   - Fill in name, description, tags, price, links, release notes.
   - Upload the app icon, thumbnail and three gallery items.
   - Submit for review. Reviews take 4–10 working days; leave *Automatically publish after being
     approved* selected unless a launch date is planned.

3. **After approval** — the product page appears at
   `https://marketplace.elgato.com/product/vmix-remote-<id>`. Add that URL to the README badge and,
   if you like, to `URL` in the manifest for the next release.

## 5. Open items

- **Demo video.** The review guidance requires a video for products that integrate with paid
  software. vMix is commercial, so a 60–90 second demo (install from Marketplace, add keys, switch
  program/preview in a live vMix) may be requested. Record it on the release build; MP4 1920×1080,
  under 250 MB, with a 1920×960 thumbnail.
- **macOS signing.** The macOS binary is unsigned. Marketplace installs are unpacked by the Stream
  Deck app, so Gatekeeper usually does not block them, but if review or users report
  "cannot be opened", sign and notarize `bin/plugin` with a Developer ID Application certificate and
  `notarytool` in the `package` job.
- **Name availability.** `vMix Remote` is not in the Marketplace catalog today, but the name is
  reserved on product creation; if it is taken, fall back to `Mix Remote` and update the manifest,
  `en.json`, listing images and these documents.
