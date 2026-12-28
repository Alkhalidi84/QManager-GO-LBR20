"use client";

import * as React from "react";
import { useTranslation } from "react-i18next";
import { MaterialSymbol } from "@/components/ui/material-symbol";
import type { MaterialSymbolName } from "@/components/ui/material-symbol";
import { cn } from "@/lib/utils";
import {
  ANTENNA_PORTS,
  hasAntennaData,
  isPortReporting,
  type SignalPerAntenna,
} from "@/types/modem-status";

export const CONTEXT_GRID = "grid grid-cols-1 gap-3.5 @xl/main:grid-cols-3";

const PORT_SHORT_LABELS = ["PRX", "DRX", "RX2", "RX3"] as const;

interface CyberTelemetryTileProps {
  glyph: MaterialSymbolName;
  iconTileClass: string;
  glowClass: string;
  eyebrow: string;
  badge?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  cornerVisual?: React.ReactNode;
}

function CyberTelemetryTile({
  glyph,
  iconTileClass,
  glowClass,
  eyebrow,
  badge,
  children,
  footer,
  cornerVisual,
}: CyberTelemetryTileProps) {
  return (
    <div className="relative flex min-h-[108px] items-center gap-3.5 overflow-hidden rounded-card border border-[#7C3AED]/25 bg-[#111722]/90 px-4 py-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_14px_30px_-18px_rgba(2,6,23,0.85)] backdrop-blur-md">
      {/* Unified 2px glowing cyan-to-violet top accent strip */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#06B6D4] via-[#3B82F6] to-[#7C3AED] opacity-90"
      />
      {/* Subtle matching ambient radial corner glow */}
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute -top-10 -right-10 size-28 rounded-full opacity-25 blur-2xl",
          glowClass,
        )}
      />

      {/* Frosted rounded-square icon tile */}
      <div
        className={cn(
          "relative flex size-12 shrink-0 items-center justify-center rounded-xl border shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]",
          iconTileClass,
        )}
      >
        <MaterialSymbol name={glyph} filled size={24} />
      </div>

      {/* Main telemetry body */}
      <div className="relative flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate font-mono text-[10.5px] font-semibold tracking-[0.08em] text-on-surface-variant uppercase">
            {eyebrow}
          </span>
          {badge}
        </div>

        <div className="flex items-baseline justify-between gap-2">
          <div className="min-w-0 flex-1">{children}</div>
          {cornerVisual}
        </div>

        {footer}
      </div>
    </div>
  );
}

export function ContextTiles({
  signal,
  mimo,
  networkType,
}: {
  signal: SignalPerAntenna | undefined;
  mimo: string | null;
  networkType?: string;
}) {
  const { t } = useTranslation("cellular");

  const lte = hasAntennaData(signal, "lte");
  const nr = hasAntennaData(signal, "nr");
  const mode = lte && nr ? "endc" : nr ? "nr" : lte ? "lte" : networkType === "WCDMA" ? ("wcdma" as const) : networkType === "GSM" ? ("gsm" as const) : ("none" as const);

  // Per-port live status across both LTE and NR
  const portStates = ANTENNA_PORTS.map((_, i) => ({
    label: PORT_SHORT_LABELS[i] ?? `P${i + 1}`,
    active:
      isPortReporting(signal, i, "lte") || isPortReporting(signal, i, "nr"),
  }));
  const live = portStates.filter((p) => p.active).length;

  const rawMimo = (mimo ?? "").trim();
  const mimoParts =
    rawMimo && rawMimo !== "-"
      ? rawMimo
          .split("|")
          .map((part) => part.trim())
          .filter(Boolean)
      : [];

  // Infer spatial MIMO layers from active receive chains when modem omits AT MIMO field
  const isInferredMimo = mimoParts.length === 0 && live >= 2;
  const inferredLabel = live >= 4 ? "4×4 MIMO" : "2×2 MIMO";

  // Determine how many of the 4 mini spatial bars should illuminate
  const activeSpatialBars =
    mimoParts.length > 0
      ? rawMimo.includes("4")
        ? 4
        : rawMimo.includes("2")
          ? 2
          : Math.max(1, Math.min(4, live))
      : Math.max(0, Math.min(4, live));

  const modeActive = mode !== "none";

  return (
    <div className={CONTEXT_GRID}>
      {/* Card 1: ACTIVE MIMO */}
      <CyberTelemetryTile
        glyph="alt_route"
        iconTileClass="border-[#22D3EE]/35 bg-[#06B6D4]/12 text-[#38BDF8]"
        glowClass="bg-[#06B6D4]"
        eyebrow={t("antenna_statistics.context.mimo.label")}
        badge={
          isInferredMimo ? (
            <span className="inline-flex shrink-0 items-center rounded-full border border-[#A855F7]/45 bg-[#7C3AED]/18 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#DDD6FE] shadow-[0_0_10px_rgba(124,58,237,0.2)]">
              Inferred
            </span>
          ) : null
        }
        cornerVisual={
          <div
            aria-hidden="true"
            className="flex shrink-0 items-end gap-[3px] pb-0.5"
          >
            {[7, 11, 15, 19].map((h, idx) => {
              const lit = idx < activeSpatialBars;
              return (
                <span
                  key={h}
                  style={{ height: `${h}px` }}
                  className={cn(
                    "w-[3.5px] rounded-full transition-colors",
                    lit
                      ? "bg-[#22D3EE] shadow-[0_0_8px_rgba(34,211,238,0.85)]"
                      : "bg-slate-700/65",
                  )}
                />
              );
            })}
          </div>
        }
        footer={
          <span className="truncate text-[11.5px] text-on-surface-variant">
            {t("antenna_statistics.context.mimo.caption")}
          </span>
        }
      >
        {mimoParts.length > 0 ? (
          <span className="flex flex-col leading-[1.15]">
            {mimoParts.map((part) => (
              <span
                key={part}
                className={cn(
                  "truncate font-mono font-bold tabular-nums text-foreground",
                  mimoParts.length > 1 ? "text-sm" : "text-xl",
                )}
              >
                {part}
              </span>
            ))}
          </span>
        ) : isInferredMimo ? (
          <span className="block truncate font-mono text-xl font-bold leading-[1.15] tabular-nums text-foreground">
            {inferredLabel}
          </span>
        ) : (
          <span className="block truncate text-sm font-semibold text-on-surface-variant">
            {t("antenna_statistics.context.mimo.unavailable")}
          </span>
        )}
      </CyberTelemetryTile>

      {/* Card 2: SERVING MODE */}
      <CyberTelemetryTile
        glyph="cell_tower"
        iconTileClass={
          modeActive
            ? "border-[#3B82F6]/40 bg-[#3B82F6]/14 text-[#60A5FA]"
            : "border-border/70 bg-surface-container-high/60 text-on-surface-variant"
        }
        glowClass={modeActive ? "bg-[#3B82F6]" : "bg-slate-600"}
        eyebrow={t("antenna_statistics.context.mode.label")}
        badge={
          modeActive ? (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#22C55E]/45 bg-[#22C55E]/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#86EFAC] shadow-[0_0_10px_rgba(34,197,94,0.2)]">
              <span className="size-1.5 rounded-full bg-[#22C55E] shadow-[0_0_6px_#22C55E]" />
              Active
            </span>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border/70 bg-surface-container-high/70 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-on-surface-variant">
              Idle
            </span>
          )
        }
        footer={
          <span className="truncate text-[11.5px] text-on-surface-variant">
            {t("antenna_statistics.context.mode.caption")}
          </span>
        }
      >
        <span className="block truncate text-xl font-bold leading-[1.15] text-foreground">
          {t(`antenna_statistics.context.mode.${mode}`)}
        </span>
      </CyberTelemetryTile>

      {/* Card 3: CHAINS REPORTING */}
      <CyberTelemetryTile
        glyph="settings_input_antenna"
        iconTileClass="border-[#10B981]/35 bg-[#10B981]/12 text-[#34D399]"
        glowClass="bg-[#10B981]"
        eyebrow={t("antenna_statistics.context.chains.label")}
        footer={
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
            {portStates.map((port) => (
              <span
                key={port.label}
                className={cn(
                  "inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wide transition-colors",
                  port.active
                    ? "border-[#10B981]/50 bg-[#10B981]/16 text-[#6EE7B7] shadow-[0_0_8px_rgba(16,185,129,0.22)]"
                    : "border-slate-700/65 bg-slate-800/55 text-slate-500",
                )}
              >
                {port.label}
              </span>
            ))}
          </div>
        }
      >
        <div className="flex items-baseline gap-1.5 font-mono leading-[1.15] tabular-nums">
          <span className="text-xl font-bold text-foreground">{live}</span>
          <span className="text-base font-medium text-on-surface-variant">/</span>
          <span className="text-xl font-bold text-foreground">
            {ANTENNA_PORTS.length}
          </span>
        </div>
      </CyberTelemetryTile>
    </div>
  );
}
