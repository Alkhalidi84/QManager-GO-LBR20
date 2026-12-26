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
      <div className="obsidian-glass-panel bg-card relative w-full max-w-[1040px] overflow-hidden rounded-[18px] border border-[#7C3AED]/35 shadow-[0_0_48px_-14px_rgba(124,58,237,0.38)]">
        {/* Subtle violet-to-cyan top accent line */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 z-10 h-[2px] bg-gradient-to-r from-[#7C3AED] via-[#3B82F6] to-[#06B6D4]" />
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
