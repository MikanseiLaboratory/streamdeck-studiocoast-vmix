# Release notes

## 0.5.2.0

- The sixteen per-category Shortcut actions are visible again, each with its own icon. Hiding them in 0.5.0.0 removed the way to pick a function list scoped to a category; the icon was the real problem and it is fixed.


## 0.5.1.0

- Every action is listed again. The 2-30 action range is a Recommendation in the plugin guidelines' Grouping section, and hiding actions to reach it removed distinct functionality, so the previous release's hiding is reverted. UUIDs never changed.


## 0.5.0.0

- Marketplace compliance: the action list is now 30 entries (the guideline ceiling); hidden entries stay registered and keep their UUIDs.
- The property inspector title uses the current product name.


## 0.4.1.0


- Builds on `streamdeck-plugin` 0.2.0, which no longer reads `manifest.json` at runtime. The
  previous release worked around that in `main`; the workaround is gone and the action UUID
  check runs in `crates/vmix-plugin/tests/manifest_actions.rs`.
- Behaviour, settings and action IDs are unchanged.

## 0.4.0.0

- **DRM protection.** The manifest now declares `SDKVersion: 3`, so Marketplace packages are
  encrypted and integrity-checked after upload. Requires Stream Deck 7.1 or later.
- The plugin no longer reads `manifest.json` at runtime, which DRM does not allow. The action UUID
  check moved to `crates/vmix-plugin/tests/manifest_actions.rs`, so a mismatch still fails the build.
Behaviour, settings and action IDs are unchanged.
## 0.3.1.0

- Requires **Stream Deck 7.1 or later**. The plugin now targets the current Stream Deck release
  line; the minimum version is declared in the manifest, so Stream Deck will not offer the update to
  older installs.
- Declares macOS 13 Ventura as the minimum on macOS, which is what Stream Deck 7.1 itself requires.
- Adds a support link (`SupportURL`) to the manifest, available from Stream Deck 6.9, so the
  Stream Deck app and the product page can point at the issue tracker.
No action or settings changed: action IDs, action settings and profiles are untouched by this
release.
## 0.3.0.0
First Marketplace release.
### New
- Listed on Elgato Marketplace, so the plugin installs from the Stream Deck app instead of a
  GitHub release download.
### Changed
- Plugin is now named **vMix Remote**; the category in the actions list is **vMix Remote**.
- New icon set: 256/512 plugin icon, 28/56 category icon, and a 20/40 monochrome icon for every
  action, so actions are distinguishable in the actions list.
- Key faces match the icon set and stay readable at 72 px.
- The 16 per-category shortcut actions are hidden from the actions list. They were duplicates of
  **Shortcut**, which already lets you pick the category, and they keep working in existing
  profiles under the same action IDs.
### Notes
- Windows 10+ and macOS 10.15+ are supported.
- Existing profiles and action settings are unchanged: no action UUID changed.

## Marketplace submission
Attach `dist/dev.mikanseilaboratory.vmix.streamDeckPlugin` from the release workflow, and the
listing media from `marketplace/`. See [submission.md](submission.md).
