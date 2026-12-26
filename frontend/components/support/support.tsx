"use client";

import type * as React from "react";
import Link from "next/link";
import {
  ActivityIcon,
  BugIcon,
  ExternalLinkIcon,
  FileTextIcon,
  HardDriveIcon,
  ScrollTextIcon,
  UploadCloudIcon,
} from "lucide-react";
import { motion } from "motion/react";
import { useTranslation } from "react-i18next";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { APP_VERSION } from "@/lib/i18n/app-version";
import { staggerContainer, staggerItem, staggerRowItem, staggerRows } from "@/lib/motion";
import { cn } from "@/lib/utils";

import {
  ACTION_LIST,
  ACTION_ROW,
  CARD_BODY,
  CARD_CELL,
  CARD_DESC,
  CARD_GRID,
  CARD_PAD,
  CARD_SHELL,
  CARD_TITLE,
  FOCUS_RING,
  PAGE_HEAD,
  PAGE_ROOT,
} from "./shapes";

const K = "support";

const GITHUB_REPO = "Alkhalidi84/QManager-GO-LBR20";
const FIRMWARE_REPO = "Alkhalidi84/LBR20-ImmortalWrt";

const LINKS = {
  ISSUES: `https://github.com/${GITHUB_REPO}/issues`,
  ISSUES_LABEL: `github.com/${GITHUB_REPO}/issues`,
  RELEASES: `https://github.com/${GITHUB_REPO}/releases`,
  FIRMWARE: `https://github.com/${FIRMWARE_REPO}`,
  FIRMWARE_LABEL: `github.com/${FIRMWARE_REPO}`,
} as const;

interface ActionRowProps {
  href: string;
  icon: React.ReactNode;
  label: string;
  dest?: string;
  mono?: boolean;
  external?: boolean;
  newTabLabel: string;
}

function ActionRow({
  href,
  icon,
  label,
  dest,
  mono = false,
  external = true,
  newTabLabel,
}: ActionRowProps): React.JSX.Element {
  const inner = (
    <>
      <span className={ACTION_ROW.DISC} aria-hidden="true">
        {icon}
      </span>
      <span className={ACTION_ROW.TEXT}>
        <span className={ACTION_ROW.LABEL}>{label}</span>
        {dest ? (
          <span className={cn(ACTION_ROW.DEST, mono && ACTION_ROW.DEST_MONO)}>
            {dest}
          </span>
        ) : null}
      </span>
      {external ? (
        <>
          <ExternalLinkIcon
            className={ACTION_ROW.EXT}
            aria-hidden="true"
          />
          <span className="sr-only">({newTabLabel})</span>
        </>
      ) : null}
    </>
  );

  if (!external) {
    return (
      <motion.div variants={staggerRowItem}>
        <Link href={href} className={cn(ACTION_ROW.ROOT, FOCUS_RING)}>
          {inner}
        </Link>
      </motion.div>
    );
  }

  return (
    <motion.a
      variants={staggerRowItem}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(ACTION_ROW.ROOT, FOCUS_RING)}
    >
      {inner}
    </motion.a>
  );
}

/**
 * `/support` — project resources and built-in LBR20 maintenance tools.
 */
export function SupportComponent(): React.JSX.Element {
  const { t } = useTranslation("common");
  const newTab = t(`${K}.opens_new_tab`);

  return (
    <motion.div
      className={PAGE_ROOT}
      initial="hidden"
      animate="visible"
      variants={staggerContainer}
    >
      <motion.header variants={staggerItem} className={PAGE_HEAD.ROOT}>
        <div className={PAGE_HEAD.TITLES}>
          <h1 className={PAGE_HEAD.TITLE}>{t(`${K}.page.title`)}</h1>
          <p className={PAGE_HEAD.DESC}>
            Project sources, release history, and built-in LBR20 diagnostic tools.
          </p>
        </div>
      </motion.header>

      <div className={CARD_GRID}>
        <motion.div variants={staggerItem} className={CARD_CELL}>
          <Card className={cn(CARD_SHELL, "relative overflow-hidden")}>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#7C3AED] via-[#A855F7] to-[#06B6D4]"
            />
            <CardHeader className={CARD_PAD}>
              <CardTitle className={CARD_TITLE}>
                Project &amp; Firmware
              </CardTitle>
              <CardDescription className={CARD_DESC}>
                QManager-GO LBR20 Edition by Alkhalidi (@Alkhalidi84).
              </CardDescription>
            </CardHeader>
            <CardContent className={cn(CARD_PAD, CARD_BODY)}>
              <motion.div variants={staggerRows} className={ACTION_LIST}>
                <ActionRow
                  href={LINKS.ISSUES}
                  icon={<BugIcon className={ACTION_ROW.GLYPH} />}
                  label={t(`${K}.help.bug.label`)}
                  dest={LINKS.ISSUES_LABEL}
                  mono
                  newTabLabel={newTab}
                />
                <ActionRow
                  href={LINKS.RELEASES}
                  icon={<FileTextIcon className={ACTION_ROW.GLYPH} />}
                  label={t(`${K}.help.release_notes.label`)}
                  dest={t(`${K}.help.release_notes.dest`, {
                    version: APP_VERSION,
                  })}
                  newTabLabel={newTab}
                />
                <ActionRow
                  href={LINKS.FIRMWARE}
                  icon={<HardDriveIcon className={ACTION_ROW.GLYPH} />}
                  label="LBR20 ImmortalWrt Firmware"
                  dest={LINKS.FIRMWARE_LABEL}
                  mono
                  newTabLabel={newTab}
                />
              </motion.div>
            </CardContent>
          </Card>
        </motion.div>

        <motion.div variants={staggerItem} className={CARD_CELL}>
          <Card className={cn(CARD_SHELL, "relative overflow-hidden")}>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#06B6D4] via-[#10B981] to-[#3B82F6]"
            />
            <CardHeader className={CARD_PAD}>
              <CardTitle className={CARD_TITLE}>
                System Diagnostics &amp; Maintenance
              </CardTitle>
              <CardDescription className={CARD_DESC}>
                Quick access to on-device troubleshooting and local package upgrades.
              </CardDescription>
            </CardHeader>
            <CardContent className={cn(CARD_PAD, CARD_BODY)}>
              <motion.div variants={staggerRows} className={ACTION_LIST}>
                <ActionRow
                  href="/system-settings/system-health-check"
                  icon={<ActivityIcon className={ACTION_ROW.GLYPH} />}
                  label="System Health Check"
                  dest="Verify modem, SIM, DNS, and ImmortalWrt services"
                  external={false}
                  newTabLabel={newTab}
                />
                <ActionRow
                  href="/system-settings/logs"
                  icon={<ScrollTextIcon className={ACTION_ROW.GLYPH} />}
                  label="System & Modem Logs"
                  dest="Inspect live daemon and kernel diagnostics"
                  external={false}
                  newTabLabel={newTab}
                />
                <ActionRow
                  href="/system-settings/software-update"
                  icon={<UploadCloudIcon className={ACTION_ROW.GLYPH} />}
                  label="Local Package Update (.ipk / .zip)"
                  dest="Upgrade QManager directly via opkg without reboot"
                  external={false}
                  newTabLabel={newTab}
                />
              </motion.div>
            </CardContent>
          </Card>
        </motion.div>
      </div>
    </motion.div>
  );
}

export default SupportComponent;
