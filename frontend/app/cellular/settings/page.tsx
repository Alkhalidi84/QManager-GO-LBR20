import CellularSettingsComponent from "@/components/cellular/settings/cellular-settings";
import { EG18RadioTuningCard } from "@/components/cellular/settings/eg18-radio-tuning-card";
import React from "react";

const SettingsPage = () => {
  return (
    <div className="space-y-4">
      <CellularSettingsComponent />
      <EG18RadioTuningCard />
    </div>
  );
};

export default SettingsPage;
