//! Keeps `manifest.json` and the compiled-in action registry in step.
//!
//! The plugin cannot do this at runtime: with DRM protection enabled the manifest is encrypted at
//! rest, so `main` runs with the framework's manifest check disabled. This test is the replacement,
//! and it runs in CI before anything is packaged.

use std::collections::BTreeSet;
use std::path::PathBuf;

use streamdeck_plugin::Registry;

fn manifest_path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../plugin/dev.mikanseilaboratory.vmix.sdPlugin/manifest.json")
}

#[test]
fn manifest_actions_match_registered_actions() {
    vmix_plugin::force_link();

    let mut registry = Registry::new();
    registry.add_registered();
    let registered: BTreeSet<String> = registry
        .uuids()
        .into_iter()
        .map(|uuid| uuid.to_ascii_lowercase())
        .collect();

    let path = manifest_path();
    let text = std::fs::read_to_string(&path)
        .unwrap_or_else(|error| panic!("cannot read {}: {error}", path.display()));
    let manifest: serde_json::Value =
        serde_json::from_str(&text).expect("manifest.json is not valid JSON");

    let uuid = manifest["UUID"].as_str().expect("manifest has no UUID");
    let actions = manifest["Actions"]
        .as_array()
        .expect("manifest has no Actions");
    let declared: BTreeSet<String> = actions
        .iter()
        .map(|action| {
            action["UUID"]
                .as_str()
                .expect("action without UUID")
                .to_ascii_lowercase()
        })
        .collect();

    for action_uuid in &declared {
        assert!(
            action_uuid.starts_with(&format!("{}.", uuid.to_ascii_lowercase())),
            "action UUID {action_uuid} is not prefixed with the plugin UUID {uuid}"
        );
    }

    let missing: Vec<_> = declared.difference(&registered).collect();
    let extra: Vec<_> = registered.difference(&declared).collect();
    assert!(
        missing.is_empty() && extra.is_empty(),
        "manifest and code disagree: declared but not registered {missing:?}, registered but not declared {extra:?}"
    );
}

#[test]
fn manifest_declares_stream_deck_71_and_sdk_3() {
    // DRM protection requires SDKVersion 3 and Stream Deck 6.9+; the plugin targets 7.1.
    let manifest: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(manifest_path()).expect("manifest readable"))
            .expect("manifest is JSON");

    assert_eq!(manifest["SDKVersion"].as_u64(), Some(3), "SDKVersion");
    let minimum = manifest["Software"]["MinimumVersion"]
        .as_str()
        .expect("Software.MinimumVersion");
    let major: u32 = minimum
        .split('.')
        .next()
        .and_then(|part| part.parse().ok())
        .expect("parseable minimum version");
    assert!(
        major >= 7,
        "DRM needs Stream Deck 6.9 or later, and the plugin targets 7.1; manifest says {minimum}"
    );
}
