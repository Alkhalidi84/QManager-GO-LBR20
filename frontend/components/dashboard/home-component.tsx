"use client";

import React from "react";
import { useTranslation } from "react-i18next";
import { Banner } from "@/components/ui/banner";
import { useModemStatus } from "@/hooks/use-modem-status";
import { useAboutDevice } from "@/hooks/use-about-device";
import { BAND, PAGE_GRID } from "./shapes";
import { DashboardPageHeader } from "./page-header";
import { DashboardStatusRail } from "./status-rail";
import { DashboardKpiStrip } from "./kpi-strip";
import { HardwareConsole } from "./hardware-console";
import DeviceStatus from "./device-status";
import { SignalStatusCard } from "./signal-status-card";
import { buildSignalRows } from "./signal-rows";
import CarrierAggregationComponent from "./carrier-aggregation";
import RecentActivitiesComponent from "./recent-activities";
import DeviceMetricsComponent from "./device-metrics";
import dynamic from "next/dynamic";
import { SignalHistorySkeleton } from "./signal-history-skeleton";
import { LiveLatencySkeleton } from "./live-latency-skeleton";

const SignalHistoryComponent = dynamic(
  () => import("./signal-history").then((mod) => mod.SignalHistoryComponent),
  {
    loading: () => <SignalHistorySkeleton />,
  },
);

const LiveLatencyComponent = dynamic(
  () => import("./live-latency"),
  {
    loading: () => <LiveLatencySkeleton />,
  },
);

const DEFAULT_POLL_MS = 2000;
const POLL_BUFFER_MS = 250;
const BELOW_FOLD_DEFER_MS = 250;

const HomeComponent = () => {
  const { t } = useTranslation("dashboard");
  const [pollInterval, setPollInterval] = React.useState<number>(DEFAULT_POLL_MS);
  const [belowFoldReady, setBelowFoldReady] = React.useState<boolean>(false);
  const { data, isLoading, isStale, receivedAtMs, error } = useModemStatus({
    pollInterval,
  });
  const { data: aboutDevice } = useAboutDevice();

  React.useEffect(() => {
    const timer = window.setTimeout(() => setBelowFoldReady(true), BELOW_FOLD_DEFER_MS);
    return () => window.clearTimeout(timer);
  }, []);

  const daemonIntervalSec = data?.connectivity?.history_interval_sec;
  React.useEffect(() => {
    if (!daemonIntervalSec || daemonIntervalSec <= 0) return;
    const next = daemonIntervalSec * 1000 + POLL_BUFFER_MS;
    setPollInterval((prev) => (prev === next ? prev : next));
  }, [daemonIntervalSec]);

  const networkType = data?.network?.type ?? "";
  const carrierComponents = data?.network?.carrier_components ?? [];
  const pccLte = carrierComponents.find(
    (c) => c.technology === "LTE" && c.type === "PCC",
  );
  const qengBwMap: Record<number, number> = { 0: 1.4, 1: 3, 2: 5, 3: 10, 4: 15, 5: 20 };
  const primaryLteBwMhz =
    pccLte?.bandwidth_mhz && pccLte.bandwidth_mhz > 0
      ? pccLte.bandwidth_mhz
      : data?.lte?.bandwidth != null
        ? (qengBwMap[data.lte.bandwidth] ?? null)
        : null;

  return (
    <div
      className={PAGE_GRID}
      aria-live="polite"
      aria-atomic="false"
    >
      {error && !isLoading && (
        <Banner
          role="stale"
          title={t("alert.modem_unreachable")}
          className={BAND.FULL}
        />
      )}

      {/* Row 1: Compact Glowing Cyber-Obsidian Header Banner */}
      <div className={BAND.FULL}>
        <DashboardPageHeader
          uptimeSec={data?.device?.uptime_seconds}
          latencyMs={data?.connectivity?.latency_ms ?? null}
          lteCategory={data?.device?.lte_category}
          rail={
            <DashboardStatusRail
              data={data?.network ?? null}
              connectivity={data?.connectivity ?? null}
              modemReachable={data?.modem_reachable ?? false}
              isLoading={isLoading}
              isStale={isStale}
            />
          }
        />
      </div>

      {/* Row 2: 5-Card Compact KPI Strip (ImmortalWrt-style instant overview) */}
      <div className={BAND.FULL}>
        <DashboardKpiStrip
          data={data ?? null}
          lanGateway={aboutDevice?.network.lan_gateway}
          publicIp={aboutDevice?.network.public_ipv4}
          isLoading={isLoading}
        />
      </div>

      {/* Row 3: 3D Obsidian Carbon Hardware Console (Orbi LBR20 + Quectel EG18-EA) */}
      <div className={BAND.FULL}>
        <HardwareConsole
          data={data ?? null}
          lanGateway={aboutDevice?.network.lan_gateway}
          isLoading={isLoading}
        />
      </div>

      {/* Row 4: Full-Width Zero-Gap Carrier Aggregation */}
      <div className={BAND.FULL}>
        <CarrierAggregationComponent
          carriers={carrierComponents}
          networkType={networkType}
          isLoading={isLoading}
          isStale={isStale}
          receivedAtMs={receivedAtMs}
        />
      </div>

      {/* Row 5: Equal-Height Signal Status + Compact Device Information */}
      <div className={BAND.PAIR}>
        <div className="grid grid-cols-1 gap-4">
          {networkType !== "5G-SA" && (
            <div className={BAND.STRETCH}>
              <SignalStatusCard
                family="lte"
                isLoading={isLoading}
                carriers={carrierComponents}
                cellIdentity={{
                  enodebId: data?.lte?.enodeb_id,
                  sectorId: data?.lte?.sector_id,
                  cellId: data?.lte?.cell_id,
                  tac: data?.lte?.tac,
                  is3g: data?.network?.type === "WCDMA" || data?.network?.type === "GSM",
                }}
                channelBw={{
                  bandwidthMhz:
                    primaryLteBwMhz && primaryLteBwMhz > 0
                      ? primaryLteBwMhz
                      : data?.network?.type === "WCDMA"
                        ? 5
                        : primaryLteBwMhz,
                  band: data?.lte?.band,
                  lteCategory:
                    data?.network?.type === "WCDMA"
                      ? "3G UMTS"
                      : data?.network?.type === "GSM"
                        ? "2G GSM"
                        : data?.device?.lte_category || "LTE-A Cat 18",
                }}
                {...buildSignalRows("lte", data?.lte ?? null, t, data?.network?.type)}
              />
            </div>
          )}
          {networkType.includes("5G") && (
            <div className={BAND.STRETCH}>
              <SignalStatusCard
                family="nr"
                isLoading={isLoading}
                {...buildSignalRows("nr", data?.nr ?? null, t)}
              />
            </div>
          )}
        </div>

        <div className={BAND.STRETCH}>
          <DeviceStatus
            data={data?.device ?? null}
            isLoading={isLoading}
            modemReachable={data?.modem_reachable ?? false}
            lanGateway={aboutDevice?.network.lan_gateway}
            publicIp={aboutDevice?.network.public_ipv4}
            acceleration={aboutDevice?.acceleration}
          />
        </div>
      </div>

      {/* Row 6: Balanced 2-Column Device Metrics + Live Latency (Deferred 250ms for instant first paint) */}
      <div className={BAND.PAIR}>
        <div className={BAND.STRETCH}>
          {belowFoldReady ? (
            <DeviceMetricsComponent
              deviceData={data?.device ?? null}
              lteData={data?.lte ?? null}
              nrData={data?.nr ?? null}
              connectivity={data?.connectivity ?? null}
              isLoading={isLoading}
              modemReachable={data?.modem_reachable ?? false}
            />
          ) : (
            <LiveLatencySkeleton />
          )}
        </div>
        <div className={BAND.STRETCH}>
          {belowFoldReady ? (
            <LiveLatencyComponent
              connectivity={data?.connectivity ?? null}
              isLoading={isLoading}
            />
          ) : (
            <LiveLatencySkeleton />
          )}
        </div>
      </div>

      {/* Row 7: Full-Width Signal Quality Monitor */}
      <div className={BAND.FULL}>
        {belowFoldReady ? <SignalHistoryComponent /> : <SignalHistorySkeleton />}
      </div>

      {/* Row 8: Compact Recent Activities Footer Strip */}
      <div className={BAND.FULL}>
        {belowFoldReady ? <RecentActivitiesComponent modemStatus={data} /> : null}
      </div>
    </div>
  );
};

export default HomeComponent;
