"use client";

import React from "react";

interface EG18TuningState {
  service_domain?: number;
  cdrx_enable?: number;
  thermal_limit_rates?: number;
  thermal_thresholds?: string;
  modem_tx_bytes?: number;
  modem_rx_bytes?: number;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`;
}

export function EG18RadioTuningCard() {
  const [state, setState] = React.useState<EG18TuningState | null>(null);
  const [busyField, setBusyField] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<{ ok: boolean; text: string } | null>(null);

  const load = React.useCallback(async () => {
    try {
      const res = await fetch("/api/v1/cellular/settings", { credentials: "include" });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.settings) {
        setState(data.settings);
      }
    } catch {
      // ignore initial load error
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const updateSetting = async (field: string, payload: Record<string, number>, label: string) => {
    setBusyField(field);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/cellular/settings", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setNotice({ ok: true, text: `${label} updated successfully.` });
        await load();
      } else {
        setNotice({ ok: false, text: data.message || `Failed to update ${label}.` });
      }
    } catch {
      setNotice({ ok: false, text: `Network error updating ${label}.` });
    } finally {
      setBusyField(null);
    }
  };

  if (
    !state ||
    (state.service_domain === undefined &&
      state.cdrx_enable === undefined &&
      state.thermal_limit_rates === undefined)
  ) {
    return null;
  }

  return (
    <div className="mt-4 rounded-xl border border-[#7C3AED]/35 bg-[#111524]/85 p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">
            Quectel EG18-EA Advanced Radio Tuning
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Hardware-verified LBR20 modem controls for latency, data-only domain, and thermal policy.
          </p>
        </div>
        {state.thermal_thresholds ? (
          <span className="rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 font-mono text-[11px] text-amber-300">
            Thermal Policy: {state.thermal_thresholds}
          </span>
        ) : null}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {state.service_domain !== undefined ? (
          <div className="rounded-lg border border-white/10 bg-black/20 p-3">
            <div className="text-xs font-medium text-foreground">Service Domain</div>
            <div className="mt-0.5 text-[11px] text-muted-foreground">
              PS-Only keeps the router on pure LTE data and prevents 3G voice fallback.
            </div>
            <div className="mt-2.5 flex gap-2">
              {[
                { val: 1, label: "PS Only" },
                { val: 2, label: "CS + PS" },
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  disabled={busyField !== null}
                  onClick={() => updateSetting("service_domain", { service_domain: opt.val }, "Service Domain")}
                  className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                    state.service_domain === opt.val
                      ? "border-[#8B5CF6] bg-[#7C3AED]/30 text-white"
                      : "border-white/10 bg-white/5 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {state.cdrx_enable !== undefined ? (
          <div className="rounded-lg border border-white/10 bg-black/20 p-3">
            <div className="text-xs font-medium text-foreground">C-DRX Radio Sleep</div>
            <div className="mt-0.5 text-[11px] text-muted-foreground">
              Disabling C-DRX reduces ping jitter for gaming at slightly higher idle power.
            </div>
            <div className="mt-2.5 flex gap-2">
              {[
                { val: 1, label: "Standard (On)" },
                { val: 0, label: "Low Latency (Off)" },
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  disabled={busyField !== null}
                  onClick={() => updateSetting("cdrx_enable", { cdrx_enable: opt.val }, "C-DRX")}
                  className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                    state.cdrx_enable === opt.val
                      ? "border-[#06B6D4] bg-[#06B6D4]/25 text-white"
                      : "border-white/10 bg-white/5 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {state.thermal_limit_rates !== undefined ? (
          <div className="rounded-lg border border-white/10 bg-black/20 p-3">
            <div className="text-xs font-medium text-foreground">Thermal Rate Protection</div>
            <div className="mt-0.5 text-[11px] text-muted-foreground">
              Recommended ON. Throttles modem throughput automatically above 105°C.
            </div>
            <div className="mt-2.5 flex gap-2">
              {[
                { val: 1, label: "Protected (On)" },
                { val: 0, label: "Off" },
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  disabled={busyField !== null}
                  onClick={() =>
                    updateSetting("thermal_limit_rates", { thermal_limit_rates: opt.val }, "Thermal Protection")
                  }
                  className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                    state.thermal_limit_rates === opt.val
                      ? "border-emerald-500 bg-emerald-500/20 text-emerald-200"
                      : "border-white/10 bg-white/5 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {(state.modem_tx_bytes || state.modem_rx_bytes) ? (
        <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-white/10 pt-3 font-mono text-xs text-muted-foreground">
          <span>Modem Hardware Counter (AT+QGDCNT):</span>
          <span className="text-emerald-300">RX {formatBytes(state.modem_rx_bytes)}</span>
          <span className="text-sky-300">TX {formatBytes(state.modem_tx_bytes)}</span>
        </div>
      ) : null}

      {notice ? (
        <p className={`mt-2.5 text-xs font-medium ${notice.ok ? "text-emerald-400" : "text-rose-400"}`}>
          {notice.text}
        </p>
      ) : null}
    </div>
  );
}
