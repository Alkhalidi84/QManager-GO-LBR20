"use client";

import React from "react";
import { motion } from "motion/react";
import { useTranslation } from "react-i18next";
import { staggerContainer, staggerItem } from "@/lib/motion";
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

const HomeComponent = () => {
  const { t } = useTranslation("dashboard");
  const [pollInterval, setPollInterval] = React.useState<number>(DEFAULT_POLL_MS);
  const { data, isLoading, isStale, receivedAtMs, error } = useModemStatus({
    pollInterval,
  });
  const { data: aboutDevice } = useAboutDevice();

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
    <motion.div
      className={PAGE_GRID}
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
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
      <motion.div className={BAND.FULL} variants={staggerItem}>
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
      </motion.div>

      {/* Row 2: 5-Card Compact KPI Strip (ImmortalWrt-style instant overview) */}
      <motion.div className={BAND.FULL} variants={staggerItem}>
        <DashboardKpiStrip
          data={data ?? null}
          lanGateway={aboutDevice?.network.lan_gateway}
          publicIp={aboutDevice?.network.public_ipv4}
          isLoading={isLoading}
        />
      </motion.div>

      {/* Row 3: 3D Obsidian Carbon Hardware Console (Orbi LBR20 + Quectel EG18-EA) */}
      <motion.div className={BAND.FULL} variants={staggerItem}>
        <HardwareConsole
          data={data ?? null}
          lanGateway={aboutDevice?.network.lan_gateway}
          isLoading={isLoading}
        />
      </motion.div>

      {/* Row 4: Full-Width Zero-Gap Carrier Aggregation */}
      <motion.div className={BAND.FULL} variants={staggerItem}>
        <CarrierAggregationComponent
          carriers={carrierComponents}
          networkType={networkType}
          isLoading={isLoading}
          isStale={isStale}
          receivedAtMs={receivedAtMs}
        />
      </motion.div>

      {/* Row 5: Equal-Height Signal Status + Compact Device Information */}
      <motion.div className={BAND.PAIR} variants={staggerContainer}>
        <motion.div variants={staggerContainer} className="grid grid-cols-1 gap-4">
          {networkType !== "5G-SA" && (
            <motion.div variants={staggerItem} className={BAND.STRETCH}>
              <SignalStatusCard
                family="lte"
                isLoading={isLoading}
                carriers={carrierComponents}
                cellIdentity={{
                  enodebId: data?.lte?.enodeb_id,
                  sectorId: data?.lte?.sector_id,
                  cellId: data?.lte?.cell_id,
                  tac: data?.lte?.tac,
                }}
                channelBw={{
                  bandwidthMhz: primaryLteBwMhz,
                  band: data?.lte?.band,
                  lteCategory: data?.device?.lte_category || "LTE-A Cat 18",
                }}
                {...buildSignalRows("lte", data?.lte ?? null, t)}
              />
            </motion.div>
          )}
          {networkType !== "LTE" && (
            <motion.div variants={staggerItem} className={BAND.STRETCH}>
              <SignalStatusCard
                family="nr"
                isLoading={isLoading}
                {...buildSignalRows("nr", data?.nr ?? null, t)}
              />
            </motion.div>
          )}
        </motion.div>

        <motion.div variants={staggerItem} className={BAND.STRETCH}>
          <DeviceStatus
            data={data?.device ?? null}
            isLoading={isLoading}
            modemReachable={data?.modem_reachable ?? false}
            lanGateway={aboutDevice?.network.lan_gateway}
            publicIp={aboutDevice?.network.public_ipv4}
            acceleration={aboutDevice?.acceleration}
          />
        </motion.div>
      </motion.div>

      {/* Row 6: Balanced 2-Column Device Metrics + Live Latency (Zero Dead Space) */}
      <motion.div className={BAND.PAIR} variants={staggerContainer}>
        <motion.div variants={staggerItem} className={BAND.STRETCH}>
          <DeviceMetricsComponent
            deviceData={data?.device ?? null}
            lteData={data?.lte ?? null}
            nrData={data?.nr ?? null}
            connectivity={data?.connectivity ?? null}
            isLoading={isLoading}
            modemReachable={data?.modem_reachable ?? false}
          />
        </motion.div>
        <motion.div variants={staggerItem} className={BAND.STRETCH}>
          <LiveLatencyComponent
            connectivity={data?.connectivity ?? null}
            isLoading={isLoading}
          />
        </motion.div>
      </motion.div>

      {/* Row 7: Full-Width Signal Quality Monitor */}
      <motion.div className={BAND.FULL} variants={staggerItem}>
        <SignalHistoryComponent />
      </motion.div>

      {/* Row 8: Compact Recent Activities Footer Strip */}
      <motion.div className={BAND.FULL} variants={staggerItem}>
        <RecentActivitiesComponent modemStatus={data} />
      </motion.div>
    </motion.div>
  );
};

export default HomeComponent;
