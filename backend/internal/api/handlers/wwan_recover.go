package handlers

import (
	"os"
	"os/exec"
	"strings"
	"sync"
	"time"
)

var (
	wwanRecoverMu      sync.Mutex
	wwanRecoverPending bool
)

// syncModemManagerAllowedMode updates OpenWrt UCI network.wwan.allowedmode when
// ModemManager manages the wwan interface, preventing ModemManager from reverting
// QManager's Preferred Network Type back to Automatic on reconnect.
func syncModemManagerAllowedMode(modePref string) {
	if _, err := os.Stat("/sbin/uci"); err != nil {
		return
	}
	protoOut, err := exec.Command("/sbin/uci", "-q", "get", "network.wwan.proto").Output()
	if err != nil || strings.TrimSpace(string(protoOut)) != "modemmanager" {
		return
	}

	var mmMode string
	switch strings.ToUpper(strings.TrimSpace(modePref)) {
	case "LTE":
		mmMode = "4g"
	case "WCDMA":
		mmMode = "3g"
	case "GSM":
		mmMode = "2g"
	default:
		mmMode = "any"
	}

	_ = exec.Command("/sbin/uci", "set", "network.wwan.allowedmode="+mmMode).Run()
	_ = exec.Command("/sbin/uci", "commit", "network").Run()
}

// scheduleWWANRecovery debounces a background check on OpenWrt routers after radio
// configuration changes (band lock, tower lock, frequency lock, network mode).
// If wwan loses its IPv4 session or enters a disconnected state, it invokes
// `/sbin/ifup wwan` so connectivity recovers automatically without manual LuCI restart.
func scheduleWWANRecovery() {
	if _, err := os.Stat("/sbin/ifup"); err != nil {
		return
	}
	if _, err := os.Stat("/sbin/uci"); err != nil {
		return
	}
	protoOut, err := exec.Command("/sbin/uci", "-q", "get", "network.wwan.proto").Output()
	if err != nil || strings.TrimSpace(string(protoOut)) == "" {
		return
	}

	wwanRecoverMu.Lock()
	if wwanRecoverPending {
		wwanRecoverMu.Unlock()
		return
	}
	wwanRecoverPending = true
	wwanRecoverMu.Unlock()

	go func() {
		defer func() {
			wwanRecoverMu.Lock()
			wwanRecoverPending = false
			wwanRecoverMu.Unlock()
		}()

		time.Sleep(4 * time.Second)

		statusOut, err := exec.Command("/sbin/ifstatus", "wwan").Output()
		if err != nil {
			return
		}
		text := string(statusOut)
		// If netifd reports wwan is down or has no IPv4 address, trigger ifup wwan.
		isUp := strings.Contains(text, `"up": true`)
		hasIPv4 := strings.Contains(text, `"ipv4-address": [`) && strings.Contains(text, `"address":`)
		if !isUp || !hasIPv4 {
			_ = exec.Command("/sbin/ifup", "wwan").Run()
		}
	}()
}
