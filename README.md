# vMix Remote for Stream Deck

Stream Deck plugin for any number of named vMix instances.

- **Marketplace** — coming soon; this release is the submission.
- **Manual install** — [latest release](https://github.com/MikanseiLaboratory/streamdeck-studiocoast-vmix/releases/latest)
  (`.streamDeckPlugin`, double-click to install).

## Requirements

- Stream Deck 7.1+
- vMix 22+ with the TCP API enabled (Settings → Web Controller, port 8099)
- Windows 10 or 11 (64-bit), macOS 13 Ventura or later

## Use

1. In vMix, enable **Settings → Web Controller → TCP API**.
2. `127.0.0.1:8099` is already listed. Other machines are added by IP address from **Manage instances**.
3. Choose a target. Input and Mix lists come from that vMix.

If it stays on Connecting or Unreachable, the reason is on the instance card. The same lines are appended to:

- Windows: `%APPDATA%\Elgato\StreamDeck\logs\dev.mikanseilaboratory.vmix.log`
- macOS: `~/Library/Logs/ElgatoStreamDeck/dev.mikanseilaboratory.vmix.log`

## Build

`vmix-rs` is pulled from crates.io at the version pinned in `Cargo.toml`.

```sh
cargo test --workspace
cargo run -p vmix-plugin --bin typegen
cd pi && npm install && npm run build
```

`INSTALL=1 ./publish.sh` installs the local build. `publish.ps1 -Pack` also produces the
`.streamDeckPlugin` installer.

## Icons and Marketplace assets

The icon set and the listing images are generated, not hand-drawn, so they cannot drift from what
the plugin paints on a key:

```sh
cd tools/marketplace && npm install

npm run icons     # images/plugin, images/category, images/actions, images/keys
npm run listing   # marketplace/app-icon-288.png, thumbnail and gallery
npm run check     # manifest and asset rules that CI can verify
```

Both scripts read the glyph paths and action IDs from `crates/vmix-plugin/src/render.rs` and
`actions.rs`. See [marketplace/submission.md](marketplace/submission.md) for the publishing
checklist and [marketplace/description.md](marketplace/description.md) for the listing copy.

## License

[MIT](LICENSE-MIT) OR [Apache-2.0](LICENSE-APACHE).
