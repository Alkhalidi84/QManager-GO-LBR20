"use client";

import React from "react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { ModemStatus } from "@/types/modem-status";

interface HardwareConsoleProps {
  data: ModemStatus | null;
  lanGateway?: string;
  isLoading: boolean;
}

export function HardwareConsole({
  data,
  lanGateway,
  isLoading,
}: HardwareConsoleProps) {
  const reachable = data?.modem_reachable ?? false;
  const network = data?.network ?? null;
  const device = data?.device ?? null;
  const connectivity = data?.connectivity ?? null;
  const carriers = network?.carrier_components ?? [];

  const activeBands = carriers
    .map((c) => c.band)
    .filter((b): b is string => Boolean(b));
  const totalMhz = Math.round(
    carriers.reduce((sum, c) => sum + (c.bandwidth_mhz || 0), 0),
  );
  const caLabel =
    activeBands.length > 0
      ? `${activeBands.join("+")}${totalMhz > 0 ? ` [${totalMhz} MHz]` : ""}`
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
          ? "bg-warning"
          : "bg-success";

  const latencyMs =
    typeof connectivity?.latency_ms === "number" && connectivity.latency_ms >= 0
      ? `${connectivity.latency_ms.toFixed(2)} ms`
      : "—";

  const simActive =
    reachable &&
    network?.service_status !== "sim_error" &&
    network?.service_status !== "no_service";
  const caActive = Boolean(network?.ca_active || activeBands.length > 1);
  const carrierName = network?.carrier || "SIM Ready";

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
      <Card className="obsidian-console-card rounded-hero border border-border/80 p-6">
        <div className="grid grid-cols-1 gap-6 @4xl/main:grid-cols-12">
          <Skeleton className="h-[230px] rounded-tile @4xl/main:col-span-7" />
          <Skeleton className="h-[230px] rounded-tile @4xl/main:col-span-5" />
        </div>
      </Card>
    );
  }

  return (
    <Card className="obsidian-console-card relative overflow-hidden rounded-hero border border-border/80 p-0 shadow-none">
      {/* Top title strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-6 py-4">
        <div className="flex items-center gap-2.5">
          <span className="size-2 rounded-full bg-primary shadow-[0_0_10px_#3B82F6]" />
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            Obsidian Carbon Hardware Console
          </h2>
        </div>
        <div className="flex items-center gap-2 text-xs font-medium text-on-surface-variant">
          <span className="rounded-pill border border-primary/30 bg-primary/10 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-primary-on-surface">
            LTE-A Cat 18
          </span>
          <span className="hidden font-mono text-[11px] sm:inline">
            {device?.firmware || "EG18EAPAR01A11M4G"}
          </span>
        </div>
      </div>

      {/* Main split body */}
      <div className="grid grid-cols-1 @4xl/main:grid-cols-12">
        {/* Left: Netgear Orbi LBR20 + Quectel EG18-EA schematic */}
        <div className="relative flex items-center justify-center overflow-hidden border-b border-border/60 px-4 py-6 @4xl/main:col-span-7 @4xl/main:border-r @4xl/main:border-b-0 @4xl/main:px-6">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_45%,rgba(59,130,246,0.14),transparent_68%)]"
          />
          <svg
            viewBox="0 0 640 250"
            className="relative z-10 h-auto w-full max-w-[610px] select-none"
            role="img"
            aria-label="Netgear Orbi LBR20 and internal Quectel EG18-EA modem schematic"
          >
            <defs>
              <linearGradient id="lbrBody" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#1E293B" />
                <stop offset="55%" stopColor="#0F172A" />
                <stop offset="100%" stopColor="#090D16" />
              </linearGradient>
              <linearGradient id="lbrRim" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#60A5FA" stopOpacity="0.9" />
                <stop offset="50%" stopColor="#3B82F6" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#93C5FD" stopOpacity="0.85" />
              </linearGradient>
              <linearGradient id="chipMetal" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#E2E8F0" />
                <stop offset="50%" stopColor="#CBD5E1" />
                <stop offset="100%" stopColor="#94A3B8" />
              </linearGradient>
              <linearGradient id="traceGlow" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.35" />
                <stop offset="50%" stopColor="#60A5FA" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.7" />
              </linearGradient>
              <filter id="softGlow" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="3" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Subtle technical grid lines */}
            <g stroke="#334155" strokeOpacity="0.22" strokeWidth="1">
              <line x1="250" y1="115" x2="365" y2="115" />
              <line x1="250" y1="126" x2="365" y2="126" />
              <line x1="250" y1="137" x2="365" y2="137" />
              <line x1="250" y1="148" x2="365" y2="148" />
            </g>

            {/* Glowing PCB signal traces connecting LBR20 -> EG18-EA */}
            <g
              fill="none"
              stroke="url(#traceGlow)"
              strokeWidth="1.6"
              strokeLinecap="round"
            >
              <path d="M214 115 H364" />
              <path d="M214 126 H364" />
              <path d="M214 137 H364" />
              <path d="M214 148 H364" />
              <path d="M476 112 H520 L534 98 H560" />
              <path d="M476 126 H548" />
              <path d="M476 140 H522 L536 154 H562" />
              <path d="M412 68 V42 L430 28" />
              <path d="M428 68 V36 L448 24" />
              <path d="M412 186 V210 L394 222" />
              <path d="M430 186 V214 L448 224" />
            </g>

            {/* Trace endpoints */}
            <g fill="#60A5FA" filter="url(#softGlow)">
              <circle cx="560" cy="98" r="2.5" />
              <circle cx="548" cy="126" r="2.5" />
              <circle cx="562" cy="154" r="2.5" />
              <circle cx="430" cy="28" r="2.5" />
              <circle cx="448" cy="24" r="2.5" />
              <circle cx="394" cy="222" r="2.5" />
              <circle cx="448" cy="224" r="2.5" />
            </g>

            {/* Stylized Netgear Orbi LBR20 Cutaway Tower */}
            <g transform="translate(108, 28)">
              {/* Outer shell */}
              <path
                d="M16 32 C16 14, 96 6, 116 20 C128 28, 128 164, 118 182 C104 202, 26 202, 14 184 C4 168, 6 52, 16 32 Z"
                fill="url(#lbrBody)"
                stroke="url(#lbrRim)"
                strokeWidth="2"
              />
              {/* Top oval bezel */}
              <ellipse
                cx="66"
                cy="25"
                rx="46"
                ry="13"
                fill="#0B1220"
                stroke="#60A5FA"
                strokeWidth="1.5"
                strokeOpacity="0.8"
              />
              {/* Cutaway internal cavity */}
              <path
                d="M28 52 C28 42, 102 38, 106 48 L106 164 C106 176, 30 180, 26 166 Z"
                fill="#070B12"
                stroke="#334155"
                strokeWidth="1.2"
              />
              {/* Internal antenna bars */}
              <rect x="40" y="64" width="5" height="44" rx="2.5" fill="#475569" />
              <rect x="52" y="58" width="5" height="50" rx="2.5" fill="#64748B" />
              <rect x="84" y="60" width="5" height="48" rx="2.5" fill="#475569" />
              {/* Internal mini modem module */}
              <rect
                x="56"
                y="94"
                width="34"
                height="36"
                rx="4"
                fill="#1E293B"
                stroke="#60A5FA"
                strokeWidth="1.2"
              />
              <rect x="63" y="101" width="20" height="22" rx="2" fill="#CBD5E1" />
              {/* Rear ports & SIM slot */}
              <rect x="34" y="148" width="14" height="14" rx="2" fill="#1E293B" stroke="#475569" />
              <rect x="52" y="148" width="14" height="14" rx="2" fill="#1E293B" stroke="#475569" />
              <rect x="70" y="148" width="14" height="14" rx="2" fill="#1E293B" stroke="#475569" />
              <rect x="88" y="148" width="10" height="14" rx="2" fill="#C5E028" fillOpacity="0.85" />
            </g>

            {/* Quectel EG18-EA Hardware Chip Centerpiece */}
            <g transform="translate(364, 68)">
              {/* Outer metallic package */}
              <rect
                x="0"
                y="0"
                width="112"
                height="118"
                rx="10"
                fill="#0F172A"
                stroke="#475569"
                strokeWidth="2"
              />
              {/* Top & bottom gold/silver LGA pins */}
              {Array.from({ length: 10 }).map((_, idx) => (
                <React.Fragment key={idx}>
                  <rect
                    x={12 + idx * 9}
                    y="-5"
                    width="4"
                    height="6"
                    rx="1"
                    fill="#94A3B8"
                  />
                  <rect
                    x={12 + idx * 9}
                    y="117"
                    width="4"
                    height="6"
                    rx="1"
                    fill="#94A3B8"
                  />
                  <rect
                    x="-5"
                    y={14 + idx * 9.2}
                    width="6"
                    height="4"
                    rx="1"
                    fill="#94A3B8"
                  />
                  <rect
                    x="111"
                    y={14 + idx * 9.2}
                    width="6"
                    height="4"
                    rx="1"
                    fill="#94A3B8"
                  />
                </React.Fragment>
              ))}
              {/* Brushed metallic shield */}
              <rect
                x="9"
                y="9"
                width="94"
                height="100"
                rx="6"
                fill="url(#chipMetal)"
                stroke="#F8FAFC"
                strokeOpacity="0.4"
                strokeWidth="1"
              />
              {/* Pin 1 dot */}
              <circle cx="18" cy="18" r="2.5" fill="#3B82F6" />
              {/* Chip laser-etched typography */}
              <text
                x="56"
                y="34"
                textAnchor="middle"
                fill="#0F172A"
                fontSize="10.5"
                fontWeight="800"
                letterSpacing="0.1em"
                fontFamily="system-ui, sans-serif"
              >
                QUECTEL
              </text>
              <text
                x="56"
                y="56"
                textAnchor="middle"
                fill="#090D16"
                fontSize="16"
                fontWeight="800"
                fontFamily="monospace"
              >
                EG18-EA
              </text>
              <text
                x="56"
                y="72"
                textAnchor="middle"
                fill="#334155"
                fontSize="8.5"
                fontWeight="700"
                letterSpacing="0.06em"
                fontFamily="monospace"
              >
                4G LTE-A CAT 18
              </text>
              <rect
                x="20"
                y="84"
                width="72"
                height="16"
                rx="3"
                fill="#0F172A"
                fillOpacity="0.1"
              />
              <text
                x="56"
                y="95"
                textAnchor="middle"
                fill="#1E293B"
                fontSize="8"
                fontWeight="700"
                fontFamily="monospace"
              >
                ORBI LBR20
              </text>
            </g>

            {/* Clean Callout Labels */}
            <g
              fill="#CBD5E1"
              fontSize="11.5"
              fontWeight="600"
              fontFamily="system-ui, sans-serif"
            >
              {/* Left: Netgear Orbi LBR20 */}
              <text x="14" y="88" fill="#F1F5F9">
                Netgear
              </text>
              <text x="14" y="103" fill="#94A3B8" fontSize="11">
                Orbi LBR20
              </text>
              <polyline
                points="74,95 94,95 118,112"
                fill="none"
                stroke="#64748B"
                strokeWidth="1"
              />

              {/* Top-center: Antenna Array */}
              <text x="278" y="34" fill="#F1F5F9">
                Antenna Array
              </text>
              <text x="278" y="48" fill="#C5E028" fontSize="10.5" fontFamily="monospace">
                {activeBands.length > 0 ? activeBands.join("/") : "B3/B1/B41"}
              </text>
              <polyline
                points="272,38 256,38 222,78"
                fill="none"
                stroke="#64748B"
                strokeWidth="1"
              />

              {/* Top-right: Internal EG18-EA Mod. */}
              <text x="514" y="42" fill="#F1F5F9">
                Internal
              </text>
              <text x="514" y="56" fill="#94A3B8" fontSize="11">
                EG18-EA Mod.
              </text>
              <polyline
                points="508,46 492,46 474,74"
                fill="none"
                stroke="#64748B"
                strokeWidth="1"
              />

              {/* Bottom: SIM 1 */}
              <text x="272" y="218" fill="#F1F5F9">
                SIM {network?.sim_slot ?? 1}
              </text>
              <text x="272" y="232" fill="#94A3B8" fontSize="11">
                {carrierName}
              </text>
              <polyline
                points="266,222 246,222 204,186"
                fill="none"
                stroke="#64748B"
                strokeWidth="1"
              />
            </g>
          </svg>
        </div>

        {/* Right: Live LED & Hardware Telemetry Panel */}
        <div className="obsidian-carbon-subpanel flex flex-col justify-between gap-3 p-5 @4xl/main:col-span-5">
          {/* Status LED Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-tile border border-border/70 bg-surface-container/70 px-3.5 py-2.5">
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
                <span className="font-mono text-[11px] font-semibold tracking-wider text-foreground/90">
                  {led.label}
                </span>
              </div>
            ))}
          </div>

          {/* Gateway IP & CA Summary */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 @4xl/main:grid-cols-1">
            <div className="rounded-tile border border-border/70 bg-surface-container/65 px-4 py-2.5">
              <div className="text-[10px] font-semibold tracking-[0.08em] text-on-surface-variant uppercase">
                Gateway IP
              </div>
              <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-foreground">
                {lanGateway || "192.168.8.1"}
              </div>
            </div>

            <div className="rounded-tile border border-border/70 bg-surface-container/65 px-4 py-2.5">
              <div className="text-[10px] font-semibold tracking-[0.08em] text-on-surface-variant uppercase">
                Carrier Aggregation
              </div>
              <div className="mt-0.5 truncate font-mono text-sm font-bold text-primary-on-surface">
                {caLabel}
              </div>
            </div>
          </div>

          {/* Ping & Core Temp */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-tile border border-border/70 bg-surface-container/65 px-3.5 py-2.5">
              <div className="text-[10px] font-semibold tracking-[0.08em] text-on-surface-variant uppercase">
                Latency / Ping
              </div>
              <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-foreground">
                {latencyMs}
              </div>
            </div>

            <div className="rounded-tile border border-border/70 bg-surface-container/65 px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold tracking-[0.08em] text-on-surface-variant uppercase">
                  Core Temp
                </span>
                <span
                  className={cn(
                    "font-mono text-sm font-bold tabular-nums",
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
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-pill bg-surface-container-high">
                <div
                  className={cn("h-full rounded-pill transition-all", tempBarClass)}
                  style={{ width: `${tempPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Modem & Hardware Footer Pair */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-tile border border-border/70 bg-surface-container/65 px-3.5 py-2">
              <div className="text-[10px] font-semibold tracking-[0.08em] text-on-surface-variant uppercase">
                Modem
              </div>
              <div className="mt-0.5 truncate text-xs font-semibold text-foreground">
                {modemName}
              </div>
            </div>

            <div className="rounded-tile border border-border/70 bg-surface-container/65 px-3.5 py-2">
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
