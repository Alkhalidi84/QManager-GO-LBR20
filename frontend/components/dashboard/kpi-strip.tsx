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

  const lteBand = data?.lte?.band || carriers[0]?.band || "—";
  const rsrp =
    data?.lte?.rsrp != null ? `${data.lte.rsrp} dBm` : "—";
  const sinr =
    data?.lte?.sinr != null ? `SINR ${data.lte.sinr} dB` : "Serving cell";

  const temp =
    data?.device?.temperature != null ? `${data.device.temperature}°C` : "—";
  const model = data?.device?.model ? `Quectel ${data.device.model}` : "Quectel EG18-EA";

  const pubIpVal = publicIp || data?.network?.wan_ipv4 || "—";
  const gwSub = lanGateway ? `LAN ${lanGateway}` : "WAN Interface";

  const items: KpiItem[] = [
    {
      id: "network",
      label: caLabel,
      value: totalBw > 0 ? `${totalBw} MHz` : "Active",
      sub: carriers.length > 0 ? carriers.map((c) => c.band).join(" + ") : "Cellular Link",
      icon: "cell_tower",
      accent: "text-[#A78BFA] border-[#7C3AED]/45 bg-[#7C3AED]/15",
      glow: "hover:border-[#7C3AED]/55",
    },
    {
      id: "sim",
      label: simSlot,
      value: carrierName,
      sub: data?.network?.apn ? `APN: ${data.network.apn}` : "Registered",
      icon: "sim_card",
      accent: "text-[#22D3EE] border-[#06B6D4]/45 bg-[#06B6D4]/15",
      glow: "hover:border-[#06B6D4]/55",
    },
    {
      id: "signal",
      label: `Signal ${lteBand}`,
      value: rsrp,
      sub: sinr,
      icon: "signal_cellular_alt",
      accent: "text-[#34D399] border-[#10B981]/45 bg-[#10B981]/15",
      glow: "hover:border-[#10B981]/55",
    },
    {
      id: "temp",
      label: "Core Temp",
      value: temp,
      sub: model,
      icon: "thermostat",
      accent: "text-[#FBBF24] border-[#F59E0B]/45 bg-[#F59E0B]/15",
      glow: "hover:border-[#F59E0B]/55",
    },
    {
      id: "ip",
      label: "Public IP",
      value: pubIpVal,
      sub: gwSub,
      icon: "public",
      accent: "text-[#60A5FA] border-[#3B82F6]/45 bg-[#3B82F6]/15",
      glow: "hover:border-[#3B82F6]/55",
    },
  ];

  if (isLoading && !data) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 @4xl/main:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-[74px] w-full rounded-tile" />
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
            "obsidian-glass-panel flex flex-row items-center gap-3 rounded-tile border border-border/80 bg-card/90 px-3.5 py-3 shadow-none transition-colors",
            item.glow,
          )}
        >
          <div
            className={cn(
              "flex size-10 shrink-0 items-center justify-center rounded-lg border",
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
