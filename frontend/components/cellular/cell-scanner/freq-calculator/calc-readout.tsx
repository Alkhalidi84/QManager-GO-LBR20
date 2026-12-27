"use client";

import * as React from "react";

import { MaterialSymbol } from "@/components/ui/material-symbol";
import { SwapLabel } from "@/components/ui/swap-label";
import { cn } from "@/lib/utils";

type ReadoutState =
  | { kind: "idle" }
  | { kind: "failed" }
  | {
      kind: "result";
      /** Already formatted downlink frequency, unit stripped. */
      figure: string;
      unit: string;
      channelLabel: string;
      /** Primary matched band label, e.g. "Band 1". */
      bandLabel: string | null;
      /** Human-friendly band name/frequency, e.g. "2100 MHz" or "IMT". */
      bandName: string | null;
      /** Duplex scheme: FDD, TDD, or SDL. */
      duplexType: "FDD" | "TDD" | "SDL" | null;
      /** Formatted uplink frequency in MHz, or null for SDL. */
      ulFrequency: string | null;
      /** Uplink EARFCN number, or null when not applicable. */
      ulChannel: number | null;
      /** Fallback caption when several bands match. */
      caption: string | null;
    };

export function CalcReadout({
  state,
  idleTitle,
  idleBody,
  failedTitle,
  failedBody,
}: {
  state: ReadoutState;
  idleTitle: string;
  idleBody: string;
  failedTitle: string;
  failedBody: string;
}) {
  const swapKey =
    state.kind === "result"
      ? `LTE:${state.channelLabel}:${state.figure}`
      : state.kind;

  if (state.kind === "result") {
    const bandPill =
      state.bandLabel && state.bandName
        ? `${state.bandLabel} · ${state.bandName}`
        : state.bandLabel;

    return (
      <div
        className={cn(
          "relative flex min-h-[168px] flex-col justify-between gap-4 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-5 py-4",
          "border-l-[3px] border-l-emerald-400 shadow-[inset_16px_0_28px_-22px_rgba(52,211,153,0.55)]",
        )}
        aria-live="polite"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-emerald-300">
            LTE
          </span>
          {bandPill ? (
            <span className="inline-flex items-center rounded-full border border-cyan-400/35 bg-cyan-500/15 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-cyan-200">
              {bandPill}
            </span>
          ) : null}
          {state.duplexType ? (
            <span className="inline-flex items-center rounded-full border border-white/15 bg-white/[0.05] px-2.5 py-0.5 text-[11px] font-medium text-on-surface-variant">
              {state.duplexType}
            </span>
          ) : null}
        </div>

        <div className="flex flex-col gap-0.5">
          <SwapLabel
            swapKey={swapKey}
            className="items-baseline justify-start gap-2"
          >
            <span className="text-3xl font-bold tracking-tight tabular-nums text-on-surface sm:text-4xl">
              {state.figure}
            </span>
            <span className="text-lg font-semibold text-on-surface/85 sm:text-xl">
              {state.unit}
            </span>
          </SwapLabel>
          <span className="text-xs font-medium text-on-surface-variant">
            Downlink
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-white/[0.06] pt-2.5 text-xs tabular-nums text-on-surface-variant">
          <span className="font-medium text-on-surface/90">
            {state.channelLabel}
          </span>
          {state.ulFrequency ? (
            <>
              <span aria-hidden="true" className="opacity-40">
                ·
              </span>
              <span>UL {state.ulFrequency} MHz</span>
            </>
          ) : null}
          {state.ulChannel !== null ? (
            <>
              <span aria-hidden="true" className="opacity-40">
                ·
              </span>
              <span>Ch {state.ulChannel}</span>
            </>
          ) : null}
          {!state.ulFrequency && state.duplexType === "SDL" ? (
            <>
              <span aria-hidden="true" className="opacity-40">
                ·
              </span>
              <span>Downlink only</span>
            </>
          ) : null}
          {state.caption ? (
            <>
              <span aria-hidden="true" className="opacity-40">
                ·
              </span>
              <span>{state.caption}</span>
            </>
          ) : null}
        </div>
      </div>
    );
  }

  const isFailed = state.kind === "failed";

  return (
    <div
      className={cn(
        "relative flex min-h-[168px] flex-col items-center justify-center gap-2.5 rounded-2xl border border-white/[0.08] bg-white/[0.025] px-5 py-5 text-center",
        isFailed
          ? "border-l-[3px] border-l-rose-400 shadow-[inset_16px_0_28px_-22px_rgba(251,113,133,0.5)]"
          : "border-l-[3px] border-l-violet-400/85 shadow-[inset_16px_0_28px_-22px_rgba(167,139,250,0.4)]",
      )}
      role={isFailed ? "alert" : undefined}
      aria-live="polite"
    >
      <span
        className={cn(
          "flex h-11 w-11 items-center justify-center rounded-full border",
          isFailed
            ? "border-rose-400/30 bg-rose-500/15 text-rose-300"
            : "border-violet-400/25 bg-violet-500/15 text-violet-300",
        )}
      >
        <MaterialSymbol
          name={isFailed ? "error" : "graphic_eq"}
          size={22}
          filled={isFailed}
        />
      </span>
      <span className="text-sm font-semibold text-on-surface">
        {isFailed ? failedTitle : idleTitle}
      </span>
      <span className="max-w-[34ch] text-xs leading-relaxed text-on-surface-variant">
        {isFailed ? failedBody : idleBody}
      </span>
    </div>
  );
}

export type { ReadoutState };
