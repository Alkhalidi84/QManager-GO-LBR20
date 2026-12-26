"use client";

import React from "react";
import { formatUptime } from "@/types/modem-status";

export interface DashboardPageHeaderProps {
  /** Status chips, right-aligned on a wide container. */
  rail?: React.ReactNode;
  uptimeSec?: number;
  latencyMs?: number | null;
  lteCategory?: string;
}

export function DashboardPageHeader({
  rail,
  uptimeSec,
  latencyMs,
  lteCategory,
}: DashboardPageHeaderProps) {
  const catLabel = lteCategory ? `LTE-A Cat ${lteCategory}` : "LTE-A Cat 18";
  const uptimeLabel = uptimeSec && uptimeSec > 0 ? formatUptime(uptimeSec) : null;
  const pingLabel =
    latencyMs != null && Number.isFinite(latencyMs)
      ? `${latencyMs.toFixed(1)} ms`
      : null;

  return (
    <div className="cyber-banner-panel relative flex flex-wrap items-center justify-between gap-3 overflow-hidden rounded-card border border-[#7C3AED]/40 bg-gradient-to-r from-[#17132D]/95 via-[#111524]/95 to-[#0D1A28]/95 px-5 py-3.5 shadow-[0_0_28px_-8px_rgba(124,58,237,0.4)]">
      {/* Subtle violet-to-cyan top accent line */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#7C3AED] via-[#3B82F6] to-[#06B6D4]"
      />

      <div className="min-w-0">
        <h1 className="truncate text-lg font-bold tracking-tight text-foreground sm:text-xl">
          QManager <span className="text-[#8B5CF6]">·</span> Netgear Orbi LBR20
        </h1>
        <p className="truncate text-xs text-on-surface-variant">
          Modem Control &amp; Carrier Aggregation Console
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {rail}
        <span className="inline-flex items-center rounded-full border border-[#06B6D4]/45 bg-[#06B6D4]/12 px-2.5 py-1 font-mono text-[11px] font-semibold text-[#67E8F9]">
          {catLabel}
        </span>
        {uptimeLabel ? (
          <span className="inline-flex items-center rounded-full border border-[#7C3AED]/45 bg-[#7C3AED]/15 px-2.5 py-1 font-mono text-[11px] font-semibold text-[#C4B5FD]">
            Uptime {uptimeLabel}
          </span>
        ) : null}
        {pingLabel ? (
          <span className="inline-flex items-center rounded-full border border-[#10B981]/45 bg-[#10B981]/12 px-2.5 py-1 font-mono text-[11px] font-semibold text-[#6EE7B7]">
            Ping {pingLabel}
          </span>
        ) : null}
      </div>
    </div>
  );
}

export default DashboardPageHeader;
