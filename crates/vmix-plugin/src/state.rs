use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use serde_json::{json, Value};
use streamdeck_plugin::{
    async_trait, CommandSender, PluginLifecycle, PluginService, Result, Target,
};
use tokio::sync::Mutex;
use vmix_pool::{resolve_targets, PoolEvent, PoolOptions, VmixInstanceConfig, VmixPool};

use crate::contracts::{
    localhost_instance, ActionSettings, GlobalSettings, TargetSelector, LOCALHOST_ID,
};
use crate::kind::ActionKind;
use crate::ops;
use crate::render::{self, Segment, SegmentState};

struct LiveKey {
    kind: ActionKind,
    action: String,
    settings: ActionSettings,
    segments: HashMap<String, SegmentState>,
    titles: HashMap<String, String>,
    levels: HashMap<String, f32>,
    title: String,
    last_layout: Option<String>,
    last_feedback: Option<String>,
    last_face: Option<String>,
    multi: bool,
}

struct Runtime {
    sender: Mutex<Option<CommandSender>>,
    keys: Mutex<HashMap<String, LiveKey>>,
    inspectors: Mutex<HashSet<String>>,
    global: Mutex<GlobalSettings>,
    pending: Mutex<HashMap<String, String>>,
    last_inputs: Mutex<Option<String>>,
    /// Serializes the provisional localhost connection with the saved settings.
    connect: Mutex<()>,
    /// Set once Stream Deck has delivered global settings. Until then, do not save defaults.
    settings_applied: AtomicBool,
}

#[derive(Clone)]
pub struct AppState {
    pub pool: VmixPool,
    runtime: Arc<Runtime>,
}

impl Default for AppState {
    fn default() -> Self {
        Self::new(PoolOptions::default())
    }
}

impl AppState {
    pub fn new(options: PoolOptions) -> Self {
        let state = Self {
            pool: VmixPool::new(options),
            runtime: Arc::new(Runtime {
                sender: Mutex::new(None),
                keys: Mutex::new(HashMap::new()),
                inspectors: Mutex::new(HashSet::new()),
                global: Mutex::new(GlobalSettings::default()),
                pending: Mutex::new(HashMap::new()),
                last_inputs: Mutex::new(None),
                connect: Mutex::new(()),
                settings_applied: AtomicBool::new(false),
            }),
        };
        state.spawn_events();
        state
    }

    pub async fn note_sender(&self, sender: CommandSender) {
        let start = {
            let mut current = self.runtime.sender.lock().await;
            if current.is_some() {
                false
            } else {
                if std::env::var_os("RUST_LOG").is_none() {
                    std::env::set_var("RUST_LOG", "warn");
                }
                streamdeck_plugin::init_tracing(sender.clone(), "dev.mikanseilaboratory.vmix");
                tracing::debug!("vmix plugin ready");
                let _ = sender.get_global_settings(None);
                *current = Some(sender);
                true
            }
        };
        if !start {
            return;
        }
        let state = self.clone();
        tokio::spawn(async move {
            for attempt in 1..=4 {
                tokio::time::sleep(Duration::from_millis(500)).await;
                if state.runtime.settings_applied.load(Ordering::SeqCst) {
                    return;
                }
                tracing::debug!(attempt, "requesting vMix global settings again");
                let Some(sender) = state.runtime.sender.lock().await.clone() else {
                    return;
                };
                let _ = sender.get_global_settings(None);
            }
            if !state.runtime.settings_applied.load(Ordering::SeqCst) {
                tracing::warn!(
                    "vMix global settings were not received; staying on Localhost 127.0.0.1:8099"
                );
            }
        });
    }

    async fn bootstrap_localhost(&self) {
        self.reconcile_provisional().await;
    }

    /// Connect every id a visible key points at, using 127.0.0.1:8099 until saved settings arrive.
    async fn reconcile_provisional(&self) {
        let _guard = self.runtime.connect.lock().await;
        if self.runtime.settings_applied.load(Ordering::SeqCst) {
            return;
        }
        let ids = {
            let keys = self.runtime.keys.lock().await;
            provisional_ids(keys.values().map(|key| &key.settings.common.target))
        };
        let current = self.pool.configs();
        let same = current.len() == ids.len()
            && ids.iter().all(|id| {
                current.iter().any(|config| {
                    config.id == *id && is_loopback_host(&config.host) && config.port == 8099
                })
            });
        if same {
            return;
        }
        tracing::debug!(
            ids = ?ids,
            "connecting visible vMix targets at 127.0.0.1:8099 before saved settings arrive"
        );
        let configs = ids.into_iter().map(local_instance).collect();
        self.pool.reconcile(configs, Vec::new()).await;
    }

    pub async fn apply_global_value(&self, value: &Value) {
        if value.is_null() {
            tracing::warn!(
                "vMix global settings payload was empty; connecting to Localhost without saving"
            );
            self.bootstrap_localhost().await;
            return;
        }
        match serde_json::from_value::<GlobalSettings>(value.clone()) {
            Ok(settings) => self.apply_global(settings).await,
            Err(error) => {
                tracing::warn!(%error, "could not read vMix global settings; connecting to Localhost without saving");
                self.bootstrap_localhost().await;
            }
        }
    }

    pub async fn apply_global(&self, mut settings: GlobalSettings) {
        let _guard = self.runtime.connect.lock().await;
        self.runtime.settings_applied.store(true, Ordering::SeqCst);
        tracing::debug!(
            seeded = settings.seeded,
            instances = settings.instances.len(),
            "received vMix settings"
        );
        for instance in &settings.instances {
            tracing::debug!(
                id = %instance.id,
                name = %instance.name,
                host = %instance.host,
                port = instance.port,
                enabled = instance.enabled,
                "vmix instance"
            );
        }
        let mut persist = false;
        if !settings.seeded {
            if settings.instances.is_empty() {
                settings.instances.push(localhost_instance());
                tracing::debug!("registered default Localhost vMix at 127.0.0.1:8099");
            }
            settings.seeded = true;
            persist = true;
        }
        if persist {
            if let Some(sender) = self.runtime.sender.lock().await.clone() {
                if let Ok(value) = serde_json::to_value(&settings) {
                    let _ = sender.set_global_settings(&value);
                }
            }
        }
        if settings.instances.is_empty() {
            tracing::warn!(
                "saved vMix list is empty; connecting to Localhost without changing saved settings"
            );
            let instance: VmixInstanceConfig = localhost_instance().into();
            let groups = settings.groups.iter().cloned().map(Into::into).collect();
            self.pool.reconcile(vec![instance], groups).await;
        } else {
            let instances = settings.instances.iter().cloned().map(Into::into).collect();
            let groups = settings.groups.iter().cloned().map(Into::into).collect();
            self.pool.reconcile(instances, groups).await;
        }
        *self.runtime.global.lock().await = settings;
        let contexts: Vec<String> = self.runtime.keys.lock().await.keys().cloned().collect();
        for context in contexts {
            self.refresh_key(&context).await;
        }
        self.push_status_to_open_inspectors().await;
    }

    pub async fn upsert_key(
        &self,
        context: &str,
        kind: ActionKind,
        action: &str,
        settings: ActionSettings,
        multi: bool,
    ) {
        let mut keys = self.runtime.keys.lock().await;
        let previous = keys.remove(context);
        let (segments, levels) = previous
            .map(|key| (key.segments, key.levels))
            .unwrap_or_default();
        keys.insert(
            context.to_string(),
            LiveKey {
                kind,
                action: action.to_string(),
                settings,
                segments,
                titles: HashMap::new(),
                levels,
                title: String::new(),
                last_layout: None,
                last_feedback: None,
                last_face: None,
                multi,
            },
        );
        drop(keys);
        // The property inspector matches status by the saved instance id, not "localhost".
        self.reconcile_provisional().await;
        self.refresh_key(context).await;
        if self.runtime.inspectors.lock().await.contains(context) {
            let context = context.to_string();
            self.push_status(&context).await;
            self.push_inputs_to(std::slice::from_ref(&context)).await;
        }
    }

    pub async fn remove_key(&self, context: &str) {
        self.runtime.keys.lock().await.remove(context);
        self.runtime.inspectors.lock().await.remove(context);
    }

    pub fn press(&self, context: &str) {
        let context = context.to_string();
        let state = self.clone();
        tokio::spawn(async move {
            state.run_press(&context).await;
        });
    }

    pub fn rotate(&self, context: &str, ticks: i32) {
        let context = context.to_string();
        let state = self.clone();
        tokio::spawn(async move {
            state.run_rotate(&context, ticks).await;
        });
    }

    pub fn dial_down(&self, context: &str) {
        let context = context.to_string();
        let state = self.clone();
        tokio::spawn(async move {
            state.run_dial_down(&context).await;
        });
    }

    pub fn touch_tap(&self, context: &str) {
        let context = context.to_string();
        let state = self.clone();
        tokio::spawn(async move {
            state.run_touch(&context).await;
        });
    }

    pub fn release(&self, context: &str) {
        let context = context.to_string();
        let state = self.clone();
        tokio::spawn(async move {
            state.run_release(&context).await;
        });
    }

    pub fn handle_inspector(&self, context: &str, payload: Value) {
        let context = context.to_string();
        let state = self.clone();
        tokio::spawn(async move {
            state.dispatch_inspector(&context, payload).await;
        });
    }

    fn spawn_events(&self) {
        let state = self.clone();
        tokio::spawn(async move {
            let mut events = state.pool.subscribe();
            loop {
                match events.recv().await {
                    Ok(event) => state.on_pool_event(event).await,
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                }
            }
        });
    }

    async fn targets_for(&self, settings: &ActionSettings) -> Vec<String> {
        let configs = self.pool.configs();
        let resolved = resolve_targets(
            &(&settings.common.target).into(),
            &configs,
            &self.pool.groups(),
        );
        if !resolved.is_empty() {
            return resolved;
        }
        loopback_fallback(&settings.common.target, &configs).unwrap_or(resolved)
    }

    async fn refresh_key(&self, context: &str) {
        let Some(snapshot) = self.key_snapshot(context).await else {
            return;
        };
        let targets = self.targets_for(&snapshot.settings).await;
        let mut segments = HashMap::new();
        let mut titles = HashMap::new();
        let mut levels = HashMap::new();
        for id in &targets {
            let connected = self
                .pool
                .status(id)
                .is_some_and(|status| status.is_connected());
            let params = snapshot.settings.params_for(id);
            let state = self.pool.state(id).unwrap_or_default();
            segments.insert(
                id.clone(),
                ops::segment_for(snapshot.kind, params, &state, connected),
            );
            let title = ops::title_for(snapshot.kind, params, &state);
            if !title.is_empty() {
                titles.insert(id.clone(), title);
            }
            if let Some(level) = ops::dial_level(snapshot.kind, params, &state) {
                levels.insert(id.clone(), level);
            }
        }
        if let Some(key) = self.runtime.keys.lock().await.get_mut(context) {
            key.segments = segments;
            key.titles = titles.clone();
            key.levels = levels;
            key.title = join_titles(&targets, &titles);
        }
        self.paint(context).await;
    }

    async fn refresh_instance(&self, context: &str, instance_id: &str) {
        let Some(snapshot) = self.key_snapshot(context).await else {
            return;
        };
        let targets = self.targets_for(&snapshot.settings).await;
        if !targets.iter().any(|id| id == instance_id) {
            return;
        }
        let connected = self
            .pool
            .status(instance_id)
            .is_some_and(|status| status.is_connected());
        let params = snapshot.settings.params_for(instance_id);
        let cached = self.pool.state(instance_id).unwrap_or_default();
        let segment = ops::segment_for(snapshot.kind, params, &cached, connected);
        let title = ops::title_for(snapshot.kind, params, &cached);
        let level = ops::dial_level(snapshot.kind, params, &cached);
        if let Some(key) = self.runtime.keys.lock().await.get_mut(context) {
            key.segments.insert(instance_id.to_string(), segment);
            if title.is_empty() {
                key.titles.remove(instance_id);
            } else {
                key.titles.insert(instance_id.to_string(), title);
            }
            match level {
                Some(level) => {
                    key.levels.insert(instance_id.to_string(), level);
                }
                None => {
                    key.levels.remove(instance_id);
                }
            }
            key.title = join_titles(&targets, &key.titles);
        }
        self.paint(context).await;
    }

    async fn on_pool_event(&self, event: PoolEvent) {
        match event {
            PoolEvent::Status(status) => {
                let contexts: Vec<String> =
                    self.runtime.keys.lock().await.keys().cloned().collect();
                for context in contexts {
                    if status.status.is_connected() {
                        self.refresh_instance(&context, &status.id).await;
                    } else {
                        let settings = self
                            .runtime
                            .keys
                            .lock()
                            .await
                            .get(&context)
                            .map(|key| key.settings.clone());
                        if let Some(settings) = settings {
                            let targets = self.targets_for(&settings).await;
                            if targets.iter().any(|id| id == &status.id) {
                                if let Some(key) = self.runtime.keys.lock().await.get_mut(&context)
                                {
                                    key.segments
                                        .insert(status.id.clone(), SegmentState::Unavailable);
                                    key.last_face = None;
                                }
                            }
                        }
                        self.paint(&context).await;
                    }
                }
                self.push_status_to_open_inspectors().await;
            }
            PoolEvent::Activator { id, name } => {
                let contexts: Vec<String> = self
                    .runtime
                    .keys
                    .lock()
                    .await
                    .iter()
                    .filter(|(_, key)| ops::event_affects(key.kind, &name))
                    .map(|(context, _)| context.clone())
                    .collect();
                for context in contexts {
                    self.refresh_instance(&context, &id).await;
                }
            }
            PoolEvent::Snapshot { id } => {
                let contexts: Vec<String> =
                    self.runtime.keys.lock().await.keys().cloned().collect();
                for context in contexts {
                    self.refresh_instance(&context, &id).await;
                }
                self.push_inputs().await;
            }
            PoolEvent::Function { id, ok } => {
                let Some(context) = self.runtime.pending.lock().await.remove(&id) else {
                    return;
                };
                let kind = self
                    .runtime
                    .keys
                    .lock()
                    .await
                    .get(&context)
                    .map(|key| key.kind);
                if kind.is_some_and(|kind| kind.confirms_press()) {
                    self.feedback(&context, !ok).await;
                }
            }
        }
    }

    async fn run_press(&self, context: &str) {
        let Some(snapshot) = self.key_snapshot(context).await else {
            return;
        };
        let targets = self.targets_for(&snapshot.settings).await;
        let mut failed = false;
        for id in &targets {
            let params = snapshot.settings.params_for(id);
            let Some(command) = ops::command_for(snapshot.kind, params) else {
                failed = true;
                continue;
            };
            if snapshot.kind.confirms_press() {
                self.runtime
                    .pending
                    .lock()
                    .await
                    .insert(id.clone(), context.to_string());
            }
            if self.pool.send(id, command).is_err() {
                failed = true;
            }
        }
        if snapshot.kind.confirms_press() && (failed || targets.is_empty()) {
            self.feedback(context, true).await;
        }
    }

    async fn run_rotate(&self, context: &str, ticks: i32) {
        let Some(snapshot) = self.key_snapshot(context).await else {
            return;
        };
        let targets = self.targets_for(&snapshot.settings).await;
        for id in &targets {
            let params = snapshot.settings.params_for(id);
            let cached = self.pool.state(id).unwrap_or_default();
            for command in ops::rotate_commands(snapshot.kind, params, &cached, ticks) {
                let _ = self.pool.send(id, command);
            }
        }
    }

    async fn run_dial_down(&self, context: &str) {
        let Some(snapshot) = self.key_snapshot(context).await else {
            return;
        };
        let targets = self.targets_for(&snapshot.settings).await;
        for id in &targets {
            let params = snapshot.settings.params_for(id);
            let Some(command) = ops::press_command(snapshot.kind, params) else {
                continue;
            };
            let _ = self.pool.send(id, command);
        }
    }

    async fn run_touch(&self, context: &str) {
        let Some(snapshot) = self.key_snapshot(context).await else {
            return;
        };
        let targets = self.targets_for(&snapshot.settings).await;
        for id in &targets {
            let params = snapshot.settings.params_for(id);
            let Some(command) = ops::touch_command(snapshot.kind, params) else {
                continue;
            };
            let _ = self.pool.send(id, command);
        }
    }

    async fn run_release(&self, context: &str) {
        let Some(snapshot) = self.key_snapshot(context).await else {
            return;
        };
        let targets = self.targets_for(&snapshot.settings).await;
        for id in &targets {
            let params = snapshot.settings.params_for(id);
            let Some(command) = ops::key_release_command(snapshot.kind, params) else {
                continue;
            };
            let _ = self.pool.send(id, command);
        }
    }

    async fn dispatch_inspector(&self, context: &str, payload: Value) {
        match payload.get("type").and_then(Value::as_str) {
            Some("reconnect") => {
                if let Some(id) = payload.get("id").and_then(Value::as_str) {
                    self.pool.reconnect(id);
                }
            }
            Some("globalSettings") => {
                if let Some(settings) = payload.get("settings") {
                    tracing::debug!("property inspector delivered vMix settings");
                    self.apply_global_value(settings).await;
                }
            }
            Some("ready") => {
                tracing::debug!(context, "property inspector ready");
                let context = context.to_string();
                self.runtime.inspectors.lock().await.insert(context.clone());
                self.bootstrap_localhost().await;
                if !self.runtime.settings_applied.load(Ordering::SeqCst) {
                    if let Some(sender) = self.runtime.sender.lock().await.clone() {
                        let _ = sender.get_global_settings(None);
                    }
                }
                self.push_status(&context).await;
                self.push_inputs_to(std::slice::from_ref(&context)).await;
            }
            _ => {}
        }
    }

    async fn key_snapshot(&self, context: &str) -> Option<LiveKey> {
        self.runtime
            .keys
            .lock()
            .await
            .get(context)
            .map(|key| LiveKey {
                kind: key.kind,
                action: key.action.clone(),
                settings: key.settings.clone(),
                segments: key.segments.clone(),
                titles: key.titles.clone(),
                levels: key.levels.clone(),
                title: key.title.clone(),
                last_layout: key.last_layout.clone(),
                last_feedback: key.last_feedback.clone(),
                last_face: key.last_face.clone(),
                multi: key.multi,
            })
    }

    async fn paint(&self, context: &str) {
        let Some(sender) = self.runtime.sender.lock().await.clone() else {
            return;
        };
        let Some(key) = self.key_snapshot(context).await else {
            return;
        };
        let configs = self.pool.configs();
        let targets = self.targets_for(&key.settings).await;
        let visual: Vec<Segment> = targets
            .iter()
            .map(|id| {
                let config = configs.iter().find(|config| config.id == *id);
                let state = key
                    .segments
                    .get(id)
                    .copied()
                    .unwrap_or(SegmentState::Unavailable);
                let instance_color = config
                    .map(|config| config.color.clone())
                    .unwrap_or_else(|| "#4c8dff".into());
                let params = key.settings.params_for(id);
                Segment {
                    label: config
                        .map(|config| config.name.clone())
                        .unwrap_or_else(|| id.clone()),
                    color: render::bar_color(key.kind, &params.active_color, state, &instance_color),
                    state,
                }
            })
            .collect();
        let foreground = self.runtime.global.lock().await.fg_color.clone();
        if key.kind.is_dial() {
            let levels: Vec<Option<f32>> = targets
                .iter()
                .map(|id| key.levels.get(id).copied())
                .collect();
            let captions: Vec<String> = targets
                .iter()
                .map(|id| key.titles.get(id).cloned().unwrap_or_default())
                .collect();
            let (layout, payload) =
                render::dial_feedback(key.kind, &visual, &levels, &captions, &foreground);
            let encoded = payload.to_string();
            if key.last_layout.as_deref() == Some(layout.as_str())
                && key.last_feedback.as_deref() == Some(encoded.as_str())
            {
                return;
            }
            if key.last_layout.as_deref() != Some(layout.as_str())
                && sender.set_feedback_layout(context, &layout).is_err()
            {
                return;
            }
            if sender.set_feedback(context, &payload).is_err() {
                return;
            }
            if let Some(live) = self.runtime.keys.lock().await.get_mut(context) {
                live.last_layout = Some(layout);
                live.last_feedback = Some(encoded);
            }
            return;
        }
        let face = render::key_face_token(&visual, &key.title, &foreground);
        if key.last_face.as_deref() == Some(face.as_str()) {
            return;
        }
        let image = render::key_image(key.kind, &visual, &foreground);
        if sender
            .set_image(context, Some(&image), Target::HardwareAndSoftware, None)
            .is_err()
        {
            return;
        }
        if !key.multi && !key.title.is_empty() {
            let _ = sender.set_title(context, Some(&key.title), Target::HardwareAndSoftware, None);
        }
        if key.kind.has_toggle_state() {
            let active = render::hardware_state(visual.iter().map(|segment| segment.state));
            let _ = sender.set_state(context, active);
        }
        if let Some(live) = self.runtime.keys.lock().await.get_mut(context) {
            live.last_face = Some(face);
        }
    }

    async fn feedback(&self, context: &str, failed: bool) {
        let Some(sender) = self.runtime.sender.lock().await.clone() else {
            return;
        };
        if failed {
            let _ = sender.show_alert(context);
        } else {
            let _ = sender.show_ok(context);
        }
    }

    async fn open_inspectors(&self) -> Vec<String> {
        self.runtime
            .inspectors
            .lock()
            .await
            .iter()
            .cloned()
            .collect()
    }

    async fn push_status_to_open_inspectors(&self) {
        for context in self.open_inspectors().await {
            self.push_status(&context).await;
        }
    }

    pub async fn inspector_opened(&self, context: &str) {
        tracing::debug!(context, "property inspector opened");
        let context = context.to_string();
        self.runtime.inspectors.lock().await.insert(context.clone());
        self.push_status(&context).await;
        self.push_inputs_to(std::slice::from_ref(&context)).await;
    }

    pub async fn inspector_closed(&self, context: &str) {
        self.runtime.inspectors.lock().await.remove(context);
    }

    async fn push_status(&self, context: &str) {
        let instances = self.pool.statuses();
        tracing::debug!(context, count = instances.len(), "push vmix status");
        self.send_inspector(context, &json!({"type": "status", "instances": instances}))
            .await;
    }

    async fn push_inputs(&self) {
        let contexts = self.open_inspectors().await;
        if contexts.is_empty() {
            return;
        }
        let payload = self.input_payload().await;
        let encoded = payload.to_string();
        {
            let mut last = self.runtime.last_inputs.lock().await;
            if last.as_deref() == Some(encoded.as_str()) {
                return;
            }
            *last = Some(encoded);
        }
        for context in contexts {
            self.send_inspector(&context, &payload).await;
        }
    }

    async fn input_payload(&self) -> Value {
        let mut items = Vec::new();
        for config in self.pool.configs() {
            let Some(state) = self.pool.state(&config.id) else {
                continue;
            };
            let inputs: Vec<Value> = state
                .inputs
                .iter()
                .map(|input| {
                    json!({
                        "number": input.number,
                        "title": input.title,
                        "shortTitle": input.short_title,
                        "key": input.key,
                    })
                })
                .collect();
            let mut mixes: Vec<u8> = state.mixes_present.iter().copied().collect();
            mixes.sort_unstable();
            items.push(json!({
                "id": config.id,
                "inputs": inputs,
                "mixes": mixes,
                "dynamic": state.dynamic,
            }));
        }
        json!({"type": "inputs", "items": items})
    }

    async fn push_inputs_to(&self, contexts: &[String]) {
        if contexts.is_empty() {
            return;
        }
        let payload = self.input_payload().await;
        let encoded = payload.to_string();
        tracing::debug!(contexts = contexts.len(), "push vmix inputs");
        *self.runtime.last_inputs.lock().await = Some(encoded);
        for context in contexts {
            self.send_inspector(context, &payload).await;
        }
    }

    async fn send_inspector(&self, context: &str, payload: &Value) {
        let Some(sender) = self.runtime.sender.lock().await.clone() else {
            return;
        };
        let _ = sender.send_to_property_inspector(context, payload);
    }
}

fn join_titles(targets: &[String], titles: &HashMap<String, String>) -> String {
    let mut unique = Vec::new();
    for id in targets {
        let Some(line) = titles.get(id) else {
            continue;
        };
        if !line.is_empty() && !unique.iter().any(|have: &String| have == line) {
            unique.push(line.clone());
        }
    }
    unique.join("\n")
}

fn provisional_ids<'a>(targets: impl IntoIterator<Item = &'a TargetSelector>) -> Vec<String> {
    let mut ids = Vec::new();
    for target in targets {
        let TargetSelector::Instances { ids: wanted } = target else {
            continue;
        };
        for id in wanted {
            if !id.is_empty() && !ids.iter().any(|have| have == id) {
                ids.push(id.clone());
            }
        }
    }
    // vMix accepts one TCP client. A second connection to the same API never completes,
    // so only the instance id shown on the keys is opened.
    if ids.is_empty() {
        ids.push(LOCALHOST_ID.to_string());
    }
    ids
}

fn local_instance(id: String) -> VmixInstanceConfig {
    let mut instance = localhost_instance();
    instance.id = id;
    instance.into()
}

fn is_loopback_host(host: &str) -> bool {
    let host = host.trim().trim_matches(['[', ']']);
    host.eq_ignore_ascii_case("localhost") || host == "127.0.0.1" || host == "::1"
}

/// Keys saved against an instance id that is not loaded yet still drive the local vMix.
fn loopback_fallback(
    selector: &TargetSelector,
    configs: &[VmixInstanceConfig],
) -> Option<Vec<String>> {
    let TargetSelector::Instances { ids } = selector else {
        return None;
    };
    if ids.is_empty()
        || ids
            .iter()
            .any(|id| configs.iter().any(|config| config.id == *id))
    {
        return None;
    }
    let local: Vec<String> = configs
        .iter()
        .filter(|config| config.enabled && is_loopback_host(&config.host))
        .map(|config| config.id.clone())
        .collect();
    if local.is_empty() {
        None
    } else {
        Some(local)
    }
}

fn summarize_settings(value: &Value) -> String {
    match value {
        Value::Null => "null".into(),
        Value::Object(map) => {
            let instances = map
                .get("instances")
                .and_then(Value::as_array)
                .map(|items| items.len());
            format!("object keys={} instances={instances:?}", map.len())
        }
        other => other.to_string(),
    }
}

pub struct GlobalHook {
    pub state: AppState,
}

// The host starts the plugin state together with the Stream Deck sender; this plugin opens its
// vMix connections per action instead of on start, so there is nothing to do here.
#[async_trait]
impl PluginService for AppState {}

#[async_trait]
impl PluginLifecycle for GlobalHook {
    async fn on_did_receive_global_settings(&mut self, settings: &Value) -> Result<()> {
        tracing::debug!(payload = %summarize_settings(settings), "didReceiveGlobalSettings");
        self.state.apply_global_value(settings).await;
        Ok(())
    }
}

#[cfg(test)]
impl AppState {
    pub async fn segment_state(&self, context: &str, id: &str) -> Option<SegmentState> {
        self.runtime
            .keys
            .lock()
            .await
            .get(context)
            .and_then(|key| key.segments.get(id).copied())
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::*;
    use crate::contracts::{ActionParams, CommonSettings, InstanceConfig, TargetSelector};

    #[test]
    fn missing_instance_target_falls_back_to_loopback() {
        let configs = vec![VmixInstanceConfig {
            id: "localhost".into(),
            name: "Localhost".into(),
            host: "127.0.0.1".into(),
            port: 8099,
            color: "#4c8dff".into(),
            enabled: true,
            xml_interval_ms: 2000,
        }];
        let missing = TargetSelector::Instances {
            ids: vec!["36f8850b-70af-425f-8d79-8cf6b009a301".into()],
        };
        assert_eq!(
            loopback_fallback(&missing, &configs),
            Some(vec!["localhost".into()])
        );
        let present = TargetSelector::Instances {
            ids: vec!["localhost".into()],
        };
        assert_eq!(loopback_fallback(&present, &configs), None);
    }

    #[test]
    fn provisional_targets_include_the_saved_instance_id() {
        let ids = provisional_ids([&TargetSelector::Instances {
            ids: vec!["36f8850b-70af-425f-8d79-8cf6b009a301".into()],
        }]);
        assert_eq!(
            ids,
            vec!["36f8850b-70af-425f-8d79-8cf6b009a301".to_string()]
        );
        assert_eq!(
            provisional_ids(std::iter::empty()),
            vec!["localhost".to_string()]
        );
    }
    use vmix_pool::mock::MockVmix;

    fn instance(id: &str, port: u16) -> InstanceConfig {
        InstanceConfig {
            id: id.into(),
            name: id.into(),
            host: "127.0.0.1".into(),
            port,
            color: "#4c8dff".into(),
            enabled: true,
            xml_interval_ms: 0,
        }
    }

    fn program_key(input: &str, mix: u8) -> ActionSettings {
        ActionSettings {
            common: CommonSettings::default(),
            shared: ActionParams {
                input: input.into(),
                mix,
                ..ActionParams::default()
            },
            ..ActionSettings::default()
        }
    }

    async fn connect(state: &AppState, servers: &[(&str, &MockVmix)]) {
        state
            .apply_global(GlobalSettings {
                instances: servers
                    .iter()
                    .map(|(id, server)| instance(id, server.port))
                    .collect(),
                ..GlobalSettings::default()
            })
            .await;
        tokio::time::timeout(Duration::from_secs(8), async {
            loop {
                let ready = servers.iter().all(|(id, _)| {
                    state
                        .pool
                        .status(id)
                        .is_some_and(|status| status.is_connected())
                        && state
                            .pool
                            .state(id)
                            .is_some_and(|cached| cached.program.get(&0) == Some(&1))
                });
                if ready {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        })
        .await
        .expect("both instances connected");
    }

    async fn wait_segment(state: &AppState, context: &str, id: &str, expected: SegmentState) {
        tokio::time::timeout(Duration::from_secs(8), async {
            loop {
                if state.segment_state(context, id).await == Some(expected) {
                    return;
                }
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        })
        .await
        .unwrap_or_else(|_| panic!("{context}/{id} did not become {expected:?}"));
    }

    #[tokio::test]
    async fn program_event_updates_only_the_instance_that_emitted_it() {
        let first = MockVmix::spawn().await;
        let second = MockVmix::spawn().await;
        let state = AppState::new(PoolOptions::for_tests());
        connect(&state, &[("a", &first), ("b", &second)]).await;
        state
            .upsert_key(
                "program",
                ActionKind::Program,
                "test.program",
                program_key("1", 0),
                false,
            )
            .await;
        wait_segment(&state, "program", "a", SegmentState::Active).await;
        wait_segment(&state, "program", "b", SegmentState::Active).await;

        first.push_acts("Input 1 0");
        first.push_acts("Input 2 1");
        wait_segment(&state, "program", "a", SegmentState::Inactive).await;
        tokio::time::sleep(Duration::from_millis(200)).await;
        assert_eq!(
            state.segment_state("program", "b").await,
            Some(SegmentState::Active)
        );
    }

    #[tokio::test]
    async fn mix_two_follows_input_mix_two_not_main() {
        let server = MockVmix::spawn().await;
        let state = AppState::new(PoolOptions::for_tests());
        connect(&state, &[("a", &server)]).await;
        state
            .upsert_key(
                "mix2",
                ActionKind::Program,
                "test.program",
                program_key("1", 2),
                false,
            )
            .await;
        wait_segment(&state, "mix2", "a", SegmentState::Inactive).await;
        server.push_acts("InputMix2 1 1");
        wait_segment(&state, "mix2", "a", SegmentState::Active).await;
        server.push_acts("Input 1 0");
        tokio::time::sleep(Duration::from_millis(200)).await;
        assert_eq!(
            state.segment_state("mix2", "a").await,
            Some(SegmentState::Active)
        );
    }

    #[tokio::test]
    async fn shortcut_press_sends_the_encoded_function() {
        let server = MockVmix::spawn().await;
        let state = AppState::new(PoolOptions::for_tests());
        connect(&state, &[("a", &server)]).await;
        state
            .upsert_key(
                "shortcut",
                ActionKind::Shortcut,
                "test.shortcut",
                ActionSettings {
                    shared: ActionParams {
                        function_name: "SetText".into(),
                        input: "1".into(),
                        value: "hello world".into(),
                        ..ActionParams::default()
                    },
                    ..ActionSettings::default()
                },
                false,
            )
            .await;
        state.press("shortcut");
        tokio::time::timeout(Duration::from_secs(4), async {
            loop {
                if server
                    .commands()
                    .await
                    .iter()
                    .any(|line| line.contains("FUNCTION SetText Input=1&Value=hello%20world"))
                {
                    return;
                }
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        })
        .await
        .expect("shortcut sent");
    }

    #[tokio::test]
    async fn category_shortcut_uuid_sends_the_same_function() {
        let server = MockVmix::spawn().await;
        let state = AppState::new(PoolOptions::for_tests());
        connect(&state, &[("a", &server)]).await;
        state
            .upsert_key(
                "title-shortcut",
                ActionKind::Shortcut,
                "dev.mikanseilaboratory.vmix.shortcut-title",
                ActionSettings {
                    shared: ActionParams {
                        function_name: "SetText".into(),
                        input: "1".into(),
                        value: "hello world".into(),
                        ..ActionParams::default()
                    },
                    ..ActionSettings::default()
                },
                false,
            )
            .await;
        state.press("title-shortcut");
        tokio::time::timeout(Duration::from_secs(4), async {
            loop {
                if server
                    .commands()
                    .await
                    .iter()
                    .any(|line| line.contains("FUNCTION SetText Input=1&Value=hello%20world"))
                {
                    return;
                }
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        })
        .await
        .expect("category shortcut sent");
    }
}
