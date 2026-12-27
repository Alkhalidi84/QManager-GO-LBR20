"use client";

import React from "react";

const EG18_BANDS = [1, 3, 5, 7, 8, 20, 28, 32, 38, 40, 41];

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
    <div className="mt-4 rounded-xl border border-[#7C3AED]/35 bg-[#111524]/85 p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">
            EG18-EA LTE Band Priority (PCC Preference)
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Choose up to 3 bands in preference order without locking out other bands (AT+QCFG=&quot;lte/bandprior&quot;).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-md border border-[#06B6D4]/40 bg-[#06B6D4]/10 px-2.5 py-1 font-mono text-xs text-[#67E8F9]">
            {selected.length > 0 ? selected.map((b, i) => `#${i + 1} B${b}`).join(" · ") : "None"}
          </span>
          <button
            type="button"
            onClick={applyPriority}
            disabled={saving || selected.length === 0}
            className="cursor-pointer rounded-md border border-[#7C3AED]/60 bg-[#7C3AED]/25 px-3 py-1.5 text-xs font-semibold text-[#DDD6FE] transition hover:bg-[#7C3AED]/40 disabled:opacity-50"
          >
            {saving ? "Applying..." : "Apply Priority"}
          </button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {EG18_BANDS.map((band) => {
          const idx = selected.indexOf(band);
          const active = idx !== -1;
          return (
            <button
              key={band}
              type="button"
              onClick={() => toggleBand(band)}
              className={`cursor-pointer rounded-md border px-2.5 py-1 font-mono text-xs font-medium transition ${
                active
                  ? "border-[#8B5CF6] bg-[#7C3AED]/30 text-white"
                  : "border-white/10 bg-white/5 text-muted-foreground hover:border-white/25 hover:text-foreground"
              }`}
            >
              B{band}
              {active ? ` (#${idx + 1})` : ""}
            </button>
          );
        })}
      </div>

      {status ? (
        <p className={`mt-3 text-xs font-medium ${status.ok ? "text-emerald-400" : "text-rose-400"}`}>
          {status.text}
        </p>
      ) : null}
    </div>
  );
}
