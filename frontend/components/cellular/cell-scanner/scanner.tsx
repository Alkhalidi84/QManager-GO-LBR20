"use client";

import * as React from "react";
import { motion } from "motion/react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MaterialSymbol } from "@/components/ui/material-symbol";
import { useCellScanner } from "@/hooks/use-cell-scanner";
import { downloadCSV } from "@/lib/download-csv";
import { staggerItem } from "@/lib/motion";
import type { CellScanResult } from "@/types/cell-scanner";

import LockCellDialog, { type LockCellTarget } from "./lock-cell-dialog";
import RunHero from "./run-hero";
import RunSummary, {
  type SummaryAccent,
  type SummaryTile,
  type SummaryVerdict,
} from "./run-summary";
import ScanResultView from "./scan-result";
import { ScanEmptyState, ScanErrorState } from "./scan-states";
import { ScannerSkeleton } from "./scanner-skeleton";
import SiblingRouteLink from "./sibling-link";
import {
  PILL_ACTION,
  RESULTS_CARD,
  SECTION_HEAD,
  runPosture,
  type SignalTier,
} from "./shapes";
import { summariseSweep } from "./summaries";

function buildCsvRows(results: CellScanResult[]): string[] {
  return results.map((r) =>
    [
      r.networkType,
      `"${(r.provider || "").replace(/"/g, '""')}"`,
      r.mcc,
      r.mnc,
      r.band,
      r.earfcn,
      r.pci,
      r.cellID ? r.cellID.toString(16).toUpperCase() : "",
      r.tac ? r.tac.toString(16).toUpperCase() : "",
      r.bandwidth || "",
      r.signalStrength,
      r.rsrq ?? "",
      r.rssi ?? "",
      r.sinr ?? "",
    ].join(","),
  );
}

const CELL_SCAN_CSV_HEADER =
  "Network,Type/Provider,MCC,MNC,Band,EARFCN,PCI,Cell ID,TAC,Bandwidth (MHz),RSRP (dBm),RSRQ (dB),RSSI (dBm),SINR (dB)";

const POSTURE_COPY = {
  idle: {
    title: "cell_scanner.run.idle_title",
    body: "cell_scanner.run.idle_body",
  },
  scanning: {
    title: "cell_scanner.run.scanning_title",
    body: "cell_scanner.run.scanning_body",
  },
  complete: { title: "cell_scanner.run.complete_title" },
  failed: {
    title: "cell_scanner.run.failed_title",
    body: "cell_scanner.run.failed_body",
  },
} as const;

const NEIGHBOUR_ROUTE = "/cellular/cell-scanner/neighbourcell-scanner";

const VERDICT_COPY = {
  good: {
    key: "cell_scanner.run.verdict_all_good",
    tone: "success",
    glyph: "signal_cellular_3_bar",
  },
  fair: {
    key: "cell_scanner.run.verdict_all_fair",
    tone: "warning",
    glyph: "signal_cellular_2_bar",
  },
  poor: {
    key: "cell_scanner.run.verdict_all_poor",
    tone: "destructive",
    glyph: "signal_cellular_1_bar",
  },
} as const;

const SIGNAL_LABEL_KEY: Record<SignalTier, string> = {
  good: "cell_scanner.signal.good",
  fair: "cell_scanner.signal.fair",
  poor: "cell_scanner.signal.poor",
  none: "cell_scanner.signal.none",
};

function groupOrderRank(provider: string): number {
  const lower = (provider || "").trim().toLowerCase();
  if (lower === "serving") return 0;
  if (lower === "intra") return 1;
  if (lower === "inter") return 2;
  return 3;
}

function groupMeta(
  provider: string,
  fallback: string,
  isStrongest: boolean,
): {
  label: string;
  accent: SummaryAccent;
  tag?: string;
  tagDot?: boolean;
} {
  const lower = (provider || "").trim().toLowerCase();
  if (lower === "serving") {
    return { label: "Serving", accent: "emerald", tag: "Active", tagDot: true };
  }
  if (lower === "intra") {
    return {
      label: "Intra-Freq",
      accent: "blue",
      tag: isStrongest ? "Strongest" : "Same freq",
    };
  }
  if (lower === "inter") {
    return {
      label: "Inter-Freq",
      accent: "violet",
      tag: isStrongest ? "Strongest" : "Other freqs",
    };
  }
  return {
    label: provider || fallback,
    accent: isStrongest ? "emerald" : "violet",
    tag: isStrongest ? "Strongest" : undefined,
  };
}

export function FullScanner() {
  const { t } = useTranslation("cellular");
  const { status, results, error, startScan } = useCellScanner();
  const [lockTarget, setLockTarget] = React.useState<LockCellTarget | null>(
    null,
  );

  const posture = runPosture(status);
  const isScanning = posture === "scanning";
  const hasResults = posture === "complete" && results.length > 0;

  const handleLockCell = React.useCallback((cell: CellScanResult) => {
    setLockTarget({
      kind: cell.networkType.toUpperCase().startsWith("NR") ? "nr_sa" : "lte",
      networkType: cell.networkType,
      pci: cell.pci,
      earfcn: cell.earfcn,
      band: cell.band,
      scs: cell.scs ?? null,
      provider: cell.provider,
    });
  }, []);

  const handleDownload = React.useCallback(() => {
    downloadCSV(
      CELL_SCAN_CSV_HEADER,
      buildCsvRows(results),
      `cell_scan_${new Date().toISOString().slice(0, 10)}.csv`,
    );
  }, [results]);

  const copy = POSTURE_COPY[posture];
  const summary = React.useMemo(() => summariseSweep(results), [results]);

  const allBands = React.useMemo(() => {
    const set = new Set<string>();
    for (const r of results) {
      if (r.band > 0) {
        const prefix = r.networkType.toUpperCase().startsWith("NR") ? "n" : "B";
        set.add(`${prefix}${r.band}`);
      }
    }
    return Array.from(set).sort((a, b) => {
      const na = parseInt(a.slice(1), 10) || 0;
      const nb = parseInt(b.slice(1), 10) || 0;
      return na - nb;
    });
  }, [results]);

  const summaryTiles = React.useMemo<SummaryTile[]>(() => {
    if (!hasResults) return [];

    // Identify best overall measured signal across groups
    let bestOverall: number | null = null;
    for (const g of summary.groups) {
      if (g.best !== null && (bestOverall === null || g.best > bestOverall)) {
        bestOverall = g.best;
      }
    }

    const bestTier: SignalTier =
      summary.tiers.good > 0
        ? "good"
        : summary.tiers.fair > 0
          ? "fair"
          : summary.tiers.poor > 0
            ? "poor"
            : "none";

    // Card 1: Total Cells (cyan left accent)
    const tiles: SummaryTile[] = [
      {
        id: "__total",
        label: t("cell_scanner.run.summary_total_cells"),
        tier: bestTier,
        tierLabel: t(SIGNAL_LABEL_KEY[bestTier]),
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

    // Remaining cards sorted logically: Serving -> Intra-Freq -> Inter-Freq
    const orderedGroups = [...summary.groups].sort(
      (a, b) => groupOrderRank(a.provider) - groupOrderRank(b.provider),
    );

    for (const group of orderedGroups) {
      const isStrongest =
        bestOverall !== null && group.best !== null && group.best === bestOverall;
      const meta = groupMeta(
        group.provider,
        t("cell_scanner.run.summary_provider_unknown"),
        isStrongest,
      );

      tiles.push({
        id: group.provider || "__unnamed",
        label: meta.label,
        tier: group.tier,
        tierLabel: t(SIGNAL_LABEL_KEY[group.tier]),
        count: group.cells,
        bestDbm: group.best,
        bands: group.bands.slice(0, 3),
        tag: meta.tag,
        tagDot: meta.tagDot,
        accent: meta.accent,
        details: [],
      });
    }

    if (summary.overflowProviders > 0) {
      tiles.push({
        id: "__overflow",
        label: t("cell_scanner.run.summary_others", {
          count: summary.overflowProviders,
        }),
        tier: summary.overflowTier,
        tierLabel: t(SIGNAL_LABEL_KEY[summary.overflowTier]),
        count: summary.overflowCells,
        accent: "violet",
        details: [],
      });
    }

    return tiles;
  }, [hasResults, results.length, allBands, summary, t]);

  const verdict = React.useMemo<SummaryVerdict | null>(() => {
    if (results.length === 0) return null;

    if (summary.measured === 0) {
      return {
        tone: "muted",
        glyph: "signal_cellular_off",
        text: t("cell_scanner.run.verdict_no_readings"),
      };
    }

    if (!summary.uniform) return null;

    const spec = VERDICT_COPY[summary.uniform];
    return {
      tone: spec.tone,
      glyph: spec.glyph,
      text: t(spec.key, { count: summary.measured }),
    };
  }, [results.length, summary, t]);

  const usesModemMessage = posture === "failed" && Boolean(error);
  const postureTitle =
    usesModemMessage && error ? error : t(copy.title);

  const postureBody = "body" in copy ? t(copy.body) : null;

  return (
    <>
      <motion.div variants={staggerItem}>
        <RunHero
          posture={posture}
          title={t("cell_scanner.run.title")}
          description={t("cell_scanner.run.description")}
          headerIcon="radar"
          link={
            <SiblingRouteLink
              href={NEIGHBOUR_ROUTE}
              glyph="cell_tower"
              label={t("cell_scanner.run.link_neighbour")}
              blockedReason={
                isScanning ? t("cell_scanner.run.link_blocked") : null
              }
            />
          }
          postureTitle={postureTitle}
          postureTitleIsMachine={usesModemMessage}
          postureBody={postureBody}
          metric={hasResults ? results.length : null}
          idleCollapsed
          hideRail={hasResults}
          summary={
            isScanning || posture === "complete" ? (
              <RunSummary
                isLoading={isScanning}
                tiles={summaryTiles}
                verdict={verdict}
                emptyText={t("cell_scanner.run.summary_empty")}
              />
            ) : null
          }
          actions={
            posture === "failed" ? null : (
              <>
                <Button
                  type="button"
                  onClick={startScan}
                  disabled={isScanning}
                  className={PILL_ACTION}
                >
                  <MaterialSymbol
                    name={isScanning ? "progress_activity" : "radar"}
                    size={18}
                    className={
                      isScanning
                        ? "animate-spin motion-reduce:animate-none"
                        : undefined
                    }
                  />
                  {isScanning
                    ? t("cell_scanner.run.scanning_action")
                    : hasResults
                      ? t("cell_scanner.run.rerun")
                      : t("cell_scanner.run.start")}
                </Button>
              </>
            )
          }
        />
      </motion.div>

      <motion.div variants={staggerItem}>
        <Card className={RESULTS_CARD}>
          <div className={SECTION_HEAD.ROOT}>
            <div className={SECTION_HEAD.TITLES}>
              <h2 className={SECTION_HEAD.TITLE}>
                {t("cell_scanner.results.title")}
              </h2>
              <p className={SECTION_HEAD.DESC}>
                {t("cell_scanner.results.description")}
              </p>
            </div>
          </div>

          {isScanning ? (
            <ScannerSkeleton />
          ) : posture === "failed" ? (
            <ScanErrorState
              title={t("cell_scanner.results.error_title")}
              body={t("cell_scanner.results.error_body")}
              retryLabel={t("cell_scanner.results.error_retry")}
              onRetry={startScan}
            />
          ) : results.length > 0 ? (
            <ScanResultView
              data={results}
              onLockCell={handleLockCell}
              onDownload={handleDownload}
              downloadLabel={t("cell_scanner.run.download")}
            />
          ) : (
            <ScanEmptyState
              title={t("cell_scanner.results.empty_title")}
              body={t("cell_scanner.results.empty_body")}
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

export default FullScanner;
