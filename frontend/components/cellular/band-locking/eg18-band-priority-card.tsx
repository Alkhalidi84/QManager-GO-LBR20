"use client";

import React from "react";
import { MaterialSymbol } from "@/components/ui/material-symbol";
import { bandFrequencyMhz } from "@/lib/band-frequency";
import { cn } from "@/lib/utils";

const EG18_BANDS = [1, 3, 5, 7, 8, 20, 28, 32, 38, 40, 41];

const PRIORITY_SLOTS = [
  {
    rank: 1,
    role: "Primary PCC",
    card: "border-[#7C3AED]/45 bg-[#7C3AED]/10 shadow-[inset_0_1px_0_rgba(168,85,247,0.24),0_8px_22px_-14px_rgba(124,58,237,0.55)]",
    badge: "border-[#A855F7]/50 bg-[#7C3AED]/28 text-[#DDD6FE]",
    bandText: "text-[#F5F3FF]",
    pill: "border-[#8B5CF6]/75 bg-[#7C3AED]/25 text-[#F5F3FF] shadow-[0_0_14px_rgba(124,58,237,0.28)]",
    pillDot: "bg-[#8B5CF6] text-white",
  },
  {
    rank: 2,
    role: "2nd Priority",
    card: "border-[#06B6D4]/45 bg-[#06B6D4]/10 shadow-[inset_0_1px_0_rgba(34,211,238,0.22),0_8px_22px_-14px_rgba(6,182,212,0.5)]",
    badge: "border-[#22D3EE]/50 bg-[#06B6D4]/24 text-[#A5F3FC]",
    bandText: "text-[#ECFEFF]",
    pill: "border-[#22D3EE]/70 bg-[#06B6D4]/22 text-[#ECFEFF] shadow-[0_0_14px_rgba(6,182,212,0.26)]",
    pillDot: "bg-[#06B6D4] text-[#042F2E]",
  },
  {
    rank: 3,
    role: "3rd Priority",
    card: "border-[#10B981]/45 bg-[#10B981]/10 shadow-[inset_0_1px_0_rgba(52,211,153,0.22),0_8px_22px_-14px_rgba(16,185,129,0.5)]",
    badge: "border-[#34D399]/50 bg-[#10B981]/24 text-[#A7F3D0]",
    bandText: "text-[#ECFDF5]",
    pill: "border-[#34D399]/70 bg-[#10B981]/22 text-[#ECFDF5] shadow-[0_0_14px_rgba(16,185,129,0.26)]",
    pillDot: "bg-[#10B981] text-[#022C22]",
  },
] as const;

export function EG18BandPriorityCard() {
  const [selected, setSelected] = React.useState<number[]>([3, 1, 41]);
  const [saving, setSaving] = React.useState(false);
  const [status, setStatus] = React.useState<{ ok: boolean; text: string } | null>(null);

  const toggleBand = (band: number) => {
    setSelected((prev) => {
      if (prev.includes(band)) {
        return prev.filter((b) => b !== band);
      }
      if (prev.length >= 3) {
        return [...prev.slice(1), band];
      }
      return [...prev, band];
    });
  };

  const clearSelection = () => {
    if (saving || selected.length === 0) return;
    setSelected([]);
    setStatus(null);
  };

  const applyPriority = async () => {
    if (selected.length === 0 || saving) return;
    setSaving(true);
    setStatus(null);
    try {
      const res = await fetch("/api/v1/cellular/bands/priority", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bands: selected }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setStatus({
          ok: true,
          text: `Applied priority order: ${selected.map((b) => `B${b}`).join(" > ")}`,
        });
      } else {
        setStatus({
          ok: false,
          text: data.error || data.message || "Failed to apply LTE band priority",
        });
      }
    } catch {
      setStatus({ ok: false, text: "Network error while applying priority" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="relative mt-4 overflow-hidden rounded-card border border-[#7C3AED]/30 bg-[#111722]/90 p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_14px_30px_-18px_rgba(2,6,23,0.85)] backdrop-blur-md">
      {/* Unified 2px glowing cyan-to-violet top accent strip */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#06B6D4] via-[#3B82F6] to-[#7C3AED] opacity-90"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-12 -right-12 size-36 rounded-full bg-[#7C3AED] opacity-15 blur-3xl"
      />

      {/* Header row */}
      <div className="relative flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-[#7C3AED]/40 bg-[#7C3AED]/15 text-[#C4B5FD] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
            <MaterialSymbol name="tune" size={20} filled />
          </div>
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-foreground">
              EG18-EA LTE Band Priority (PCC Preference)
            </h3>
            <p className="mt-0.5 text-xs leading-relaxed text-on-surface-variant">
              Choose up to 3 bands in preference order without locking out other bands (AT+QCFG=&quot;lte/bandprior&quot;).
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={clearSelection}
            disabled={saving || selected.length === 0}
            className="cursor-pointer rounded-pill border border-white/10 bg-white/[0.03] px-3.5 py-1.5 text-xs font-medium text-on-surface-variant transition hover:border-white/25 hover:bg-white/[0.07] hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={applyPriority}
            disabled={saving || selected.length === 0}
            className="cursor-pointer rounded-pill bg-gradient-to-r from-[#7C3AED] to-[#3B82F6] px-4 py-1.5 text-xs font-semibold text-white shadow-[0_0_18px_rgba(124,58,237,0.35)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {saving ? "Applying..." : "Apply Priority"}
          </button>
        </div>
      </div>

      {/* 3-slot Priority Podium */}
      <div className="relative mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_auto_1fr_auto_1fr] sm:items-center">
        {PRIORITY_SLOTS.map((slot, index) => {
          const band = selected[index];
          const freq =
            band !== undefined ? bandFrequencyMhz("LTE", `B${band}`) : null;

          return (
            <React.Fragment key={slot.rank}>
              {index > 0 ? (
                <div
                  aria-hidden="true"
                  className="hidden items-center justify-center text-slate-500/80 sm:flex"
                >
                  <MaterialSymbol name="chevron_right" size={18} />
                </div>
              ) : null}

              {band !== undefined ? (
                <button
                  type="button"
                  onClick={() => toggleBand(band)}
                  title={`Remove B${band} from priority slot #${slot.rank}`}
                  className={cn(
                    "group flex min-h-[70px] cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition hover:brightness-110",
                    slot.card,
                  )}
                >
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold tracking-wide",
                          slot.badge,
                        )}
                      >
                        #{slot.rank}
                      </span>
                      <span
                        className={cn(
                          "font-mono text-lg font-bold tracking-tight tabular-nums",
                          slot.bandText,
                        )}
                      >
                        B{band}
                      </span>
                    </div>
                    <span className="truncate font-mono text-[11px] text-slate-300/85">
                      {freq !== null ? `${freq} MHz · ` : ""}
                      {slot.role}
                    </span>
                  </div>
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full text-slate-400/70 transition group-hover:bg-white/10 group-hover:text-white">
                    <MaterialSymbol name="close" size={14} />
                  </span>
                </button>
              ) : (
                <div className="flex min-h-[70px] flex-col justify-center gap-0.5 rounded-xl border border-dashed border-white/12 bg-[#0D131F]/55 px-3.5 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center rounded-full border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-400">
                      #{slot.rank}
                    </span>
                    <span className="text-xs font-medium text-slate-400">
                      Unassigned
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500">
                    {slot.role} · click a band below
                  </span>
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>

      {/* Band selector pills */}
      <div className="relative mt-4 flex flex-wrap gap-2">
        {EG18_BANDS.map((band) => {
          const idx = selected.indexOf(band);
          const slot = idx !== -1 ? PRIORITY_SLOTS[idx] : null;
          return (
            <button
              key={band}
              type="button"
              onClick={() => toggleBand(band)}
              className={cn(
                "inline-flex cursor-pointer items-center gap-1.5 rounded-pill border px-3 py-1.5 font-mono text-xs font-semibold transition",
                slot
                  ? slot.pill
                  : "border-white/10 bg-[#0D131F]/80 text-slate-300 hover:border-white/25 hover:bg-[#151E30] hover:text-white",
              )}
            >
              <span>B{band}</span>
              {slot ? (
                <span
                  className={cn(
                    "inline-flex size-4 items-center justify-center rounded-full font-mono text-[10px] font-bold leading-none",
                    slot.pillDot,
                  )}
                >
                  {slot.rank}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {status ? (
        <div
          className={cn(
            "relative mt-3.5 flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium",
            status.ok
              ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
              : "border-rose-500/35 bg-rose-500/10 text-rose-300",
          )}
        >
          <MaterialSymbol name={status.ok ? "check" : "close"} size={15} />
          <span>{status.text}</span>
        </div>
      ) : null}
    </div>
  );
}
