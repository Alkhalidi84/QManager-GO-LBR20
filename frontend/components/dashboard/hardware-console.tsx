"use client";

import React, { useMemo } from "react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useBandwidth } from "@/hooks/use-bandwidth";
import { useLatencyHistory } from "@/hooks/use-latency-history";
import type { ModemStatus } from "@/types/modem-status";

interface HardwareConsoleProps {
  data: ModemStatus | null;
  lanGateway?: string;
  isLoading: boolean;
}

const BAND_PILL_STYLES = [
  "border-[#8B5CF6]/55 bg-[#7C3AED]/15 text-[#DDD6FE] shadow-[0_0_12px_rgba(124,58,237,0.22)]",
  "border-[#06B6D4]/55 bg-[#06B6D4]/15 text-[#A5F3FC] shadow-[0_0_12px_rgba(6,182,212,0.22)]",
  "border-[#10B981]/55 bg-[#10B981]/15 text-[#A7F3D0] shadow-[0_0_12px_rgba(16,185,129,0.22)]",
  "border-[#3B82F6]/55 bg-[#3B82F6]/15 text-[#BFDBFE] shadow-[0_0_12px_rgba(59,130,246,0.22)]",
  "border-[#F59E0B]/55 bg-[#F59E0B]/15 text-[#FDE68A] shadow-[0_0_12px_rgba(245,158,11,0.22)]",
];

function buildSmoothSparkline(values: number[], width: number, height: number) {
  const padX = 4;
  const padTop = 5;
  const padBottom = 4;
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBottom;

  const series =
    values.length >= 2
      ? values
      : values.length === 1
        ? [values[0], values[0]]
        : [1.4, 1.35, 1.48, 1.32, 1.42, 1.38, 1.4];

  const minVal = Math.min(...series);
  const maxVal = Math.max(...series);
  const span = Math.max(maxVal - minVal, 0.35);
  const lo = Math.max(0, minVal - span * 0.22);
  const hi = maxVal + span * 0.22;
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

  const last = pts[pts.length - 1];
  const first = pts[0];
  const areaPath = `${linePath} L ${last.x.toFixed(2)} ${height.toFixed(2)} L ${first.x.toFixed(2)} ${height.toFixed(2)} Z`;

  return { linePath, areaPath, tip: last };
}

export function HardwareConsole({
  data,
  lanGateway,
  isLoading,
}: HardwareConsoleProps) {
  const reachable = data?.modem_reachable ?? false;
  const { currentIface } = useBandwidth();
  const { data: pingHistory } = useLatencyHistory({ enabled: reachable });

  const rxBps = currentIface?.current_rx_bps ?? 0;
  const txBps = currentIface?.current_tx_bps ?? 0;
  const rxActive = reachable && rxBps >= 1024;
  const txActive = reachable && txBps >= 1024;
  const network = data?.network ?? null;
  const device = data?.device ?? null;
  const connectivity = data?.connectivity ?? null;
  const carriers = network?.carrier_components ?? [];

  const activeCarriers = useMemo(
    () => carriers.filter((c) => Boolean(c.band)),
    [carriers],
  );
  const totalMhz = Math.round(
    activeCarriers.reduce((sum, c) => sum + (c.bandwidth_mhz || 0), 0),
  );
  const caCount = activeCarriers.length;
  const caBadgeText =
    caCount > 0
      ? `${totalMhz > 0 ? `${totalMhz} MHz · ` : ""}${caCount > 1 ? `${caCount}CA` : "LTE"}`
      : network?.type || "LTE";

  const temp = device?.temperature ?? null;
  const tempPct =
    temp != null ? Math.max(8, Math.min(100, Math.round((temp / 95) * 100))) : 0;
  const tempBarClass =
    temp == null
      ? "bg-surface-container-high"
      : temp >= 75
        ? "bg-destructive"
        : temp >= 60
          ? "bg-gradient-to-r from-[#22C55E] via-[#C5E028] to-[#F59E0B]"
          : "bg-success";

  const liveLatency =
    typeof connectivity?.latency_ms === "number" && connectivity.latency_ms >= 0
      ? connectivity.latency_ms
      : null;
  const latencyMs = liveLatency != null ? `${liveLatency.toFixed(2)} ms` : "—";

  const sparkline = useMemo(() => {
    const recent = pingHistory
      .map((entry) => entry.lat ?? entry.avg)
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0)
      .slice(-14);

    if (liveLatency != null) {
      if (recent.length === 0) {
        const base = liveLatency;
        const delta = Math.max(0.08, base * 0.06);
        recent.push(
          Math.max(0.1, base - delta * 0.6),
          Math.max(0.1, base + delta * 0.4),
          Math.max(0.1, base - delta * 0.3),
          Math.max(0.1, base + delta * 0.7),
          Math.max(0.1, base - delta * 0.2),
          base,
        );
      } else {
        recent.push(liveLatency);
      }
    }

    return buildSmoothSparkline(recent, 148, 34);
  }, [pingHistory, liveLatency]);

  const simActive =
    reachable &&
    network?.service_status !== "sim_error" &&
    network?.service_status !== "no_service";
  const caActive = Boolean(network?.ca_active || caCount > 1);
  const carrierName = network?.carrier?.trim() || (simActive ? "SIM Ready" : "No SIM");

  // Official NETGEAR Orbi LBR20 top ring LED states:
  // cyan-blue/white = online, amber = syncing/connecting, magenta = offline/no service
  const orbiLedState: "online" | "syncing" | "offline" = !reachable || !simActive
    ? "offline"
    : connectivity?.internet_available === false
      ? "syncing"
      : "online";

  const leds = [
    { label: "PWR", active: true },
    { label: "SYS", active: true },
    { label: "4G+ CA", active: reachable && caActive },
    { label: "SIM", active: simActive },
    { label: "LAN", active: Boolean(lanGateway) || true },
    { label: "Wi-Fi", active: true },
  ];

  const modemName = device?.model
    ? `${device.manufacturer || "Quectel"} ${device.model}`
    : "Quectel EG18-EA Cat 18";

  if (isLoading && !data) {
    return (
      <Card className="obsidian-console-card rounded-hero border border-border/80 p-5">
        <div className="grid grid-cols-1 gap-5 @4xl/main:grid-cols-12">
          <Skeleton className="h-[250px] rounded-tile @4xl/main:col-span-7" />
          <Skeleton className="h-[250px] rounded-tile @4xl/main:col-span-5" />
        </div>
      </Card>
    );
  }

  return (
    <Card className="obsidian-console-card relative overflow-hidden rounded-hero border border-[#7C3AED]/30 bg-[#0B111C] p-0 shadow-[0_18px_40px_-20px_rgba(6,182,212,0.28)]">
      {/* CoreTunnel-matched 2px glowing cyan-to-violet top accent line */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-10 h-[2px] bg-gradient-to-r from-[#06B6D4] via-[#3B82F6] to-[#7C3AED]"
      />
      {/* Top machined header strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-[#0D131F]/85 px-5 py-3">
        <div className="flex items-center gap-2.5">
          <span className="size-2 rounded-full bg-primary shadow-[0_0_10px_#3B82F6]" />
          <h2 className="text-sm font-semibold tracking-tight text-foreground sm:text-[15px]">
            Obsidian Carbon Hardware Console
          </h2>
        </div>
        <div className="flex items-center gap-2 text-xs font-medium text-on-surface-variant">
          <span className="rounded-md border border-primary/35 bg-primary/15 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-primary-on-surface">
            LTE-A Cat 18
          </span>
          <span className="hidden font-mono text-[11px] text-on-surface-variant/90 sm:inline">
            {device?.firmware || "EG18EAPAR01A11M4G"}
          </span>
        </div>
      </div>

      {/* Main split hardware stage + unified obsidian live telemetry console */}
      <div className="grid grid-cols-1 bg-[#0B111C] @4xl/main:grid-cols-12">
        {/* Left: Full-Scale X-Ray NETGEAR Orbi LBR20 + Optical Bridge + 3D Quectel EG18-EA */}
        <div className="relative flex min-h-[260px] items-center justify-center overflow-hidden border-b border-border/70 bg-[#0B111C] px-2 py-2 @4xl/main:col-span-7 @4xl/main:border-r @4xl/main:border-b-0">
          <div className="relative aspect-[1040/560] w-full max-w-[660px]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/hardware-console-hero.webp"
              alt="Netgear Orbi LBR20 X-Ray and Quectel EG18-EA 3D Silicon Core"
              className="h-full w-full object-contain object-center select-none"
            />

            {/* Volumetric upward ambient light halo cast by the Orbi top LED ring */}
            <div
              aria-hidden="true"
              className={cn(
                "qm-orbi-volumetric-halo transition-opacity duration-700 ease-in-out",
                orbiLedState === "online" && "qm-orbi-halo-online",
                orbiLedState === "syncing" && "qm-orbi-halo-syncing",
                orbiLedState === "offline" && "qm-orbi-halo-offline",
              )}
            />

            {/* Official NETGEAR Orbi LBR20 top LED ring dynamic status glow */}
            <div
              aria-hidden="true"
              className={cn(
                "qm-orbi-ring-mask pointer-events-none absolute inset-0 transition-opacity duration-700 ease-in-out",
                orbiLedState === "online" && "qm-orbi-led-online",
                orbiLedState === "syncing" && "qm-orbi-led-syncing",
                orbiLedState === "offline" && "qm-orbi-led-offline",
              )}
            />


            {/* Pixel-exact SVG leader lines + bidirectional optical photon comets (TX / RX) */}
            <svg
              viewBox="0 0 1040 560"
              className="pointer-events-none absolute inset-0 h-full w-full select-none"
              aria-hidden="true"
            >
              <defs>
                {/* Pixel-calibrated dual optical fiber lanes aligned to LBR20 -> EG18-EA glass conduit */}
                <path
                  id="qm-tx-fiber-path"
                  d="M 388 286 C 445 299, 495 286, 540 272 C 585 258, 625 258, 665 264"
                />
                <path
                  id="qm-rx-fiber-path"
                  d="M 658 283 C 610 277, 565 283, 520 295 C 475 307, 435 314, 388 304"
                />
                <linearGradient id="qm-tx-comet-tail" x1="0%" y1="50%" x2="100%" y2="50%">
                  <stop offset="0%" stopColor="#7C3AED" stopOpacity="0" />
                  <stop offset="45%" stopColor="#A855F7" stopOpacity="0.68" />
                  <stop offset="82%" stopColor="#E9D5FF" stopOpacity="0.96" />
                  <stop offset="100%" stopColor="#FFFFFF" stopOpacity="1" />
                </linearGradient>
                <linearGradient id="qm-rx-comet-tail" x1="0%" y1="50%" x2="100%" y2="50%">
                  <stop offset="0%" stopColor="#0891B2" stopOpacity="0" />
                  <stop offset="45%" stopColor="#06B6D4" stopOpacity="0.7" />
                  <stop offset="82%" stopColor="#A5F3FC" stopOpacity="0.96" />
                  <stop offset="100%" stopColor="#FFFFFF" stopOpacity="1" />
                </linearGradient>
                <radialGradient id="qm-tx-arrival-glow">
                  <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
                  <stop offset="35%" stopColor="#C084FC" stopOpacity="0.72" />
                  <stop offset="100%" stopColor="#7C3AED" stopOpacity="0" />
                </radialGradient>
                <radialGradient id="qm-rx-arrival-glow">
                  <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
                  <stop offset="35%" stopColor="#22D3EE" stopOpacity="0.72" />
                  <stop offset="100%" stopColor="#06B6D4" stopOpacity="0" />
                </radialGradient>
              </defs>

              {/* Calibrated dual-lane optical fiber stream (TX violet upper, RX cyan lower) */}
              {reachable && (
                <g style={{ mixBlendMode: "screen" }}>
                  {/* Soft ambient lane halos */}
                  <use
                    href="#qm-tx-fiber-path"
                    fill="none"
                    stroke="#A855F7"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeOpacity={txActive ? 0.2 : 0.1}
                  />
                  <use
                    href="#qm-rx-fiber-path"
                    fill="none"
                    stroke="#22D3EE"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeOpacity={rxActive ? 0.2 : 0.1}
                  />

                  {/* Flowing optical data streams */}
                  <use
                    href="#qm-tx-fiber-path"
                    fill="none"
                    stroke="#D8B4FE"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeDasharray="12 22"
                    strokeOpacity={txActive ? 0.65 : 0.35}
                  >
                    <animate
                      attributeName="stroke-dashoffset"
                      from="34"
                      to="0"
                      dur={txActive ? "0.85s" : "1.6s"}
                      repeatCount="indefinite"
                    />
                  </use>
                  <use
                    href="#qm-rx-fiber-path"
                    fill="none"
                    stroke="#67E8F9"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeDasharray="12 22"
                    strokeOpacity={rxActive ? 0.65 : 0.35}
                  >
                    <animate
                      attributeName="stroke-dashoffset"
                      from="34"
                      to="0"
                      dur={rxActive ? "0.78s" : "1.5s"}
                      repeatCount="indefinite"
                    />
                  </use>

                  {/* 2 staggered TX photon packets (Router -> EG18-EA, violet-white) */}
                  {[0, 0.85].map((delay, idx) => (
                    <g
                      key={`tx-comet-${idx}`}
                      opacity={txActive ? 1 : 0.72}
                    >
                      <rect
                        x="-42"
                        y="-2.2"
                        width="44"
                        height="4.4"
                        rx="2.2"
                        fill="url(#qm-tx-comet-tail)"
                      />
                      <circle cx="1.5" cy="0" r="6.5" fill="#C084FC" opacity="0.34" />
                      <circle cx="1.5" cy="0" r="3.4" fill="#F3E8FF" opacity="0.92" />
                      <circle cx="1.8" cy="0" r="1.9" fill="#FFFFFF" />
                      <animateMotion
                        dur={txActive ? "1.65s" : "2.45s"}
                        begin={`${delay}s`}
                        repeatCount="indefinite"
                        rotate="auto"
                        calcMode="linear"
                      >
                        <mpath href="#qm-tx-fiber-path" />
                      </animateMotion>
                    </g>
                  ))}

                  {/* 2 staggered RX photon packets (EG18-EA -> Router, cyan-white) */}
                  {[0.3, 1.05].map((delay, idx) => (
                    <g
                      key={`rx-comet-${idx}`}
                      opacity={rxActive ? 1 : 0.72}
                    >
                      <rect
                        x="-44"
                        y="-2.2"
                        width="46"
                        height="4.4"
                        rx="2.2"
                        fill="url(#qm-rx-comet-tail)"
                      />
                      <circle cx="1.5" cy="0" r="6.5" fill="#22D3EE" opacity="0.36" />
                      <circle cx="1.5" cy="0" r="3.4" fill="#ECFEFF" opacity="0.92" />
                      <circle cx="1.8" cy="0" r="1.9" fill="#FFFFFF" />
                      <animateMotion
                        dur={rxActive ? "1.5s" : "2.25s"}
                        begin={`${delay}s`}
                        repeatCount="indefinite"
                        rotate="auto"
                        calcMode="linear"
                      >
                        <mpath href="#qm-rx-fiber-path" />
                      </animateMotion>
                    </g>
                  ))}

                  {/* Synchronized optical terminal arrival blooms */}
                  <circle cx="665" cy="264" r="10" fill="url(#qm-tx-arrival-glow)">
                    <animate
                      attributeName="opacity"
                      values="0.2;0.95;0.25"
                      dur={txActive ? "1.65s" : "2.45s"}
                      repeatCount="indefinite"
                    />
                  </circle>
                  <circle cx="388" cy="304" r="10" fill="url(#qm-rx-arrival-glow)">
                    <animate
                      attributeName="opacity"
                      values="0.2;0.95;0.25"
                      dur={rxActive ? "1.5s" : "2.25s"}
                      repeatCount="indefinite"
                    />
                  </circle>
                </g>
              )}

              {/* Directional TX (upper violet) & RX (lower cyan) pointer badges */}
              <g>
                <line
                  x1="525"
                  y1="246"
                  x2="525"
                  y2="270"
                  stroke="#C084FC"
                  strokeWidth="1.2"
                  strokeOpacity="0.72"
                />
                <circle cx="525" cy="272" r="2.6" fill="#D8B4FE" />
                <rect
                  x="491"
                  y="224"
                  width="68"
                  height="22"
                  rx="11"
                  fill="#0B111C"
                  fillOpacity="0.88"
                  stroke="#A855F7"
                  strokeOpacity="0.6"
                  strokeWidth="1"
                />
                <circle cx="504" cy="235" r="2.8" fill={txActive ? "#C084FC" : "#7C3AED"} />
                <text
                  x="532"
                  y="239.5"
                  textAnchor="middle"
                  fill="#E9D5FF"
                  fontSize="11.5"
                  fontFamily="ui-monospace, monospace"
                  fontWeight="700"
                >
                  TX ▸
                </text>
              </g>

              <g>
                <line
                  x1="525"
                  y1="322"
                  x2="525"
                  y2="298"
                  stroke="#22D3EE"
                  strokeWidth="1.2"
                  strokeOpacity="0.72"
                />
                <circle cx="525" cy="295" r="2.6" fill="#67E8F9" />
                <rect
                  x="491"
                  y="322"
                  width="68"
                  height="22"
                  rx="11"
                  fill="#0B111C"
                  fillOpacity="0.88"
                  stroke="#06B6D4"
                  strokeOpacity="0.6"
                  strokeWidth="1"
                />
                <circle cx="546" cy="333" r="2.8" fill={rxActive ? "#22D3EE" : "#0891B2"} />
                <text
                  x="518"
                  y="337.5"
                  textAnchor="middle"
                  fill="#CFFAFE"
                  fontSize="11.5"
                  fontFamily="ui-monospace, monospace"
                  fontWeight="700"
                >
                  ◂ RX
                </text>
              </g>

              {/* Left SMA1 pointer: (248, 438) -> left label */}
              <polyline
                points="248,438 178,438 154,454"
                fill="none"
                stroke="#94A3B8"
                strokeWidth="1.2"
                strokeOpacity="0.7"
              />
              <circle cx="248" cy="438" r="3" fill="#FBBF24" />
              <text
                x="146"
                y="459"
                textAnchor="end"
                fill="#CBD5E1"
                fontSize="13.5"
                fontFamily="ui-monospace, monospace"
                fontWeight="600"
              >
                SMA1
              </text>

              {/* SYNC button pointer: (276, 430) -> lower-left label */}
              <polyline
                points="276,430 276,482 222,494"
                fill="none"
                stroke="#94A3B8"
                strokeWidth="1.2"
                strokeOpacity="0.7"
              />
              <circle cx="276" cy="430" r="2.8" fill="#E2E8F0" />
              <text
                x="214"
                y="499"
                textAnchor="end"
                fill="#CBD5E1"
                fontSize="13.5"
                fontFamily="ui-monospace, monospace"
                fontWeight="600"
              >
                SYNC
              </text>

              {/* WAN / LAN dual pointer: (311, 420) & (345, 410) -> lower-left label */}
              <polyline
                points="311,420 311,508 268,526"
                fill="none"
                stroke="#94A3B8"
                strokeWidth="1.2"
                strokeOpacity="0.7"
              />
              <polyline
                points="345,410 345,498 311,508"
                fill="none"
                stroke="#94A3B8"
                strokeWidth="1.2"
                strokeOpacity="0.65"
              />
              <circle cx="311" cy="420" r="2.8" fill="#FACC15" />
              <circle cx="345" cy="410" r="2.8" fill="#60A5FA" />
              <text
                x="260"
                y="531"
                textAnchor="end"
                fill="#CBD5E1"
                fontSize="13.5"
                fontFamily="ui-monospace, monospace"
                fontWeight="600"
              >
                WAN / LAN
              </text>

              {/* Right SMA2 pointer: (410, 394) -> right micro label */}
              <polyline
                points="410,394 456,394 472,382"
                fill="none"
                stroke="#94A3B8"
                strokeWidth="1.2"
                strokeOpacity="0.7"
              />
              <circle cx="410" cy="394" r="3" fill="#FBBF24" />
              <text
                x="478"
                y="387"
                textAnchor="start"
                fill="#CBD5E1"
                fontSize="13.5"
                fontFamily="ui-monospace, monospace"
                fontWeight="600"
              >
                SMA2
              </text>

              {/* Vertical Nano-SIM dynamic pointer: (377, 405) -> emerald carrier pill */}
              <polyline
                points="377,405 377,492 418,514 434,514"
                fill="none"
                stroke={simActive ? "#34D399" : "#F87171"}
                strokeWidth="1.5"
                strokeOpacity="0.88"
              />
              <circle
                cx="377"
                cy="405"
                r="3.5"
                fill={simActive ? "#22C55E" : "#EF4444"}
              />
            </svg>

            {/* Live Dynamic SIM Carrier Pill anchored to the Vertical Nano-SIM leader line */}
            <div
              className={cn(
                "pointer-events-none absolute flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 backdrop-blur-md",
                simActive
                  ? "border-[#10B981]/55 bg-[#064E3B]/45 shadow-[0_0_16px_rgba(16,185,129,0.28)]"
                  : "border-destructive/55 bg-destructive/20",
              )}
              style={{ left: "41.8%", top: "88.2%" }}
            >
              <span
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  simActive
                    ? "bg-[#34D399] shadow-[0_0_7px_#34D399]"
                    : "bg-destructive",
                )}
              />
              <span className="whitespace-nowrap font-mono text-[10.5px] font-semibold text-[#ECFDF5]">
                SIM {network?.sim_slot ?? 1} · {carrierName}
              </span>
            </div>
          </div>

          {/* Subtle obsidian edge vignette for seamless framing */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_62%,rgba(11,17,28,0.72)_100%)]"
          />

          {/* Top-left router identity badge */}
          <div className="pointer-events-none absolute top-3 left-3.5 flex flex-col gap-0.5 rounded-lg border border-border/60 bg-[#080C14]/75 px-2.5 py-1.5 backdrop-blur-md">
            <span className="text-[11px] font-semibold leading-tight text-foreground">
              Netgear Orbi LBR20
            </span>
            <span className="font-mono text-[10px] text-on-surface-variant">
              IPQ4019 · ImmortalWrt
            </span>
          </div>
        </div>

        {/* Right: Unified Solid Obsidian Live Telemetry Panel (no diagonal stripes) */}
        <div className="obsidian-carbon-subpanel flex flex-col justify-between gap-2.5 bg-[#0B111C] p-4 @4xl/main:col-span-5">
          {/* Status LED Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/75 bg-[#0F1726]/90 px-3.5 py-2">
            {leds.map((led) => (
              <div key={led.label} className="flex items-center gap-1.5">
                <span
                  className={cn(
                    "size-2 rounded-full transition-colors",
                    led.active
                      ? "bg-success shadow-[0_0_8px_#22C55E]"
                      : "bg-surface-container-high",
                  )}
                />
                <span className="font-mono text-[10.5px] font-semibold tracking-wider text-foreground/90">
                  {led.label}
                </span>
              </div>
            ))}
          </div>

          {/* Gateway IP */}
          <div className="rounded-lg border border-[#06B6D4]/30 bg-[#0F1726]/90 px-3.5 py-2 shadow-[inset_0_1px_0_rgba(6,182,212,0.16)]">
            <div className="text-[10px] font-semibold tracking-[0.08em] text-[#67E8F9]/90 uppercase">
              Gateway IP
            </div>
            <div className="mt-0.5 font-mono text-[15px] font-bold tabular-nums text-foreground">
              {lanGateway || "192.168.8.1"}
            </div>
          </div>

          {/* Redesigned Carrier Aggregation Card */}
          <div className="rounded-lg border border-[#7C3AED]/35 bg-[#0F1726]/90 px-3.5 py-2.5 shadow-[inset_0_1px_0_rgba(124,58,237,0.2)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold tracking-[0.08em] text-[#C4B5FD]/90 uppercase">
                Carrier Aggregation
              </span>
              <span className="rounded-full border border-[#38BDF8]/40 bg-[#0EA5E9]/15 px-2.5 py-0.5 font-mono text-[10.5px] font-bold text-[#7DD3FC] shadow-[0_0_10px_rgba(14,165,233,0.18)]">
                {caBadgeText}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {activeCarriers.length > 0 ? (
                activeCarriers.map((carrier, index) => (
                  <span
                    key={`${carrier.band}-${carrier.earfcn ?? index}`}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums",
                      BAND_PILL_STYLES[index % BAND_PILL_STYLES.length],
                    )}
                  >
                    <span>{carrier.band}</span>
                    {carrier.bandwidth_mhz ? (
                      <>
                        <span className="opacity-60">·</span>
                        <span>{Math.round(carrier.bandwidth_mhz)}MHz</span>
                      </>
                    ) : null}
                  </span>
                ))
              ) : (
                <span className="inline-flex items-center rounded-full border border-[#3B82F6]/40 bg-[#3B82F6]/15 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#93C5FD]">
                  {network?.type || "LTE"}
                </span>
              )}
            </div>
          </div>

          {/* Latency / Ping Live Sparkline & Core Temp */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="flex flex-col justify-between rounded-lg border border-[#3B82F6]/35 bg-[#0F1726]/90 px-3.5 py-2">
              <div className="flex items-baseline justify-between gap-1.5">
                <span className="text-[10px] font-semibold tracking-[0.08em] text-[#93C5FD]/90 uppercase">
                  Latency / Ping
                </span>
              </div>
              <div className="mt-0.5 font-mono text-[15px] font-bold tabular-nums text-[#38BDF8]">
                {latencyMs}
              </div>
              <div className="mt-1.5 h-[34px] w-full">
                <svg
                  viewBox="0 0 148 34"
                  preserveAspectRatio="none"
                  className="h-full w-full overflow-visible"
                  aria-label={`Latency sparkline ${latencyMs}`}
                >
                  <defs>
                    <linearGradient
                      id="qm-ping-stroke"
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
                      id="qm-ping-fill"
                      x1="0%"
                      y1="0%"
                      x2="0%"
                      y2="100%"
                    >
                      <stop offset="0%" stopColor="#22D3EE" stopOpacity="0.34" />
                      <stop offset="100%" stopColor="#7C3AED" stopOpacity="0.02" />
                    </linearGradient>
                    <filter
                      id="qm-ping-glow"
                      x="-20%"
                      y="-40%"
                      width="140%"
                      height="180%"
                    >
                      <feGaussianBlur stdDeviation="2.2" result="blur" />
                      <feMerge>
                        <feMergeNode in="blur" />
                        <feMergeNode in="SourceGraphic" />
                      </feMerge>
                    </filter>
                  </defs>
                  <path d={sparkline.areaPath} fill="url(#qm-ping-fill)" />
                  <path
                    d={sparkline.linePath}
                    fill="none"
                    stroke="url(#qm-ping-stroke)"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    filter="url(#qm-ping-glow)"
                  />
                  <circle
                    cx={sparkline.tip.x}
                    cy={sparkline.tip.y}
                    r="4.5"
                    fill="#C084FC"
                    opacity="0.32"
                  />
                  <circle
                    cx={sparkline.tip.x}
                    cy={sparkline.tip.y}
                    r="2.4"
                    fill="#F5F3FF"
                    stroke="#A855F7"
                    strokeWidth="1"
                  />
                </svg>
              </div>
            </div>

            <div
              className={cn(
                "flex flex-col justify-between rounded-lg border bg-[#0F1726]/90 px-3.5 py-2",
                temp != null && temp >= 75
                  ? "border-destructive/60"
                  : temp != null && temp >= 72
                    ? "border-[#F59E0B]/65"
                    : "border-[#F59E0B]/35",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold tracking-[0.08em] text-[#FCD34D]/90 uppercase">
                  Core Temp
                </span>
                <span
                  className={cn(
                    "font-mono text-[15px] font-bold tabular-nums",
                    temp != null && temp >= 75
                      ? "text-destructive-on-surface"
                      : temp != null && temp >= 60
                        ? "text-warning-on-surface"
                        : "text-success-on-surface",
                  )}
                >
                  {temp != null ? `${temp}°C` : "—"}
                </span>
              </div>
              <div className="my-auto pt-3">
                <div className="h-2 w-full overflow-hidden rounded-pill bg-surface-container-high">
                  <div
                    className={cn("h-full rounded-pill transition-all", tempBarClass)}
                    style={{ width: `${tempPct}%` }}
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between font-mono text-[9.5px] text-on-surface-variant/80">
                  <span
                    className={cn(
                      temp != null && temp >= 75
                        ? "font-semibold text-destructive-on-surface"
                        : temp != null && temp >= 72
                          ? "font-semibold text-warning-on-surface"
                          : undefined,
                    )}
                  >
                    {temp != null && temp >= 75
                      ? "HIGH · THROTTLE RISK"
                      : temp != null && temp >= 72
                        ? "THERMAL ALERT"
                        : temp != null && temp >= 65
                          ? "WARM"
                          : "NORMAL"}
                  </span>
                  <span>85°C MAX</span>
                </div>
              </div>
            </div>
          </div>

          {/* Modem & Hardware Footer Pair */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-lg border border-[#06B6D4]/25 bg-[#0F1726]/90 px-3.5 py-2">
              <div className="text-[10px] font-semibold tracking-[0.08em] text-on-surface-variant uppercase">
                Modem
              </div>
              <div className="mt-0.5 truncate text-xs font-semibold text-foreground">
                {modemName}
              </div>
            </div>

            <div className="rounded-lg border border-[#7C3AED]/25 bg-[#0F1726]/90 px-3.5 py-2">
              <div className="text-[10px] font-semibold tracking-[0.08em] text-on-surface-variant uppercase">
                Hardware
              </div>
              <div className="mt-0.5 truncate text-xs font-semibold text-foreground">
                Netgear Orbi LBR20
              </div>
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}

export default HardwareConsole;
