"use client";

import React from "react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useBandwidth } from "@/hooks/use-bandwidth";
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
  const { currentIface } = useBandwidth();
  const rxBps = currentIface?.current_rx_bps ?? 0;
  const txBps = currentIface?.current_tx_bps ?? 0;
  const rxActive = reachable && rxBps >= 2048;
  const txActive = reachable && txBps >= 2048;
  const rxDurSec = rxBps > 0 ? Math.max(0.65, Math.min(2.4, 2.4 - Math.log10(Math.max(rxBps / 1000, 1)) * 0.45)) : 2.0;
  const txDurSec = txBps > 0 ? Math.max(0.75, Math.min(2.6, 2.6 - Math.log10(Math.max(txBps / 1000, 1)) * 0.45)) : 2.2;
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
          ? "bg-gradient-to-r from-[#22C55E] via-[#C5E028] to-[#F59E0B]"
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
      <Card className="obsidian-console-card rounded-hero border border-border/80 p-5">
        <div className="grid grid-cols-1 gap-5 @4xl/main:grid-cols-12">
          <Skeleton className="h-[250px] rounded-tile @4xl/main:col-span-7" />
          <Skeleton className="h-[250px] rounded-tile @4xl/main:col-span-5" />
        </div>
      </Card>
    );
  }

  return (
    <Card className="obsidian-console-card relative overflow-hidden rounded-hero border border-[#7C3AED]/30 p-0 shadow-[0_18px_40px_-20px_rgba(6,182,212,0.28)]">
      {/* CoreTunnel-matched 2px glowing cyan-to-violet top accent line */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-10 h-[2px] bg-gradient-to-r from-[#06B6D4] via-[#3B82F6] to-[#7C3AED]"
      />
      {/* Top machined header strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-[#0D131F]/80 px-5 py-3">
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

      {/* Main split hardware stage + live telemetry console */}
      <div className="grid grid-cols-1 @4xl/main:grid-cols-12">
        {/* Left: Studio 3D Isometric Hardware Cutaway Render */}
        <div className="relative flex min-h-[215px] items-center justify-center overflow-hidden border-b border-border/70 bg-[#0D1520] @4xl/main:col-span-7 @4xl/main:border-r @4xl/main:border-b-0">
          <div className="relative aspect-[1040/560] w-full max-w-[475px]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/hardware-console-hero.webp"
              alt="Netgear Orbi LBR20 and Quectel EG18-EA Hardware Console"
              className="h-full w-full object-contain object-center select-none"
            />
            {/* Traffic-reactive light pulses riding directly on the original PCB traces */}
            <svg
              aria-hidden="true"
              viewBox="0 0 1040 560"
              className="pointer-events-none absolute inset-0 h-full w-full mix-blend-screen"
              fill="none"
            >
              <defs>
                <filter id="qmPcbGlow" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="2.6" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>
              {/* RX (Download): luminous cyan pulses flowing from EG18-EA chip to Orbi LBR20 */}
              {rxActive && (
                <g filter="url(#qmPcbGlow)" stroke="#22D3EE" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <path
                    d="M522 248 L478 248 L442 284 L366 284"
                    pathLength={100}
                    className="qm-pcb-pulse-rx"
                    style={{ "--qm-pulse-dur": `${rxDurSec.toFixed(2)}s`, animationDelay: "0s" } as React.CSSProperties}
                  />
                  <path
                    d="M532 274 L486 274 L452 308 L368 308"
                    pathLength={100}
                    className="qm-pcb-pulse-rx"
                    style={{ "--qm-pulse-dur": `${(rxDurSec * 1.12).toFixed(2)}s`, animationDelay: "-0.45s" } as React.CSSProperties}
                  />
                  <path
                    d="M538 308 L492 308 L458 342 L370 342"
                    pathLength={100}
                    className="qm-pcb-pulse-rx"
                    style={{ "--qm-pulse-dur": `${(rxDurSec * 0.94).toFixed(2)}s`, animationDelay: "-0.9s" } as React.CSSProperties}
                  />
                  <path
                    d="M548 342 L498 342 L462 372 L374 372"
                    pathLength={100}
                    className="qm-pcb-pulse-rx"
                    style={{ "--qm-pulse-dur": `${(rxDurSec * 1.2).toFixed(2)}s`, animationDelay: "-1.3s" } as React.CSSProperties}
                  />
                </g>
              )}
              {/* TX (Upload): electric violet pulses flowing from Orbi LBR20 to EG18-EA chip */}
              {txActive && (
                <g filter="url(#qmPcbGlow)" stroke="#A855F7" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path
                    d="M366 296 L446 296 L482 260 L528 260"
                    pathLength={100}
                    className="qm-pcb-pulse-tx"
                    style={{ "--qm-pulse-dur": `${txDurSec.toFixed(2)}s`, animationDelay: "-0.2s" } as React.CSSProperties}
                  />
                  <path
                    d="M368 325 L455 325 L490 290 L536 290"
                    pathLength={100}
                    className="qm-pcb-pulse-tx"
                    style={{ "--qm-pulse-dur": `${(txDurSec * 1.15).toFixed(2)}s`, animationDelay: "-0.8s" } as React.CSSProperties}
                  />
                  <path
                    d="M372 356 L460 356 L495 325 L544 325"
                    pathLength={100}
                    className="qm-pcb-pulse-tx"
                    style={{ "--qm-pulse-dur": `${(txDurSec * 1.05).toFixed(2)}s`, animationDelay: "-1.35s" } as React.CSSProperties}
                  />
                </g>
              )}
            </svg>
          </div>
          {/* Subtle obsidian edge vignette for seamless framing */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_58%,rgba(8,12,20,0.72)_100%)]"
          />

          {/* Live floating hardware telemetry badges */}
          <div className="pointer-events-none absolute top-3 left-3.5 flex flex-col gap-0.5 rounded-lg border border-border/60 bg-[#080C14]/75 px-2.5 py-1.5 backdrop-blur-md">
            <span className="text-[11px] font-semibold leading-tight text-foreground">
              Netgear Orbi LBR20
            </span>
            <span className="font-mono text-[10px] text-on-surface-variant">
              IPQ4019 · ImmortalWrt
            </span>
          </div>

          <div className="pointer-events-none absolute top-3 right-3.5 flex flex-col items-end gap-0.5 rounded-lg border border-border/60 bg-[#080C14]/75 px-2.5 py-1.5 backdrop-blur-md">
            <span className="text-[10px] font-semibold tracking-wider text-on-surface-variant uppercase">
              Antenna Array
            </span>
            <span className="font-mono text-[11px] font-bold text-[#C5E028]">
              {activeBands.length > 0 ? activeBands.join(" / ") : "B3 / B1 / B41"}
            </span>
          </div>

          <div className="pointer-events-none absolute bottom-3 left-3.5 flex items-center gap-2 rounded-lg border border-border/60 bg-[#080C14]/80 px-2.5 py-1 backdrop-blur-md">
            <span
              className={cn(
                "size-1.5 rounded-full",
                simActive ? "bg-success shadow-[0_0_6px_#22C55E]" : "bg-destructive",
              )}
            />
            <span className="text-[11px] font-semibold text-foreground">
              SIM {network?.sim_slot ?? 1}
            </span>
            <span className="font-mono text-[11px] text-on-surface-variant">
              {carrierName}
            </span>
          </div>
        </div>

        {/* Right: Carbon-Weave Live LED & Hardware Telemetry Panel */}
        <div className="obsidian-carbon-subpanel flex flex-col justify-between gap-2.5 p-4 @4xl/main:col-span-5">
          {/* Status LED Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/75 bg-[#0D131F]/85 px-3.5 py-2">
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

          {/* Gateway IP & CA Summary */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 @4xl/main:grid-cols-1">
            <div className="rounded-lg border border-[#06B6D4]/35 bg-[#0D131F]/85 px-3.5 py-2 shadow-[inset_0_1px_0_rgba(6,182,212,0.18)]">
              <div className="text-[10px] font-semibold tracking-[0.08em] text-[#67E8F9]/90 uppercase">
                Gateway IP
              </div>
              <div className="mt-0.5 font-mono text-[15px] font-bold tabular-nums text-foreground">
                {lanGateway || "192.168.8.1"}
              </div>
            </div>

            <div className="rounded-lg border border-[#7C3AED]/40 bg-[#0D131F]/85 px-3.5 py-2 shadow-[inset_0_1px_0_rgba(124,58,237,0.22)]">
              <div className="text-[10px] font-semibold tracking-[0.08em] text-[#C4B5FD]/90 uppercase">
                Carrier Aggregation
              </div>
              <div className="mt-0.5 truncate font-mono text-sm font-bold text-[#60A5FA]">
                {caLabel}
              </div>
            </div>
          </div>

          {/* Ping & Core Temp */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-lg border border-[#3B82F6]/35 bg-[#0D131F]/85 px-3.5 py-2">
              <div className="text-[10px] font-semibold tracking-[0.08em] text-[#93C5FD]/90 uppercase">
                Latency / Ping
              </div>
              <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-foreground">
                {latencyMs}
              </div>
            </div>

            <div className="rounded-lg border border-[#F59E0B]/35 bg-[#0D131F]/85 px-3.5 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold tracking-[0.08em] text-[#FCD34D]/90 uppercase">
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
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-pill bg-surface-container-high">
                <div
                  className={cn("h-full rounded-pill transition-all", tempBarClass)}
                  style={{ width: `${tempPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Modem & Hardware Footer Pair */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-lg border border-[#06B6D4]/30 bg-[#0D131F]/85 px-3.5 py-2">
              <div className="text-[10px] font-semibold tracking-[0.08em] text-on-surface-variant uppercase">
                Modem
              </div>
              <div className="mt-0.5 truncate text-xs font-semibold text-foreground">
                {modemName}
              </div>
            </div>

            <div className="rounded-lg border border-[#7C3AED]/30 bg-[#0D131F]/85 px-3.5 py-2">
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
