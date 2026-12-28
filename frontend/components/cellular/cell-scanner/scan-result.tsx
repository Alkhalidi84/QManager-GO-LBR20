"use client";

import * as React from "react";
import { useTranslation } from "react-i18next";
import type { ColumnDef, VisibilityState } from "@tanstack/react-table";

import { Button } from "@/components/ui/button";
import { MaterialSymbol } from "@/components/ui/material-symbol";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { bandFrequencyMhz } from "@/lib/band-frequency";
import { cn } from "@/lib/utils";
import type { CellScanResult } from "@/types/cell-scanner";

import ScanTable from "./scan-table";
import ScanTableNote from "./table-note";
import { NetworkTypeBadge, SignalBadge } from "./signal-badges";
import { PILL_QUIET, TABLE, signalTier } from "./shapes";
import { summariseSweep } from "./summaries";

export const CELL_SCAN_NARROW_HIDDEN: VisibilityState = {
  cellID: false,
  tac: false,
  bandwidth: false,
  rsrq: false,
  earfcn: false,
};

export type CellScanColumnCopy = {
  network: string;
  provider: string;
  band: string;
  earfcn: string;
  pci: string;
  cellID: string;
  tac: string;
  bandwidth: string;
  rsrq: string;
  signalStrength: string;
};

const RELATION_PROVIDERS = new Set(["serving", "intra", "inter", "nr5g"]);

function isRelationMode(rows: CellScanResult[]): boolean {
  return (
    rows.length > 0 &&
    rows.every((r) => RELATION_PROVIDERS.has((r.provider || "").toLowerCase()))
  );
}

function bandPillClasses(band: number): string {
  switch (band) {
    case 3:
      return "border-[#06B6D4]/45 bg-[#06B6D4]/14 text-[#67E8F9]";
    case 41:
      return "border-[#A855F7]/45 bg-[#7C3AED]/18 text-[#DDD6FE]";
    case 1:
      return "border-[#3B82F6]/45 bg-[#3B82F6]/16 text-[#93C5FD]";
    case 7:
    case 38:
    case 40:
      return "border-[#10B981]/45 bg-[#10B981]/14 text-[#6EE7B7]";
    default:
      return "border-white/15 bg-white/6 text-slate-200";
  }
}

function MiniSignalBars({ rsrp }: { rsrp: number }) {
  const tier = signalTier(rsrp);
  const litCount =
    tier === "good" ? (rsrp >= -78 ? 4 : 3) : tier === "fair" ? 2 : tier === "poor" ? 1 : 0;
  const barColor =
    tier === "good"
      ? "bg-[#22C55E] shadow-[0_0_6px_rgba(34,197,94,0.7)]"
      : tier === "fair"
        ? "bg-[#F59E0B] shadow-[0_0_6px_rgba(245,158,11,0.65)]"
        : tier === "poor"
          ? "bg-[#EF4444]"
          : "bg-slate-600";

  return (
    <span
      aria-hidden="true"
      className="inline-flex h-4 items-end gap-[2.5px] pb-[1px]"
    >
      {[5, 8, 11, 14].map((h, i) => (
        <span
          key={h}
          style={{ height: `${h}px` }}
          className={cn(
            "w-[3px] rounded-full transition-colors",
            i < litCount ? barColor : "bg-slate-700/70",
          )}
        />
      ))}
    </span>
  );
}

export function createCellScanColumns(
  copy: CellScanColumnCopy,
  labels: { networkCodes: string; lockCell: string },
  format: { bandwidth: (value: number) => string; signal: (value: number) => string },
  onLockCell?: (cell: CellScanResult) => void,
): ColumnDef<CellScanResult>[] {
  return [
    {
      accessorKey: "networkType",
      header: () => <span>{copy.network}</span>,
      cell: ({ row }) => (
        <NetworkTypeBadge type={row.original.networkType} />
      ),
    },
    {
      accessorKey: "provider",
      header: ({ column }) => (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        >
          {copy.provider}
          <MaterialSymbol name="unfold_more" size={16} />
        </Button>
      ),
      cell: ({ row }) => {
        const raw = (row.original.provider || "").trim();
        const lower = raw.toLowerCase();
        const hasPlmn = row.original.mcc > 0 && row.original.mnc > 0;

        if (row.original.isServing || lower === "serving") {
          return (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#22C55E]/45 bg-[#22C55E]/15 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#86EFAC] shadow-[0_0_10px_rgba(34,197,94,0.2)]">
              <span className="size-1.5 rounded-full bg-[#22C55E] shadow-[0_0_6px_#22C55E]" />
              Serving
            </span>
          );
        }

        if (lower === "intra") {
          return (
            <span className="inline-flex items-center rounded-full border border-[#8B5CF6]/45 bg-[#7C3AED]/16 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#DDD6FE]">
              Intra
            </span>
          );
        }

        if (lower === "inter") {
          return (
            <span className="inline-flex items-center rounded-full border border-[#3B82F6]/40 bg-[#3B82F6]/14 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#93C5FD]">
              Inter
            </span>
          );
        }

        return (
          <span className="flex items-center gap-1">
            <span className="font-semibold">{raw || "—"}</span>
            {hasPlmn ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    className="-m-2 inline-flex p-2"
                    aria-label={labels.networkCodes}
                  >
                    <MaterialSymbol name="info" size={12} />
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  <span className={TABLE.IDENT}>
                    {row.original.mcc} {row.original.mnc}
                  </span>
                </TooltipContent>
              </Tooltip>
            ) : null}
          </span>
        );
      },
    },
    {
      accessorKey: "band",
      header: () => <span>{copy.band}</span>,
      cell: ({ row }) => {
        const isNr = row.original.networkType.toUpperCase().startsWith("NR");
        const prefix = isNr ? "n" : "B";
        const bandTag = `${prefix}${row.original.band}`;
        const freq = bandFrequencyMhz(isNr ? "NR" : "LTE", bandTag);

        return (
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11.5px] font-semibold whitespace-nowrap",
              bandPillClasses(row.original.band),
            )}
          >
            <span>{bandTag}</span>
            {freq !== null ? (
              <span className="opacity-75">· {freq} MHz</span>
            ) : null}
          </span>
        );
      },
    },
    {
      accessorKey: "earfcn",
      header: () => <span>{copy.earfcn}</span>,
      cell: ({ row }) => (
        <span className={TABLE.IDENT}>
          {row.original.earfcn > 0 ? row.original.earfcn : "—"}
        </span>
      ),
    },
    {
      accessorKey: "pci",
      header: () => <span>{copy.pci}</span>,
      cell: ({ row }) => (
        <span className={TABLE.IDENT}>
          {row.original.pci > 0 ? row.original.pci : "—"}
        </span>
      ),
    },
    {
      accessorKey: "rsrq",
      header: () => <span>{copy.rsrq}</span>,
      cell: ({ row }) => (
        <span className={TABLE.FIGURE}>
          {row.original.rsrq !== null && row.original.rsrq !== undefined
            ? `${row.original.rsrq} dB`
            : "—"}
        </span>
      ),
    },
    {
      accessorKey: "bandwidth",
      header: () => <span>{copy.bandwidth}</span>,
      cell: ({ row }) => (
        <span className={TABLE.FIGURE}>
          {row.original.bandwidth > 0
            ? format.bandwidth(row.original.bandwidth)
            : "—"}
        </span>
      ),
    },
    {
      accessorKey: "cellID",
      header: () => <span>{copy.cellID}</span>,
      cell: ({ row }) => (
        <span className={TABLE.IDENT}>
          {row.original.cellID > 0
            ? row.original.cellID.toString(16).toUpperCase()
            : "—"}
        </span>
      ),
    },
    {
      accessorKey: "tac",
      header: () => <span>{copy.tac}</span>,
      cell: ({ row }) => (
        <span className={TABLE.IDENT}>
          {row.original.tac > 0
            ? row.original.tac.toString(16).toUpperCase()
            : "—"}
        </span>
      ),
    },
    {
      accessorKey: "signalStrength",
      header: ({ column }) => (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        >
          {copy.signalStrength}
          <MaterialSymbol name="unfold_more" size={16} />
        </Button>
      ),
      cell: ({ row }) => {
        const extraMetrics: string[] = [];
        const isRowWcdma =
          (row.original.networkType || "").toUpperCase() === "WCDMA";
        if (row.original.rsrq !== null && row.original.rsrq !== undefined) {
          extraMetrics.push(
            `${isRowWcdma ? "Ec/Io" : "RSRQ"} ${row.original.rsrq} dB`,
          );
        }
        if (row.original.rssi !== null && row.original.rssi !== undefined) {
          extraMetrics.push(`RSSI ${row.original.rssi} dBm`);
        }
        if (row.original.sinr !== null && row.original.sinr !== undefined) {
          extraMetrics.push(`SINR ${row.original.sinr} dB`);
        }

        const content = (
          <span className="flex items-center gap-2">
            <MiniSignalBars rsrp={row.original.signalStrength} />
            <SignalBadge strength={row.original.signalStrength} />
            {row.original.signalStrength !== 0 ? (
              <span className={cn(TABLE.FIGURE, "font-semibold")}>
                {format.signal(row.original.signalStrength)}
              </span>
            ) : null}
          </span>
        );

        if (extraMetrics.length === 0) return content;

        return (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex cursor-default">{content}</span>
            </TooltipTrigger>
            <TooltipContent>
              <span className="font-mono text-xs">{extraMetrics.join(" · ")}</span>
            </TooltipContent>
          </Tooltip>
        );
      },
    },
    {
      id: "actions",
      header: () => <span className="block text-right">Lock</span>,
      enableHiding: false,
      cell: ({ row }) => (
        <div className="flex justify-end">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                onClick={() => onLockCell?.(row.original)}
                aria-label={labels.lockCell}
                className="size-8 rounded-lg border-white/12 bg-white/[0.04] text-slate-300 transition hover:border-[#7C3AED]/60 hover:bg-[#7C3AED]/20 hover:text-white"
              >
                <MaterialSymbol name="lock" size={15} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{labels.lockCell}</TooltipContent>
          </Tooltip>
        </div>
      ),
    },
  ];
}

export interface ScanResultViewProps {
  data: CellScanResult[];
  onLockCell?: (cell: CellScanResult) => void;
  onDownload?: () => void;
  downloadLabel?: string;
}

export function ScanResultView({
  data,
  onLockCell,
  onDownload,
  downloadLabel,
}: ScanResultViewProps) {
  const { t } = useTranslation("cellular");
  const [selectedBand, setSelectedBand] = React.useState<number | null>(null);

  const uniqueBands = React.useMemo(() => {
    const set = new Set<number>();
    for (const row of data) {
      if (row.band > 0) set.add(row.band);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [data]);

  React.useEffect(() => {
    if (selectedBand !== null && !uniqueBands.includes(selectedBand)) {
      setSelectedBand(null);
    }
  }, [uniqueBands, selectedBand]);

  const filteredData = React.useMemo(
    () =>
      selectedBand === null
        ? data
        : data.filter((row) => row.band === selectedBand),
    [data, selectedBand],
  );

  const relationMode = React.useMemo(() => isRelationMode(data), [data]);
  const allWcdma = React.useMemo(
    () =>
      data.length > 0 &&
      data.every((r) => (r.networkType || "").toUpperCase() === "WCDMA"),
    [data],
  );

  const defaultHidden = React.useMemo<VisibilityState>(() => {
    const hidden: VisibilityState = {};
    if (data.every((r) => !r.cellID)) hidden.cellID = false;
    if (data.every((r) => !r.tac)) hidden.tac = false;
    if (data.every((r) => !r.bandwidth)) hidden.bandwidth = false;
    if (data.every((r) => r.rsrq === null || r.rsrq === undefined)) {
      hidden.rsrq = false;
    }
    return hidden;
  }, [data]);

  const columnCopy: CellScanColumnCopy = React.useMemo(
    () => ({
      network: t("cell_scanner.columns.network"),
      provider: relationMode ? "Type" : t("cell_scanner.columns.provider"),
      band: t("cell_scanner.columns.band"),
      earfcn: allWcdma ? "UARFCN" : t("cell_scanner.columns.earfcn"),
      pci: allWcdma ? "PSC" : t("cell_scanner.columns.pci"),
      cellID: t("cell_scanner.columns.cell_id"),
      tac: t("cell_scanner.columns.tac"),
      bandwidth: t("cell_scanner.columns.bandwidth"),
      rsrq: allWcdma ? "Ec/Io" : "RSRQ",
      signalStrength: t("cell_scanner.columns.signal"),
    }),
    [t, relationMode, allWcdma],
  );

  const columns = React.useMemo(
    () =>
      createCellScanColumns(
        columnCopy,
        {
          networkCodes: t("cell_scanner.a11y.network_codes"),
          lockCell: t("cell_scanner.actions.lock_cell"),
        },
        {
          bandwidth: (value) => t("cell_scanner.cells.bandwidth", { value }),
          signal: (value) => t("cell_scanner.cells.signal", { value }),
        },
        onLockCell,
      ),
    [columnCopy, onLockCell, t],
  );

  const tally = React.useMemo(() => {
    const summary = summariseSweep(filteredData);
    const items = [
      t("cell_scanner.results.tally_rows", { count: summary.total }),
    ];
    if (summary.tiers.good > 0)
      items.push(t("cell_scanner.results.tally_good", { count: summary.tiers.good }));
    if (summary.tiers.fair > 0)
      items.push(t("cell_scanner.results.tally_fair", { count: summary.tiers.fair }));
    if (summary.tiers.poor > 0)
      items.push(t("cell_scanner.results.tally_poor", { count: summary.tiers.poor }));
    if (summary.tiers.none > 0)
      items.push(t("cell_scanner.results.tally_none", { count: summary.tiers.none }));
    return items;
  }, [filteredData, t]);

  const bandFilterPills =
    uniqueBands.length > 1 ? (
      <>
        <button
          type="button"
          onClick={() => setSelectedBand(null)}
          className={cn(
            "cursor-pointer rounded-pill border px-3 py-1 font-mono text-xs font-semibold transition",
            selectedBand === null
              ? "border-[#7C3AED]/70 bg-gradient-to-r from-[#7C3AED]/85 to-[#3B82F6]/85 text-white shadow-[0_0_14px_rgba(124,58,237,0.35)]"
              : "border-white/12 bg-white/[0.04] text-slate-300 hover:border-white/25 hover:text-white",
          )}
        >
          All
        </button>
        {uniqueBands.map((band) => (
          <button
            key={band}
            type="button"
            onClick={() => setSelectedBand(band === selectedBand ? null : band)}
            className={cn(
              "cursor-pointer rounded-pill border px-3 py-1 font-mono text-xs font-semibold transition",
              selectedBand === band
                ? "border-[#06B6D4]/75 bg-[#06B6D4]/22 text-[#A5F3FC] shadow-[0_0_12px_rgba(6,182,212,0.28)]"
                : "border-white/12 bg-white/[0.04] text-slate-300 hover:border-white/25 hover:text-white",
            )}
          >
            B{band}
          </button>
        ))}
      </>
    ) : null;

  const downloadButton = onDownload ? (
    <Button
      type="button"
      variant="tonal-neutral"
      className={PILL_QUIET}
      onClick={onDownload}
    >
      <MaterialSymbol name="download" size={16} />
      {downloadLabel || t("cell_scanner.run.download")}
    </Button>
  ) : null;

  return (
    <ScanTable
      data={filteredData}
      columns={columns}
      footer={
        <ScanTableNote
          glyph="lock"
          text={t("cell_scanner.results.note_lock")}
          tally={tally}
        />
      }
      columnLabels={columnCopy}
      filterColumnId="provider"
      narrowHidden={CELL_SCAN_NARROW_HIDDEN}
      defaultHidden={defaultHidden}
      toolbarMiddle={bandFilterPills}
      toolbarRight={downloadButton}
      labels={{
        filterPlaceholder: relationMode
          ? "Filter by type..."
          : t("cell_scanner.results.filter_placeholder"),
        columns: t("cell_scanner.results.columns"),
        previous: t("cell_scanner.results.previous"),
        next: t("cell_scanner.results.next"),
        noMatchTitle: t("cell_scanner.results.no_match_title"),
        noMatchBody: t("cell_scanner.results.no_match_body"),
      }}
    />
  );
}

export default ScanResultView;
