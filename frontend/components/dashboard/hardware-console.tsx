"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { authFetch } from "@/lib/auth-fetch";
import { useBandwidth } from "@/hooks/use-bandwidth";
import { useLatencyHistory } from "@/hooks/use-latency-history";
import type { CarrierComponent, ModemStatus } from "@/types/modem-status";

interface HardwareConsoleProps {
  data: ModemStatus | null;
  lanGateway?: string;
  isLoading: boolean;
}

interface BandPalette {
  stroke: string;
  glow: string;
  fillTop: string;
  fillBottom: string;
  badgeBg: string;
  badgeText: string;
  dot: string;
}

const BAND_PALETTES: BandPalette[] = [
  {
    stroke: "#A855F7",
    glow: "rgba(168, 85, 247, 0.72)",
    fillTop: "rgba(168, 85, 247, 0.34)",
    fillBottom: "rgba(168, 85, 247, 0.02)",
    badgeBg: "rgba(124, 58, 237, 0.22)",
    badgeText: "#D8B4FE",
    dot: "#C084FC",
  },
  {
    stroke: "#10B981",
    glow: "rgba(16, 185, 129, 0.72)",
    fillTop: "rgba(16, 185, 129, 0.32)",
    fillBottom: "rgba(16, 185, 129, 0.02)",
    badgeBg: "rgba(16, 185, 129, 0.20)",
    badgeText: "#6EE7B7",
    dot: "#34D399",
  },
  {
    stroke: "#22D3EE",
    glow: "rgba(34, 211, 238, 0.75)",
    fillTop: "rgba(34, 211, 238, 0.34)",
    fillBottom: "rgba(34, 211, 238, 0.02)",
    badgeBg: "rgba(6, 182, 212, 0.22)",
    badgeText: "#A5F3FC",
    dot: "#22D3EE",
  },
  {
    stroke: "#F59E0B",
    glow: "rgba(245, 158, 11, 0.72)",
    fillTop: "rgba(245, 158, 11, 0.30)",
    fillBottom: "rgba(245, 158, 11, 0.02)",
    badgeBg: "rgba(245, 158, 11, 0.20)",
    badgeText: "#FDE68A",
    dot: "#FBBF24",
  },
];

const LTE_BAND_FREQ_LABEL: Record<string, string> = {
  B1: "2100 MHz",
  B3: "1800 MHz",
  B5: "850 MHz",
  B7: "2600 MHz",
  B8: "900 MHz",
  B20: "800 MHz",
  B28: "700 MHz",
  B38: "2600 MHz",
  B40: "2300 MHz",
  B41: "2500 MHz",
  B42: "3500 MHz",
};

function getBandFreqLabel(band: string): string {
  const key = band.toUpperCase().trim();
  return LTE_BAND_FREQ_LABEL[key] || "LTE Carrier";
}

function rsrpToAmplitude(rsrp: number | null | undefined): number {
  if (typeof rsrp !== "number" || Number.isNaN(rsrp)) return 0.56;
  const clamped = Math.max(-120, Math.min(-60, rsrp));
  return 0.28 + ((clamped + 120) / 60) * 0.72;
}

function buildGaussianWavePath(
  centerX: number,
  baseY: number,
  peakHeight: number,
  spread: number,
  widthSpan: number,
  skew = 0,
): string {
  const steps = 28;
  const startX = centerX - widthSpan / 2;
  const pts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = startX + t * widthSpan;
    const dx = x - centerX;
    const main = Math.exp(-(dx * dx) / (2 * spread * spread));
    const sideL = 0.28 * Math.exp(-((dx + spread * 1.15) ** 2) / (2 * (spread * 0.55) ** 2));
    const sideR = 0.34 * Math.exp(-((dx - spread * 1.1) ** 2) / (2 * (spread * 0.52) ** 2));
    const ripple = 0.04 * Math.sin(t * Math.PI * 6 + skew);
    const y = baseY - peakHeight * Math.max(0, main + sideL + sideR + ripple);
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return `M ${pts.join(" L ")}`;
}

function buildPingSparklinePath(values: number[], width: number, height: number): string {
  if (values.length < 2) {
    const mid = height * 0.56;
    return `M 0,${mid} L ${width * 0.25},${mid} L ${width * 0.42},${mid - 5} L ${width * 0.56},${mid + 4} L ${width * 0.7},${mid - 7} L ${width * 0.84},${mid + 2} L ${width},${mid}`;
  }
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = Math.max(1, maxVal - minVal);
  const padY = 4;
  const usableH = height - padY * 2;
  return values
    .map((v, idx) => {
      const x = (idx / (values.length - 1)) * width;
      const norm = (v - minVal) / span;
      const y = height - padY - norm * usableH;
      return `${idx === 0 ? "M" : "L"} ${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

export function HardwareConsole({
  data,
  lanGateway,
  isLoading,
}: HardwareConsoleProps) {
  const reachable = data?.modem_reachable ?? false;
  const { currentIface } = useBandwidth();
  const { data: pingHistory } = useLatencyHistory({ pollInterval: 30_000 });
  const [cdrxEnabled, setCdrxEnabled] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    authFetch("/api/v1/cellular/settings")
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active || !json) return;
        const val =
          typeof json.cdrx_enable === "number"
            ? json.cdrx_enable
            : typeof json.data?.cdrx_enable === "number"
              ? json.data.cdrx_enable
              : null;
        if (val !== null) setCdrxEnabled(val);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const rxBps = currentIface?.current_rx_bps ?? 0;
  const txBps = currentIface?.current_tx_bps ?? 0;
  const totalBps = rxBps + txBps;
  const dlSpeedSec = totalBps > 5_000_000 ? 1.15 : totalBps > 500_000 ? 1.7 : totalBps > 20_000 ? 2.4 : 3.6;
  const ulSpeedSec = txBps > 1_000_000 ? 1.3 : txBps > 100_000 ? 2.1 : 3.4;

  const network = data?.network ?? null;
  const device = data?.device ?? null;
  const connectivity = data?.connectivity ?? null;
  const carriers = useMemo<CarrierComponent[]>(
    () => (network?.carrier_components ?? []).slice(0, 4),
    [network?.carrier_components],
  );

  const activeBands = carriers
    .map((c) => c.band)
    .filter((b): b is string => Boolean(b));
  const totalMhz = Math.round(
    carriers.reduce((sum, c) => sum + (c.bandwidth_mhz || 0), 0),
  );
  const caCount = activeBands.length;
  const caActive = Boolean(network?.ca_active || caCount > 1);

  const spectrumCarriers = useMemo(() => {
    if (carriers.length > 0) return carriers;
    return [
      {
        type: "PCC" as const,
        technology: "LTE" as const,
        band: data?.lte?.band || "B3",
        earfcn: null,
        bandwidth_mhz: 20,
        pci: null,
        rsrp: data?.lte?.rsrp ?? -92,
        rsrq: null,
        rssi: null,
        sinr: data?.lte?.sinr ?? null,
      },
    ];
  }, [carriers, data?.lte?.band, data?.lte?.rsrp, data?.lte?.sinr]);

  const temp = device?.temperature ?? null;
  const tempSegments = 12;
  const litSegments =
    temp != null ? Math.max(1, Math.min(tempSegments, Math.round((temp / 100) * tempSegments))) : 0;

  const thermalGlowColor =
    temp == null
      ? "rgba(34, 211, 238, 0.25)"
      : temp >= 78
        ? "rgba(239, 68, 68, 0.45)"
        : temp >= 65
          ? "rgba(245, 158, 11, 0.42)"
          : "rgba(34, 211, 238, 0.34)";

  const latencyNum =
    typeof connectivity?.latency_ms === "number" && connectivity.latency_ms >= 0
      ? connectivity.latency_ms
      : null;
  const latencyMs = latencyNum != null ? `${latencyNum.toFixed(2)} ms` : "—";

  const pingSeries = useMemo(() => {
    const pts = pingHistory
      .slice(-18)
      .map((p) => (typeof p.lat === "number" ? p.lat : p.avg))
      .filter((v): v is number => typeof v === "number" && v >= 0);
    if (latencyNum != null) pts.push(latencyNum);
    return pts;
  }, [pingHistory, latencyNum]);

  const pingSparkPath = useMemo(
    () => buildPingSparklinePath(pingSeries, 96, 26),
    [pingSeries],
  );

  const simActive =
    reachable &&
    network?.service_status !== "sim_error" &&
    network?.service_status !== "no_service";
  const carrierName = network?.carrier || "SIM Ready";

  const leds = [
    { label: "PWR", active: true, color: "bg-emerald-400 shadow-[0_0_8px_#34D399]" },
    { label: "SYS", active: true, color: "bg-emerald-400 shadow-[0_0_8px_#34D399]" },
    { label: "4G+ CA", active: reachable && caActive, color: "bg-cyan-400 shadow-[0_0_8px_#22D3EE]" },
    { label: "SIM", active: simActive, color: "bg-emerald-400 shadow-[0_0_8px_#34D399]" },
    { label: "LAN", active: Boolean(lanGateway) || true, color: "bg-emerald-400 shadow-[0_0_8px_#34D399]" },
    { label: "Wi-Fi", active: true, color: "bg-emerald-400 shadow-[0_0_8px_#34D399]" },
  ];

  const bwBreakdown =
    carriers.length > 0
      ? `${carriers.map((c) => Math.round(c.bandwidth_mhz || 0)).join("+")} MHz`
      : totalMhz > 0
        ? `${totalMhz} MHz`
        : "LTE";

  if (isLoading && !data) {
    return (
      <Card className="obsidian-console-card rounded-hero border border-border/80 p-5">
        <div className="flex flex-col gap-4">
          <Skeleton className="h-[230px] w-full rounded-tile" />
          <div className="grid grid-cols-2 gap-3 @4xl/main:grid-cols-5">
            <Skeleton className="h-[74px] rounded-lg" />
            <Skeleton className="h-[74px] rounded-lg" />
            <Skeleton className="h-[74px] rounded-lg" />
            <Skeleton className="h-[74px] rounded-lg" />
            <Skeleton className="h-[74px] rounded-lg" />
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card className="obsidian-console-card relative overflow-hidden rounded-hero border border-[#7C3AED]/35 bg-[#080C16] p-0 shadow-[0_22px_48px_-22px_rgba(34,211,238,0.32)]">
      {/* Cyber-Obsidian luminous top edge bar */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[2px] bg-gradient-to-r from-[#8B5CF6] via-[#22D3EE] to-[#7C3AED]"
      />

      {/* Top machined header strip */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] bg-[#0B101D]/90 px-5 py-3">
        <div className="flex items-center gap-3">
          <span className="size-2.5 rounded-full bg-gradient-to-tr from-[#8B5CF6] to-[#22D3EE] shadow-[0_0_12px_rgba(139,92,246,0.9)]" />
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-foreground sm:text-[15px]">
              Obsidian Carbon Hardware Console
            </h2>
            <p className="font-mono text-[10px] tracking-[0.12em] text-on-surface-variant/75 uppercase">
              CYBER-TOKYO RF OSCILLOSCOPE STUDIO // HARDWARE TELEMETRY
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
          <span className="rounded-md border border-cyan-400/35 bg-cyan-500/12 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-cyan-200">
            LTE-A CAT 18
          </span>
          <span className="rounded-md border border-violet-400/35 bg-violet-500/15 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-violet-200">
            {totalMhz > 0 ? `${totalMhz} MHz` : "LTE"} {caCount > 1 ? `${caCount}CA` : ""}
            {activeBands.length > 0 ? ` · ${activeBands.join("+")}` : ""}
          </span>
          <span className="hidden rounded-md border border-white/10 bg-white/[0.04] px-2.5 py-0.5 font-mono text-[11px] text-on-surface-variant/90 sm:inline">
            {device?.firmware || "EG18EAPAR01A11M4G"}
          </span>
        </div>
      </div>

      {/* Upper Live RF Oscilloscope Stage */}
      <div className="relative min-h-[250px] overflow-hidden border-b border-white/[0.08] bg-[#070B14] sm:min-h-[290px]">
        {/* Subtle studio hardware render (authentic pearl-white Netgear Orbi LBR20 + Quectel EG18-EA) */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-start">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/hardware-console-studio.webp"
            alt="Netgear Orbi LBR20 and Quectel EG18-EA Hardware Studio"
            className="h-full w-full object-cover object-left-bottom opacity-95 select-none sm:object-contain sm:object-left"
          />
        </div>

        {/* Dynamic thermal ambient halo around the EG18-EA silicon */}
        <div
          aria-hidden="true"
          className="qm-chip-thermal pointer-events-none absolute bottom-[10%] left-[38%] h-32 w-48 -translate-x-1/2 rounded-full blur-2xl sm:left-[47%]"
          style={{ background: `radial-gradient(circle, ${thermalGlowColor} 0%, transparent 72%)` }}
        />

        {/* Living Orbi LBR20 top halo indicator */}
        <div
          aria-hidden="true"
          className={cn(
            "qm-orbi-halo pointer-events-none absolute top-[14%] left-[12%] h-10 w-24 rounded-full blur-xl sm:left-[10%]",
            reachable
              ? "bg-gradient-to-r from-violet-500/45 via-cyan-400/50 to-sky-400/40"
              : "bg-destructive/45",
          )}
        />

        {/* Live 3D Multi-Contour RF Spectrum Oscilloscope Overlay */}
        <svg
          viewBox="0 0 1000 320"
          preserveAspectRatio="none"
          aria-label="Live 3D RF Carrier Spectrum Oscilloscope"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <defs>
            {spectrumCarriers.map((_, idx) => {
              const p = BAND_PALETTES[idx % BAND_PALETTES.length];
              return (
                <linearGradient
                  key={`grad-${idx}`}
                  id={`qm-rf-fill-${idx}`}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop offset="0%" stopColor={p.fillTop} />
                  <stop offset="100%" stopColor={p.fillBottom} />
                </linearGradient>
              );
            })}
            <linearGradient id="qm-sweep-grad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="rgba(34,211,238,0)" />
              <stop offset="50%" stopColor="rgba(34,211,238,0.22)" />
              <stop offset="100%" stopColor="rgba(168,85,247,0)" />
            </linearGradient>
            <linearGradient id="qm-pcb-dl" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#22D3EE" />
              <stop offset="100%" stopColor="#8B5CF6" />
            </linearGradient>
          </defs>

          {/* Subtle RF oscilloscope horizontal dBm reference grid lines (right 68% stage) */}
          <g stroke="rgba(148, 163, 184, 0.11)" strokeWidth="1" strokeDasharray="3 5">
            <line x1="340" y1="68" x2="965" y2="68" />
            <line x1="340" y1="112" x2="965" y2="112" />
            <line x1="340" y1="156" x2="965" y2="156" />
            <line x1="340" y1="200" x2="965" y2="200" />
          </g>
          <g fill="rgba(148, 163, 184, 0.55)" fontFamily="monospace" fontSize="10">
            <text x="312" y="72">-60 dBm</text>
            <text x="312" y="116">-75 dBm</text>
            <text x="312" y="160">-90 dBm</text>
            <text x="312" y="204">-105 dBm</text>
          </g>

          {/* Live horizontal oscilloscope sweep scanner */}
          {reachable && (
            <rect
              x="340"
              y="32"
              width="72"
              height="185"
              fill="url(#qm-sweep-grad)"
              className="qm-rf-sweep"
            />
          )}

          {/* Animated PCB Data-Flow Traces connecting Orbi LBR20 -> Quectel EG18-EA */}
          {reachable && (
            <g fill="none" strokeLinecap="round">
              <path
                d="M 225,242 C 295,248 345,256 418,258"
                stroke="rgba(34,211,238,0.22)"
                strokeWidth="2"
              />
              <path
                d="M 225,242 C 295,248 345,256 418,258"
                stroke="url(#qm-pcb-dl)"
                strokeWidth="2.4"
                strokeDasharray="18 110"
                className="qm-pcb-packet-dl"
                style={{ animationDuration: `${dlSpeedSec}s` }}
              />
              <path
                d="M 232,262 C 305,274 352,276 426,272"
                stroke="rgba(168,85,247,0.20)"
                strokeWidth="1.8"
              />
              <path
                d="M 232,262 C 305,274 352,276 426,272"
                stroke="#A855F7"
                strokeWidth="2.2"
                strokeDasharray="14 115"
                className="qm-pcb-packet-ul"
                style={{ animationDuration: `${ulSpeedSec}s` }}
              />
            </g>
          )}

          {/* Dynamic 3D Layered Contour RF Spectrum Waves per active carrier */}
          {spectrumCarriers.map((carrier, idx) => {
            const count = spectrumCarriers.length;
            const palette = BAND_PALETTES[idx % BAND_PALETTES.length];
            const stageLeft = 405;
            const stageRight = 910;
            const centerX =
              count === 1
                ? 675
                : stageLeft + (idx / (count - 1)) * (stageRight - stageLeft);
            const baseY = 196 + idx * 8;
            const amp = rsrpToAmplitude(carrier.rsrp);
            const maxPeakH = 112 * amp;
            const bwSpread = Math.max(24, Math.min(48, 22 + (carrier.bandwidth_mhz || 20) * 1.1));
            const widthSpan = Math.min(260, 175 + (carrier.bandwidth_mhz || 20) * 2.5);
            const peakY = baseY - maxPeakH;
            const rsrpLabel =
              typeof carrier.rsrp === "number" ? `${carrier.rsrp} dBm` : "ACTIVE";
            const freqSub = getBandFreqLabel(carrier.band);

            return (
              <g
                key={`${carrier.band}-${idx}`}
                className="qm-rf-wave-breathe"
                style={{
                  transformOrigin: `${centerX}px ${baseY}px`,
                  animationDelay: `${idx * 0.65}s`,
                }}
              >
                {/* 5 nested translucent 3D wireframe contour ridges */}
                {[0, 1, 2, 3, 4].map((layer) => {
                  const scale = 1 - layer * 0.14;
                  const yOff = layer * 6;
                  const d = buildGaussianWavePath(
                    centerX + layer * 4,
                    baseY + yOff,
                    maxPeakH * scale,
                    bwSpread * (1 + layer * 0.08),
                    widthSpan,
                    idx + layer,
                  );
                  return (
                    <path
                      key={layer}
                      d={
                        layer === 0
                          ? `${d} L ${(centerX + widthSpan / 2).toFixed(1)},${baseY} L ${(centerX - widthSpan / 2).toFixed(1)},${baseY} Z`
                          : d
                      }
                      fill={layer === 0 ? `url(#qm-rf-fill-${idx})` : "none"}
                      stroke={palette.stroke}
                      strokeOpacity={layer === 0 ? 0.95 : 0.48 - layer * 0.08}
                      strokeWidth={layer === 0 ? 2 : 1.15}
                    />
                  );
                })}

                {/* Peak vertical pin + glowing target node + live band/dBm label */}
                <line
                  x1={centerX}
                  y1={peakY - 14}
                  x2={centerX}
                  y2={baseY}
                  stroke={palette.stroke}
                  strokeOpacity="0.45"
                  strokeWidth="1"
                  strokeDasharray="2 3"
                />
                <circle
                  cx={centerX}
                  cy={peakY}
                  r="4"
                  fill={palette.dot}
                  style={{ filter: `drop-shadow(0 0 8px ${palette.glow})` }}
                />
                <circle
                  cx={centerX}
                  cy={peakY - 22}
                  r="2.8"
                  fill={palette.dot}
                />
                <text
                  x={centerX + 8}
                  y={peakY - 18}
                  fill={palette.badgeText}
                  fontFamily="ui-sans-serif, system-ui, sans-serif"
                  fontSize="13"
                  fontWeight="700"
                >
                  {carrier.band}
                </text>
                <text
                  x={centerX + 8}
                  y={peakY - 5}
                  fill="rgba(226, 232, 240, 0.72)"
                  fontFamily="monospace"
                  fontSize="10"
                >
                  {freqSub} · {rsrpLabel}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Subtle HUD Corner Labels */}
        <div className="pointer-events-none absolute bottom-3 left-4 flex flex-col gap-0.5 rounded-md border border-white/[0.08] bg-[#070B14]/75 px-2.5 py-1.5 backdrop-blur-sm">
          <span className="font-mono text-[9.5px] tracking-[0.12em] text-on-surface-variant/75 uppercase">
            ANTENNA ARRAY
          </span>
          <span className="font-mono text-[11px] font-bold text-cyan-300">
            {activeBands.length > 0 ? activeBands.join(" / ") : "B3 / B1 / B41"}
          </span>
        </div>

        <div className="pointer-events-none absolute right-4 bottom-3 hidden items-center gap-4 font-mono text-[10px] tracking-[0.1em] text-on-surface-variant/70 uppercase sm:flex">
          <span>RF SPECTRUM STAGE</span>
          <span className="text-cyan-300/80">SWEEP: LIVE</span>
          <span>dBm LEVEL</span>
        </div>

        {/* Seamless obsidian edge vignette */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_64%,rgba(7,11,20,0.72)_100%)]"
        />
      </div>

      {/* Bottom 5-Card Anodized Instrument Deck */}
      <div className="grid grid-cols-1 gap-2.5 bg-[#0A0F1C]/95 p-3.5 sm:grid-cols-2 @4xl/main:grid-cols-5">
        {/* 1. Status LEDs */}
        <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#0E1525]/90 px-3.5 py-2.5">
          <div className="font-mono text-[10px] font-semibold tracking-[0.1em] text-on-surface-variant/80 uppercase">
            Status LEDs
          </div>
          <div className="my-2 grid grid-cols-6 gap-1 text-center">
            {leds.map((led) => (
              <div key={led.label} className="flex flex-col items-center gap-1">
                <span
                  className={cn(
                    "size-2 rounded-full transition-all",
                    led.active ? led.color : "bg-slate-700/80",
                  )}
                />
                <span className="font-mono text-[8.5px] leading-none text-on-surface-variant">
                  {led.label.replace(" ", "")}
                </span>
              </div>
            ))}
          </div>
          <div className="truncate font-mono text-[10px] text-emerald-300/85">
            SIM {network?.sim_slot ?? 1} · {carrierName}
          </div>
        </div>

        {/* 2. Gateway IP */}
        <div className="flex flex-col justify-between rounded-xl border border-cyan-500/20 bg-[#0E1525]/90 px-3.5 py-2.5 shadow-[inset_0_1px_0_rgba(34,211,238,0.14)]">
          <div className="font-mono text-[10px] font-semibold tracking-[0.1em] text-cyan-300/80 uppercase">
            Gateway
          </div>
          <div className="my-1.5 font-mono text-lg font-bold tracking-tight tabular-nums text-foreground">
            {lanGateway || "192.168.8.1"}
          </div>
          <div className="font-mono text-[10px] text-on-surface-variant/80 uppercase">
            LAN BRIDGE · IPQ4019
          </div>
        </div>

        {/* 3. Carrier Aggregation */}
        <div className="flex flex-col justify-between rounded-xl border border-violet-500/25 bg-[#0E1525]/90 px-3.5 py-2.5 shadow-[inset_0_1px_0_rgba(139,92,246,0.18)]">
          <div className="font-mono text-[10px] font-semibold tracking-[0.1em] text-violet-300/85 uppercase">
            Carrier Aggregation
          </div>
          <div className="my-1.5 font-mono text-lg font-bold tracking-tight text-foreground">
            {totalMhz > 0 ? `${totalMhz} MHz` : "LTE"}{" "}
            <span className="text-cyan-300">{caCount > 1 ? `${caCount}CA` : ""}</span>
          </div>
          <div className="flex items-center justify-between gap-1.5 font-mono text-[10px]">
            <span className="truncate text-on-surface-variant">
              {activeBands.length > 0 ? activeBands.join(" + ") : "Single Band"}
            </span>
            <span className="shrink-0 rounded bg-violet-500/18 px-1.5 py-0.5 text-[9px] font-semibold text-violet-200">
              {bwBreakdown}
            </span>
          </div>
        </div>

        {/* 4. Latency / Ping + Live Sparkline + C-DRX Badge */}
        <div className="flex flex-col justify-between rounded-xl border border-sky-500/25 bg-[#0E1525]/90 px-3.5 py-2.5">
          <div className="font-mono text-[10px] font-semibold tracking-[0.1em] text-sky-300/85 uppercase">
            Latency / Ping
          </div>
          <div className="my-1 flex items-center justify-between gap-2">
            <span className="font-mono text-lg font-bold tabular-nums text-foreground">
              {latencyMs}
            </span>
            <svg
              viewBox="0 0 96 26"
              className="h-6 w-20 shrink-0 overflow-visible"
              aria-hidden="true"
            >
              <path
                d={pingSparkPath}
                fill="none"
                stroke="#38BDF8"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ filter: "drop-shadow(0 0 4px rgba(56,189,248,0.65))" }}
              />
            </svg>
          </div>
          <div className="flex items-center justify-between font-mono text-[10px]">
            <span
              className={cn(
                "font-semibold",
                cdrxEnabled === 0 ? "text-emerald-300" : "text-on-surface-variant/85",
              )}
            >
              {cdrxEnabled === 0
                ? "C-DRX OFF · LOW LATENCY"
                : cdrxEnabled === 1
                  ? "C-DRX ON"
                  : "LIVE RTT MONITOR"}
            </span>
          </div>
        </div>

        {/* 5. Core Temp + 12-Segment Glowing LED Thermal Bar */}
        <div className="flex flex-col justify-between rounded-xl border border-amber-500/25 bg-[#0E1525]/90 px-3.5 py-2.5">
          <div className="font-mono text-[10px] font-semibold tracking-[0.1em] text-amber-300/85 uppercase">
            Core Temp
          </div>
          <div className="my-1.5 flex items-center justify-between gap-2">
            <span
              className={cn(
                "font-mono text-lg font-bold tabular-nums",
                temp != null && temp >= 78
                  ? "text-destructive-on-surface"
                  : temp != null && temp >= 65
                    ? "text-amber-300"
                    : "text-emerald-300",
              )}
            >
              {temp != null ? `${temp}°C` : "—"}
            </span>
            <div className="flex items-center gap-[3px]" aria-hidden="true">
              {Array.from({ length: tempSegments }).map((_, i) => {
                const isLit = i < litSegments;
                const segColor =
                  i >= 9
                    ? "bg-rose-500 shadow-[0_0_6px_rgba(244,63,94,0.8)]"
                    : i >= 6
                      ? "bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.75)]"
                      : "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.7)]";
                return (
                  <span
                    key={i}
                    className={cn(
                      "h-3.5 w-[4px] rounded-[1.5px] transition-all",
                      isLit ? segColor : "bg-slate-700/60",
                    )}
                  />
                );
              })}
            </div>
          </div>
          <div className="font-mono text-[10px] text-on-surface-variant/80 uppercase">
            QUECTEL EG18 · L1 105°C
          </div>
        </div>
      </div>
    </Card>
  );
}

export default HardwareConsole;
