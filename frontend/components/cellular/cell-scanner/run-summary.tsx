"use client";

import type { ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import {
  MaterialSymbol,
  type MaterialSymbolName,
} from "@/components/ui/material-symbol";
import { cn } from "@/lib/utils";

import {
  SKELETON_SHAPE,
  SUMMARY,
  SUMMARY_TILE_DISC,
  VERDICT,
  VERDICT_TONE,
  type SignalTier,
  type VerdictTone,
} from "./shapes";

export interface SummaryDetail {
  text: string;
  voice: "ident" | "figure";
}

export type SummaryAccent = "cyan" | "emerald" | "blue" | "violet";

export interface SummaryTile {
  id: string;
  label: string;
  labelVoice?: "text" | "machine";
  tier: SignalTier;
  tierLabel: string;
  details: SummaryDetail[];
  /** Optional structured Left-Accent Signal Card fields */
  count?: number;
  bestDbm?: number | null;
  bands?: string[];
  tag?: string;
  tagDot?: boolean;
  accent?: SummaryAccent;
}

export interface SummaryVerdict {
  tone: VerdictTone;
  glyph: MaterialSymbolName;
  text: string;
}

export interface RunSummaryProps {
  tiles: SummaryTile[];
  verdict?: SummaryVerdict | null;
  emptyText: string;
  isLoading?: boolean;
  leading?: ReactNode;
}

const ACCENT_THEME: Record<
  SummaryAccent,
  {
    shell: string;
    leftBar: string;
    barLit: string;
    bandPill: string;
    tagPill: string;
  }
> = {
  cyan: {
    shell:
      "border-[#06B6D4]/30 bg-gradient-to-br from-[#06B6D4]/[0.09] via-[#111722]/92 to-[#0D131F]/95",
    leftBar: "bg-[#22D3EE] shadow-[0_0_12px_rgba(34,211,238,0.85)]",
    barLit: "bg-[#22D3EE] shadow-[0_0_6px_rgba(34,211,238,0.75)]",
    bandPill: "border-[#06B6D4]/35 bg-[#06B6D4]/12 text-[#67E8F9]",
    tagPill: "border-[#06B6D4]/35 bg-[#06B6D4]/14 text-[#A5F3FC]",
  },
  emerald: {
    shell:
      "border-[#10B981]/30 bg-gradient-to-br from-[#10B981]/[0.09] via-[#111722]/92 to-[#0D131F]/95",
    leftBar: "bg-[#34D399] shadow-[0_0_12px_rgba(52,211,153,0.85)]",
    barLit: "bg-[#34D399] shadow-[0_0_6px_rgba(52,211,153,0.75)]",
    bandPill: "border-[#10B981]/35 bg-[#10B981]/12 text-[#6EE7B7]",
    tagPill: "border-[#22C55E]/40 bg-[#22C55E]/15 text-[#86EFAC]",
  },
  blue: {
    shell:
      "border-[#3B82F6]/30 bg-gradient-to-br from-[#3B82F6]/[0.09] via-[#111722]/92 to-[#0D131F]/95",
    leftBar: "bg-[#60A5FA] shadow-[0_0_12px_rgba(96,165,250,0.85)]",
    barLit: "bg-[#60A5FA] shadow-[0_0_6px_rgba(96,165,250,0.75)]",
    bandPill: "border-[#3B82F6]/35 bg-[#3B82F6]/14 text-[#93C5FD]",
    tagPill: "border-[#3B82F6]/35 bg-[#3B82F6]/14 text-[#BFDBFE]",
  },
  violet: {
    shell:
      "border-[#8B5CF6]/35 bg-gradient-to-br from-[#7C3AED]/[0.11] via-[#111722]/92 to-[#0D131F]/95",
    leftBar: "bg-[#A855F7] shadow-[0_0_12px_rgba(168,85,247,0.85)]",
    barLit: "bg-[#A855F7] shadow-[0_0_6px_rgba(168,85,247,0.75)]",
    bandPill: "border-[#8B5CF6]/40 bg-[#7C3AED]/16 text-[#DDD6FE]",
    tagPill: "border-[#A855F7]/40 bg-[#7C3AED]/18 text-[#E9D5FF]",
  },
};

const FALLBACK_ACCENTS: SummaryAccent[] = ["emerald", "blue", "violet", "cyan"];

function CardMiniSignalBars({
  tier,
  litClass,
}: {
  tier: SignalTier;
  litClass: string;
}) {
  const lit =
    tier === "good" ? 4 : tier === "fair" ? 3 : tier === "poor" ? 1 : 0;
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-4 shrink-0 items-end gap-[2.5px]"
    >
      {[5, 8, 11, 14].map((h, i) => (
        <span
          key={h}
          style={{ height: `${h}px` }}
          className={cn(
            "w-[3px] rounded-full transition-colors",
            i < lit ? litClass : "bg-slate-700/65",
          )}
        />
      ))}
    </span>
  );
}

function SummarySkeleton() {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {Array.from({ length: SKELETON_SHAPE.SUMMARY_TILES }).map((_, index) => (
        <div key={index} className={SUMMARY.TILE}>
          <Skeleton className={SKELETON_SHAPE.SUMMARY_DISC} />
          <div className={cn(SUMMARY.COPY, "w-full gap-1.5")}>
            <Skeleton className={SKELETON_SHAPE.SUMMARY_LABEL} />
            <Skeleton className={SKELETON_SHAPE.SUMMARY_DETAILS} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function RunSummary({
  tiles,
  verdict,
  emptyText,
  isLoading = false,
  leading = null,
}: RunSummaryProps) {
  const hasStructuredTiles = tiles.some((t) => t.count !== undefined);

  return (
    <section className="flex min-w-0 flex-col gap-3" aria-live="polite">
      {isLoading ? (
        <SummarySkeleton />
      ) : tiles.length === 0 && !leading ? (
        <p className={SUMMARY.EMPTY}>{emptyText}</p>
      ) : (
        <div
          className={
            hasStructuredTiles
              ? "grid grid-cols-1 gap-3 sm:grid-cols-2 @3xl/hero:grid-cols-4"
              : SUMMARY.GRID
          }
        >
          {leading}
          {tiles.map((tile, idx) => {
            const accentKey =
              tile.accent ?? FALLBACK_ACCENTS[idx % FALLBACK_ACCENTS.length];
            const theme = ACCENT_THEME[accentKey];

            if (tile.count !== undefined) {
              return (
                <div
                  key={tile.id}
                  className={cn(
                    "relative flex min-w-0 flex-col justify-between gap-2.5 overflow-hidden rounded-card border px-4 py-3.5 pl-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_12px_26px_-18px_rgba(2,6,23,0.85)] backdrop-blur-md",
                    theme.shell,
                  )}
                >
                  {/* 3px glowing vertical left neon accent bar */}
                  <div
                    aria-hidden="true"
                    className={cn(
                      "pointer-events-none absolute inset-y-0 left-0 w-[3px]",
                      theme.leftBar,
                    )}
                  />

                  {/* Top row: label + mini 4-bar signal meter */}
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        "truncate text-xs font-semibold tracking-wide text-slate-200",
                        tile.labelVoice === "machine" && "font-mono",
                      )}
                    >
                      {tile.label}
                    </span>
                    <CardMiniSignalBars
                      tier={tile.tier}
                      litClass={theme.barLit}
                    />
                    <span className="sr-only">{tile.tierLabel}</span>
                  </div>

                  {/* Middle row: large bold count + best dBm */}
                  <div className="flex items-baseline gap-2.5 font-mono tabular-nums">
                    <span className="text-2xl font-bold leading-none text-foreground">
                      {tile.count}
                    </span>
                    {tile.bestDbm !== null && tile.bestDbm !== undefined ? (
                      <span className="text-xs font-semibold text-slate-300">
                        {tile.bestDbm} dBm
                      </span>
                    ) : null}
                  </div>

                  {/* Bottom row: band mini pills + status tag */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {tile.bands?.map((band) => (
                      <span
                        key={band}
                        className={cn(
                          "inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-semibold",
                          theme.bandPill,
                        )}
                      >
                        {band}
                      </span>
                    ))}
                    {tile.tag ? (
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-semibold",
                          theme.tagPill,
                        )}
                      >
                        {tile.tagDot ? (
                          <span className="size-1.5 rounded-full bg-[#22C55E] shadow-[0_0_6px_#22C55E]" />
                        ) : null}
                        {tile.tag}
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            }

            // Fallback compact tile for Neighboring Cells route
            const disc = SUMMARY_TILE_DISC[tile.tier];
            return (
              <div
                key={tile.id}
                className={cn(
                  SUMMARY.TILE,
                  "relative overflow-hidden border pl-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_12px_26px_-18px_rgba(2,6,23,0.85)]",
                  theme.shell,
                )}
              >
                <div
                  aria-hidden="true"
                  className={cn(
                    "pointer-events-none absolute inset-y-0 left-0 w-[3px]",
                    theme.leftBar,
                  )}
                />
                <span className={cn(SUMMARY.DISC, disc.tone)}>
                  <MaterialSymbol name={disc.glyph} size={24} />
                  <span className="sr-only">{tile.tierLabel}</span>
                </span>
                <div className={SUMMARY.COPY}>
                  <span
                    className={
                      tile.labelVoice === "machine"
                        ? SUMMARY.LABEL_IDENT
                        : SUMMARY.LABEL
                    }
                  >
                    {tile.label}
                  </span>
                  {tile.details.length > 0 ? (
                    <span className={SUMMARY.DETAILS}>
                      {tile.details.map((detail) => (
                        <span
                          key={`${tile.id}:${detail.text}`}
                          className={
                            detail.voice === "ident"
                              ? SUMMARY.DETAIL_IDENT
                              : SUMMARY.DETAIL_FIGURE
                          }
                        >
                          {detail.text}
                        </span>
                      ))}
                    </span>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {verdict && !isLoading ? (
        <p className={cn(VERDICT.ROOT, VERDICT_TONE[verdict.tone])}>
          <MaterialSymbol
            name={verdict.glyph}
            size={18}
            filled
            className="flex-none"
          />
          <span className={VERDICT.TEXT}>{verdict.text}</span>
        </p>
      ) : null}
    </section>
  );
}

export default RunSummary;
