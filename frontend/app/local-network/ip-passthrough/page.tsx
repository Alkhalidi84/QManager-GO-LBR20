import IPPassthroughComponent from "@/components/local-network/ip-passthrough/ip-passthrough";

const IPPassthroughPage = () => {
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-amber-500/35 border-l-[3px] border-l-amber-400 bg-amber-500/10 px-4 py-3 text-xs leading-relaxed text-amber-200">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <strong className="font-semibold text-amber-100">Netgear Orbi LBR20 Protection Active:</strong>
          <span className="rounded-full border border-amber-400/35 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-medium text-amber-200">
            Managed by OpenWrt netifd · Read-Only
          </span>
        </div>
        IP Passthrough (<code className="font-mono">AT+QMAP</code>) is for standalone QCMAP modems. On OpenWrt / ImmortalWrt LBR20,
        routing is managed by <code className="font-mono">netifd</code> &amp; <code className="font-mono">firewall4</code> over{" "}
        <code className="font-mono">wwan0</code>. Applying changes here is blocked to prevent switching{" "}
        <code className="font-mono">usbnet</code> away from QMI (0).
      </div>
      <IPPassthroughComponent />
    </div>
  );
};

export default IPPassthroughPage;
