import { useEffect, useState } from "react";
import type { LiveInstance } from "./bridge";
import type { GlobalSettings, InstanceConfig, TargetGroup } from "./generated/contracts";

const PALETTE = ["#4c8dff", "#ef5b5b", "#3cba7a", "#e2b15a", "#b07cff", "#4ec8d4", "#f08bbd", "#9aa4b5"];

const emptySettings = (): GlobalSettings => ({
  instances: [
    {
      id: "localhost",
      name: "Localhost",
      host: "127.0.0.1",
      port: 8099,
      color: "#4c8dff",
      enabled: true,
      xmlIntervalMs: 100
    }
  ],
  groups: [],
  fgColor: "#f4f7fb",
  seeded: false
});

export function Configuration() {
  const [settings, setSettings] = useState<GlobalSettings>(emptySettings);
  const [statuses, setStatuses] = useState<LiveInstance[]>([]);
  const [ready, setReady] = useState(false);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    window.refreshVmixConfig = (next, instances) => {
      setSettings(next);
      setStatuses(instances);
      setReady(true);
    };
    if (!window.opener) {
      setMissing(true);
      return () => {
        delete window.refreshVmixConfig;
      };
    }
    let unsubscribe = () => {};
    const attach = () => {
      const bridge = window.opener?.vmixConfig;
      if (!bridge) return false;
      setSettings(bridge.getSettings());
      unsubscribe = bridge.subscribe(setStatuses);
      setReady(true);
      return true;
    };
    if (attach()) {
      return () => {
        unsubscribe();
        delete window.refreshVmixConfig;
      };
    }
    const timer = window.setInterval(() => {
      if (attach()) window.clearInterval(timer);
    }, 200);
    return () => {
      window.clearInterval(timer);
      unsubscribe();
      delete window.refreshVmixConfig;
    };
  }, []);

  const commit = (next: GlobalSettings) => {
    setSettings(next);
    window.opener?.vmixConfig?.setSettings(next);
  };

  const instances = settings.instances ?? [];
  const updateInstances = (next: InstanceConfig[]) => commit({ ...settings, instances: next });

  if (missing) {
    return (
      <main>
        <header className="config-header">
          <h1>vMix [MikanseiLaboratory]</h1>
        </header>
        <p className="empty-note">Not connected to Stream Deck. Open this window from an action's property inspector to manage vMix instances.</p>
      </main>
    );
  }

  return (
    <main>
      <header className="config-header">
        <h1>vMix [MikanseiLaboratory]</h1>
      </header>
      <div className="config-body">
        <div className="sdpi-heading">vMix instances</div>
        {!ready && <p className="empty-note">Waiting for the property inspector…</p>}
        {ready && instances.length === 0 && <p className="empty-note">No saved vMix instances. Until you add one, the plugin falls back to 127.0.0.1:8099.</p>}
        <div className="obs-grid">
          {instances.map((instance, index) => (
            <InstanceCard
              key={instance.id}
              instance={instance}
              index={index}
              status={statuses.find((item) => item.id === instance.id)}
              onChange={(next) => {
                const copy = instances.slice();
                copy[index] = next;
                updateInstances(copy);
              }}
              onRemove={() => updateInstances(instances.filter((_, item) => item !== index))}
              onReconnect={() => window.opener?.vmixConfig?.reconnect(instance.id)}
              onDrop={(from) => {
                if (from === index) return;
                const copy = instances.slice();
                const [moved] = copy.splice(from, 1);
                copy.splice(index, 0, moved);
                updateInstances(copy);
              }}
            />
          ))}
        </div>
        <div className="card-actions">
          <button
            type="button"
            onClick={() =>
              updateInstances([
                ...instances,
                {
                  id: crypto.randomUUID(),
                  name: `vMix ${instances.length + 1}`,
                  host: "127.0.0.1",
                  port: 8099,
                  color: PALETTE[instances.length % PALETTE.length],
                  enabled: true,
                  xmlIntervalMs: 100
                }
              ])
            }
          >
            Add instance
          </button>
          <button type="button" onClick={() => window.opener?.vmixConfig?.reconnect()}>
            Reconnect all
          </button>
        </div>
        <Groups instances={instances} groups={settings.groups ?? []} setGroups={(groups) => commit({ ...settings, groups })} />
        <div className="sdpi-heading">Plugin</div>
        <div className="sdpi-item">
          <div className="sdpi-item-label">Foreground</div>
          <input
            className="sdpi-item-value"
            type="color"
            value={settings.fgColor}
            aria-label="Foreground"
            onChange={(event) => commit({ ...settings, fgColor: event.target.value })}
          />
        </div>
      </div>
    </main>
  );
}

function InstanceCard({
  instance,
  index,
  status,
  onChange,
  onRemove,
  onReconnect,
  onDrop
}: {
  instance: InstanceConfig;
  index: number;
  status?: LiveInstance;
  onChange: (instance: InstanceConfig) => void;
  onRemove: () => void;
  onReconnect: () => void;
  onDrop: (from: number) => void;
}) {
  const kind = instance.enabled ? status?.status?.kind : "disabled";
  return (
    <section
      className="obs-card"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        const from = Number(event.dataTransfer.getData("text/plain"));
        if (!Number.isNaN(from)) onDrop(from);
      }}
    >
      <div className="obs-card-head">
        <span
          className="drag-handle"
          draggable
          title="Drag to reorder"
          onDragStart={(event) => event.dataTransfer.setData("text/plain", String(index))}
        >
          :::
        </span>
        <span className={`status-dot ${kind ?? ""}`} title={statusLabel(kind, status?.status)} />
        <strong>{instance.name || "vMix"}</strong>
        <span className="status-text">{statusLabel(kind, status?.status)}</span>
        <input type="color" value={instance.color} aria-label="Color" onChange={(event) => onChange({ ...instance, color: event.target.value })} />
      </div>
      <TextRow label="Name" value={instance.name} onChange={(name) => onChange({ ...instance, name })} />
      <IpAddressRow value={instance.host} onChange={(host) => onChange({ ...instance, host })} />
      <div className="sdpi-item">
        <div className="sdpi-item-label">Port</div>
        <input
          className="sdpi-item-value"
          type="number"
          value={instance.port}
          onChange={(event) => onChange({ ...instance, port: Number(event.target.value) })}
        />
      </div>
      <div className="sdpi-item">
        <div className="sdpi-item-label">XML poll (ms)</div>
        <input
          className="sdpi-item-value"
          type="number"
          min={0}
          value={Number(instance.xmlIntervalMs)}
          onChange={(event) => onChange({ ...instance, xmlIntervalMs: Number(event.target.value) })}
        />
      </div>
      <div type="checkbox" className="sdpi-item">
        <div className="sdpi-item-label">Enabled</div>
        <input
          id={`enabled-${instance.id}`}
          className="sdpi-item-value"
          type="checkbox"
          checked={instance.enabled}
          onChange={(event) => onChange({ ...instance, enabled: event.target.checked })}
        />
        <label htmlFor={`enabled-${instance.id}`}>
          <span></span>
          Connect to this instance
        </label>
      </div>
      <div className="card-actions">
        <button type="button" onClick={onReconnect}>
          Reconnect
        </button>
        <button type="button" onClick={onRemove}>
          Remove instance
        </button>
      </div>
    </section>
  );
}

function Groups({
  instances,
  groups,
  setGroups
}: {
  instances: InstanceConfig[];
  groups: TargetGroup[];
  setGroups: (groups: TargetGroup[]) => void;
}) {
  return (
    <>
      <div className="sdpi-heading">Groups</div>
      {groups.map((group, index) => (
        <section className="group-card" key={group.id}>
          <TextRow
            label="Name"
            value={group.name}
            onChange={(name) => {
              const next = groups.slice();
              next[index] = { ...group, name };
              setGroups(next);
            }}
          />
          <div type="checkbox" className="sdpi-item targets">
            <div className="sdpi-item-label">Members</div>
            <div className="sdpi-item-value">
              {instances.length === 0 && <span>No saved instances. Add one above first.</span>}
              {instances.map((instance) => {
                const id = `group-${group.id}-${instance.id}`;
                const on = group.members.includes(instance.id);
                return (
                  <div className="sdpi-item-child" key={instance.id}>
                    <input
                      id={id}
                      type="checkbox"
                      checked={on}
                      onChange={() => {
                        const members = on ? group.members.filter((item) => item !== instance.id) : [...group.members, instance.id];
                        const next = groups.slice();
                        next[index] = { ...group, members };
                        setGroups(next);
                      }}
                    />
                    <label htmlFor={id}>
                      <span></span>
                      <i className="swatch" style={{ background: instance.color }} />
                      {instance.name || "vMix"}
                    </label>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="card-actions">
            <button type="button" onClick={() => setGroups(groups.filter((_, item) => item !== index))}>
              Remove group
            </button>
          </div>
        </section>
      ))}
      <div className="card-actions">
        <button
          type="button"
          onClick={() => setGroups([...groups, { id: crypto.randomUUID(), name: `Group ${groups.length + 1}`, members: [] }])}
        >
          Add group
        </button>
      </div>
    </>
  );
}

function isIpAddress(value: string): boolean {
  if (value.includes(":")) return /^[0-9a-fA-F:]+$/.test(value);
  const parts = value.split(".");
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

function IpAddressRow({ value, onChange }: { value: string; onChange: (host: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const next = draft.trim();
    if (isIpAddress(next)) {
      setDraft(next);
      if (next !== value) onChange(next);
      return;
    }
    setDraft(value);
  };
  return (
    <div className="sdpi-item">
      <div className="sdpi-item-label">IP address</div>
      <input
        className="sdpi-item-value"
        type="text"
        inputMode="decimal"
        spellCheck={false}
        aria-label="IP address"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
      />
    </div>
  );
}

function TextRow({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <div className="sdpi-item">
      <div className="sdpi-item-label">{label}</div>
      <input className="sdpi-item-value" type="text" value={value} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}

function statusLabel(kind: string | undefined, status: LiveInstance["status"]) {
  switch (kind) {
    case "connected": {
      const version = status && "vmixVersion" in status ? status.vmixVersion : undefined;
      const edition = status && "edition" in status ? status.edition : undefined;
      const detail = [version, edition].filter(Boolean).join(" · ");
      return detail ? `Connected · ${detail}` : "Connected";
    }
    case "connecting":
      return "Connecting…";
    case "unreachable": {
      const message = status && "message" in status ? status.message : undefined;
      return message ? `Unreachable · ${message}` : "Unreachable";
    }
    case "disabled":
      return "Disabled";
    default:
      return "Not connected";
  }
}
