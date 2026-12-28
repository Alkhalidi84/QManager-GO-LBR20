"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ArrowDownIcon, ArrowUpIcon, EthernetPortIcon, RefreshCcwIcon } from "lucide-react";

import { authFetch } from "@/lib/auth-fetch";
import { Button } from "@/components/ui/button";
import { useSaveFlash } from "@/components/ui/save-button";
import { staggerContainer, staggerItem } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { LinkStateStrip } from "./link-state-strip";
import { SpeedLimitCard } from "./speed-limit-card";
import { PAGE_ROOT, PILL_ACTION } from "./shapes";
import type { EthernetPortStatus, EthernetStatus } from "./types";

const CGI_ENDPOINT = "/cgi-bin/quecmanager/network/ethernet.sh";
const K = "ethernet";

function formatTrafficBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

function formatPortSpeedShort(port: EthernetPortStatus): string {
  if (!port.link_up) return "Disconnected";
  const rate =
    port.speed_mbps >= 1000
      ? `${port.speed_mbps / 1000} Gbps`
      : port.speed_mbps > 0
        ? `${port.speed_mbps} Mbps`
        : "Connected";
  const dup =
    port.duplex && port.duplex !== "unknown"
      ? ` · ${port.duplex.charAt(0).toUpperCase() + port.duplex.slice(1)}`
      : "";
  return `${rate}${dup}`;
}

const EthernetStatusComponent = () => {
  const { t } = useTranslation("common");

  const [status, setStatus] = useState<EthernetStatus | null>(null);
  const [selectedIface, setSelectedIface] = useState<string>("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [pollFailed, setPollFailed] = useState(false);
  const { saved, markSaved } = useSaveFlash();

  const mountedRef = useRef(true);
  const savingRef = useRef(false);
  const selectedIfaceRef = useRef("");

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const buildEndpoint = useCallback((iface?: string) => {
    const target = iface ?? selectedIfaceRef.current;
    return target ? `${CGI_ENDPOINT}?interface=${encodeURIComponent(target)}` : CGI_ENDPOINT;
  }, []);

  // ---------------------------------------------------------------------------
  // Fetch ethernet status
  // ---------------------------------------------------------------------------
  const fetchStatus = useCallback(
    async (silent = false, ifaceOverride?: string) => {
      if (silent && savingRef.current) return;
      if (!silent) setIsLoading(true);

      try {
        const resp = await authFetch(buildEndpoint(ifaceOverride));
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);

        const data = await resp.json();
        if (!mountedRef.current) return;

        if (!data.success) throw new Error("unsuccessful response");

        if (data.interface) {
          selectedIfaceRef.current = data.interface;
          setSelectedIface(data.interface);
        }

        setPollFailed(false);
        setStatus({
          interface: data.interface,
          label: data.label,
          link_status: data.link_status,
          speed: data.speed,
          duplex: data.duplex,
          auto_negotiation: data.auto_negotiation,
          speed_limit: data.speed_limit,
          supports_2500: data.supports_2500,
          interface_present: data.interface_present,
          mtu: data.mtu,
          rx_bytes: data.rx_bytes,
          tx_bytes: data.tx_bytes,
          rx_errors: data.rx_errors,
          tx_errors: data.tx_errors,
          is_dsa_switch: data.is_dsa_switch,
          ports: Array.isArray(data.ports) ? data.ports : undefined,
        });
      } catch {
        if (mountedRef.current) {
          setPollFailed(true);
        }
      } finally {
        if (mountedRef.current && !silent) {
          setIsLoading(false);
        }
      }
    },
    [buildEndpoint],
  );

  useEffect(() => {
    fetchStatus();

    const interval = setInterval(() => {
      fetchStatus(true);
    }, 10000);

    return () => clearInterval(interval);
  }, [fetchStatus]);

  const handleSelectPort = (port: EthernetPortStatus) => {
    if (isSaving || port.interface === selectedIfaceRef.current) return;
    selectedIfaceRef.current = port.interface;
    setSelectedIface(port.interface);
    setStatus((prev) =>
      prev
        ? {
            ...prev,
            interface: port.interface,
            label: port.label,
            link_status: port.link_status,
            speed: port.speed,
            duplex: port.duplex,
            auto_negotiation: port.auto_negotiation,
            speed_limit: port.speed_limit,
            supports_2500: port.supports_2500,
            interface_present: port.interface_present,
            mtu: port.mtu,
            rx_bytes: port.rx_bytes,
            tx_bytes: port.tx_bytes,
            rx_errors: port.rx_errors,
            tx_errors: port.tx_errors,
          }
        : prev,
    );
    void fetchStatus(true, port.interface);
  };

  // ---------------------------------------------------------------------------
  // Set link speed limit
  // ---------------------------------------------------------------------------
  const handleSpeedChange = async (value: string) => {
    const targetIface = selectedIfaceRef.current || status?.interface || "";
    setIsSaving(true);
    savingRef.current = true;
    setStatus((prev) => (prev ? { ...prev, speed_limit: value } : prev));

    const MAX_POLLS = 6;
    const POLL_INTERVAL_MS = 1500;

    const confirmSpeedChange = async (
      requestedValue: string,
      windowSec: number,
    ): Promise<boolean> => {
      await new Promise((resolve) => setTimeout(resolve, windowSec * 1000));

      for (let i = 0; i < MAX_POLLS; i++) {
        if (!mountedRef.current) return false;
        try {
          const pollResp = await authFetch(buildEndpoint(targetIface));
          if (pollResp.ok) {
            const pollData = await pollResp.json();
            if (!mountedRef.current) return false;
            if (
              pollData.success === true &&
              pollData.speed_limit === requestedValue
            ) {
              setStatus({
                interface: pollData.interface,
                label: pollData.label,
                link_status: pollData.link_status,
                speed: pollData.speed,
                duplex: pollData.duplex,
                auto_negotiation: pollData.auto_negotiation,
                speed_limit: pollData.speed_limit,
                supports_2500: pollData.supports_2500,
                interface_present: pollData.interface_present,
                mtu: pollData.mtu,
                rx_bytes: pollData.rx_bytes,
                tx_bytes: pollData.tx_bytes,
                rx_errors: pollData.rx_errors,
                tx_errors: pollData.tx_errors,
                is_dsa_switch: pollData.is_dsa_switch,
                ports: Array.isArray(pollData.ports) ? pollData.ports : undefined,
              });
              setPollFailed(false);
              return true;
            }
          }
        } catch {
          // PHY may still be renegotiating; retry.
        }
        if (i < MAX_POLLS - 1) {
          await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
        }
      }

      if (mountedRef.current) await fetchStatus(false, targetIface);
      return false;
    };

    try {
      const resp = await authFetch(CGI_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          interface: targetIface || undefined,
          speed_limit: value,
        }),
      });

      const data = await resp.json().catch(() => ({}));
      if (!mountedRef.current) return;

      if (!resp.ok || !data.success) {
        toast.error(data.error || data.detail || t(`${K}.settings.toast_error`));
        await fetchStatus(true, targetIface);
        return;
      }

      const windowSec =
        typeof data.disconnect_window_seconds === "number"
          ? data.disconnect_window_seconds
          : 8;

      const confirmed = await confirmSpeedChange(value, windowSec);
      if (!mountedRef.current) return;

      if (confirmed) {
        markSaved();
        toast.success(t(`${K}.settings.toast_success`));
      } else {
        toast.error(t(`${K}.settings.toast_confirm_error`));
      }
    } catch {
      if (mountedRef.current) {
        const confirmed = await confirmSpeedChange(value, 8);
        if (confirmed) {
          markSaved();
          toast.success(t(`${K}.settings.toast_success`));
        } else {
          toast.error(t(`${K}.settings.toast_confirm_error`));
        }
      }
    } finally {
      savingRef.current = false;
      if (mountedRef.current) {
        setIsSaving(false);
      }
    }
  };

  const ports = status?.ports ?? [];
  const activeIface = selectedIface || status?.interface || "";

  return (
    <motion.div
      className={PAGE_ROOT}
      aria-live="polite"
      aria-atomic="false"
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
    >
      <motion.div variants={staggerItem}>
        <div className="flex flex-col gap-5 @3xl/main:flex-row @3xl/main:items-end">
          <div className="flex max-w-[41rem] flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-3xl font-bold tracking-[-0.02em]">
                {t(`${K}.page.title`)}
              </h1>
              {ports.length > 0 ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-400/30 bg-violet-500/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-violet-300">
                  {status?.is_dsa_switch
                    ? `DSA Switch · ${ports.length} Ports`
                    : (status?.label || activeIface.toUpperCase())}
                </span>
              ) : null}
            </div>
            <p className="text-on-surface-variant text-sm leading-relaxed text-pretty">
              {t(`${K}.page.description`)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 @3xl/main:ml-auto">
            <Button
              type="button"
              variant="outline"
              onClick={() => fetchStatus()}
              disabled={isSaving}
              className={PILL_ACTION}
            >
              <RefreshCcwIcon className="size-4" />
              {t(`${K}.header.refresh`)}
            </Button>
          </div>
        </div>
      </motion.div>

      {ports.length > 1 ? (
        <motion.div variants={staggerItem}>
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              Physical Ethernet Ports
            </span>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {ports.map((port) => {
                const isSelected = port.interface === activeIface;
                return (
                  <button
                    key={port.interface}
                    type="button"
                    onClick={() => handleSelectPort(port)}
                    disabled={isSaving}
                    className={cn(
                      "group relative flex items-center justify-between gap-3 rounded-xl border bg-[#0b101d]/85 px-4 py-3 text-left transition-all",
                      "border-l-[3px]",
                      port.link_up
                        ? "border-l-emerald-400"
                        : "border-l-slate-500/60",
                      isSelected
                        ? "border-violet-400/50 bg-[#131a2e]/95 shadow-[0_0_20px_-6px_rgba(124,58,237,0.45)]"
                        : "border-white/10 hover:border-white/20 hover:bg-[#101729]/90",
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={cn(
                          "flex size-10 shrink-0 items-center justify-center rounded-xl border",
                          port.link_up
                            ? "border-emerald-400/30 bg-emerald-500/15 text-emerald-300"
                            : "border-white/10 bg-white/5 text-muted-foreground",
                        )}
                      >
                        <EthernetPortIcon className="size-5" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-foreground">
                            {port.label}
                          </span>
                          <span className="font-mono text-[11px] text-muted-foreground">
                            {port.interface}
                          </span>
                          {isSelected ? (
                            <span className="rounded-full border border-violet-400/40 bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-medium text-violet-300">
                              Selected
                            </span>
                          ) : null}
                        </div>
                        <div
                          className={cn(
                            "mt-0.5 text-xs font-medium",
                            port.link_up ? "text-emerald-300" : "text-muted-foreground",
                          )}
                        >
                          {formatPortSpeedShort(port)}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-1 font-mono text-[11px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1 text-cyan-300/90">
                        <ArrowDownIcon className="size-3" aria-hidden="true" />
                        {formatTrafficBytes(port.rx_bytes)}
                      </span>
                      <span className="inline-flex items-center gap-1 text-violet-300/90">
                        <ArrowUpIcon className="size-3" aria-hidden="true" />
                        {formatTrafficBytes(port.tx_bytes)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </motion.div>
      ) : null}

      <motion.div variants={staggerItem}>
        <LinkStateStrip
          status={status}
          isLoading={isLoading}
          pollFailed={pollFailed}
        />
      </motion.div>

      <motion.div variants={staggerItem}>
        <SpeedLimitCard
          speedLimit={status?.speed_limit ?? ""}
          supports2500={status?.supports_2500 ?? false}
          isSaving={isSaving}
          saved={saved}
          hasStatus={status !== null}
          pollFailed={pollFailed}
          interfacePresent={status?.interface_present !== false}
          interfaceName={status?.interface}
          interfaceLabel={status?.label}
          onSpeedChange={handleSpeedChange}
        />
      </motion.div>
    </motion.div>
  );
};

export default EthernetStatusComponent;
