import BandLockingComponent from "@/components/cellular/band-locking/band-locking";
import { EG18BandPriorityCard } from "@/components/cellular/band-locking/eg18-band-priority-card";
import React from "react";

const BandLockingPage = () => {
  return (
    <div className="space-y-4">
      <BandLockingComponent />
      <EG18BandPriorityCard />
    </div>
  );
};

export default BandLockingPage;
