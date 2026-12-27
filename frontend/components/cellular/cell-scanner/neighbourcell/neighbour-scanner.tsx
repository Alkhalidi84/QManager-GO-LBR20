"use client";

import * as React from "react";
import { motion } from "motion/react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MaterialSymbol } from "@/components/ui/material-symbol";
import { useNeighbourScanner } from "@/hooks/use-neighbour-scanner";
import { downloadCSV } from "@/lib/download-csv";
import { staggerItem } from "@/lib/motion";
import type { NeighbourCellResult } from "@/types/cell-scanner";

import LockCellDialog, { type LockCellTarget } from "../lock-cell-dialog";
import RunHero from "../run-hero";
import RunSummary, {
  type SummaryTile,
  type SummaryVerdict,
} from "../run-summary";
import { ScanEmptyState, ScanErrorState } from "../scan-states";
import { ScannerSkeleton } from "../scanner-skeleton";
import SiblingRouteLink from "../sibling-link";
import {
  PILL_ACTION,
  RESULTS_CARD,
  SECTION_HEAD,
  runPosture,
  type SignalTier,
} from "../shapes";
import { summariseNeighbours } from "../summaries";
import NeighbourScanResultView, {
  CELL_TYPE_KEY,
  resolveNeighbourBand,
} from "./neighbour-scan-result";

function buildCsvRows(results: NeighbourCellResult[]): string[] {
  return results.map((r) =>
    [
      r.networkType,
      r.cellType,
      resolveNeighbourBand(r) || "",
      r.frequency,
      r.pci,
      r.signalStrength,
      r.rsrq ?? "",
      r.rssi ?? "",
      r.sinr ?? "",
    ].join(","),
  );
}

const NEIGHBOUR_CSV_HEADER =
  "Network,Relation,Band,Channel,PCI,Signal (dBm),RSRQ (dB),RSSI (dBm),SINR (dB)";

const POSTURE_COPY = {
  idle: {
    title: "cell_scanner.neighbour.run.idle_title",
    body: "cell_scanner.neighbour.run.idle_body",
  },
  scanning: {
    title: "cell_scanner.neighbour.run.scanning_title",
    body: "cell_scanner.neighbour.run.scanning_body",
  },
  complete: { title: "cell_scanner.neighbour.run.complete_title" },
  failed: {
    title: "cell_scanner.neighbour.run.failed_title",
    body: "cell_scanner.neighbour.run.failed_body",
  },
} as const;

const SWEEP_ROUTE = "/cellular/cell-scanner";

const SIGNAL_LABEL_KEY: Record<SignalTier, string> = {
  good: "cell_scanner.signal.good",
  fair: "cell_scanner.signal.fair",
  poor: "cell_scanner.signal.poor",
  none: "cell_scanner.signal.none",
};

function collectBands(rows: NeighbourCellResult[]): string[] {
  const set = new Set<string>();
  for (const r of rows) {
    const b = resolveNeighbourBand(r);
    if (b > 0) {
      const prefix = r.networkType.toUpperCase().startsWith("NR") ? "n" : "B";
      set.add(`${prefix}${b}`);
    }
  }
  return Array.from(set).sort((a, b) => {
    const na = parseInt(a.slice(1), 10) || 0;
    const nb = parseInt(b.slice(1), 10) || 0;
    return na - nb;
  });
}

function bestSignal(rows: NeighbourCellResult[]): number | null {
  let best: number | null = null;
  for (const r of rows) {
    if (r.signalStrength !== 0 && (best === null || r.signalStrength > best)) {
      best = r.signalStrength;
    }
  }
  return best;
}

export function NeighbourScanner() {
  const { t } = useTranslation("cellular");
  const { status, results, error, startScan } = useNeighbourScanner();
  const [lockTarget, setLockTarget] = React.useState<LockCellTarget | null>(
    null,
  );

  const posture = runPosture(status);
  const isScanning = posture === "scanning";
  const hasResults = posture === "complete" && results.length > 0;

  const handleLockCell = React.useCallback((cell: NeighbourCellResult) => {
    setLockTarget({
      kind: "lte",
      networkType: cell.networkType,
      pci: cell.pci,
      earfcn: cell.frequency,
      band: resolveNeighbourBand(cell) || undefined,
    });
  }, []);

  const handleDownload = React.useCallback(() => {
    downloadCSV(
      NEIGHBOUR_CSV_HEADER,
      buildCsvRows(results),
      `neighbour_cells_${new Date().toISOString().slice(0, 10)}.csv`,
    );
  }, [results]);

  const copy = POSTURE_COPY[posture];
  const summary = React.useMemo(() => summariseNeighbours(results), [results]);

  const summaryTiles = React.useMemo<SummaryTile[]>(() => {
    if (!hasResults) return [];

    const allBands = collectBands(results);
    const tiles: SummaryTile[] = [
      {
        id: "__total",
        label: t("cell_scanner.run.summary_total_cells"),
        tier: summary.tier,
        tierLabel: t(SIGNAL_LABEL_KEY[summary.tier]),
        count: results.length,
        bands: allBands.slice(0, 4),
        tag:
          allBands.length > 0
            ? `${allBands.length} ${allBands.length === 1 ? "Band" : "Bands"}`
            : undefined,
        accent: "cyan",
        details: [],
      },
    ];

    for (const group of summary.groups) {
      const groupRows = results.filter((r) => r.cellType === group.type);
      const groupBands = collectBands(groupRows);
      const groupBest = bestSignal(groupRows);

      tiles.push({
        id: group.type,
        label: t(CELL_TYPE_KEY[group.type]),
        tier: group.tier,
        tierLabel: t(SIGNAL_LABEL_KEY[group.tier]),
        count: group.count,
        bestDbm: groupBest,
        bands: groupBands.slice(0, 3),
        tag:
          group.type === "intra"
            ? "Intra"
            : group.type === "inter"
              ? "Inter"
              : "5G NR",
        accent:
          group.type === "intra"
            ? "blue"
            : group.type === "inter"
              ? "violet"
              : "emerald",
        details: [],
      });
    }

    if (summary.total > 0) {
      const pct = Math.round((summary.measured / summary.total) * 100);
      tiles.push({
        id: "__measured",
        label: "Measured",
        tier: summary.tier,
        tierLabel: t(SIGNAL_LABEL_KEY[summary.tier]),
        count: summary.measured,
        tag: pct === 100 ? "All Active" : `${pct}%`,
        tagDot: pct === 100,
        accent: "emerald",
        details: [],
      });
    }

    return tiles;
  }, [hasResults, results, summary, t]);

  const verdict = React.useMemo<SummaryVerdict | null>(
    () =>
      summary.channelOnly > 0
        ? {
            tone: "muted",
            glyph: "visibility_off",
            text: t("cell_scanner.neighbour.run.verdict_channel_only", {
              count: summary.channelOnly,
            }),
          }
        : null,
    [summary.channelOnly, t],
  );

  const usesModemMessage = posture === "failed" && Boolean(error);
  const postureTitle = usesModemMessage && error ? error : t(copy.title);
  const postureBody = "body" in copy ? t(copy.body) : null;

  return (
    <>
      <motion.div variants={staggerItem}>
        <RunHero
          posture={posture}
          title={t("cell_scanner.neighbour.run.title")}
          description={t("cell_scanner.neighbour.run.description")}
          headerIcon="cell_tower"
          link={
            <SiblingRouteLink
              href={SWEEP_ROUTE}
              glyph="radar"
              label={t("cell_scanner.neighbour.run.link_sweep")}
              blockedReason={
                isScanning ? t("cell_scanner.neighbour.run.link_blocked") : null
              }
            />
          }
          postureTitle={postureTitle}
          postureTitleIsMachine={usesModemMessage}
          postureBody={postureBody}
          metric={hasResults ? results.length : null}
          hideRail={hasResults}
          summary={
            isScanning || posture === "complete" ? (
              <RunSummary
                isLoading={isScanning}
                tiles={summaryTiles}
                verdict={verdict}
                emptyText={t("cell_scanner.neighbour.run.summary_empty")}
              />
            ) : null
          }
          actions={
            <Button
              type="button"
              onClick={startScan}
              disabled={isScanning}
              className={PILL_ACTION}
            >
              <MaterialSymbol
                name={isScanning ? "progress_activity" : "cell_tower"}
                size={18}
                className={
                  isScanning
                    ? "animate-spin motion-reduce:animate-none"
                    : undefined
                }
              />
              {isScanning
                ? t("cell_scanner.neighbour.run.scanning_action")
                : hasResults
                  ? t("cell_scanner.neighbour.run.rerun")
                  : t("cell_scanner.neighbour.run.start")}
            </Button>
          }
        />
      </motion.div>

      <motion.div variants={staggerItem}>
        <Card className={RESULTS_CARD}>
          <div className={SECTION_HEAD.ROOT}>
            <div className={SECTION_HEAD.TITLES}>
              <h2 className={SECTION_HEAD.TITLE}>
                {t("cell_scanner.neighbour.results.title")}
              </h2>
              <p className={SECTION_HEAD.DESC}>
                {t("cell_scanner.neighbour.results.description")}
              </p>
            </div>
          </div>

          {isScanning ? (
            <ScannerSkeleton />
          ) : posture === "failed" ? (
            <ScanErrorState
              title={t("cell_scanner.neighbour.results.error_title")}
              body={t("cell_scanner.results.error_body")}
              retryLabel={t("cell_scanner.neighbour.results.error_retry")}
              onRetry={startScan}
            />
          ) : results.length > 0 ? (
            <NeighbourScanResultView
              data={results}
              onLockCell={handleLockCell}
              onDownload={handleDownload}
              downloadLabel={t("cell_scanner.run.download")}
            />
          ) : (
            <ScanEmptyState
              title={t("cell_scanner.neighbour.results.empty_title")}
              body={t("cell_scanner.neighbour.results.empty_body")}
            />
          )}
        </Card>
      </motion.div>

      <LockCellDialog
        target={lockTarget}
        onOpenChange={(open) => {
          if (!open) setLockTarget(null);
        }}
      />
    </>
  );
}

export default NeighbourScanner;
