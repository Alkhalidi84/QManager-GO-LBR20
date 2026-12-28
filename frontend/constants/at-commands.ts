/**
 * The functional groups the built-in presets fall into. The popover renders one
 * section per member, in this order.
 */
export const AT_COMMAND_CATEGORIES = [
  "modem",
  "network",
  "signal",
  "sim",
  "apn",
  "bands",
  "cell_lock",
  "passthrough",
] as const;

export type ATCommandCategory = (typeof AT_COMMAND_CATEGORIES)[number];

/** A user-defined preset. Its label is whatever the user typed, so it is not
 *  translatable and travels with the entry. */
export interface ATCommandPreset {
  label: string;
  command: string;
}

/** A built-in preset. Its label lives in the locale pack under
 *  `at_terminal.commands.presets.<id>`, so it is not carried here. */
export interface ATCommandDefault {
  id: string;
  command: string;
  category: ATCommandCategory;
}

/**
 * Default AT command presets tailored for Quectel EG18-EA (4G LTE-A Cat 18) on Netgear Orbi LBR20.
 * Covers modem control, temperature, RF/CA diagnostics, LTE scan mode, SIM/ICCID,
 * APN, LTE band query, 4G cell lock, and USB networking mode.
 */
export const DEFAULT_AT_COMMANDS: ATCommandDefault[] = [
  // --- Modem & Hardware ---
  { id: "reboot", command: "AT+CFUN=1,1", category: "modem" },
  { id: "disconnect", command: "AT+CFUN=0", category: "modem" },
  { id: "connect", command: "AT+CFUN=1", category: "modem" },
  { id: "temp_info", command: "AT+QTEMP", category: "modem" },
  { id: "firmware_ver", command: "AT+QGMR", category: "modem" },
  { id: "imei_show", command: "AT+EGMR=0,7", category: "modem" },
  { id: "modem_info", command: "ATI", category: "modem" },

  // --- Network Mode & Registration (4G LTE) ---
  { id: "mode_show", command: 'AT+QCFG="nwscanmode"', category: "network" },
  { id: "mode_auto", command: 'AT+QCFG="nwscanmode",0', category: "network" },
  { id: "mode_lte", command: 'AT+QCFG="nwscanmode",3', category: "network" },
  { id: "cops_query", command: "AT+COPS?", category: "network" },
  { id: "cereg_query", command: "AT+CEREG?", category: "network" },
  { id: "nwinfo_query", command: "AT+QNWINFO", category: "network" },

  // --- Signal & RF Quality ---
  { id: "signal_info", command: 'AT+QENG="servingcell"', category: "signal" },
  { id: "neighbour_info", command: 'AT+QENG="neighbourcell"', category: "signal" },
  { id: "ca_info", command: "AT+QCAINFO", category: "signal" },
  { id: "csq_query", command: "AT+CSQ", category: "signal" },

  // --- SIM Management (Single Physical SIM) ---
  { id: "iccid_show", command: "AT+QCCID", category: "sim" },
  { id: "cpin_query", command: "AT+CPIN?", category: "sim" },

  // --- APN & IP ---
  { id: "apn_list", command: "AT+CGDCONT?", category: "apn" },
  { id: "apn_ip_address", command: "AT+CGPADDR=1", category: "apn" },

  // --- LTE Band Query ---
  { id: "bands_lte", command: 'AT+QCFG="band"', category: "bands" },

  // --- 4G Cell Lock Diagnostics & Reset ---
  { id: "cell_lock_lte_status", command: 'AT+QNWLOCK="common/4g"', category: "cell_lock" },
  { id: "cell_lock_lte_reset", command: 'AT+QNWLOCK="common/4g",0', category: "cell_lock" },

  // --- USB Networking Mode ---
  { id: "usbnet_mode", command: 'AT+QCFG="usbnet"', category: "passthrough" },
];
