"use client";

import React from "react";
import LoginComponent from "@/components/auth/login-component";
import { LoginLanguagePicker } from "@/components/auth/login-language-picker";
import { ModeToggle } from "@/components/public/mode-toggle";
import OverviewCard from "@/components/public/overview-card";

export function UnifiedAuthShell() {
  const year = new Date().getFullYear();

  return (
    <div className="bg-background relative flex min-h-svh flex-col items-center justify-center p-4 sm:p-7">
      <div className="obsidian-glass-panel bg-card relative w-full max-w-[1040px] overflow-hidden rounded-[28px] border border-border/80 shadow-[var(--shadow-whisper)]">
        {/* Top-right controls inside the unified card */}
        <div className="absolute top-4 right-4 z-20 flex items-center gap-1.5">
          <LoginLanguagePicker />
          <ModeToggle
            size="icon-sm"
            className="border border-border/70 bg-surface-container/80 hover:bg-surface-container-high"
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Left: Live Modem Overview */}
          <div className="border-b border-border/70 lg:col-span-6 lg:border-r lg:border-b-0">
            <OverviewCard embedded />
          </div>

          {/* Right: Sign In */}
          <div className="@container/login flex items-center justify-center pt-10 lg:col-span-6 lg:pt-0">
            <div className="w-full max-w-[404px]">
              <LoginComponent embedded />
            </div>
          </div>
        </div>
      </div>

      <p className="mt-5 text-center text-xs text-on-surface-variant/80">
        © {year} Alkhalidi · QManager-GO LBR20 Edition · Obsidian Carbon Glass
      </p>
    </div>
  );
}

export default UnifiedAuthShell;
