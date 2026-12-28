"use client";

import * as React from "react";
import {
  CheckCircle2Icon,
  CpuIcon,
  ExternalLinkIcon,
  GitBranchIcon,
  Loader2Icon,
  PackageIcon,
  RefreshCwIcon,
  RotateCwIcon,
  ShieldCheckIcon,
} from "lucide-react";
import { motion } from "motion/react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { authFetch } from "@/lib/auth-fetch";
import { staggerContainer, staggerItem } from "@/lib/motion";
import { cn } from "@/lib/utils";

import LocalUploadCard from "./local-upload-card";
import {
  BAND,
  CARD_DESC,
  CARD_PAD,
  CARD_SHELL,
  CARD_TITLE,
  PAGE_HEAD,
  PAGE_ROOT,
  PILL_ACTION,
  PILL_GLYPH,
  TILE,
} from "./shapes";

const REPO_URL = "https://github.com/Alkhalidi84/QManager-GO-LBR20";
const RELEASES_URL = `${REPO_URL}/releases`;

interface UpdateMeta {
  current_version: string;
  latest_version: string | null;
  update_available: boolean;
}

export function SoftwareUpdate(): React.JSX.Element {
  const [meta, setMeta] = React.useState<UpdateMeta>({
    current_version: "1.3.24",
    latest_version: null,
    update_available: false,
  });
  const [isChecking, setIsChecking] = React.useState(false);
  const [checkError, setCheckError] = React.useState<string | null>(null);
  const [checkedNow, setCheckedNow] = React.useState(false);

  const [isRestarting, setIsRestarting] = React.useState(false);
  const [restartMsg, setRestartMsg] = React.useState<string | null>(null);

  // Instant local read on mount (zero GitHub API latency)
  React.useEffect(() => {
    let active = true;
    authFetch("/cgi-bin/quecmanager/system/update.sh")
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active || !json?.success) return;
        setMeta({
          current_version: String(json.current_version || "1.3.24"),
          latest_version: json.latest_version ? String(json.latest_version) : null,
          update_available: Boolean(json.update_available),
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // On-demand GitHub release check (runs only when user clicks Check GitHub)
  const handleCheckGitHub = React.useCallback(async () => {
    setIsChecking(true);
    setCheckError(null);
    try {
      const res = await authFetch("/cgi-bin/quecmanager/system/update.sh?check=1");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!json?.success) throw new Error(json?.error || "Check failed");
      setMeta({
        current_version: String(json.current_version || meta.current_version),
        latest_version: json.latest_version ? String(json.latest_version) : null,
        update_available: Boolean(json.update_available),
      });
      setCheckedNow(true);
    } catch (err) {
      setCheckError(err instanceof Error ? err.message : "Could not reach GitHub");
    } finally {
      setIsChecking(false);
    }
  }, [meta.current_version]);

  // Restart only QManager daemon (no router reboot, no internet drop)
  const handleRestartService = React.useCallback(async () => {
    setIsRestarting(true);
    setRestartMsg("Restarting QManager service...");
    try {
      const res = await authFetch("/cgi-bin/quecmanager/system/update.sh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restart_service" }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      // Poll until QManager comes back online
      await new Promise((r) => setTimeout(r, 2500));
      const start = Date.now();
      while (Date.now() - start < 30000) {
        try {
          const ping = await fetch("/cgi-bin/quecmanager/system/update.sh", {
            cache: "no-store",
            credentials: "include",
          });
          if (ping.ok) {
            setRestartMsg("QManager is back online. Reloading...");
            setTimeout(() => window.location.reload(), 800);
            return;
          }
        } catch {
          // still restarting
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
      window.location.reload();
    } catch (err) {
      setIsRestarting(false);
      setRestartMsg(
        err instanceof Error ? `Restart failed: ${err.message}` : "Failed to restart service",
      );
    }
  }, []);

  const githubValue = meta.latest_version
    ? meta.latest_version
    : checkError
      ? "Unavailable"
      : "Manual check";
  const githubCaption = checkError
    ? checkError
    : meta.latest_version
      ? meta.update_available
        ? "Newer tag published on GitHub"
        : checkedNow
          ? "Up to date · Checked just now"
          : "Up to date"
      : "Alkhalidi84/QManager-GO-LBR20";

  return (
    <motion.div
      className={PAGE_ROOT}
      initial="hidden"
      animate="visible"
      variants={staggerContainer}
    >
      {/* Header */}
      <motion.div variants={staggerItem} className={PAGE_HEAD.ROOT}>
        <div className={PAGE_HEAD.TITLES}>
          <h1 className={PAGE_HEAD.TITLE}>Software Update</h1>
          <p className={PAGE_HEAD.DESC}>
            Upload compiled .ipk or GitHub Actions .zip packages directly via opkg. Upgrades QManager in seconds without rebooting your router.
          </p>
        </div>
        <div className={PAGE_HEAD.ACTIONS}>
          <Button
            type="button"
            variant="ghost"
            onClick={() => void handleCheckGitHub()}
            disabled={isChecking}
            className={cn(
              PILL_ACTION,
              "bg-surface-container text-on-surface-variant hover:bg-surface-container-high hover:text-foreground",
            )}
          >
            <RefreshCwIcon
              className={cn(PILL_GLYPH, isChecking && "animate-spin")}
              aria-hidden="true"
            />
            {isChecking ? "Checking GitHub..." : "Check GitHub"}
          </Button>
        </div>
      </motion.div>

      {/* Instant 3-Tile Status Band */}
      <motion.div variants={staggerItem} className="flex flex-col gap-2">
        <div className={BAND.HEAD}>
          <span className={BAND.LABEL}>Update status</span>
        </div>
        <div className={TILE.GRID}>
          <div className={cn(TILE.ROOT, TILE.BODY)}>
            <div className={cn(TILE.DISC, "bg-[#3B82F6]/15 text-[#60A5FA]")}>
              <PackageIcon className="size-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] font-semibold tracking-wider text-on-surface-variant uppercase">
                Installed
              </p>
              <p className="truncate font-mono text-xl font-bold text-foreground">
                v{meta.current_version}-lbr20
              </p>
              <p className="truncate text-xs text-on-surface-variant">
                Cyber-Obsidian · ARMv7
              </p>
            </div>
          </div>

          <div className={cn(TILE.ROOT, TILE.BODY)}>
            <div className={cn(TILE.DISC, "bg-[#10B981]/15 text-[#34D399]")}>
              <ShieldCheckIcon className="size-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] font-semibold tracking-wider text-on-surface-variant uppercase">
                Update Engine
              </p>
              <p className="truncate text-xl font-bold text-foreground">
                ImmortalWrt opkg
              </p>
              <p className="truncate text-xs text-on-surface-variant">
                Service restart only · No reboot
              </p>
            </div>
          </div>

          <div className={cn(TILE.ROOT, TILE.BODY)}>
            <div
              className={cn(
                TILE.DISC,
                meta.latest_version && !meta.update_available
                  ? "bg-[#10B981]/15 text-[#34D399]"
                  : "bg-[#7C3AED]/15 text-[#C4B5FD]",
              )}
            >
              {meta.latest_version && !meta.update_available ? (
                <CheckCircle2Icon className="size-5" aria-hidden="true" />
              ) : (
                <GitBranchIcon className="size-5" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] font-semibold tracking-wider text-on-surface-variant uppercase">
                GitHub Release
              </p>
              <p className="truncate font-mono text-xl font-bold text-foreground">
                {githubValue}
              </p>
              <p className="truncate text-xs text-on-surface-variant">
                {githubCaption}
              </p>
            </div>
          </div>
        </div>
      </motion.div>

      {/* Hero Local Package Updater */}
      <LocalUploadCard />

      {/* Build Info & Service Control */}
      <motion.div variants={staggerItem}>
        <Card className={CARD_SHELL}>
          <CardHeader className={CARD_PAD}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className={CARD_TITLE}>Build &amp; Service Control</CardTitle>
                <CardDescription className={CARD_DESC}>
                  Target hardware profile and quick daemon restart without interrupting your router or internet connection.
                </CardDescription>
              </div>
              <Button
                type="button"
                variant="ghost"
                onClick={() => void handleRestartService()}
                disabled={isRestarting}
                className={cn(
                  PILL_ACTION,
                  "border border-white/10 bg-surface-container text-foreground hover:bg-surface-container-high",
                )}
              >
                {isRestarting ? (
                  <Loader2Icon className={cn(PILL_GLYPH, "animate-spin")} aria-hidden="true" />
                ) : (
                  <RotateCwIcon className={PILL_GLYPH} aria-hidden="true" />
                )}
                {isRestarting ? "Restarting..." : "Restart QManager"}
              </Button>
            </div>
          </CardHeader>
          <CardContent className={cn(CARD_PAD, "pt-0 space-y-4")}>
            {restartMsg ? (
              <div className="flex items-center gap-2 rounded-tile border border-[#06B6D4]/35 bg-[#06B6D4]/10 px-3.5 py-2.5 text-xs font-medium text-[#67E8F9]">
                <Loader2Icon
                  className={cn("size-3.5 shrink-0", isRestarting && "animate-spin")}
                  aria-hidden="true"
                />
                <span>{restartMsg}</span>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 @2xl/main:grid-cols-3">
              <div className="flex items-center gap-3 rounded-tile bg-surface-container px-4 py-3">
                <CpuIcon className="size-4 shrink-0 text-[#60A5FA]" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-on-surface-variant">Target Platform</p>
                  <p className="truncate font-mono text-xs font-semibold text-foreground">
                    Orbi LBR20 · ipq40xx (ARMv7)
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-tile bg-surface-container px-4 py-3">
                <PackageIcon className="size-4 shrink-0 text-[#A78BFA]" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-on-surface-variant">Cellular Modem</p>
                  <p className="truncate font-mono text-xs font-semibold text-foreground">
                    Quectel EG18-EA (4G LTE-A)
                  </p>
                </div>
              </div>

              <a
                href={RELEASES_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-3 rounded-tile bg-surface-container px-4 py-3 transition-colors hover:bg-surface-container-high"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-on-surface-variant">GitHub Releases</p>
                  <p className="truncate font-mono text-xs font-semibold text-[#67E8F9]">
                    Alkhalidi84/QManager-GO-LBR20
                  </p>
                </div>
                <ExternalLinkIcon className="size-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
              </a>
            </div>
          </CardContent>
        </Card>
      </motion.div>
    </motion.div>
  );
}

export default SoftwareUpdate;
