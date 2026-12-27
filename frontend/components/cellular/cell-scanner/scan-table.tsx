"use client";

import * as React from "react";
import { motion } from "motion/react";
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type ColumnFiltersState,
  type SortingState,
  type VisibilityState,
} from "@tanstack/react-table";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { MaterialSymbol } from "@/components/ui/material-symbol";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { staggerRowItem, staggerRows } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { PAGER, PILL_QUIET, TABLE, TOOLBAR } from "./shapes";

const MotionTableRow = motion.create(TableRow);
const MotionTableBody = motion.create(TableBody);

const NO_NARROW_HIDDEN: VisibilityState = {};
const NARROW_BREAKPOINT = 640;

export interface ScanTableLabels {
  filterPlaceholder: string;
  columns: string;
  previous: string;
  next: string;
  noMatchTitle: string;
  noMatchBody: string;
}

export interface ScanTableProps<TData> {
  data: TData[];
  columns: ColumnDef<TData>[];
  columnLabels: Record<string, string>;
  filterColumnId: string;
  narrowHidden?: VisibilityState;
  /** Initial columns hidden automatically (e.g. all-zero columns); user can still toggle them via Columns menu. */
  defaultHidden?: VisibilityState;
  /** Optional quick-filter pills placed between the search input and right toolbar actions. */
  toolbarMiddle?: React.ReactNode;
  /** Optional extra action buttons placed beside the Columns menu (e.g. Download CSV). */
  toolbarRight?: React.ReactNode;
  labels: ScanTableLabels;
  countLabel?: (filtered: number, total: number) => string;
  footer?: React.ReactNode;
}

export function ScanTable<TData>({
  data,
  columns,
  columnLabels,
  filterColumnId,
  narrowHidden = NO_NARROW_HIDDEN,
  defaultHidden = NO_NARROW_HIDDEN,
  toolbarMiddle,
  toolbarRight,
  labels,
  countLabel,
  footer,
}: ScanTableProps<TData>) {
  const shellRef = React.useRef<HTMLDivElement>(null);
  const [sorting, setSorting] = React.useState<SortingState>([]);
  const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>(
    [],
  );
  const [columnVisibility, setColumnVisibility] =
    React.useState<VisibilityState>(defaultHidden);
  const userToggledRef = React.useRef(false);

  React.useEffect(() => {
    if (!userToggledRef.current) {
      setColumnVisibility(defaultHidden);
    }
  }, [defaultHidden]);

  React.useEffect(() => {
    const el = shellRef.current;
    if (!el || Object.keys(narrowHidden).length === 0) return;

    const observer = new ResizeObserver(([entry]) => {
      const wide = entry.contentRect.width >= NARROW_BREAKPOINT;
      if (userToggledRef.current) return;
      setColumnVisibility(
        wide ? { ...defaultHidden } : { ...defaultHidden, ...narrowHidden },
      );
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [narrowHidden, defaultHidden]);

  const handleVisibilityChange = React.useCallback(
    (updater: VisibilityState | ((old: VisibilityState) => VisibilityState)) => {
      userToggledRef.current = true;
      setColumnVisibility(updater);
    },
    [],
  );

  const table = useReactTable({
    data,
    columns,
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: handleVisibilityChange,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    state: { sorting, columnFilters, columnVisibility },
  });

  const rows = table.getRowModel().rows;
  const filteredCount = table.getFilteredRowModel().rows.length;
  const filterValue =
    (table.getColumn(filterColumnId)?.getFilterValue() as string) ?? "";

  return (
    <div ref={shellRef} className="flex min-w-0 flex-col gap-4">
      <div className={cn(TOOLBAR.ROOT, "flex-wrap items-center gap-2.5")}>
        <Input
          value={filterValue}
          placeholder={labels.filterPlaceholder}
          aria-label={labels.filterPlaceholder}
          onChange={(event) =>
            table.getColumn(filterColumnId)?.setFilterValue(event.target.value)
          }
          className={TOOLBAR.FILTER}
        />

        {toolbarMiddle ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {toolbarMiddle}
          </div>
        ) : null}

        <div className={cn(TOOLBAR.ACTIONS, "ml-auto flex items-center gap-2")}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="tonal-neutral" className={PILL_QUIET}>
                {labels.columns}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {table
                .getAllColumns()
                .filter((column) => column.getCanHide())
                .map((column) => (
                  <DropdownMenuCheckboxItem
                    key={column.id}
                    checked={column.getIsVisible()}
                    onCheckedChange={(value) => column.toggleVisibility(!!value)}
                  >
                    {columnLabels[column.id] ?? column.id}
                  </DropdownMenuCheckboxItem>
                ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {toolbarRight}
        </div>
      </div>

      <div className={TABLE.SHELL}>
        <Table className={TABLE.ROOT}>
          <TableHeader className={TABLE.HEAD}>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header, index) => (
                  <TableHead
                    key={header.id}
                    className={index === 0 ? "ps-4" : undefined}
                  >
                    {header.isPlaceholder
                      ? null
                      : flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>

          <MotionTableBody
            variants={staggerRows}
            initial="hidden"
            animate="visible"
          >
            {rows.length ? (
              rows.map((row, index) => (
                <MotionTableRow
                  key={row.id}
                  variants={staggerRowItem}
                  className={cn(
                    TABLE.ROW,
                    index % 2 === 1 && TABLE.ROW_STRIPE,
                    TABLE.ROW_HOVER,
                  )}
                >
                  {row.getVisibleCells().map((cell, index) => (
                    <TableCell
                      key={cell.id}
                      className={index === 0 ? "ps-4" : undefined}
                    >
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext(),
                      )}
                    </TableCell>
                  ))}
                </MotionTableRow>
              ))
            ) : (
              <TableRow>
                <TableCell
                  colSpan={table.getAllLeafColumns().length}
                  className="h-24 text-center"
                >
                  <span className="text-sm font-semibold">
                    {labels.noMatchTitle}
                  </span>
                  <span className="text-on-surface-variant block text-xs">
                    {labels.noMatchBody}
                  </span>
                </TableCell>
              </TableRow>
            )}
          </MotionTableBody>
        </Table>
      </div>

      {footer}

      {countLabel || table.getPageCount() > 1 ? (
        <div className={PAGER.ROOT}>
          {countLabel ? (
            <span className={TOOLBAR.COUNT} aria-live="polite">
              {countLabel(filteredCount, data.length)}
            </span>
          ) : null}

          {table.getPageCount() > 1 ? (
            <div className={PAGER.ACTIONS}>
              <Button
                type="button"
                variant="tonal-neutral"
                className={PILL_QUIET}
                onClick={() => table.previousPage()}
                disabled={!table.getCanPreviousPage()}
              >
                <MaterialSymbol
                  name="chevron_right"
                  size={16}
                  className={PAGER.BACK_GLYPH}
                />
                {labels.previous}
              </Button>
              <Button
                type="button"
                variant="tonal-neutral"
                className={PILL_QUIET}
                onClick={() => table.nextPage()}
                disabled={!table.getCanNextPage()}
              >
                {labels.next}
                <MaterialSymbol name="chevron_right" size={16} />
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export default ScanTable;
