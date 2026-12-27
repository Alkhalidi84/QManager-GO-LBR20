"use client";
import React, {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { Area, AreaChart, CartesianGrid, YAxis } from "recharts";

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
import { useChartDrawIn, useChartSeriesMotion } from "@/hooks/use-chart-motion";
import { useSpeedtest, type SpeedtestPhase } from "@/hooks/use-speedtest";
import { useBandwidth, formatBps } from "@/hooks/use-bandwidth";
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
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { TickingValue } from "@/components/ui/ticking-value";
import { SpeedtestDialog } from "./speedtest-dialog";
import { formatSpeed, type SpeedtestProgressLine } from "@/types/speedtest";

const CHART_POINTS = 18;
const CHART_BOX = "min-h-[168px] flex-1";
const ABSURD_AGE_SEC = 365 * 86400;

interface TrafficSample {
  id: number;
  time: string;
  download: number; // bps
  upload: number; // bps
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

const chartConfig = {
  download: {
    label: "Download",
    color: "#22D3EE",
  },
  upload: {
    label: "Upload",
    color: "#A855F7",
  },
} satisfies ChartConfig;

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

function formatTimeLabel(tsSec: number): string {
  const d = new Date(tsSec * 1000);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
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

  const gradientId = useId().replace(/:/g, "");
  const dlFillId = `${gradientId}-dl-fill`;
  const ulFillId = `${gradientId}-ul-fill`;
  const dlGlowId = `${gradientId}-dl-glow`;
  const ulGlowId = `${gradientId}-ul-glow`;

  const drawIn = useChartDrawIn();
  const seriesMotion = useChartSeriesMotion();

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

  // Rolling live throughput buffer seeded from realtime history + appended every poll
  const [samples, setSamples] = useState<TrafficSample[]>([]);
  const sampleSeqRef = useRef(0);
  const lastPollKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!currentIface) return;

    const rxNow = Math.max(0, currentIface.current_rx_bps ?? 0);
    const txNow = Math.max(0, currentIface.current_tx_bps ?? 0);
    const rt = currentIface.realtime ?? [];
    const lastRtTs = rt.length > 0 ? rt[rt.length - 1].timestamp : 0;
    const pollKey = `${lastRtTs}-${Math.round(rxNow)}-${Math.round(txNow)}-${Date.now() >> 10}`;

    if (pollKey === lastPollKeyRef.current) return;
    lastPollKeyRef.current = pollKey;

    setSamples((prev) => {
      if (prev.length === 0 && rt.length >= 2) {
        return rt.slice(-CHART_POINTS).map((pt) => {
          sampleSeqRef.current += 1;
          return {
            id: sampleSeqRef.current,
            time: formatTimeLabel(pt.timestamp),
            download: Math.max(0, pt.rx_bps ?? 0),
            upload: Math.max(0, pt.tx_bps ?? 0),
          };
        });
      }

      sampleSeqRef.current += 1;
      const nowLabel = formatTimeLabel(Math.floor(Date.now() / 1000));
      const nextPoint: TrafficSample = {
        id: sampleSeqRef.current,
        time: nowLabel,
        download: rxNow,
        upload: txNow,
      };

      if (prev.length === 0) {
        // Seed initial flat baseline so dual waves render immediately on first paint
        const seed: TrafficSample[] = [];
        for (let i = 5; i >= 1; i--) {
          sampleSeqRef.current += 1;
          seed.push({
            id: sampleSeqRef.current,
            time: formatTimeLabel(Math.floor(Date.now() / 1000) - i * 2),
            download: rxNow,
            upload: txNow,
          });
        }
        seed.push(nextPoint);
        return seed;
      }

      return [...prev, nextPoint].slice(-CHART_POINTS);
    });
  }, [currentIface]);

  const rxBps = Math.max(0, currentIface?.current_rx_bps ?? 0);
  const txBps = Math.max(0, currentIface?.current_tx_bps ?? 0);
  const todayTotalBytes =
    (currentIface?.today_rx_bytes ?? 0) + (currentIface?.today_tx_bytes ?? 0) >
    0
      ? (currentIface?.today_rx_bytes ?? 0) +
        (currentIface?.today_tx_bytes ?? 0)
      : (dataUsed?.accumulated_rx_bytes ?? 0) +
        (dataUsed?.accumulated_tx_bytes ?? 0);

  const chartData = useMemo(() => {
    if (samples.length === 0) return [];
    return samples;
  }, [samples]);

  const yDomainMax = useMemo(() => {
    const peak = chartData.reduce(
      (m, pt) => Math.max(m, pt.download, pt.upload),
      0,
    );
    // Keep a gentle floor so idle 0 bps lines sit cleanly near the bottom without collapsing
    return Math.max(peak * 1.18, 100_000);
  }, [chartData]);

  const lastIndex = chartData.length - 1;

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

  const chart =
    chartData.length === 0 ? (
      <div
        className={cn(
          "flex w-full flex-col items-center justify-center gap-2 rounded-field bg-surface-container px-6 text-center",
          CHART_BOX,
        )}
      >
        <MaterialSymbol
          name="timeline"
          size={24}
          className="text-on-surface-variant"
        />
        <p className="text-xs font-medium text-on-surface-variant text-pretty">
          Waiting for live interface traffic samples...
        </p>
      </div>
    ) : (
      <ChartContainer
        config={chartConfig}
        className={cn(drawIn, "aspect-auto w-full", CHART_BOX)}
      >
        <AreaChart
          accessibilityLayer
          data={chartData}
          margin={{
            top: 10,
            left: 6,
            right: 8,
            bottom: 4,
          }}
        >
          <defs>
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
              x="-15%"
              y="-30%"
              width="130%"
              height="160%"
            >
              <feGaussianBlur stdDeviation="2.6" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <filter
              id={ulGlowId}
              x="-15%"
              y="-30%"
              width="130%"
              height="160%"
            >
              <feGaussianBlur stdDeviation="2.6" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          <CartesianGrid
            vertical={false}
            stroke="rgba(148, 163, 184, 0.12)"
            strokeDasharray="3 4"
          />
          <YAxis hide domain={[0, yDomainMax]} />
          <ChartTooltip
            cursor={{ stroke: "rgba(148, 163, 184, 0.25)", strokeWidth: 1 }}
            content={
              <ChartTooltipContent
                formatter={(value, name) => (
                  <>
                    <div
                      className="h-2.5 w-2.5 shrink-0 rounded-[2px]"
                      style={{
                        backgroundColor:
                          name === "download" ? "#22D3EE" : "#A855F7",
                      }}
                    />
                    <span>{name === "download" ? "Download" : "Upload"}</span>
                    <div className="ml-auto font-mono text-xs font-semibold tabular-nums text-foreground">
                      {formatBps(Number(value) || 0)}
                    </div>
                  </>
                )}
              />
            }
          />
          {/* Upload luminous violet spline */}
          <Area
            dataKey="upload"
            type="monotone"
            stroke="#A855F7"
            strokeWidth={2.5}
            fill={`url(#${ulFillId})`}
            filter={`url(#${ulGlowId})`}
            dot={(props: { cx?: number; cy?: number; index?: number }) =>
              props.index === lastIndex &&
              props.cx !== undefined &&
              props.cy !== undefined ? (
                <g>
                  <circle
                    cx={props.cx}
                    cy={props.cy}
                    r={6}
                    fill="#A855F7"
                    opacity={0.35}
                  />
                  <circle
                    cx={props.cx}
                    cy={props.cy}
                    r={3.2}
                    fill="#F5F3FF"
                    stroke="#A855F7"
                    strokeWidth={1.5}
                  />
                </g>
              ) : (
                <g />
              )
            }
            {...seriesMotion}
            pathLength={1}
          />
          {/* Download electric cyan spline on top */}
          <Area
            dataKey="download"
            type="monotone"
            stroke="#22D3EE"
            strokeWidth={2.6}
            fill={`url(#${dlFillId})`}
            filter={`url(#${dlGlowId})`}
            dot={(props: { cx?: number; cy?: number; index?: number }) =>
              props.index === lastIndex &&
              props.cx !== undefined &&
              props.cy !== undefined ? (
                <g>
                  <circle
                    cx={props.cx}
                    cy={props.cy}
                    r={6.5}
                    fill="#22D3EE"
                    opacity={0.36}
                  />
                  <circle
                    cx={props.cx}
                    cy={props.cy}
                    r={3.4}
                    fill="#ECFEFF"
                    stroke="#22D3EE"
                    strokeWidth={1.5}
                  />
                </g>
              ) : (
                <g />
              )
            }
            {...seriesMotion}
            pathLength={1}
          />
        </AreaChart>
      </ChartContainer>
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

  // --- Speed Test row (preserved cleanly) ---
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
      {chart}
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
