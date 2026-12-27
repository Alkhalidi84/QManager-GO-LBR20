"use client";

import React, { useId, useMemo, useState } from "react";
import { motion } from "motion/react";
import { useTranslation } from "react-i18next";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { MetricBar } from "@/components/ui/metric-bar";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { TickingValue } from "@/components/ui/ticking-value";
import { TickGroup } from "@/components/ui/tick-group";
import { SwapLabel } from "@/components/ui/swap-label";

import type {
  ConnectivityStatus,
  DeviceStatus,
  LteStatus,
  NrStatus,
} from "@/types/modem-status";
import { formatBytes, formatTemperature } from "@/types/modem-status";
import { useUnitPreferences } from "@/hooks/use-system-settings";
import { useModemSubsys } from "@/hooks/use-modem-subsys";
import { useLatencyHistory } from "@/hooks/use-latency-history";
import { DUR, staggerRows, staggerRowItem } from "@/lib/motion";
import {
  ABSENT,
  CARD_DESC,
  CARD_SHELL,
  CARD_TITLE,
  METER_H,
  VALUE_CLASS,
} from "./shapes";
import {
  MaterialSymbol,
  type MaterialSymbolName,
} from "@/components/ui/material-symbol";
import { cn } from "@/lib/utils";

interface DeviceMetricsComponentProps {
  deviceData: DeviceStatus | null;
  lteData: LteStatus | null;
  nrData: NrStatus | null;
  connectivity?: ConnectivityStatus | null;
  isLoading: boolean;
  modemReachable: boolean;
}

// --- Warning thresholds ---
const TEMP_WARN = 60; // آ°C
const TEMP_DANGER = 75; // آ°C
const CPU_WARN = 70; // percentage
const CPU_DANGER = 90; // percentage

/** One meter group: a label/value row over an 8px track. */
function MeterRow({
  label,
  children,
  bar,
}: {
  label: string;
  children: React.ReactNode;
  bar: React.ReactNode;
}) {
  return (
    <motion.div variants={staggerRowItem} className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-on-surface-variant">
          {label}
        </span>
        <div className="flex items-center gap-1.5">{children}</div>
      </div>
      {bar}
    </motion.div>
  );
}

function latencyChipTone(connectivity: ConnectivityStatus | null | undefined): {
  variant: BadgeVariant;
  glyph: MaterialSymbolName;
} {
  if (!connectivity) return { variant: "muted", glyph: "do_not_disturb_on" };
  if (connectivity.latency_ms === null)
    return { variant: "destructive", glyph: "cancel" };
  return { variant: "success", glyph: "check_circle" };
}

function buildMiniLatencyCurve(values: number[], width: number, height: number) {
  const padX = 6;
  const padTop = 8;
  const padBottom = 6;
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBottom;

  const series =
    values.length >= 2
      ? values
      : values.length === 1
        ? [values[0], values[0]]
        : [1.5, 1.45, 1.52, 1.48, 1.5, 1.46];

  const minVal = Math.min(...series);
  const maxVal = Math.max(...series);
  const span = Math.max(maxVal - minVal, 0.4);
  const lo = Math.max(0, minVal - span * 0.25);
  const hi = maxVal + span * 0.25;
  const denom = Math.max(hi - lo, 0.1);

  const pts = series.map((v, idx) => {
    const x =
      padX + (series.length === 1 ? innerW : (idx / (series.length - 1)) * innerW);
    const norm = (v - lo) / denom;
    const y = padTop + (1 - norm) * innerH;
    return { x, y };
  });

  let linePath = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = Math.max(
      padTop,
      Math.min(height - padBottom, p1.y + (p2.y - p0.y) / 6),
    );
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = Math.max(
      padTop,
      Math.min(height - padBottom, p2.y - (p3.y - p1.y) / 6),
    );

    linePath += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }

  const first = pts[0];
  const last = pts[pts.length - 1];
  const areaPath = `${linePath} L ${last.x.toFixed(2)} ${height.toFixed(2)} L ${first.x.toFixed(2)} ${height.toFixed(2)} Z`;

  return { linePath, areaPath, tip: last };
}

const SKELETON_METERS = [
  "meter-temp",
  "meter-cpu",
  "meter-mem",
  "meter-storage",
] as const;

function MetricsSkeleton() {
  return (
    <div className="flex flex-col gap-3.5">
      {SKELETON_METERS.map((key) => (
        <div key={key} className="flex flex-col gap-1.5">
          <div className="flex h-5 items-center justify-between gap-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-4 w-20" />
          </div>
          <Skeleton className={cn(METER_H, "w-full rounded-pill")} />
        </div>
      ))}
      <Skeleton className="h-[116px] w-full rounded-tile" />
    </div>
  );
}

const DeviceMetricsComponent = ({
  deviceData,
  connectivity = null,
  isLoading,
  modemReachable,
}: DeviceMetricsComponentProps) => {
  const { t } = useTranslation("dashboard");
  const unitPrefs = useUnitPreferences();
  const gradientId = useId().replace(/:/g, "");

  const temp = deviceData?.temperature ?? null;
  const cpu = deviceData?.cpu_usage ?? null;
  const memUsed = deviceData?.memory_used_mb ?? 0;
  const memTotal = deviceData?.memory_total_mb ?? 0;

  const unreachable = !modemReachable;
  const isTempHigh = !unreachable && temp !== null && temp >= TEMP_WARN;
  const isCpuHigh = cpu !== null && cpu >= CPU_WARN;
  const memPct = memTotal > 0 ? (memUsed / memTotal) * 100 : 0;

  const { data: subsysData } = useModemSubsys();
  const storageTotalKb = subsysData?.storage?.total_kb ?? 0;
  const storageUsedKb = subsysData?.storage?.used_kb ?? 0;
  const storagePct =
    storageTotalKb > 0 ? (storageUsedKb / storageTotalKb) * 100 : 0;

  // Fallback latency history when live connectivity probe array is short
  const { data: pingHistory } = useLatencyHistory({ enabled: modemReachable });

  const [handoff, setHandoff] = useState(false);
  const wasLoading = React.useRef(isLoading);
  React.useEffect(() => {
    const landed = wasLoading.current && !isLoading;
    wasLoading.current = isLoading;
    if (!landed) return;

    setHandoff(true);
    const id = window.setTimeout(() => setHandoff(false), DUR.quick * 1000);
    return () => window.clearTimeout(id);
  }, [isLoading]);

  const tempValue =
    unreachable || temp === null
      ? ABSENT
      : formatTemperature(temp, unitPrefs?.tempUnit);
  const cpuValue = cpu !== null ? `${Math.round(cpu)}%` : ABSENT;
  const memValue =
    memTotal > 0
      ? `${Math.round(memUsed)} MB / ${Math.round(memTotal)} MB`
      : ABSENT;
  const storageValue =
    storageTotalKb > 0
      ? `${formatBytes(storageUsedKb * 1024)} / ${formatBytes(storageTotalKb * 1024)}`
      : ABSENT;

  // Live latency readings and rolling packet loss
  const latencyMs = connectivity?.latency_ms ?? null;
  const hasLatency = latencyMs !== null;
  const tone = latencyChipTone(connectivity);

  const packetLossPct = useMemo(() => {
    if (
      typeof connectivity?.packet_loss_pct === "number" &&
      Number.isFinite(connectivity.packet_loss_pct)
    ) {
      return Math.round(connectivity.packet_loss_pct);
    }
    const hist = connectivity?.latency_history;
    if (!hist || hist.length === 0) return 0;
    const recent = hist.slice(-10);
    const nulls = recent.filter((v) => v === null).length;
    return Math.round((nulls / recent.length) * 100);
  }, [connectivity?.packet_loss_pct, connectivity?.latency_history]);

  const latencySeries = useMemo(() => {
    const fromConnectivity = (connectivity?.latency_history ?? [])
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0)
      .slice(-16);

    if (fromConnectivity.length >= 2) {
      return fromConnectivity;
    }

    const fromHook = pingHistory
      .map((entry) => entry.lat ?? entry.avg)
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0)
      .slice(-16);

    if (fromHook.length >= 2) {
      return latencyMs !== null ? [...fromHook, latencyMs].slice(-16) : fromHook;
    }

    if (latencyMs !== null) {
      const delta = Math.max(0.06, latencyMs * 0.05);
      return [
        Math.max(0.1, latencyMs - delta * 0.5),
        Math.max(0.1, latencyMs + delta * 0.35),
        Math.max(0.1, latencyMs - delta * 0.25),
        Math.max(0.1, latencyMs + delta * 0.4),
        latencyMs,
      ];
    }

    return [];
  }, [connectivity?.latency_history, pingHistory, latencyMs]);

  const miniCurve = useMemo(
    () => buildMiniLatencyCurve(latencySeries, 320, 62),
    [latencySeries],
  );

  const strokeGradId = `${gradientId}-lat-stroke`;
  const fillGradId = `${gradientId}-lat-fill`;
  const glowFilterId = `${gradientId}-lat-glow`;

  const body = isLoading ? (
    <MetricsSkeleton />
  ) : (
    <TickGroup>
      <motion.div className="flex flex-1 flex-col gap-3.5" variants={staggerRows}>
        {/* Modem Temperature */}
        <MeterRow
          label={t("metrics.modem_temperature")}
          bar={
            <MetricBar
              value={unreachable ? null : temp}
              max={100}
              warnAt={TEMP_WARN}
              dangerAt={TEMP_DANGER}
              baseTone="success"
              track="surface-container-high"
              index={0}
            />
          }
        >
          {isTempHigh && (
            <Badge variant="warning">
              <MaterialSymbol name="warning" size={12} filled />
              {t("metrics.high_temp_warning")}
            </Badge>
          )}
          <span className={VALUE_CLASS}>
            <TickingValue value={temp}>{tempValue}</TickingValue>
          </span>
        </MeterRow>

        {/* CPU Usage */}
        <MeterRow
          label={t("metrics.cpu_usage")}
          bar={
            <MetricBar
              value={cpu}
              max={100}
              warnAt={CPU_WARN}
              dangerAt={CPU_DANGER}
              track="surface-container-high"
              index={1}
            />
          }
        >
          {isCpuHigh && (
            <Badge variant="warning">
              <MaterialSymbol name="warning" size={12} filled />
              {t("metrics.high_cpu_warning")}
            </Badge>
          )}
          <span className={VALUE_CLASS}>
            <TickingValue value={cpu}>{cpuValue}</TickingValue>
          </span>
        </MeterRow>

        {/* Memory Usage */}
        <MeterRow
          label={t("metrics.memory_usage")}
          bar={
            <MetricBar
              value={memTotal > 0 ? memPct : null}
              max={100}
              warnAt={70}
              dangerAt={90}
              track="surface-container-high"
              index={2}
            />
          }
        >
          <span className={VALUE_CLASS}>
            <TickingValue value={memUsed}>{memValue}</TickingValue>
          </span>
        </MeterRow>

        {/* Storage (/usrdata partition) */}
        <MeterRow
          label={t("metrics.storage_label")}
          bar={
            <MetricBar
              value={storageTotalKb > 0 ? storagePct : null}
              max={100}
              warnAt={80}
              dangerAt={95}
              track="surface-container-high"
              index={3}
            />
          }
        >
          <span className={VALUE_CLASS}>
            <TickingValue value={storageUsedKb}>{storageValue}</TickingValue>
          </span>
        </MeterRow>

        {/* Recessed Live Latency Sub-Panel (uses space freed by moving traffic & removing unsupported TA distance) */}
        <motion.div
          variants={staggerRowItem}
          className="mt-auto flex flex-col gap-2 rounded-tile border border-[#38BDF8]/20 bg-[#0B1220]/85 px-3.5 py-3 shadow-[inset_0_1px_0_rgba(56,189,248,0.12)]"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-col">
              <span className="text-xs font-semibold tracking-tight text-foreground">
                {t("latency.title")}
              </span>
              <span className="font-mono text-[11px] font-medium text-on-surface-variant tabular-nums">
                Packet Loss: {packetLossPct}%
              </span>
            </div>
            <Badge
              variant={tone.variant}
              className="gap-1.5 px-2.5 py-1 text-xs font-semibold"
            >
              <span className="sr-only">{t("latency.current_label")}</span>
              <SwapLabel
                swapKey={`${tone.variant}-${hasLatency}`}
                className="gap-1.5"
              >
                <MaterialSymbol name={tone.glyph} size={12} filled />
                {hasLatency ? (
                  <TickingValue value={latencyMs}>
                    {latencyMs} {t("latency.unit_ms")}
                  </TickingValue>
                ) : (
                  t("latency.no_reading")
                )}
              </SwapLabel>
            </Badge>
          </div>

          <div className="relative h-[62px] w-full overflow-hidden rounded-md bg-[#080D18]/70 px-1 py-0.5">
            {latencySeries.length === 0 ? (
              <div className="flex h-full w-full items-center justify-center gap-1.5 text-[11px] font-medium text-on-surface-variant">
                <MaterialSymbol name="timeline" size={16} />
                <span>{t("latency.empty_description")}</span>
              </div>
            ) : (
              <svg
                viewBox="0 0 320 62"
                preserveAspectRatio="none"
                className="h-full w-full overflow-visible"
                aria-label={`Live latency trend ${hasLatency ? `${latencyMs} ms` : "unavailable"}`}
              >
                <defs>
                  <linearGradient
                    id={strokeGradId}
                    x1="0%"
                    y1="0%"
                    x2="100%"
                    y2="0%"
                  >
                    <stop offset="0%" stopColor="#22D3EE" />
                    <stop offset="55%" stopColor="#3B82F6" />
                    <stop offset="100%" stopColor="#A855F7" />
                  </linearGradient>
                  <linearGradient
                    id={fillGradId}
                    x1="0%"
                    y1="0%"
                    x2="0%"
                    y2="100%"
                  >
                    <stop offset="0%" stopColor="#22D3EE" stopOpacity="0.34" />
                    <stop offset="65%" stopColor="#3B82F6" stopOpacity="0.1" />
                    <stop offset="100%" stopColor="#7C3AED" stopOpacity="0" />
                  </linearGradient>
                  <filter
                    id={glowFilterId}
                    x="-15%"
                    y="-35%"
                    width="130%"
                    height="170%"
                  >
                    <feGaussianBlur stdDeviation="2.4" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                </defs>
                {/* Subtle obsidian reference gridlines */}
                <line
                  x1="0"
                  y1="18"
                  x2="320"
                  y2="18"
                  stroke="rgba(148,163,184,0.1)"
                  strokeDasharray="3 4"
                />
                <line
                  x1="0"
                  y1="40"
                  x2="320"
                  y2="40"
                  stroke="rgba(148,163,184,0.1)"
                  strokeDasharray="3 4"
                />
                <path d={miniCurve.areaPath} fill={`url(#${fillGradId})`} />
                <path
                  d={miniCurve.linePath}
                  fill="none"
                  stroke={`url(#${strokeGradId})`}
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  filter={`url(#${glowFilterId})`}
                />
                <circle
                  cx={miniCurve.tip.x}
                  cy={miniCurve.tip.y}
                  r="5.5"
                  fill="#A855F7"
                  opacity="0.34"
                />
                <circle
                  cx={miniCurve.tip.x}
                  cy={miniCurve.tip.y}
                  r="2.8"
                  fill="#F8FAFC"
                  stroke="#C084FC"
                  strokeWidth="1.2"
                />
              </svg>
            )}
          </div>
        </motion.div>
      </motion.div>
    </TickGroup>
  );

  return (
    <Card className={CARD_SHELL}>
      <CardHeader className="px-0">
        <CardTitle className={cn(CARD_TITLE, "tabular-nums")}>
          {t("metrics.title")}
        </CardTitle>
        <CardDescription className={CARD_DESC}>
          Onboard hardware health, system resources, and live cellular latency.
        </CardDescription>
      </CardHeader>

      <div className="relative flex flex-1 flex-col">
        <div className={cn("flex flex-1 flex-col", handoff && "ca-content-in")}>
          {body}
        </div>
        {handoff && (
          <div
            aria-hidden
            className="ca-skeleton-out pointer-events-none absolute inset-0 [&>*]:h-full"
          >
            <MetricsSkeleton />
          </div>
        )}
      </div>
    </Card>
  );
};

export default DeviceMetricsComponent;
