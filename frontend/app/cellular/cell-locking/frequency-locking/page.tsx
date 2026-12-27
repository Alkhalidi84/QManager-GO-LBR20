import FrequencyLockingComponent from "@/components/cellular/frequency-locking/frequency-locking";
import Link from "next/link";
import React from "react";

const FrequencyLockingPage = () => {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#06B6D4]/40 bg-[#06B6D4]/10 px-4 py-3 text-xs text-[#CFFAFE]">
        <div>
          <strong className="font-semibold text-white">Quectel EG18-EA Note:</strong>{" "}
          EG18-EA firmware does not support <code className="font-mono">AT+QNWCFG=&quot;lte_earfcn_lock&quot;</code>.
          Use <strong>Tower Locking</strong> (<code className="font-mono">AT+QNWLOCK=&quot;common/4g&quot;</code>) to lock
          one or more EARFCN + PCI cells, or <strong>Band Locking</strong> for band-level control.
        </div>
        <Link
          href="/cellular/cell-locking/tower-locking"
          className="rounded-md border border-[#06B6D4]/50 bg-[#06B6D4]/20 px-3 py-1.5 font-semibold text-white transition hover:bg-[#06B6D4]/30"
        >
          Open Tower Locking
        </Link>
      </div>
      <FrequencyLockingComponent />
    </div>
  );
};

export default FrequencyLockingPage;
