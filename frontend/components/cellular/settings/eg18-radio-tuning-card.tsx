"use client";

import React from "react";
import { MaterialSymbol } from "@/components/ui/material-symbol";

interface EG18TuningState {
  service_domain?: number;
  cdrx_enable?: number;
  thermal_limit_rates?: number;
  thermal_thresholds?: string;
  modem_tx_bytes?: number;
  modem_rx_bytes?: number;
}

export interface EG18RadioTuningCardProps {
  /** Increment to force a fresh read when the page's Re-read button is clicked. */
  refreshTrigger?: number;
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

export function EG18RadioTuningCard({ refreshTrigger = 0 }: EG18RadioTuningCardProps) {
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
  }, [load, refreshTrigger]);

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
    <section
      aria-label="Quectel EG18-EA Advanced Radio Tuning"
      className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#111625]/95 p-5 shadow-lg"
    >
      {/* Top Cyber-Obsidian gradient hairline */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#7C3AED] via-[#38BDF8] to-[#8B5CF6]" />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-cyan-400/30 bg-cyan-500/10 text-cyan-300 shadow-[0_0_20px_rgba(6,182,212,0.16)]">
            <MaterialSymbol name="memory" size={22} />
          </div>
          <div>
            <h3 className="text-base font-semibold tracking-tight text-foreground">
              Quectel EG18-EA Advanced Radio Tuning
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Hardware-verified LBR20 modem controls for latency, data domain, and thermal safety.
            </p>
          </div>
        </div>

        {state.thermal_thresholds ? (
          <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 font-mono text-[11px] font-medium text-amber-300 shadow-[0_0_16px_rgba(245,158,11,0.12)]">
            <MaterialSymbol name="thermostat" size={15} className="text-amber-300" />
            <span>Thermal Policy · {state.thermal_thresholds}</span>
          </div>
        ) : null}
      </div>

      {/* 3 Left-Accent Control Tiles */}
      <div className="mt-4 grid gap-3.5 md:grid-cols-3">
        {state.service_domain !== undefined ? (
          <div className="flex flex-col justify-between rounded-xl border border-white/10 border-l-[3px] border-l-[#8B5CF6] bg-[#0b101d]/85 p-4 shadow-sm">
            <div>
              <div className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-violet-400/25 bg-violet-500/15 text-violet-300">
                  <MaterialSymbol name="settings_input_antenna" size={16} />
                </span>
                <span className="text-sm font-semibold text-foreground">Service Domain</span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                PS-Only locks pure LTE data and prevents 3G voice fallback.
              </p>
            </div>
            <div className="mt-3.5 grid grid-cols-2 gap-1 rounded-lg border border-white/10 bg-black/35 p-1">
              {[
                { val: 1, label: "PS Only" },
                { val: 2, label: "CS + PS" },
              ].map((opt) => {
                const active = state.service_domain === opt.val;
                return (
                  <button
                    key={opt.val}
                    type="button"
                    disabled={busyField !== null}
                    onClick={() => updateSetting("service_domain", { service_domain: opt.val }, "Service Domain")}
                    className={`cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-medium transition-all ${
                      active
                        ? "bg-[#7C3AED] text-white shadow-[0_0_14px_rgba(124,58,237,0.45)]"
                        : "text-muted-foreground hover:bg-white/5 hover:text-foreground"
                    } ${busyField !== null ? "opacity-60" : ""}`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {state.cdrx_enable !== undefined ? (
          <div className="flex flex-col justify-between rounded-xl border border-white/10 border-l-[3px] border-l-[#06B6D4] bg-[#0b101d]/85 p-4 shadow-sm">
            <div>
              <div className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-cyan-400/25 bg-cyan-500/15 text-cyan-300">
                  <MaterialSymbol name="bolt" size={16} />
                </span>
                <span className="text-sm font-semibold text-foreground">C-DRX Radio Sleep</span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                Disabling C-DRX reduces ping jitter for gaming at slightly higher idle power.
              </p>
            </div>
            <div className="mt-3.5 grid grid-cols-2 gap-1 rounded-lg border border-white/10 bg-black/35 p-1">
              {[
                { val: 1, label: "Standard (On)" },
                { val: 0, label: "Low Latency (Off)" },
              ].map((opt) => {
                const active = state.cdrx_enable === opt.val;
                return (
                  <button
                    key={opt.val}
                    type="button"
                    disabled={busyField !== null}
                    onClick={() => updateSetting("cdrx_enable", { cdrx_enable: opt.val }, "C-DRX Radio Sleep")}
                    className={`cursor-pointer rounded-md px-2 py-1.5 text-xs font-medium transition-all ${
                      active
                        ? "bg-[#06B6D4] text-slate-950 font-semibold shadow-[0_0_14px_rgba(6,182,212,0.45)]"
                        : "text-muted-foreground hover:bg-white/5 hover:text-foreground"
                    } ${busyField !== null ? "opacity-60" : ""}`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {state.thermal_limit_rates !== undefined ? (
          <div className="flex flex-col justify-between rounded-xl border border-white/10 border-l-[3px] border-l-emerald-500 bg-[#0b101d]/85 p-4 shadow-sm">
            <div>
              <div className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-emerald-400/25 bg-emerald-500/15 text-emerald-300">
                  <MaterialSymbol name="shield" size={16} />
                </span>
                <span className="text-sm font-semibold text-foreground">Thermal Rate Protection</span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                Automatically throttles throughput above 105°C to protect modem hardware.
              </p>
            </div>
            <div className="mt-3.5 grid grid-cols-2 gap-1 rounded-lg border border-white/10 bg-black/35 p-1">
              {[
                { val: 1, label: "Protected (On)" },
                { val: 0, label: "Off" },
              ].map((opt) => {
                const active = state.thermal_limit_rates === opt.val;
                return (
                  <button
                    key={opt.val}
                    type="button"
                    disabled={busyField !== null}
                    onClick={() =>
                      updateSetting("thermal_limit_rates", { thermal_limit_rates: opt.val }, "Thermal Rate Protection")
                    }
                    className={`cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-medium transition-all ${
                      active
                        ? "bg-emerald-500 text-slate-950 font-semibold shadow-[0_0_14px_rgba(16,185,129,0.45)]"
                        : "text-muted-foreground hover:bg-white/5 hover:text-foreground"
                    } ${busyField !== null ? "opacity-60" : ""}`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      {/* Hardware Data Counter Footer Strip */}
      {(state.modem_tx_bytes || state.modem_rx_bytes) ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/8 bg-black/25 px-4 py-2.5">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <MaterialSymbol name="memory" size={15} className="text-muted-foreground/80" />
            <span className="font-medium">Modem Hardware Counter</span>
            <span className="font-mono text-[11px] opacity-75">(AT+QGDCNT)</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <span className="inline-flex items-center gap-1 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-0.5 text-cyan-300">
              <MaterialSymbol name="arrow_downward" size={13} />
              RX {formatBytes(state.modem_rx_bytes)}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-violet-400/30 bg-violet-500/10 px-2.5 py-0.5 text-violet-300">
              <MaterialSymbol name="arrow_upward" size={13} />
              TX {formatBytes(state.modem_tx_bytes)}
            </span>
          </div>
        </div>
      ) : null}

      {notice ? (
        <p className={`mt-3 text-xs font-medium ${notice.ok ? "text-emerald-400" : "text-rose-400"}`}>
          {notice.text}
        </p>
      ) : null}
    </section>
  );
}
