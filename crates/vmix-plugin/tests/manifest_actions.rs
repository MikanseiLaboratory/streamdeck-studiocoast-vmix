//! Keeps `manifest.json` and the compiled-in action registry in step.
//!
//! The host does not read the manifest at runtime: with DRM protection enabled the manifest is
//! encrypted at rest, so this check lives in a test and runs before anything is packaged.

use std::collections::BTreeSet;
use std::path::PathBuf;

use streamdeck_plugin::{verify_manifest, Registry};

fn manifest_path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../plugin/dev.mikanseilaboratory.vmix.sdPlugin/manifest.json")
}

fn read_manifest() -> serde_json::Value {
    let path = manifest_path();
    let text = std::fs::read_to_string(&path)
        .unwrap_or_else(|error| panic!("cannot read {}: {error}", path.display()));
    serde_json::from_str(&text).expect("manifest.json is not valid JSON")
}

#[test]
fn manifest_actions_match_registered_actions() {
    vmix_plugin::force_link();

    let mut registry = Registry::new();
    registry.add_registered();
    let path = manifest_path();
    verify_manifest(&registry, &path)
        .unwrap_or_else(|error| panic!("manifest and code disagree: {error}"));

    let manifest = read_manifest();
    let uuid = manifest["UUID"].as_str().expect("manifest has no UUID").to_ascii_lowercase();
    let declared: BTreeSet<String> = manifest["Actions"]
        .as_array()
        .expect("manifest has no Actions")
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
            action_uuid.starts_with(&format!("{uuid}.")),
            "action UUID {action_uuid} is not prefixed with the plugin UUID {uuid}"
        );
    }
}

#[test]
fn manifest_declares_the_drm_pair() {
    // DRM protection requires SDKVersion 3 and Stream Deck 6.9+; the plugin targets 7.1.
    let manifest = read_manifest();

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
