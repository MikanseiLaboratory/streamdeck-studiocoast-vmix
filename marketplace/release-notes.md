# Release notes — 0.3.0.0

First Marketplace release.

## New

- Listed on Elgato Marketplace, so the plugin installs from the Stream Deck app instead of a
  GitHub release download.

## Changed

- Plugin is now named **vMix Remote**; the category in the actions list is **vMix Remote**.
- New icon set: 256/512 plugin icon, 28/56 category icon, and a 20/40 monochrome icon for every
  action, so actions are distinguishable in the actions list.
- Key faces match the icon set and stay readable at 72 px.
- The 16 per-category shortcut actions are hidden from the actions list. They were duplicates of
  **Shortcut**, which already lets you pick the category, and they keep working in existing
  profiles under the same action IDs.

## Notes

- Existing profiles and action settings are unchanged: no action UUID changed.
- Windows 10+ and macOS 10.15+ are supported, Stream Deck 6.4 or later.

## Marketplace submission

Attach `dist/dev.mikanseilaboratory.vmix.streamDeckPlugin` from the release workflow, and the
listing media from `marketplace/`. See [submission.md](submission.md).
