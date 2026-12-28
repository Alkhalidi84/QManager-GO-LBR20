// =============================================================================
// The ethernet CGI's response shape
// =============================================================================

export interface EthernetPortStatus {
  interface: string;
  label: string;
  interface_present: boolean;
  link_up: boolean;
  link_status: string;
  speed: string;
  speed_mbps: number;
  duplex: string;
  auto_negotiation: string;
  speed_limit: string;
  supports_2500: boolean;
  mtu: number;
  rx_bytes: number;
  tx_bytes: number;
  rx_packets: number;
  tx_packets: number;
  rx_errors: number;
  tx_errors: number;
}

export interface EthernetStatus {
  interface?: string;
  label?: string;
  /** `"up"` or `"down"`. Anything else is treated as an unknown link. */
  link_status: string;
  /** `"1000Mb/s"` from sysfs, or `"Unknown"`. Meaningless while the link is down. */
  speed: string;
  /** `"full"` / `"half"` / `"Unknown"`. Same caveat. */
  duplex: string;
  /** The PHY's LIVE autonegotiation state — `"on"`, `"off"`, or `"Unknown"`. */
  auto_negotiation: string;
  /** The SAVED limit — `"auto" | "10" | "100" | "1000" | "2500"`. Valid with or without a link. */
  speed_limit: string;
  /** Whether the PHY can do 2.5G at all. */
  supports_2500?: boolean;
  /** Whether the selected interface exists. */
  interface_present?: boolean;
  mtu?: number;
  rx_bytes?: number;
  tx_bytes?: number;
  rx_errors?: number;
  tx_errors?: number;
  is_dsa_switch?: boolean;
  ports?: EthernetPortStatus[];
}
