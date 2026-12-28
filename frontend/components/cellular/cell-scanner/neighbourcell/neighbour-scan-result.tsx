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
import type {
  NeighbourCellResult,
  NeighbourCellType,
} from "@/types/cell-scanner";

import ScanTable from "../scan-table";
import ScanTableNote from "../table-note";
import { NetworkTypeBadge, SignalBadge } from "../signal-badges";
import { PILL_QUIET, TABLE, signalTier } from "../shapes";
import { summariseNeighbours } from "../summaries";

export const NEIGHBOUR_NARROW_HIDDEN: VisibilityState = {
  rsrq: false,
  rssi: false,
  sinr: false,
  cellType: false,
};

export const CELL_TYPE_KEY: Record<NeighbourCellType, string> = {
  intra: "cell_scanner.neighbour.cell_type.intra",
  inter: "cell_scanner.neighbour.cell_type.inter",
  nr5g: "cell_scanner.neighbour.cell_type.nr5g",
};

export type NeighbourColumnCopy = {
  networkType: string;
  cellType: string;
  band: string;
  frequency: string;
  pci: string;
  rsrq: string;
  rssi: string;
  sinr: string;
  signalStrength: string;
};

/** Resolve LTE band from EARFCN if backend omitted `band`. */
export function resolveNeighbourBand(row: NeighbourCellResult): number {
  if (row.band && row.band > 0) return row.band;
  const e = row.frequency;
  if (!e || row.networkType.toUpperCase().startsWith("NR")) return 0;
  if (e >= 0 && e <= 599) return 1;
  if (e >= 600 && e <= 1199) return 2;
  if (e >= 1200 && e <= 1949) return 3;
  if (e >= 1950 && e <= 2399) return 4;
  if (e >= 2400 && e <= 2649) return 5;
  if (e >= 2750 && e <= 3449) return 7;
  if (e >= 3450 && e <= 3799) return 8;
  if (e >= 6150 && e <= 6449) return 20;
  if (e >= 9210 && e <= 9659) return 28;
  if (e >= 9920 && e <= 10359) return 32;
  if (e >= 37750 && e <= 38249) return 38;
  if (e >= 38650 && e <= 39649) return 40;
  if (e >= 39650 && e <= 41589) return 41;
  return 0;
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

function Unreported({ label }: { label: string }) {
  return (
    <span className="text-on-surface-variant" aria-label={label}>
      &mdash;
    </span>
  );
}

export function createNeighbourColumns(
  copy: NeighbourColumnCopy,
  labels: {
    lockCell: string;
    lockUnavailable: string;
    unreported: string;
  },
  format: { signal: (value: number) => string; decibel: (value: number) => string },
  onLockCell?: (cell: NeighbourCellResult) => void,
): ColumnDef<NeighbourCellResult>[] {
  return [
    {
      accessorKey: "networkType",
      header: () => <span>{copy.networkType}</span>,
      cell: ({ row }) => <NetworkTypeBadge type={row.original.networkType} />,
    },
    {
      accessorKey: "cellType",
      header: () => <span>{copy.cellType}</span>,
      cell: ({ row }) => {
        const ct = row.original.cellType;
        if (ct === "intra") {
          return (
            <span className="inline-flex items-center rounded-full border border-[#8B5CF6]/45 bg-[#7C3AED]/16 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#DDD6FE]">
              Intra
            </span>
          );
        }
        if (ct === "inter") {
          return (
            <span className="inline-flex items-center rounded-full border border-[#3B82F6]/40 bg-[#3B82F6]/14 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#93C5FD]">
              Inter
            </span>
          );
        }
        return (
          <span className="inline-flex items-center rounded-full border border-[#10B981]/45 bg-[#10B981]/14 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#6EE7B7]">
            5G NR
          </span>
        );
      },
    },
    {
      id: "band",
      header: () => <span>{copy.band}</span>,
      cell: ({ row }) => {
        const band = resolveNeighbourBand(row.original);
        if (!band) return <Unreported label={labels.unreported} />;
        const isNr = row.original.networkType.toUpperCase().startsWith("NR");
        const bandTag = `${isNr ? "n" : "B"}${band}`;
        const freq = bandFrequencyMhz(isNr ? "NR" : "LTE", bandTag);
        return (
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11.5px] font-semibold whitespace-nowrap",
              bandPillClasses(band),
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
      accessorKey: "frequency",
      filterFn: (row, columnId, filterValue) =>
        String(row.getValue(columnId) ?? "").includes(String(filterValue ?? "").trim()),
      header: ({ column }) => (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        >
          {copy.frequency}
          <MaterialSymbol name="unfold_more" size={16} />
        </Button>
      ),
      cell: ({ row }) =>
        row.original.frequency === 0 ? (
          <Unreported label={labels.unreported} />
        ) : (
          <span className={TABLE.IDENT}>{row.original.frequency}</span>
        ),
    },
    {
      accessorKey: "pci",
      header: () => <span>{copy.pci}</span>,
      cell: ({ row }) =>
        row.original.pci === 0 ? (
          <Unreported label={labels.unreported} />
        ) : (
          <span className={TABLE.IDENT}>{row.original.pci}</span>
        ),
    },
    {
      accessorKey: "rsrq",
      header: () => <span>{copy.rsrq}</span>,
      cell: ({ row }) =>
        row.original.rsrq === null ? (
          <Unreported label={labels.unreported} />
        ) : (
          <span className={TABLE.FIGURE}>
            {format.decibel(row.original.rsrq)}
          </span>
        ),
    },
    {
      accessorKey: "rssi",
      header: () => <span>{copy.rssi}</span>,
      cell: ({ row }) =>
        row.original.rssi === null ? (
          <Unreported label={labels.unreported} />
        ) : (
          <span className={TABLE.FIGURE}>
            {format.signal(row.original.rssi)}
          </span>
        ),
    },
    {
      accessorKey: "sinr",
      header: () => <span>{copy.sinr}</span>,
      cell: ({ row }) =>
        row.original.sinr === null ||
        row.original.sinr === undefined ||
        String(row.original.sinr).trim() === "" ||
        Number.isNaN(Number(row.original.sinr)) ? (
          <Unreported label={labels.unreported} />
        ) : (
          <span className={TABLE.FIGURE}>
            {format.decibel(row.original.sinr)}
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
      cell: ({ row }) => (
        <span className="flex items-center gap-2">
          <MiniSignalBars rsrp={row.original.signalStrength} />
          <SignalBadge strength={row.original.signalStrength} />
          {row.original.signalStrength !== 0 ? (
            <span className={cn(TABLE.FIGURE, "font-semibold")}>
              {format.signal(row.original.signalStrength)}
            </span>
          ) : null}
        </span>
      ),
    },
    {
      id: "actions",
      header: () => <span className="block text-right">Lock</span>,
      enableHiding: false,
      cell: ({ row }) => {
        const lockable =
          row.original.networkType.toUpperCase().startsWith("LTE") &&
          row.original.pci !== 0 &&
          row.original.frequency !== 0;

        return (
          <div className="flex justify-end">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  disabled={!lockable}
                  onClick={() => onLockCell?.(row.original)}
                  aria-label={lockable ? labels.lockCell : labels.lockUnavailable}
                  className="size-8 rounded-lg border-white/12 bg-white/[0.04] text-slate-300 transition hover:border-[#06B6D4]/60 hover:bg-[#06B6D4]/18 hover:text-white disabled:opacity-35"
                >
                  <MaterialSymbol name="lock" size={15} />
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {lockable ? labels.lockCell : labels.lockUnavailable}
              </TooltipContent>
            </Tooltip>
          </div>
        );
      },
    },
  ];
}

export interface NeighbourScanResultViewProps {
  data: NeighbourCellResult[];
  onLockCell?: (cell: NeighbourCellResult) => void;
  onDownload?: () => void;
  downloadLabel?: string;
}

export function NeighbourScanResultView({
  data,
  onLockCell,
  onDownload,
  downloadLabel,
}: NeighbourScanResultViewProps) {
  const { t } = useTranslation("cellular");
  const [selectedBand, setSelectedBand] = React.useState<number | null>(null);

  const uniqueBands = React.useMemo(() => {
    const set = new Set<number>();
    for (const row of data) {
      const b = resolveNeighbourBand(row);
      if (b > 0) set.add(b);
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
        : data.filter((row) => resolveNeighbourBand(row) === selectedBand),
    [data, selectedBand],
  );

  const defaultHidden = React.useMemo<VisibilityState>(() => {
    const hidden: VisibilityState = {};
    if (data.every((r) => r.sinr === null || r.sinr === undefined)) {
      hidden.sinr = false;
    }
    if (data.every((r) => r.rssi === null || r.rssi === undefined)) {
      hidden.rssi = false;
    }
    if (data.every((r) => r.rsrq === null || r.rsrq === undefined)) {
      hidden.rsrq = false;
    }
    return hidden;
  }, [data]);

  const allWcdma = React.useMemo(
    () =>
      data.length > 0 &&
      data.every((r) => {
        const nt = r.networkType.toUpperCase();
        return nt.includes("WCDMA") || nt.includes("UMTS");
      }),
    [data],
  );

  const columnCopy: NeighbourColumnCopy = React.useMemo(
    () => ({
      networkType: t("cell_scanner.columns.network"),
      cellType: t("cell_scanner.neighbour.columns.cell_type"),
      band: t("cell_scanner.columns.band"),
      frequency: allWcdma ? "UARFCN" : t("cell_scanner.neighbour.columns.frequency"),
      pci: allWcdma ? "PSC" : t("cell_scanner.columns.pci"),
      rsrq: allWcdma ? "Ec/Io" : t("cell_scanner.neighbour.columns.rsrq"),
      rssi: t("cell_scanner.neighbour.columns.rssi"),
      sinr: t("cell_scanner.neighbour.columns.sinr"),
      signalStrength: t("cell_scanner.columns.signal"),
    }),
    [allWcdma, t],
  );

  const columns = React.useMemo(
    () =>
      createNeighbourColumns(
        columnCopy,
        {
          lockCell: t("cell_scanner.actions.lock_cell"),
          lockUnavailable: t("cell_scanner.neighbour.actions.lock_lte_only"),
          unreported: t("cell_scanner.neighbour.cells.unreported"),
        },
        {
          signal: (value) => t("cell_scanner.cells.signal", { value }),
          decibel: (value) => t("cell_scanner.neighbour.cells.decibel", { value }),
        },
        onLockCell,
      ),
    [columnCopy, onLockCell, t],
  );

  const tally = React.useMemo(() => {
    const summary = summariseNeighbours(filteredData);
    const items = [
      t("cell_scanner.results.tally_rows", { count: summary.total }),
      t("cell_scanner.neighbour.results.tally_measured", {
        count: summary.measured,
      }),
    ];
    if (summary.channelOnly > 0) {
      items.push(
        t("cell_scanner.neighbour.results.tally_channel_only", {
          count: summary.channelOnly,
        }),
      );
    }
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
          text={t("cell_scanner.neighbour.results.note_channel_only")}
          tally={tally}
        />
      }
      columnLabels={columnCopy}
      filterColumnId="frequency"
      narrowHidden={NEIGHBOUR_NARROW_HIDDEN}
      defaultHidden={defaultHidden}
      toolbarMiddle={bandFilterPills}
      toolbarRight={downloadButton}
      labels={{
        filterPlaceholder: t(
          "cell_scanner.neighbour.results.filter_placeholder",
        ),
        columns: t("cell_scanner.results.columns"),
        previous: t("cell_scanner.results.previous"),
        next: t("cell_scanner.results.next"),
        noMatchTitle: t("cell_scanner.results.no_match_title"),
        noMatchBody: t("cell_scanner.results.no_match_body"),
      }}
    />
  );
}

export default NeighbourScanResultView;
