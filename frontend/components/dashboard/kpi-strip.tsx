"use client";

import React from "react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { MaterialSymbol } from "@/components/ui/material-symbol";
import type { MaterialSymbolName } from "@/components/ui/material-symbol-names";
import { cn } from "@/lib/utils";
import type { ModemStatus } from "@/types/modem-status";

interface DashboardKpiStripProps {
  data: ModemStatus | null;
  lanGateway?: string;
  publicIp?: string;
  isLoading: boolean;
}

interface KpiItem {
  id: string;
  label: string;
  value: string;
  sub: string;
  icon: MaterialSymbolName;
  accent: string;
  topBar: string;
  glow: string;
}

export function DashboardKpiStrip({
  data,
  lanGateway,
  publicIp,
  isLoading,
}: DashboardKpiStripProps) {
  const networkType = data?.network?.type ?? "";
  const carriers = data?.network?.carrier_components ?? [];
  const totalBw =
    data?.network?.total_bandwidth_mhz && data.network.total_bandwidth_mhz > 0
      ? data.network.total_bandwidth_mhz
      : carriers.reduce((sum, c) => sum + (c.bandwidth_mhz || 0), 0);

  const caLabel =
    networkType === "5G-SA"
      ? "5G SA"
      : networkType === "5G-NSA"
        ? "5G NSA"
        : data?.network?.ca_active || carriers.length > 1
          ? `4G+ ${carriers.length}CA`
          : networkType || "LTE";

  const simSlot = data?.network?.sim_slot ? `SIM ${data.network.sim_slot}` : "SIM 1";
  const carrierName = data?.network?.carrier || "Searching…";

  const isWcdma = networkType === "WCDMA";
  const isGsm = networkType === "GSM";
  const lteBand = data?.lte?.band || carriers[0]?.band || "—";
  const rsrp =
    data?.lte?.rsrp != null ? `${data.lte.rsrp} dBm` : "—";
  const sinr = isWcdma
    ? data?.lte?.rsrq != null
      ? `Ec/Io ${data.lte.rsrq} dB`
      : "3G WCDMA"
    : isGsm
      ? "2G GSM"
      : data?.lte?.sinr != null
        ? `SINR ${data.lte.sinr} dB`
        : "Serving cell";

  const temp =
    data?.device?.temperature != null ? `${data.device.temperature}°C` : "—";
  const model = data?.device?.model ? `Quectel ${data.device.model}` : "Quectel EG18-EA";

  const pubIpVal = publicIp || data?.network?.wan_ipv4 || "—";
  const gwSub = lanGateway ? `LAN ${lanGateway}` : "WAN Interface";

  const items: KpiItem[] = [
    {
      id: "network",
      label: caLabel,
      value: totalBw > 0 ? `${totalBw} MHz` : isWcdma ? "5 MHz" : "Active",
      sub:
        carriers.length > 0
          ? carriers.map((c) => c.band).join(" + ")
          : isWcdma && lteBand !== "—"
            ? `${lteBand} · 3G UMTS`
            : "Cellular Link",
      icon: "cell_tower",
      accent: "text-[#C4B5FD] border-[#8B5CF6]/55 bg-[#7C3AED]/18 shadow-[0_0_16px_-4px_rgba(139,92,246,0.7)]",
      topBar: "from-[#7C3AED] via-[#A855F7] to-[#6366F1]",
      glow: "hover:border-[#8B5CF6]/60 hover:shadow-[0_12px_28px_-14px_rgba(124,58,237,0.55)]",
    },
    {
      id: "sim",
      label: simSlot,
      value: carrierName,
      sub: data?.network?.apn ? `APN: ${data.network.apn}` : "Registered",
      icon: "sim_card",
      accent: "text-[#67E8F9] border-[#06B6D4]/55 bg-[#06B6D4]/18 shadow-[0_0_16px_-4px_rgba(6,182,212,0.7)]",
      topBar: "from-[#06B6D4] via-[#22D3EE] to-[#3B82F6]",
      glow: "hover:border-[#06B6D4]/60 hover:shadow-[0_12px_28px_-14px_rgba(6,182,212,0.55)]",
    },
    {
      id: "signal",
      label: `Signal ${lteBand}`,
      value: rsrp,
      sub: sinr,
      icon: "signal_cellular_alt",
      accent: "text-[#6EE7B7] border-[#10B981]/55 bg-[#10B981]/18 shadow-[0_0_16px_-4px_rgba(16,185,129,0.7)]",
      topBar: "from-[#10B981] via-[#34D399] to-[#06B6D4]",
      glow: "hover:border-[#10B981]/60 hover:shadow-[0_12px_28px_-14px_rgba(16,185,129,0.55)]",
    },
    {
      id: "temp",
      label: "Core Temp",
      value: temp,
      sub: model,
      icon: "thermostat",
      accent: "text-[#FCD34D] border-[#F59E0B]/55 bg-[#F59E0B]/18 shadow-[0_0_16px_-4px_rgba(245,158,11,0.7)]",
      topBar: "from-[#F59E0B] via-[#FBBF24] to-[#FB923C]",
      glow: "hover:border-[#F59E0B]/60 hover:shadow-[0_12px_28px_-14px_rgba(245,158,11,0.55)]",
    },
    {
      id: "ip",
      label: "Public IP",
      value: pubIpVal,
      sub: gwSub,
      icon: "public",
      accent: "text-[#93C5FD] border-[#3B82F6]/55 bg-[#3B82F6]/18 shadow-[0_0_16px_-4px_rgba(59,130,246,0.7)]",
      topBar: "from-[#3B82F6] via-[#6366F1] to-[#8B5CF6]",
      glow: "hover:border-[#3B82F6]/60 hover:shadow-[0_12px_28px_-14px_rgba(59,130,246,0.55)]",
    },
  ];

  if (isLoading && !data) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 @4xl/main:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-[82px] w-full rounded-tile" />
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 @4xl/main:grid-cols-5">
      {items.map((item) => (
        <Card
          key={item.id}
          className={cn(
            "obsidian-glass-panel relative flex flex-row items-center gap-3 overflow-hidden rounded-tile border border-border/80 bg-card/90 px-3.5 py-3.5 shadow-none transition-all duration-200 hover:-translate-y-0.5",
            item.glow,
          )}
        >
          <div
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r",
              item.topBar,
            )}
          />
          <div
            className={cn(
              "flex size-10 shrink-0 items-center justify-center rounded-full border",
              item.accent,
            )}
          >
            <MaterialSymbol name={item.icon} size={20} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[11px] font-medium tracking-wide text-on-surface-variant">
              {item.label}
            </div>
            <div className="truncate font-mono text-sm font-semibold tabular-nums text-foreground">
              {item.value}
            </div>
            <div className="truncate text-[11px] text-on-surface-variant/85">
              {item.sub}
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}

export default DashboardKpiStrip;
