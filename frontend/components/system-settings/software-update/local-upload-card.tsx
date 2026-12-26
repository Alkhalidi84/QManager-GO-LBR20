"use client";

import * as React from "react";
import {
  CheckCircle2Icon,
  FileArchiveIcon,
  Loader2Icon,
  UploadCloudIcon,
  AlertTriangleIcon,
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
import { staggerItem } from "@/lib/motion";
import { cn } from "@/lib/utils";

import {
  CARD_DESC,
  CARD_PAD,
  CARD_SHELL,
  CARD_TITLE,
  PILL_ACTION,
  PILL_GLYPH,
} from "./shapes";

type UploadPhase = "idle" | "uploading" | "restarting" | "done" | "error";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function LocalUploadCard(): React.JSX.Element {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [isDragging, setIsDragging] = React.useState(false);
  const [phase, setPhase] = React.useState<UploadPhase>("idle");
  const [statusMessage, setStatusMessage] = React.useState<string>("");
  const [installedPkg, setInstalledPkg] = React.useState<string>("");

  const handleFile = (file: File | null) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (
      !lower.endsWith(".ipk") &&
      !lower.endsWith(".zip") &&
      !lower.endsWith(".tar.gz") &&
      !lower.endsWith(".tgz")
    ) {
      setPhase("error");
      setStatusMessage("Unsupported file. Please select a .ipk, .zip, or .tar.gz package.");
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
    setPhase("idle");
    setStatusMessage("");
  };

  const pollUntilOnline = React.useCallback(async () => {
    const start = Date.now();
    const maxWaitMs = 60000;
    let sawRestart = false;
    // Wait 3s for detached opkg script to begin installing
    await new Promise((r) => setTimeout(r, 3000));
    while (Date.now() - start < maxWaitMs) {
      try {
        const res = await fetch("/cgi-bin/quecmanager/system/update_upload.sh", {
          cache: "no-store",
          credentials: "include",
        });
        if (res.ok) {
          const st = await res.json().catch(() => ({}));
          const status = String(st.status || "");
          if (status.startsWith("failed:")) {
            setPhase("error");
            setStatusMessage(
              st.log
                ? `opkg install failed: ${String(st.log).slice(-280)}`
                : `opkg install exited with ${status}`,
            );
            return;
          }
          if (status === "done" || sawRestart) {
            setPhase("done");
            setStatusMessage("QManager updated and restarted successfully. Reloading...");
            setTimeout(() => {
              window.location.reload();
            }, 1500);
            return;
          }
          if (status === "restarting") {
            sawRestart = true;
            setStatusMessage("Package installed. Restarting QManager service...");
          } else if (status === "installing") {
            setStatusMessage("Installing package via opkg...");
          }
        }
      } catch {
        // Service is restarting right now
        sawRestart = true;
        setStatusMessage("Restarting QManager service...");
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
    setPhase("done");
    setStatusMessage("Update finished. Please hard-refresh (Ctrl+Shift+R) if the page does not reload.");
  }, []);

  const handleInstall = async () => {
    if (!selectedFile) return;
    setPhase("uploading");
    setStatusMessage(`Uploading ${selectedFile.name}...`);

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const res = await fetch("/cgi-bin/quecmanager/system/update_upload.sh", {
        method: "POST",
        body: formData,
        credentials: "include",
      });

      const payload = await res.json().catch(() => ({}));
      if (!res.ok || payload.success === false) {
        setPhase("error");
        setStatusMessage(
          payload.error || payload.message || `Upload failed (HTTP ${res.status})`,
        );
        return;
      }

      setInstalledPkg(payload.package || selectedFile.name);
      setPhase("restarting");
      setStatusMessage(
        `Installing ${payload.package || selectedFile.name} via opkg and restarting QManager (no router reboot)...`,
      );
      void pollUntilOnline();
    } catch (err) {
      setPhase("error");
      setStatusMessage(
        err instanceof Error ? err.message : "Network error while uploading package.",
      );
    }
  };

  const busy = phase === "uploading" || phase === "restarting";

  return (
    <motion.div variants={staggerItem}>
      <Card
        className={cn(
          CARD_SHELL,
          "relative overflow-hidden border-[#06B6D4]/30",
        )}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#06B6D4] via-[#3B82F6] to-[#7C3AED]"
        />
        <CardHeader className={CARD_PAD}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className={CARD_TITLE}>
                Local Package Update (.ipk / .zip / .tar.gz)
              </CardTitle>
              <CardDescription className={CARD_DESC}>
                Upload a compiled QManager .ipk package or GitHub Actions .zip archive directly. Installs via opkg and restarts only QManager without rebooting your router.
              </CardDescription>
            </div>
            <span className="inline-flex items-center rounded-full border border-[#06B6D4]/40 bg-[#06B6D4]/12 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#67E8F9]">
              ImmortalWrt opkg
            </span>
          </div>
        </CardHeader>

        <CardContent className={cn(CARD_PAD, "pt-0 space-y-4")}>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!busy) setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (!busy) {
                handleFile(e.dataTransfer.files?.[0] ?? null);
              }
            }}
            onClick={() => !busy && inputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (!busy && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            className={cn(
              "flex flex-col items-center justify-center gap-2 rounded-tile border border-dashed px-4 py-7 text-center transition-all cursor-pointer",
              isDragging
                ? "border-[#22D3EE] bg-[#06B6D4]/12"
                : "border-[#7C3AED]/35 bg-[#0D131F]/70 hover:border-[#7C3AED]/65 hover:bg-[#131B2C]/80",
              busy && "pointer-events-none opacity-65",
            )}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".ipk,.zip,.tar.gz,.tgz"
              className="hidden"
              onChange={(e) => handleFile(e.target.files?.[0] ?? null)}
            />
            <div className="flex size-11 items-center justify-center rounded-full border border-[#7C3AED]/45 bg-[#7C3AED]/15 text-[#C4B5FD]">
              {selectedFile ? (
                <FileArchiveIcon className="size-5" aria-hidden="true" />
              ) : (
                <UploadCloudIcon className="size-5" aria-hidden="true" />
              )}
            </div>
            {selectedFile ? (
              <>
                <p className="font-mono text-sm font-semibold text-foreground">
                  {selectedFile.name}
                </p>
                <p className="text-xs text-on-surface-variant">
                  {formatBytes(selectedFile.size)} · Click to choose a different file
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-semibold text-foreground">
                  Drop your .ipk, .zip, or .tar.gz package here, or click to browse
                </p>
                <p className="text-xs text-on-surface-variant">
                  Supports GitHub Actions artifact archives directly (up to 64 MB)
                </p>
              </>
            )}
          </div>

          {statusMessage ? (
            <div
              className={cn(
                "flex items-center gap-2.5 rounded-tile border px-3.5 py-2.5 text-xs font-medium",
                phase === "error"
                  ? "border-destructive/45 bg-destructive/12 text-destructive-on-surface"
                  : phase === "done"
                    ? "border-[#10B981]/45 bg-[#10B981]/12 text-[#6EE7B7]"
                    : "border-[#06B6D4]/40 bg-[#06B6D4]/10 text-[#67E8F9]",
              )}
            >
              {phase === "error" ? (
                <AlertTriangleIcon className="size-4 shrink-0" aria-hidden="true" />
              ) : phase === "done" ? (
                <CheckCircle2Icon className="size-4 shrink-0" aria-hidden="true" />
              ) : (
                <Loader2Icon className="size-4 shrink-0 animate-spin" aria-hidden="true" />
              )}
              <span className="min-w-0 flex-1">{statusMessage}</span>
              {installedPkg && phase === "restarting" ? (
                <span className="font-mono text-[11px] opacity-85">{installedPkg}</span>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-on-surface-variant">
              Internet connection and router uptime remain uninterrupted during installation.
            </p>
            <Button
              type="button"
              disabled={!selectedFile || busy}
              onClick={() => void handleInstall()}
              className={PILL_ACTION}
            >
              {busy ? (
                <Loader2Icon className={cn(PILL_GLYPH, "animate-spin")} aria-hidden="true" />
              ) : (
                <UploadCloudIcon className={PILL_GLYPH} aria-hidden="true" />
              )}
              {busy ? "Installing..." : "Upload & Install Package"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </motion.div>
  );
}

export default LocalUploadCard;
