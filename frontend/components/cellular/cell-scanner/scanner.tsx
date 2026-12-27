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
import { cn } from "@/lib/utils";
import type { CellScanResult } from "@/types/cell-scanner";

import LockCellDialog, { type LockCellTarget } from "./lock-cell-dialog";
import RunHero from "./run-hero";
import RunSummary, { type SummaryTile, type SummaryVerdict } from "./run-summary";
import ScanResultView from "./scan-result";
import { ScanEmptyState, ScanErrorState } from "./scan-states";
import { ScannerSkeleton } from "./scanner-skeleton";
import SiblingRouteLink from "./sibling-link";
import {
  PILL_ACTION,
  POSTURE_GLYPH,
  RESULTS_CARD,
  SECTION_HEAD,
  SUMMARY,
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

function formatGroupLabel(provider: string, fallback: string): string {
  const lower = (provider || "").trim().toLowerCase();
  if (lower === "serving") return "Serving";
  if (lower === "intra") return "Intra-Freq";
  if (lower === "inter") return "Inter-Freq";
  return provider || fallback;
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

  const totalCellsTile = hasResults ? (
    <div
      className={cn(
        SUMMARY.TILE,
        "relative overflow-hidden border border-[#06B6D4]/30 bg-[#111722]/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_12px_26px_-18px_rgba(2,6,23,0.85)]",
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#06B6D4] via-[#3B82F6] to-[#7C3AED] opacity-90"
      />
      <span className="relative flex size-12 shrink-0 items-center justify-center rounded-xl border border-[#22D3EE]/35 bg-[#06B6D4]/14 text-[#38BDF8] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
        <MaterialSymbol
          name={POSTURE_GLYPH.complete.glyph}
          size={24}
          filled={POSTURE_GLYPH.complete.filled}
        />
      </span>
      <div className={SUMMARY.COPY}>
        <span className={SUMMARY.LABEL}>
          {t("cell_scanner.run.summary_total_cells")}
        </span>
        <span className={SUMMARY.DETAILS}>
          <span className={cn(SUMMARY.DETAIL_FIGURE, "font-semibold text-foreground")}>
            {t("cell_scanner.results.count", { count: results.length })}
          </span>
        </span>
      </div>
    </div>
  ) : null;

  const summary = React.useMemo(() => summariseSweep(results), [results]);

  const summaryTiles = React.useMemo<SummaryTile[]>(() => {
    const tiles: SummaryTile[] = summary.groups.map((group) => ({
      id: group.provider || "__unnamed",
      label: formatGroupLabel(
        group.provider,
        t("cell_scanner.run.summary_provider_unknown"),
      ),
      tier: group.tier,
      tierLabel: t(SIGNAL_LABEL_KEY[group.tier]),
      details: [
        {
          text: t("cell_scanner.results.count", { count: group.cells }),
          voice: "figure" as const,
        },
        ...(group.bands.length > 0
          ? [{ text: group.bands.join(" "), voice: "ident" as const }]
          : []),
        {
          text:
            group.best === null
              ? t("cell_scanner.run.summary_no_reading")
              : t("cell_scanner.run.summary_best", { value: group.best }),
          voice: "figure" as const,
        },
      ],
    }));

    if (summary.overflowProviders > 0) {
      tiles.push({
        id: "__overflow",
        label: t("cell_scanner.run.summary_others", {
          count: summary.overflowProviders,
        }),
        tier: summary.overflowTier,
        tierLabel: t(SIGNAL_LABEL_KEY[summary.overflowTier]),
        details: [
          {
            text: t("cell_scanner.results.count", {
              count: summary.overflowCells,
            }),
            voice: "figure" as const,
          },
        ],
      });
    }

    return tiles;
  }, [summary, t]);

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
                leading={totalCellsTile}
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
