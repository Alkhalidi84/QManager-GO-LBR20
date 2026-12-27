"use client";

import * as React from "react";
import { motion } from "motion/react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MaterialSymbol } from "@/components/ui/material-symbol";
import { staggerItem } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { ScanEmptyState } from "../scan-states";
import {
  CALC_HERO,
  FORM,
  PILL_ACTION,
  PILL_QUIET,
  RESULTS_CARD,
  SECTION_HEAD,
} from "../shapes";
import { SiblingRouteLink } from "../sibling-link";
import { BAND_LABEL_KEY, BandTiles } from "./band-tiles";
import {
  type CalcError,
  type CalculationResult,
  type HistoryEntry,
  HISTORY_LIMIT,
  LTE_SPEC,
  MAX_LTE_EARFCN,
  calculateFrequency,
  readHistory,
  toHistoryEntry,
  writeHistory,
} from "./calc-model";
import { CalcReadout, type ReadoutState } from "./calc-readout";
import { HistoryList } from "./history-list";

const ERROR_KEY = {
  empty: "cell_scanner.calculator.error.empty",
  not_a_number: "cell_scanner.calculator.error.not_a_number",
  negative: "cell_scanner.calculator.error.negative",
  auto_gap: "cell_scanner.calculator.error.no_band",
  no_band: "cell_scanner.calculator.error.no_band",
  unexpected: "cell_scanner.calculator.error.unexpected",
} as const;

const LTE_QUICK_PRESETS = [
  { label: "B1 · 500", earfcn: "500" },
  { label: "B3 · 1300", earfcn: "1300" },
  { label: "B7 · 3100", earfcn: "3100" },
  { label: "B41 · 39940", earfcn: "39940" },
] as const;

const FrequencyCalculator = () => {
  const { t } = useTranslation("cellular");

  const [channel, setChannel] = React.useState("");
  const [result, setResult] = React.useState<CalculationResult | null>(null);
  const [error, setError] = React.useState<CalcError | null>(null);
  const [history, setHistory] = React.useState<HistoryEntry[]>([]);

  React.useEffect(() => {
    const saved = readHistory().filter((entry) => entry.networkType === "LTE");
    if (saved.length > 0) setHistory(saved);
  }, []);

  React.useEffect(() => {
    writeHistory(history);
  }, [history]);

  const run = React.useCallback((value: string, record: boolean) => {
    try {
      const outcome = calculateFrequency(value, "lte");

      if ("code" in outcome) {
        setError(outcome);
        setResult(null);
        return;
      }

      setResult(outcome);
      setError(null);

      if (record) {
        const entry = toHistoryEntry(
          outcome,
          new Date().toISOString(),
          `${Date.now()}`,
        );
        setHistory((prev) => [entry, ...prev].slice(0, HISTORY_LIMIT));
      }
    } catch (err) {
      setError({
        code: "unexpected",
        detail: err instanceof Error ? err.message : String(err),
      });
      setResult(null);
    }
  }, []);

  const handleChannelChange = (value: string) => {
    setChannel(value);
    if (error) setError(null);
  };

  const handlePresetClick = (earfcn: string) => {
    setChannel(earfcn);
    run(earfcn, true);
  };

  const errorText = error
    ? t(ERROR_KEY[error.code], {
        value: channel,
        message: error.detail ?? "",
        low: MAX_LTE_EARFCN + 1,
        high: MAX_LTE_EARFCN,
      })
    : null;

  const readout: ReadoutState = React.useMemo(() => {
    if (error) return { kind: "failed" };
    if (!result) return { kind: "idle" };

    const primary = result.bands[0] ?? null;
    const single = result.bands.length === 1 ? primary : null;

    return {
      kind: "result",
      figure: result.frequency,
      unit: t("cell_scanner.calculator.units.mhz_short"),
      channelLabel: t("cell_scanner.calculator.readout.channel_lte", {
        value: result.channel,
      }),
      bandLabel: single
        ? t(BAND_LABEL_KEY.LTE, { band: single.band })
        : primary
          ? t(BAND_LABEL_KEY.LTE, { band: primary.band })
          : null,
      bandName: single ? single.name : primary ? primary.name : null,
      duplexType: single ? single.duplexType : primary ? primary.duplexType : null,
      ulFrequency: single ? single.ulFrequency : primary ? primary.ulFrequency : null,
      ulChannel: single ? single.ulChannel : primary ? primary.ulChannel : null,
      caption: single
        ? null
        : t("cell_scanner.calculator.readout.several_bands", {
            count: result.bands.length,
          }),
    };
  }, [result, error, t]);

  const specNote = t("cell_scanner.calculator.result.method", {
    spec: LTE_SPEC,
  });

  return (
    <>
      <motion.div variants={staggerItem}>
        <Card className={CALC_HERO}>
          <div className={SECTION_HEAD.ROOT}>
            <div className="flex min-w-0 items-start gap-3.5">
              <span
                className="mt-0.5 flex h-10 w-10 flex-none items-center justify-center rounded-xl border border-cyan-400/25 bg-cyan-500/10 text-cyan-300 shadow-[0_0_20px_-6px_rgba(34,211,238,0.45)]"
                aria-hidden="true"
              >
                <MaterialSymbol name="graphic_eq" size={22} />
              </span>
              <div className={SECTION_HEAD.TITLES}>
                <h2 className={SECTION_HEAD.TITLE}>
                  {t("cell_scanner.calculator.form.title")}
                </h2>
                <p className={SECTION_HEAD.DESC}>
                  {t("cell_scanner.calculator.form.description")}
                </p>
              </div>
            </div>
            <div className={SECTION_HEAD.META}>
              <span className="inline-flex items-center rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold tracking-wide text-emerald-300">
                4G LTE
              </span>
              <SiblingRouteLink
                href="/cellular/cell-scanner"
                glyph="radar"
                label={t("cell_scanner.calculator.page.sibling")}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 items-stretch gap-5 @3xl/section:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
            <div className="flex flex-col justify-between gap-4">
              <div className={FORM.FIELD}>
                <Label htmlFor="earfcn">
                  {t("cell_scanner.calculator.form.label_lte")}
                </Label>
                <div className={FORM.ROW}>
                  <Input
                    id="earfcn"
                    type="number"
                    inputMode="numeric"
                    className={FORM.INPUT}
                    placeholder={t("cell_scanner.calculator.form.placeholder")}
                    value={channel}
                    onChange={(e) => handleChannelChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") run(channel, true);
                    }}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? "earfcn-error" : undefined}
                  />
                  <Button
                    type="button"
                    onClick={() => run(channel, true)}
                    className={PILL_ACTION}
                  >
                    {t("cell_scanner.calculator.form.submit")}
                  </Button>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <span className="me-1 text-xs font-medium text-on-surface-variant">
                    Quick presets:
                  </span>
                  {LTE_QUICK_PRESETS.map((preset) => {
                    const active = channel.trim() === preset.earfcn && result?.channel === Number(preset.earfcn);
                    return (
                      <button
                        key={preset.earfcn}
                        type="button"
                        onClick={() => handlePresetClick(preset.earfcn)}
                        className={cn(
                          "inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors",
                          active
                            ? "border-cyan-400/45 bg-cyan-500/15 text-cyan-200"
                            : "border-white/10 bg-white/[0.03] text-on-surface-variant hover:border-white/20 hover:bg-white/[0.07] hover:text-on-surface",
                        )}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {errorText ? (
                <p id="earfcn-error" role="alert" className={FORM.ERROR}>
                  <MaterialSymbol
                    name="error"
                    size={18}
                    filled
                    className="mt-px flex-none"
                  />
                  {errorText}
                </p>
              ) : (
                <div className="flex items-center gap-2 text-xs text-on-surface-variant">
                  <MaterialSymbol
                    name="info"
                    size={16}
                    className="flex-none opacity-75"
                  />
                  <span>{specNote}</span>
                </div>
              )}
            </div>

            <CalcReadout
              state={readout}
              idleTitle={t("cell_scanner.calculator.readout.idle_title")}
              idleBody={t("cell_scanner.calculator.readout.idle_body")}
              failedTitle={t("cell_scanner.calculator.readout.failed_title")}
              failedBody={t("cell_scanner.calculator.readout.failed_body")}
            />
          </div>
        </Card>
      </motion.div>

      <motion.div variants={staggerItem}>
        <Card className={RESULTS_CARD}>
          <div className={SECTION_HEAD.ROOT}>
            <div className={SECTION_HEAD.TITLES}>
              <h2 className={SECTION_HEAD.TITLE}>
                {t("cell_scanner.calculator.result.bands_title")}
              </h2>
              <p className={SECTION_HEAD.DESC}>
                {t("cell_scanner.calculator.result.bands_description")}
              </p>
            </div>
          </div>

          {result ? (
            <BandTiles result={result} />
          ) : (
            <ScanEmptyState
              title={t(
                error
                  ? "cell_scanner.calculator.result.bands_failed_title"
                  : "cell_scanner.calculator.result.bands_empty_title",
              )}
              body={t(
                error
                  ? "cell_scanner.calculator.result.bands_failed_body"
                  : "cell_scanner.calculator.result.bands_empty_body",
              )}
            />
          )}
        </Card>
      </motion.div>

      <motion.div variants={staggerItem}>
        <Card className={RESULTS_CARD}>
          <div className={SECTION_HEAD.ROOT}>
            <div className={SECTION_HEAD.TITLES}>
              <h2 className={SECTION_HEAD.TITLE}>
                {t("cell_scanner.calculator.history.title")}
              </h2>
              <p className={SECTION_HEAD.DESC}>
                {t("cell_scanner.calculator.history.description")}
              </p>
            </div>
            {history.length > 0 ? (
              <div className={SECTION_HEAD.META}>
                <Button
                  type="button"
                  variant="tonal-destructive"
                  className={PILL_QUIET}
                  onClick={() => setHistory([])}
                >
                  <MaterialSymbol name="delete" size={16} />
                  {t("cell_scanner.calculator.history.clear")}
                </Button>
              </div>
            ) : null}
          </div>

          {history.length === 0 ? (
            <ScanEmptyState
              title={t("cell_scanner.calculator.history.empty_title")}
              body={t("cell_scanner.calculator.history.empty_body")}
            />
          ) : (
            <HistoryList
              history={history}
              onDelete={(id) =>
                setHistory((prev) => prev.filter((entry) => entry.id !== id))
              }
            />
          )}
        </Card>
      </motion.div>
    </>
  );
};

export default FrequencyCalculator;
