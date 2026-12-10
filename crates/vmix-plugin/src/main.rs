use streamdeck_plugin::Plugin;
use vmix_plugin::state::{AppState, GlobalHook};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    vmix_plugin::force_link();
    if std::env::var_os("RUST_LOG").is_none() {
        std::env::set_var("RUST_LOG", "warn");
    }
    let state = AppState::default();
    Plugin::builder(std::env::args().skip(1))
        .state(state.clone())
        .lifecycle(GlobalHook { state })
        .add_registered_actions()
        // DRM protection encrypts manifest.json at rest, so the plugin must not read it at
        // runtime. The action UUIDs are checked against the manifest by
        // tests/manifest_actions.rs instead, at build time.
        .skip_manifest_check()
        .run()
        .await?;
    Ok(())
}
