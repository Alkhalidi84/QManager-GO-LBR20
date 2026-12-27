import IPPassthroughComponent from "@/components/local-network/ip-passthrough/ip-passthrough";

const IPPassthroughPage = () => {
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
        <strong className="font-semibold text-amber-100">Netgear Orbi LBR20 Notice:</strong>{" "}
        IP Passthrough (AT+QMAP) is designed for standalone embedded QCMAP modems. On OpenWrt / ImmortalWrt LBR20,
        routing is managed by netifd &amp; firewall4 over <code className="font-mono">wwan0</code>. Avoid changing{" "}
        <code className="font-mono">USB Mode (usbnet)</code> from QMI (0), or ModemManager may lose access to the modem.
      </div>
      <IPPassthroughComponent />
    </div>
  );
};

export default IPPassthroughPage;
