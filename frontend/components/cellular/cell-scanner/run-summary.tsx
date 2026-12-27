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

export interface SummaryTile {
  id: string;
  label: string;
  labelVoice?: "text" | "machine";
  tier: SignalTier;
  tierLabel: string;
  details: SummaryDetail[];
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

function SummarySkeleton() {
  return (
    <div className={SUMMARY.GRID}>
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

const TILE_ACCENT_STYLES = [
  {
    icon: "border-[#7C3AED]/40 bg-[#7C3AED]/14 text-[#C4B5FD]",
    bar: "from-[#7C3AED] via-[#A855F7] to-[#3B82F6]",
  },
  {
    icon: "border-[#06B6D4]/40 bg-[#06B6D4]/14 text-[#67E8F9]",
    bar: "from-[#06B6D4] via-[#3B82F6] to-[#7C3AED]",
  },
  {
    icon: "border-[#10B981]/40 bg-[#10B981]/14 text-[#6EE7B7]",
    bar: "from-[#10B981] via-[#06B6D4] to-[#3B82F6]",
  },
] as const;

export function RunSummary({
  tiles,
  verdict,
  emptyText,
  isLoading = false,
  leading = null,
}: RunSummaryProps) {
  return (
    <section className="flex min-w-0 flex-col gap-3" aria-live="polite">
      {isLoading ? (
        <SummarySkeleton />
      ) : tiles.length === 0 && !leading ? (
        <p className={SUMMARY.EMPTY}>{emptyText}</p>
      ) : (
        <div className={SUMMARY.GRID}>
          {leading}
          {tiles.map((tile, idx) => {
            const disc = SUMMARY_TILE_DISC[tile.tier];
            const accent = TILE_ACCENT_STYLES[idx % TILE_ACCENT_STYLES.length];

            return (
              <div
                key={tile.id}
                className={cn(
                  SUMMARY.TILE,
                  "relative overflow-hidden border border-[#7C3AED]/25 bg-[#111722]/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_12px_26px_-18px_rgba(2,6,23,0.85)]",
                )}
              >
                <div
                  aria-hidden="true"
                  className={cn(
                    "pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r opacity-90",
                    accent.bar,
                  )}
                />
                <span
                  className={cn(
                    "relative flex size-12 shrink-0 items-center justify-center rounded-xl border shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]",
                    accent.icon,
                  )}
                >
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
