"use client";

import * as React from "react";
import { I18nextProvider } from "react-i18next";
import type { i18n as I18nInstance } from "i18next";
import { toast } from "sonner";
import {
  createI18nSync,
  LANG_STORAGE_KEY,
  resolveInitialLanguage,
} from "@/lib/i18n/config";
import { isRtl } from "@/lib/i18n/available-languages";
import { loadDownloadedPack } from "@/lib/i18n/runtime-pack";

// Client-only, lazy i18next boot. The instance is created inside useEffect so it
// never runs during SSR/prerender — mandatory for the static export (see
// lib/i18n/config.ts). Children render behind a one-tick init guard; bundled
// init is effectively synchronous (no network), so there is no meaningful flash.
export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [instance, setInstance] = React.useState<I18nInstance | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    const i18n = createI18nSync();
    applyHtmlAttributes(i18n.language);
    i18n.on("languageChanged", (lng: string) => {
      applyHtmlAttributes(lng);
      try {
        localStorage.setItem(LANG_STORAGE_KEY, lng);
      } catch {
        // localStorage may be unavailable in private mode — ignore
      }
    });
    setInstance(i18n);

    const { pendingDownloaded } = resolveInitialLanguage();
    if (pendingDownloaded) {
      loadDownloadedPack(i18n, pendingDownloaded)
        .then((ok) => {
          if (cancelled || ok) return;
          try {
            localStorage.removeItem(LANG_STORAGE_KEY);
          } catch {
            // ignore
          }
          toast.warning(
            `Language pack "${pendingDownloaded}" is unavailable — using English.`,
          );
        })
        .catch(() => {
          /* loadDownloadedPack never rejects */
        });
    }
    return () => {
      cancelled = true;
    };
  }, []);

  if (!instance) {
    return null;
  }

  return <I18nextProvider i18n={instance}>{children}</I18nextProvider>;
}

function applyHtmlAttributes(lng: string): void {
  if (typeof document === "undefined") return;
  document.documentElement.lang = lng;
  document.documentElement.dir = isRtl(lng) ? "rtl" : "ltr";
}
