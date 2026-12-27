"use client";
import React, {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";

import { MaterialSymbol } from "@/components/ui/material-symbol";
import { cn } from "@/lib/utils";
import { DUR } from "@/lib/motion";
import {
  ABSENT,
  CARD_DESC,
  CARD_SHELL,
  CARD_TITLE,
  CLOCK_TICK_MS,
  FOCUS_RING,
  LANE,
  ROW,
  VALUE_CLASS,
} from "./shapes";
import { PillRow } from "./pill-row";
import { useSpeedtest, type SpeedtestPhase } from "@/hooks/use-speedtest";
import {
  useBandwidth,
  formatBps,
  type RealtimePoint,
} from "@/hooks/use-bandwidth";
import { useDataUsed } from "@/hooks/use-data-used";
import { formatBytes, type ConnectivityStatus } from "@/types/modem-status";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { MetricBar } from "@/components/ui/metric-bar";
import { Tag } from "@/components/ui/tag";
import { Skeleton } from "@/components/ui/skeleton";
import { TickingValue } from "@/components/ui/ticking-value";
import { SpeedtestDialog } from "./speedtest-dialog";
import { formatSpeed, type SpeedtestProgressLine } from "@/types/speedtest";

const CHART_BOX = "min-h-[172px] flex-1";
const ABSURD_AGE_SEC = 365 * 86400;

const TR_VB_W = 540;
const TR_VB_H = 172;
const TR_WINDOW_MS = 32_000;
const TR_SAMPLE_MS = 180;

interface StreamPoint {
  t: number;
  rx: number;
  tx: number;
}

function buildSmoothCurve(
  pts: Array<{ x: number; y: number }>,
  minY: number,
  maxY: number,
  height: number,
): { linePath: string; areaPath: string; tip: { x: number; y: number } } {
  if (pts.length === 0) {
    return { linePath: "", areaPath: "", tip: { x: 0, y: height - 8 } };
  }
  if (pts.length === 1) {
    const p = pts[0];
    return {
      linePath: `M ${p.x.toFixed(2)} ${p.y.toFixed(2)}`,
      areaPath: "",
      tip: p,
    };
  }

  let linePath = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = Math.max(minY, Math.min(maxY, p1.y + (p2.y - p0.y) / 6));
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = Math.max(minY, Math.min(maxY, p2.y - (p3.y - p1.y) / 6));

    linePath += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }

  const first = pts[0];
  const last = pts[pts.length - 1];
  const areaPath = `${linePath} L ${last.x.toFixed(2)} ${height.toFixed(2)} L ${first.x.toFixed(2)} ${height.toFixed(2)} Z`;

  return { linePath, areaPath, tip: last };
}

/**
 * 60 FPS continuous-scrolling Dual-Wave Spline canvas for Live Traffic.
 * Smoothly interpolates incoming 2s bandwidth readings and scrolls horizontally
 * every frame directly on SVG refs without triggering React re-renders.
 */
function SmoothDualTrafficChart({
  rxBps,
  txBps,
  realtimeSeed,
}: {
  rxBps: number;
  txBps: number;
  realtimeSeed: RealtimePoint[];
}) {
  const gradientId = useId().replace(/:/g, "");
  const dlFillId = `${gradientId}-dl-fill`;
  const ulFillId = `${gradientId}-ul-fill`;
  const dlGlowId = `${gradientId}-dl-glow`;
  const ulGlowId = `${gradientId}-ul-glow`;
  const clipId = `${gradientId}-tr-clip`;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const ulAreaRef = useRef<SVGPathElement | null>(null);
  const ulLineRef = useRef<SVGPathElement | null>(null);
  const dlAreaRef = useRef<SVGPathElement | null>(null);
  const dlLineRef = useRef<SVGPathElement | null>(null);
  const ulHaloRef = useRef<SVGCircleElement | null>(null);
  const ulDotRef = useRef<SVGCircleElement | null>(null);
  const dlHaloRef = useRef<SVGCircleElement | null>(null);
  const dlDotRef = useRef<SVGCircleElement | null>(null);

  const [hoverInfo, setHoverInfo] = useState<{
    xPct: number;
    rx: number;
    tx: number;
  } | null>(null);

  const stateRef = useRef<{
    seeded: boolean;
    simTime: number;
    targetRx: number;
    targetTx: number;
    displayRx: number;
    displayTx: number;
    smoothMax: number;
    lastSampleAt: number;
    points: StreamPoint[];
  }>({
    seeded: false,
    simTime: TR_WINDOW_MS,
    targetRx: 0,
    targetTx: 0,
    displayRx: 0,
    displayTx: 0,
    smoothMax: 120_000,
    lastSampleAt: TR_WINDOW_MS,
    points: [],
  });

  // Update target speeds on every 2s poll & seed initial history once
  useEffect(() => {
    const st = stateRef.current;

    if (!st.seeded) {
      const tNow = st.simTime;
      if (realtimeSeed.length >= 2) {
        const recent = realtimeSeed.slice(-18);
        const n = recent.length;
        st.points = recent.map((pt, idx) => ({
          t: tNow - ((n - 1 - idx) / (n - 1)) * TR_WINDOW_MS,
          rx: Math.max(0, pt.rx_bps ?? 0),
          tx: Math.max(0, pt.tx_bps ?? 0),
        }));
      } else {
        st.points = [];
        for (let i = 16; i >= 0; i--) {
          st.points.push({
            t: tNow - (i / 16) * TR_WINDOW_MS,
            rx: rxBps,
            tx: txBps,
          });
        }
      }
      st.targetRx = rxBps;
      st.targetTx = txBps;
      st.displayRx = rxBps;
      st.displayTx = txBps;
      const peak = st.points.reduce(
        (m, p) => Math.max(m, p.rx, p.tx),
        Math.max(rxBps, txBps),
      );
      st.smoothMax = Math.max(peak * 1.22, 100_000);
      st.lastSampleAt = tNow;
      st.seeded = true;
    } else {
      st.targetRx = rxBps;
      st.targetTx = txBps;
    }
  }, [rxBps, txBps, realtimeSeed]);

  // Continuous 60 FPS scroll on clamped virtual clock (immune to tab-switch/scroll pauses)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let rafId = 0;
    let prevTs = performance.now();

    const tick = (now: number) => {
      const st = stateRef.current;
      const dt = Math.min(0.08, Math.max(0.001, (now - prevTs) / 1000));
      prevTs = now;

      if (st.seeded && st.points.length > 0) {
        st.simTime += dt * 1000;
        const simNow = st.simTime;

        // Exponential smoothing for silky wave transitions between 2s polls
        const rateEase = 1 - Math.exp(-dt * 3.6);
        st.displayRx += (st.targetRx - st.displayRx) * rateEase;
        st.displayTx += (st.targetTx - st.displayTx) * rateEase;

        if (simNow - st.lastSampleAt >= TR_SAMPLE_MS) {
          st.points.push({ t: simNow, rx: st.displayRx, tx: st.displayTx });
          st.lastSampleAt = simNow;
          const cutoff = simNow - TR_WINDOW_MS - 1800;
          while (st.points.length > 2 && st.points[0].t < cutoff) {
            st.points.shift();
          }
        }

        // Smoothly glide Y-axis ceiling so peaks never jolt the wave
        let peak = Math.max(st.displayRx, st.displayTx);
        for (let i = 0; i < st.points.length; i++) {
          const p = st.points[i];
          if (p.rx > peak) peak = p.rx;
          if (p.tx > peak) peak = p.tx;
        }
        const targetMax = Math.max(peak * 1.22, 80_000);
        const maxEase = 1 - Math.exp(-dt * 2.4);
        st.smoothMax += (targetMax - st.smoothMax) * maxEase;

        const padX = 0;
        const padRight = 12;
        const padTop = 14;
        const padBottom = 10;
        const innerW = TR_VB_W - padX - padRight;
        const innerH = TR_VB_H - padTop - padBottom;
        const startT = simNow - TR_WINDOW_MS;
        const denom = Math.max(st.smoothMax, 1);

        const dlPts: Array<{ x: number; y: number }> = [];
        const ulPts: Array<{ x: number; y: number }> = [];

        for (let i = 0; i < st.points.length; i++) {
          const p = st.points[i];
          const x = padX + ((p.t - startT) / TR_WINDOW_MS) * innerW;
          const dlY =
            padTop + (1 - Math.min(1, Math.max(0, p.rx / denom))) * innerH;
          const ulY =
            padTop + (1 - Math.min(1, Math.max(0, p.tx / denom))) * innerH;
          dlPts.push({ x, y: dlY });
          ulPts.push({ x, y: ulY });
        }

        // Guarantee full left-edge coverage with zero empty gap
        if (dlPts.length > 0 && dlPts[0].x > padX) {
          dlPts.unshift({ x: padX, y: dlPts[0].y });
        }
        if (ulPts.length > 0 && ulPts[0].x > padX) {
          ulPts.unshift({ x: padX, y: ulPts[0].y });
        }

        // Live head pinned to right edge
        const headX = padX + innerW;
        const headDlY =
          padTop +
          (1 - Math.min(1, Math.max(0, st.displayRx / denom))) * innerH;
        const headUlY =
          padTop +
          (1 - Math.min(1, Math.max(0, st.displayTx / denom))) * innerH;
        dlPts.push({ x: headX, y: headDlY });
        ulPts.push({ x: headX, y: headUlY });

        const dl = buildSmoothCurve(dlPts, padTop, TR_VB_H - padBottom, TR_VB_H);
        const ul = buildSmoothCurve(ulPts, padTop, TR_VB_H - padBottom, TR_VB_H);

        if (ulAreaRef.current) ulAreaRef.current.setAttribute("d", ul.areaPath);
        if (ulLineRef.current) ulLineRef.current.setAttribute("d", ul.linePath);
        if (dlAreaRef.current) dlAreaRef.current.setAttribute("d", dl.areaPath);
        if (dlLineRef.current) dlLineRef.current.setAttribute("d", dl.linePath);

        if (ulHaloRef.current) {
          ulHaloRef.current.setAttribute("cx", ul.tip.x.toFixed(2));
          ulHaloRef.current.setAttribute("cy", ul.tip.y.toFixed(2));
        }
        if (ulDotRef.current) {
          ulDotRef.current.setAttribute("cx", ul.tip.x.toFixed(2));
          ulDotRef.current.setAttribute("cy", ul.tip.y.toFixed(2));
        }
        if (dlHaloRef.current) {
          dlHaloRef.current.setAttribute("cx", dl.tip.x.toFixed(2));
          dlHaloRef.current.setAttribute("cy", dl.tip.y.toFixed(2));
        }
        if (dlDotRef.current) {
          dlDotRef.current.setAttribute("cx", dl.tip.x.toFixed(2));
          dlDotRef.current.setAttribute("cy", dl.tip.y.toFixed(2));
        }
      }

      if (!reduced) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const el = containerRef.current;
    const st = stateRef.current;
    if (!el || st.points.length === 0) return;

    const rect = el.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const targetT = st.simTime - (1 - frac) * TR_WINDOW_MS;

    let closest = st.points[st.points.length - 1];
    let bestDiff = Math.abs(closest.t - targetT);
    for (let i = 0; i < st.points.length; i++) {
      const d = Math.abs(st.points[i].t - targetT);
      if (d < bestDiff) {
        bestDiff = d;
        closest = st.points[i];
      }
    }

    setHoverInfo({
      xPct: frac * 100,
      rx: closest.rx,
      tx: closest.tx,
    });
  }, []);

  const handleMouseLeave = useCallback(() => {
    setHoverInfo(null);
  }, []);

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={cn(
        "relative w-full overflow-hidden rounded-field bg-[#090F1C]/65",
        CHART_BOX,
      )}
    >
      <svg
        viewBox={`0 0 ${TR_VB_W} ${TR_VB_H}`}
        preserveAspectRatio="none"
        className="h-full w-full"
        aria-label="Live cellular download and upload traffic waves"
      >
        <defs>
          <clipPath id={clipId}>
            <rect x="0" y="0" width={TR_VB_W} height={TR_VB_H} />
          </clipPath>
          <linearGradient id={dlFillId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#22D3EE" stopOpacity={0.36} />
            <stop offset="55%" stopColor="#06B6D4" stopOpacity={0.12} />
            <stop offset="100%" stopColor="#06B6D4" stopOpacity={0} />
          </linearGradient>
          <linearGradient id={ulFillId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#A855F7" stopOpacity={0.34} />
            <stop offset="55%" stopColor="#7C3AED" stopOpacity={0.11} />
            <stop offset="100%" stopColor="#7C3AED" stopOpacity={0} />
          </linearGradient>
          <filter
            id={dlGlowId}
            x="-12%"
            y="-28%"
            width="124%"
            height="156%"
          >
            <feGaussianBlur stdDeviation="2.6" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter
            id={ulGlowId}
            x="-12%"
            y="-28%"
            width="124%"
            height="156%"
          >
            <feGaussianBlur stdDeviation="2.6" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Subtle obsidian horizontal reference gridlines */}
        {[38, 78, 118, 154].map((y) => (
          <line
            key={y}
            x1="0"
            y1={y}
            x2={TR_VB_W}
            y2={y}
            stroke="rgba(148, 163, 184, 0.11)"
            strokeDasharray="3 4"
          />
        ))}

        <g clipPath={`url(#${clipId})`}>
          {/* Upload luminous violet wave */}
          <path ref={ulAreaRef} d="" fill={`url(#${ulFillId})`} />
          <path
            ref={ulLineRef}
            d=""
            fill="none"
            stroke="#A855F7"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            filter={`url(#${ulGlowId})`}
          />

          {/* Download electric cyan wave on top */}
          <path ref={dlAreaRef} d="" fill={`url(#${dlFillId})`} />
          <path
            ref={dlLineRef}
            d=""
            fill="none"
            stroke="#22D3EE"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            filter={`url(#${dlGlowId})`}
          />
        </g>

        {/* Live glowing right-edge head tips */}
        <circle ref={ulHaloRef} cx={TR_VB_W - 12} cy={TR_VB_H - 10} r="6" fill="#A855F7" opacity="0.34" />
        <circle
          ref={ulDotRef}
          cx={TR_VB_W - 12}
          cy={TR_VB_H - 10}
          r="3.1"
          fill="#F5F3FF"
          stroke="#A855F7"
          strokeWidth="1.4"
        />
        <circle ref={dlHaloRef} cx={TR_VB_W - 12} cy={TR_VB_H - 10} r="6.5" fill="#22D3EE" opacity="0.36" />
        <circle
          ref={dlDotRef}
          cx={TR_VB_W - 12}
          cy={TR_VB_H - 10}
          r="3.3"
          fill="#ECFEFF"
          stroke="#22D3EE"
          strokeWidth="1.4"
        />
      </svg>

      {/* Lightweight interactive hover crosshair & glass tooltip */}
      {hoverInfo ? (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 w-px bg-slate-400/25"
            style={{ left: `${hoverInfo.xPct}%` }}
          />
          <div
            className="pointer-events-none absolute top-2.5 z-10 flex flex-col gap-1 rounded-lg border border-border/80 bg-[#0B1220]/92 px-2.5 py-1.5 text-[11px] shadow-lg backdrop-blur-md"
            style={{
              left:
                hoverInfo.xPct > 65
                  ? `calc(${hoverInfo.xPct}% - 138px)`
                  : `calc(${hoverInfo.xPct}% + 10px)`,
            }}
          >
            <div className="flex items-center justify-between gap-3 font-mono">
              <span className="inline-flex items-center gap-1.5 text-[#A5F3FC]">
                <span className="size-2 rounded-full bg-[#22D3EE]" />
                DL
              </span>
              <span className="font-semibold tabular-nums text-foreground">
                {formatBps(hoverInfo.rx)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 font-mono">
              <span className="inline-flex items-center gap-1.5 text-[#E9D5FF]">
                <span className="size-2 rounded-full bg-[#A855F7]" />
                UL
              </span>
              <span className="font-semibold tabular-nums text-foreground">
                {formatBps(hoverInfo.tx)}
              </span>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

function useNowSec(): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = setInterval(
      () => setNow(Math.floor(Date.now() / 1000)),
      CLOCK_TICK_MS,
    );
    return () => clearInterval(id);
  }, []);
  return now;
}

function useSpeedtestTimeAgo() {
  const { t } = useTranslation("dashboard");
  return useCallback(
    (iso: string, nowSec: number): string | null => {
      const ms = Date.parse(iso);
      if (Number.isNaN(ms)) return null;

      const diff = nowSec - Math.floor(ms / 1000);
      if (diff < 60 || diff > ABSURD_AGE_SEC) return t("speedtest.time_just_now");
      if (diff < 3600)
        return t("speedtest.time_minutes_ago", { count: Math.floor(diff / 60) });
      if (diff < 86400)
        return t("speedtest.time_hours_ago", { count: Math.floor(diff / 3600) });
      return t("speedtest.time_days_ago", { count: Math.floor(diff / 86400) });
    },
    [t],
  );
}

const PHASE_LABEL_KEY: Partial<Record<SpeedtestPhase, string>> = {
  ping: "speedtest.step_latency",
  download: "speedtest.step_download",
  upload: "speedtest.step_upload",
};

function liveReading(
  phase: SpeedtestPhase,
  p: SpeedtestProgressLine | null,
): { value: string; unitKey: string } | null {
  if (!p) return null;
  if (phase === "download" && p.type === "download")
    return {
      value: formatSpeed(p.download.bandwidth),
      unitKey: "speedtest.unit_mbps",
    };
  if (phase === "upload" && p.type === "upload")
    return {
      value: formatSpeed(p.upload.bandwidth),
      unitKey: "speedtest.unit_mbps",
    };
  if (phase === "ping" && p.type === "ping")
    return { value: p.ping.latency.toFixed(1), unitKey: "speedtest.unit_ms" };
  return null;
}

interface LiveLatencyComponentProps {
  connectivity: ConnectivityStatus | null;
  isLoading: boolean;
}

function LiveTrafficSkeleton() {
  return (
    <div className="flex h-full flex-col gap-3.5">
      <div className="flex items-center gap-3">
        <Skeleton className="h-6 w-36" />
        <div className="ml-auto flex items-center gap-2">
          <Skeleton className="h-7 w-24 rounded-pill" />
          <Skeleton className="h-7 w-24 rounded-pill" />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Skeleton className="h-4 w-3/4" />
      </div>
      <Skeleton className={cn("w-full rounded-field", CHART_BOX)} />
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-3 w-20" />
        </div>
        <Skeleton className="h-4 w-36 rounded-pill" />
      </div>
      <Skeleton className={cn("mt-auto w-full rounded-pill", ROW.HEIGHT)} />
    </div>
  );
}

function LegendEntry({
  className,
  label,
}: {
  className: string;
  label: string;
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        aria-hidden
        className={cn("h-[3px] w-3.5 rounded-pill", className)}
      />
      {label}
    </span>
  );
}

const LiveLatencyComponent = ({ isLoading }: LiveLatencyComponentProps) => {
  const { t } = useTranslation("dashboard");
  const { t: tc } = useTranslation("common");
  const [speedtestOpen, setSpeedtestOpen] = useState(false);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);

  const {
    currentIface,
    isResetting: isBwResetting,
    resetCounters,
  } = useBandwidth();
  const {
    data: dataUsed,
    isResetting: isDataResetting,
    resetCounter,
  } = useDataUsed();

  const {
    phase,
    progress,
    currentProgress,
    result: cachedResult,
    isRunning,
  } = useSpeedtest({ watch: true });

  const nowSec = useNowSec();
  const timeAgo = useSpeedtestTimeAgo();

  const handleSpeedtestOpen = useCallback(() => {
    setSpeedtestOpen(true);
  }, []);

  const handleResetConfirm = useCallback(async () => {
    const [okData, okBw] = await Promise.all([
      resetCounter().catch(() => false),
      resetCounters().catch(() => false),
    ]);
    if (okData || okBw) {
      toast.success(t("metrics.reset_success"));
    } else {
      toast.error(t("metrics.reset_error"));
    }
    setResetDialogOpen(false);
  }, [resetCounter, resetCounters, t]);

  const rxBps = Math.max(0, currentIface?.current_rx_bps ?? 0);
  const txBps = Math.max(0, currentIface?.current_tx_bps ?? 0);
  const realtimeSeed = currentIface?.realtime ?? [];
  const todayTotalBytes =
    (currentIface?.today_rx_bytes ?? 0) + (currentIface?.today_tx_bytes ?? 0) >
    0
      ? (currentIface?.today_rx_bytes ?? 0) +
        (currentIface?.today_tx_bytes ?? 0)
      : (dataUsed?.accumulated_rx_bytes ?? 0) +
        (dataUsed?.accumulated_tx_bytes ?? 0);

  const [handoff, setHandoff] = useState(false);
  const wasLoading = useRef(isLoading);
  useEffect(() => {
    const landed = wasLoading.current && !isLoading;
    wasLoading.current = isLoading;
    if (!landed) return;

    const showTimer = window.setTimeout(() => setHandoff(true), 0);
    const hideTimer = window.setTimeout(
      () => setHandoff(false),
      DUR.quick * 1000,
    );
    return () => {
      window.clearTimeout(showTimer);
      window.clearTimeout(hideTimer);
    };
  }, [isLoading]);

  const header = (
    <CardHeader className="px-0">
      <CardTitle className={CARD_TITLE}>Live Traffic</CardTitle>
      <CardDescription className={CARD_DESC}>
        Real-time download and upload throughput across the cellular interface.
      </CardDescription>
      <CardAction>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full border border-[#22D3EE]/45 bg-[#06B6D4]/15 px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums text-[#A5F3FC] shadow-[0_0_12px_rgba(34,211,238,0.2)]">
            <MaterialSymbol
              name="arrow_downward"
              size={13}
              className="text-[#22D3EE]"
            />
            <TickingValue value={rxBps}>{formatBps(rxBps)}</TickingValue>
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-[#A855F7]/45 bg-[#7C3AED]/15 px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums text-[#E9D5FF] shadow-[0_0_12px_rgba(168,85,247,0.22)]">
            <MaterialSymbol
              name="arrow_upward"
              size={13}
              className="text-[#C084FC]"
            />
            <TickingValue value={txBps}>{formatBps(txBps)}</TickingValue>
          </span>
        </div>
      </CardAction>
    </CardHeader>
  );

  const legendAndToday = (
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-on-surface-variant">
      <div className="flex items-center gap-4">
        <LegendEntry
          className="bg-[#22D3EE] shadow-[0_0_8px_rgba(34,211,238,0.75)]"
          label="Download"
        />
        <LegendEntry
          className="bg-[#A855F7] shadow-[0_0_8px_rgba(168,85,247,0.75)]"
          label="Upload"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-on-surface-variant tabular-nums">
          <span>Today: {formatBytes(todayTotalBytes)}</span>
          <AlertDialog open={resetDialogOpen} onOpenChange={setResetDialogOpen}>
            <AlertDialogTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-5 rounded-pill text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                aria-label={t("metrics.reset_counter_aria")}
                disabled={isDataResetting || isBwResetting}
              >
                <MaterialSymbol name="restart_alt" size={14} />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {t("metrics.reset_confirm_title")}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {t("metrics.reset_confirm_desc")}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{tc("actions.cancel")}</AlertDialogCancel>
                <AlertDialogAction onClick={handleResetConfirm}>
                  {t("metrics.reset_confirm_button")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>

        <span aria-hidden="true" className="text-on-surface-variant/35">
          ·
        </span>

        <Link
          href="/monitoring/bandwidth"
          className={cn(
            "group inline-flex items-center gap-1 text-xs font-semibold text-primary hover:text-primary/80 transition-colors",
            FOCUS_RING,
            "rounded-pill px-1.5 py-0.5 hover:bg-surface-container-high",
          )}
        >
          <span>Detail Bandwidth & vnStat</span>
          <span
            aria-hidden="true"
            className="transition-transform group-hover:translate-x-0.5"
          >
            →
          </span>
        </Link>
      </div>
    </div>
  );

  // --- Speed Test row ---
  const reading = liveReading(phase, currentProgress);
  const phaseLabelKey = PHASE_LABEL_KEY[phase];
  const runLabel = phaseLabelKey
    ? t(phaseLabelKey)
    : t("speedtest.tile_running_label");
  const progressPct = Math.min(100, Math.max(0, progress * 100));
  const agoLabel = cachedResult ? timeAgo(cachedResult.timestamp, nowSec) : null;

  const speedtestRow = (
    <PillRow
      label={
        <>
          <span className="truncate">{t("speedtest.section_label")}</span>
          <Button
            variant="ghost"
            size="icon"
            className="size-5 rounded-pill text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
            aria-label={t("speedtest.start_button_aria")}
            onClick={handleSpeedtestOpen}
          >
            <MaterialSymbol name="play_arrow" size={14} filled />
          </Button>
        </>
      }
    >
      {isRunning ? (
        <>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant">
            <span
              aria-hidden
              className="relative inline-flex size-[7px] shrink-0"
            >
              <span className="absolute inset-0 rounded-pill bg-primary animate-live-ping" />
              <span className="relative size-[7px] rounded-pill bg-primary" />
            </span>
            <span className="hidden @[350px]/card:inline">{runLabel}</span>
          </span>
          <span className={cn(VALUE_CLASS, "flex items-baseline gap-1")}>
            {reading ? reading.value : ABSENT}
            {reading ? (
              <span className="text-xs font-semibold text-on-surface-variant">
                {t(reading.unitKey)}
              </span>
            ) : null}
          </span>
          <span
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progressPct)}
            aria-label={runLabel}
            className={LANE}
          >
            <MetricBar
              value={progressPct}
              max={100}
              warnAt={Number.POSITIVE_INFINITY}
              dangerAt={Number.POSITIVE_INFINITY}
              track="surface-container-high"
            />
          </span>
        </>
      ) : cachedResult ? (
        <>
          <span className="sr-only">{t("speedtest.result_label")}</span>
          {agoLabel ? (
            <Tag
              variant="neutral"
              className="hidden h-5 @[350px]/card:inline-flex"
            >
              {agoLabel}
            </Tag>
          ) : null}
          <span className={cn(VALUE_CLASS, "flex items-center gap-1")}>
            <MaterialSymbol
              name="arrow_circle_down"
              size={20}
              filled
              className="shrink-0 text-downlink-on-surface"
            />
            <span className="sr-only">{t("speedtest.result_download")}</span>
            {formatSpeed(cachedResult.download.bandwidth)}
            <span className="sr-only"> {t("speedtest.unit_mbps")}</span>
          </span>
          <span className={cn(VALUE_CLASS, "flex items-center gap-1")}>
            <MaterialSymbol
              name="arrow_circle_up"
              size={20}
              filled
              className="shrink-0 text-uplink-on-surface"
            />
            <span className="sr-only">{t("speedtest.result_upload")}</span>
            {formatSpeed(cachedResult.upload.bandwidth)}
            <span className="sr-only"> {t("speedtest.unit_mbps")}</span>
          </span>
        </>
      ) : (
        <span className={cn(VALUE_CLASS, "text-on-surface-variant")}>
          {ABSENT}
        </span>
      )}
    </PillRow>
  );

  const body = isLoading ? (
    <LiveTrafficSkeleton />
  ) : (
    <>
      {header}
      <SmoothDualTrafficChart
        rxBps={rxBps}
        txBps={txBps}
        realtimeSeed={realtimeSeed}
      />
      {legendAndToday}
      {speedtestRow}
    </>
  );

  return (
    <>
      <Card className={CARD_SHELL}>
        <div className="relative flex flex-1 flex-col">
          <div
            className={cn(
              "flex flex-1 flex-col gap-3.5",
              handoff && "ca-content-in",
            )}
          >
            {body}
          </div>
          {handoff && (
            <div
              aria-hidden
              className="ca-skeleton-out pointer-events-none absolute inset-0"
            >
              <LiveTrafficSkeleton />
            </div>
          )}
        </div>
      </Card>

      <SpeedtestDialog open={speedtestOpen} onOpenChange={setSpeedtestOpen} />
    </>
  );
};

export default LiveLatencyComponent;
