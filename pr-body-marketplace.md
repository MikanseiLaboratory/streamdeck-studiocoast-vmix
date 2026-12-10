## Why

The plugin is not on [Elgato Marketplace](https://maker.elgato.com) yet, so users have to find a GitHub release and install it by hand. This PR takes it through the publishing requirements that can be fixed in the repository.

## What changed

**Metadata** — the plugin is named `vMix Remote` and the category is `vMix Remote`. The guidelines forbid the maker name in the name and the category, so `vMix [MikanseiLaboratory]` is gone; the author field carries the maker.

**Icons** — every icon is generated from the glyphs and action IDs in `crates/vmix-plugin/src/render.rs` and `actions.rs`, so the listing can never show a key the plugin cannot draw:

| Asset | Before | After |
| --- | --- | --- |
| Plugin icon | 72 px image | 256 / 512 PNG |
| Category icon | 72 px coloured | 28 / 56 monochrome, transparent |
| Action icon | one shared 72 px image | 20 / 40 monochrome, one per action |
| Key faces | 72 px icon, 61× | 144 px SVG per action |

**Actions list** — 16 `shortcut-*` actions were the same action with a different preselected category. They are hidden with `VisibleInActionsList: false`; UUIDs and settings are untouched, so existing profiles keep working. 45 actions remain visible, down from 61.

**Listing kit** — `marketplace/` holds the 288 px app icon, the 1920×960 thumbnail and three gallery images, the description, the release notes, and `submission.md`, which maps every requirement to its status and lists what still has to happen in Maker Console.

**CI** — `tools/marketplace/check-marketplace.mjs` verifies the name, description length, UUID rules, icon dimensions and listing media in the `test` job. It needs no Rust build.

## Verification

- `cargo test --workspace` — 11 passed
- `npm run build` in `pi/` — clean
- `streamdeck validate` — successful
- `streamdeck pack` — `dev.mikanseilaboratory.vmix.streamDeckPlugin`, 158 files, 6.7 MiB (Windows binary from a local build; the macOS binary comes from the release workflow)
- `node tools/marketplace/check-marketplace.mjs` — passes, two warnings

## Still required to publish

1. Tag `v0.3.0.0`, so the release workflow produces the package with both platform binaries.
2. Maker Console: organization, Maker Agreement, upload, media, submit for review (4–10 working days).
3. A short demo video may be requested, because vMix is paid software.

Details in `marketplace/submission.md`.
