package handlers

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"qmanager/internal/platform"
)

var (
	mtuFirewallFile = "/etc/firewall.user.mtu"
)

// NetworkMTUHandler manages WAN/interface MTU configurations.
type NetworkMTUHandler struct{}

// NewNetworkMTUHandler creates a NetworkMTUHandler and reapplies any persisted custom MTU.
func NewNetworkMTUHandler() *NetworkMTUHandler {
	h := &NetworkMTUHandler{}
	if !isRunningUnderGoTest() {
		if data, err := os.ReadFile(mtuFirewallFile); err == nil && len(data) > 0 {
			for _, l := range strings.Split(string(data), "\n") {
				if strings.Contains(l, "mtu") {
					parts := strings.Fields(l)
					for i, p := range parts {
						if p == "mtu" && i+1 < len(parts) {
							if val, err := strconv.Atoi(parts[i+1]); err == nil && val >= 576 && val <= 9000 {
								_ = applyMTUToInterfaces(val)
								return h
							}
						}
					}
				}
			}
		}
	}
	return h
}

// GetMTU handles GET /api/v1/network/mtu and /cgi-bin/quecmanager/network/mtu.sh
func (h *NetworkMTUHandler) GetMTU(w http.ResponseWriter, r *http.Request) {
	currentMTU := 1500
	if mtu, err := getCurrentWANMTU(); err == nil && mtu > 0 {
		currentMTU = mtu
	}

	isEnabled := false
	var configuredMTU *int
	if data, err := os.ReadFile(mtuFirewallFile); err == nil && len(data) > 0 {
		isEnabled = true
		lines := strings.Split(string(data), "\n")
		for _, l := range lines {
			l = strings.TrimSpace(l)
			if strings.Contains(l, "mtu") {
				parts := strings.Fields(l)
				for i, p := range parts {
					if p == "mtu" && i+1 < len(parts) {
						if val, err := strconv.Atoi(parts[i+1]); err == nil {
							configuredMTU = &val
							break
						}
					}
				}
			}
		}
	}

	JSON(w, http.StatusOK, map[string]interface{}{
		"success":        true,
		"current_mtu":    currentMTU,
		"current_value":  currentMTU,
		"configured_mtu": configuredMTU,
		"is_enabled":     isEnabled,
	})
}

// MTUSavePayload represents the MTU request body.
type MTUSavePayload struct {
	MTU interface{} `json:"mtu"` // int (576-9000) or "disable"
}

// SetMTU handles POST /api/v1/network/mtu and /cgi-bin/quecmanager/network/mtu.sh
func (h *NetworkMTUHandler) SetMTU(w http.ResponseWriter, r *http.Request) {
	var payload MTUSavePayload
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		Error(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}

	// Check if disable
	if strVal, ok := payload.MTU.(string); ok && strings.EqualFold(strVal, "disable") {
		_ = os.Remove(mtuFirewallFile)
		// Reset interfaces to default 1500
		_ = applyMTUToInterfaces(1500)

		JSON(w, http.StatusOK, map[string]interface{}{
			"success": true,
			"message": "Custom MTU disabled, reverted to default (1500)",
		})
		return
	}

	var mtuVal int
	if numVal, ok := payload.MTU.(float64); ok {
		mtuVal = int(numVal)
	} else if strVal, ok := payload.MTU.(string); ok {
		var err error
		mtuVal, err = strconv.Atoi(strVal)
		if err != nil {
			Error(w, http.StatusBadRequest, "Invalid MTU value")
			return
		}
	} else {
		Error(w, http.StatusBadRequest, "MTU value is required")
		return
	}

	if mtuVal < 576 || mtuVal > 9000 {
		Error(w, http.StatusBadRequest, "MTU must be between 576 and 9000")
		return
	}

	// Persist to firewall file
	content := fmt.Sprintf("#!/bin/sh\n# QManager custom MTU config\nfor iface in wwan0 rmnet_ipa0; do\n  if [ -e \"/sys/class/net/$iface\" ]; then\n    ip link set dev \"$iface\" mtu %d 2>/dev/null || true\n  fi\ndone\nfor iface in /sys/class/net/rmnet_data*; do\n  [ -e \"$iface\" ] || continue\n  ip link set dev $(basename \"$iface\") mtu %d 2>/dev/null || true\ndone\n", mtuVal, mtuVal)
	_ = platform.AtomicWriteFile(mtuFirewallFile, []byte(content), 0755)

	// Apply immediately to interfaces using Native Syscall
	_ = applyMTUToInterfaces(mtuVal)

	JSON(w, http.StatusOK, map[string]interface{}{
		"success": true,
		"message": fmt.Sprintf("MTU set to %d", mtuVal),
		"mtu":     mtuVal,
	})
}

func getCurrentWANMTU() (int, error) {
	// Look at OpenWrt wwan0 or Qualcomm rmnet_ipa0 first
	for _, candidate := range []string{"/sys/class/net/wwan0/mtu", "/sys/class/net/rmnet_ipa0/mtu"} {
		if data, err := os.ReadFile(candidate); err == nil {
			if val, err := strconv.Atoi(strings.TrimSpace(string(data))); err == nil && val > 0 {
				return val, nil
			}
		}
	}

	// Look at /sys/class/net/rmnet_data*/mtu
	files, err := filepath.Glob("/sys/class/net/rmnet_data*/mtu")
	if err == nil && len(files) > 0 {
		for _, f := range files {
			data, err := os.ReadFile(f)
			if err == nil {
				val, err := strconv.Atoi(strings.TrimSpace(string(data)))
				if err == nil && val > 0 {
					return val, nil
				}
			}
		}
	}
	return 1500, nil
}

func applyMTUToInterfaces(mtu int) error {
	// 1. Native Syscall to wwan0 and rmnet_ipa0
	for _, ifaceName := range []string{"wwan0", "rmnet_ipa0"} {
		if _, err := os.Stat("/sys/class/net/" + ifaceName); err == nil {
			_ = platform.SetInterfaceMTU(ifaceName, mtu)
		}
	}

	// 2. Native Syscall to rmnet_data*
	matches, err := filepath.Glob("/sys/class/net/rmnet_data*")
	if err == nil {
		for _, ifacePath := range matches {
			ifaceName := filepath.Base(ifacePath)
			_ = platform.SetInterfaceMTU(ifaceName, mtu)
		}
	}

	return nil
}
