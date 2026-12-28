package handlers

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"qmanager/internal/platform"
)

const defaultEthernetConfigPath = "/etc/qmanager/ethernet_speed"

// EthernetSpeedLimitReq represents the request body for changing ethernet speed limit.
type EthernetSpeedLimitReq struct {
	Interface  string      `json:"interface,omitempty"`
	SpeedLimit interface{} `json:"speed_limit"`
}

// EthernetPortStatus describes one physical Ethernet interface.
type EthernetPortStatus struct {
	Interface        string `json:"interface"`
	Label            string `json:"label"`
	InterfacePresent bool   `json:"interface_present"`
	LinkUp           bool   `json:"link_up"`
	LinkStatus       string `json:"link_status"`
	Speed            string `json:"speed"`
	SpeedMbps        int    `json:"speed_mbps"`
	Duplex           string `json:"duplex"`
	AutoNegotiation  string `json:"auto_negotiation"`
	SpeedLimit       string `json:"speed_limit"`
	Supports2500     bool   `json:"supports_2500"`
	MTU              int    `json:"mtu"`
	RxBytes          uint64 `json:"rx_bytes"`
	TxBytes          uint64 `json:"tx_bytes"`
	RxPackets        uint64 `json:"rx_packets"`
	TxPackets        uint64 `json:"tx_packets"`
	RxErrors         uint64 `json:"rx_errors"`
	TxErrors         uint64 `json:"tx_errors"`
}

// EthernetHandler manages Ethernet link status and speed configuration.
type EthernetHandler struct {
	mu          sync.Mutex
	ifacePath   string
	configPath  string
	speedLimit  string
	speedLimits map[string]string
	loadedDisk  bool
}

// NewEthernetHandler creates a new EthernetHandler.
func NewEthernetHandler() *EthernetHandler {
	return &EthernetHandler{
		ifacePath:   "/sys/class/net/eth0",
		configPath:  defaultEthernetConfigPath,
		speedLimit:  "auto",
		speedLimits: make(map[string]string),
	}
}

var dsaPortNameRe = regexp.MustCompile(`^(wan[0-9]*|lan[0-9]*)$`)

func formatPortLabel(iface string) string {
	lower := strings.ToLower(iface)
	if strings.HasPrefix(lower, "lan") {
		num := strings.TrimPrefix(lower, "lan")
		if num != "" {
			return "LAN " + num
		}
		return "LAN"
	}
	if strings.HasPrefix(lower, "wan") {
		num := strings.TrimPrefix(lower, "wan")
		if num != "" {
			return "WAN " + num
		}
		return "WAN"
	}
	return strings.ToUpper(iface)
}

func isRunningUnderGoTest() bool {
	return flag.Lookup("test.v") != nil
}

func (h *EthernetHandler) isDefaultLivePath() bool {
	return h.ifacePath == "" || h.ifacePath == "/sys/class/net/eth0"
}

// discoverPortPaths returns physical Ethernet sysfs paths.
// On DSA routers (like Orbi LBR20), it discovers lan1, lan2, wan, etc. instead of the
// internal CPU port eth0. When ifacePath is overridden (e.g. unit tests), it uses ifacePath.
func (h *EthernetHandler) discoverPortPaths() ([]string, bool) {
	if !h.isDefaultLivePath() {
		return []string{h.ifacePath}, false
	}

	entries, err := os.ReadDir("/sys/class/net")
	if err == nil {
		var dsaPorts []string
		for _, entry := range entries {
			name := entry.Name()
			if dsaPortNameRe.MatchString(name) {
				dsaPorts = append(dsaPorts, name)
			}
		}
		if len(dsaPorts) > 0 {
			sort.Slice(dsaPorts, func(i, j int) bool {
				ai, aj := dsaPorts[i], dsaPorts[j]
				// Order WAN first if present, then LAN1, LAN2, ...
				wi, wj := strings.HasPrefix(ai, "wan"), strings.HasPrefix(aj, "wan")
				if wi != wj {
					return wi
				}
				return ai < aj
			})
			paths := make([]string, 0, len(dsaPorts))
			for _, name := range dsaPorts {
				paths = append(paths, filepath.Join("/sys/class/net", name))
			}
			return paths, len(paths) > 1
		}
	}

	return []string{"/sys/class/net/eth0"}, false
}

func (h *EthernetHandler) loadSavedLimitsLocked() {
	if h.speedLimits == nil {
		h.speedLimits = make(map[string]string)
	}
	if h.loadedDisk || h.configPath == "" || !h.isDefaultLivePath() || isRunningUnderGoTest() {
		return
	}
	h.loadedDisk = true

	data, err := os.ReadFile(h.configPath)
	if err != nil {
		return
	}
	trimmed := strings.TrimSpace(string(data))
	if trimmed == "" {
		return
	}

	var parsed map[string]string
	if err := json.Unmarshal([]byte(trimmed), &parsed); err == nil && len(parsed) > 0 {
		for k, v := range parsed {
			if isValidSpeedLimit(v) {
				h.speedLimits[k] = v
			}
		}
		return
	}

	// Backward compatibility with legacy single-value file content.
	if isValidSpeedLimit(trimmed) {
		h.speedLimit = trimmed
	}
}

func (h *EthernetHandler) saveLimitsLocked() {
	if h.configPath == "" || !h.isDefaultLivePath() || isRunningUnderGoTest() {
		return
	}
	dir := filepath.Dir(h.configPath)
	if err := os.MkdirAll(dir, 0755); err != nil {
		return
	}
	if payload, err := json.MarshalIndent(h.speedLimits, "", "  "); err == nil {
		_ = os.WriteFile(h.configPath, append(payload, '\n'), 0644)
	}
}

func isValidSpeedLimit(val string) bool {
	switch val {
	case "auto", "10", "100", "1000", "2500":
		return true
	default:
		return false
	}
}

func (h *EthernetHandler) getSavedLimit(ifaceName string) string {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.loadSavedLimitsLocked()
	if v, ok := h.speedLimits[ifaceName]; ok && isValidSpeedLimit(v) {
		return v
	}
	if isValidSpeedLimit(h.speedLimit) {
		return h.speedLimit
	}
	return "auto"
}

func readEthtoolCapabilities(ctx context.Context, ifaceName string) (autoNeg string, supports2500 bool) {
	if runtime.GOOS != "linux" {
		return "", false
	}
	ethtoolPath, err := exec.LookPath("ethtool")
	if err != nil {
		return "", false
	}

	cmdCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	out, err := exec.CommandContext(cmdCtx, ethtoolPath, ifaceName).CombinedOutput()
	if err != nil || len(out) == 0 {
		return "", false
	}

	text := string(out)
	if strings.Contains(strings.ToLower(text), "2500base") {
		supports2500 = true
	}
	for _, line := range strings.Split(text, "\n") {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "Auto-negotiation:") {
			val := strings.ToLower(strings.TrimSpace(strings.TrimPrefix(trimmed, "Auto-negotiation:")))
			if val == "on" || val == "off" {
				autoNeg = val
			}
			break
		}
	}
	return autoNeg, supports2500
}

func (h *EthernetHandler) readPortStatus(ctx context.Context, portPath string, netStats map[string]platform.NetworkStats) EthernetPortStatus {
	ifaceName := filepath.Base(portPath)
	if ifaceName == "" || ifaceName == "." || ifaceName == "/" {
		ifaceName = "eth0"
	}

	interfacePresent := true
	if _, err := os.Stat(portPath); os.IsNotExist(err) {
		interfacePresent = false
	}

	linkUp := false
	speedMbps := 0
	duplex := "unknown"
	mtu := 1500

	if data, err := os.ReadFile(filepath.Join(portPath, "operstate")); err == nil {
		state := strings.TrimSpace(string(data))
		linkUp = state == "up"
	}
	if !linkUp {
		if data, err := os.ReadFile(filepath.Join(portPath, "carrier")); err == nil {
			if strings.TrimSpace(string(data)) == "1" {
				// Only treat carrier=1 as up if operstate wasn't explicitly lowerlayerdown/down
				if stateData, sErr := os.ReadFile(filepath.Join(portPath, "operstate")); sErr == nil {
					st := strings.TrimSpace(string(stateData))
					if st == "unknown" || st == "up" {
						linkUp = true
					}
				}
			}
		}
	}

	if data, err := os.ReadFile(filepath.Join(portPath, "speed")); err == nil {
		if s, err := strconv.Atoi(strings.TrimSpace(string(data))); err == nil && s > 0 {
			speedMbps = s
		}
	}

	if data, err := os.ReadFile(filepath.Join(portPath, "duplex")); err == nil {
		if d := strings.TrimSpace(string(data)); d != "" {
			duplex = d
		}
	}

	if data, err := os.ReadFile(filepath.Join(portPath, "mtu")); err == nil {
		if m, err := strconv.Atoi(strings.TrimSpace(string(data))); err == nil && m > 0 {
			mtu = m
		}
	}

	savedLimit := h.getSavedLimit(ifaceName)
	autoNeg := "on"
	if savedLimit != "auto" {
		autoNeg = "off"
	}
	supports2500 := speedMbps >= 2500

	// Query real PHY auto-negotiation and 2.5G capability on live Linux interfaces.
	if interfacePresent && h.isDefaultLivePath() {
		if phyAutoNeg, phy2500 := readEthtoolCapabilities(ctx, ifaceName); phyAutoNeg != "" || phy2500 {
			if phyAutoNeg != "" {
				autoNeg = phyAutoNeg
			}
			if phy2500 {
				supports2500 = true
			}
		}
	}

	linkStatus := "down"
	if linkUp {
		linkStatus = "up"
	}

	speedStr := "Unknown"
	if linkUp && speedMbps > 0 {
		speedStr = fmt.Sprintf("%dMb/s", speedMbps)
	}

	ethStats := netStats[ifaceName]

	return EthernetPortStatus{
		Interface:        ifaceName,
		Label:            formatPortLabel(ifaceName),
		InterfacePresent: interfacePresent,
		LinkUp:           linkUp,
		LinkStatus:       linkStatus,
		Speed:            speedStr,
		SpeedMbps:        speedMbps,
		Duplex:           duplex,
		AutoNegotiation:  autoNeg,
		SpeedLimit:       savedLimit,
		Supports2500:     supports2500,
		MTU:              mtu,
		RxBytes:          ethStats.RxBytes,
		TxBytes:          ethStats.TxBytes,
		RxPackets:        ethStats.RxPackets,
		TxPackets:        ethStats.TxPackets,
		RxErrors:         ethStats.RxErrors,
		TxErrors:         ethStats.TxErrors,
	}
}

// HandleEthernet handles GET and POST for /cgi-bin/quecmanager/network/ethernet.sh and /api/network/ethernet
func (h *EthernetHandler) HandleEthernet(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodPost {
		h.handlePostEthernet(w, r)
		return
	}

	portPaths, isDSASwitch := h.discoverPortPaths()
	netStats, _ := platform.ReadNetworkStats("")

	ports := make([]EthernetPortStatus, 0, len(portPaths))
	for _, p := range portPaths {
		ports = append(ports, h.readPortStatus(r.Context(), p, netStats))
	}

	requestedIface := strings.TrimSpace(r.URL.Query().Get("interface"))
	selected := ports[0]
	matchedRequested := false
	if requestedIface != "" {
		for _, p := range ports {
			if p.Interface == requestedIface {
				selected = p
				matchedRequested = true
				break
			}
		}
	}
	// If no explicit interface requested, prefer the first connected physical port.
	if !matchedRequested {
		for _, p := range ports {
			if p.LinkUp {
				selected = p
				break
			}
		}
	}

	JSON(w, http.StatusOK, map[string]interface{}{
		"success":                   true,
		"interface":                 selected.Interface,
		"label":                     selected.Label,
		"interface_present":         selected.InterfacePresent,
		"link_up":                   selected.LinkUp,
		"link_status":               selected.LinkStatus,
		"speed":                     selected.Speed,
		"speed_mbps":                selected.SpeedMbps,
		"duplex":                    selected.Duplex,
		"auto_negotiation":          selected.AutoNegotiation,
		"speed_limit":               selected.SpeedLimit,
		"supports_2500":             selected.Supports2500,
		"disconnect_window_seconds": 8,
		"mtu":                       selected.MTU,
		"rx_bytes":                  selected.RxBytes,
		"tx_bytes":                  selected.TxBytes,
		"rx_packets":                selected.RxPackets,
		"tx_packets":                selected.TxPackets,
		"rx_errors":                 selected.RxErrors,
		"tx_errors":                 selected.TxErrors,
		"is_dsa_switch":             isDSASwitch,
		"ports":                     ports,
	})
}

func (h *EthernetHandler) handlePostEthernet(w http.ResponseWriter, r *http.Request) {
	var req EthernetSpeedLimitReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		Error(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}

	if req.SpeedLimit == nil {
		Error(w, http.StatusBadRequest, "Invalid speed_limit: must be auto, 10, 100, 1000, or 2500")
		return
	}

	var speedLimit string
	switch v := req.SpeedLimit.(type) {
	case string:
		speedLimit = strings.TrimSpace(v)
		if speedLimit == "0" {
			speedLimit = "auto"
		}
	case float64:
		intVal := int(v)
		if intVal == 0 {
			speedLimit = "auto"
		} else {
			speedLimit = strconv.Itoa(intVal)
		}
	case int:
		if v == 0 {
			speedLimit = "auto"
		} else {
			speedLimit = strconv.Itoa(v)
		}
	case int64:
		if v == 0 {
			speedLimit = "auto"
		} else {
			speedLimit = strconv.FormatInt(v, 10)
		}
	default:
		Error(w, http.StatusBadRequest, "Invalid speed_limit: must be auto, 10, 100, 1000, or 2500")
		return
	}

	if !isValidSpeedLimit(speedLimit) {
		Error(w, http.StatusBadRequest, "Invalid speed_limit: must be auto, 10, 100, 1000, or 2500")
		return
	}

	portPaths, _ := h.discoverPortPaths()
	allowedPorts := make(map[string]bool, len(portPaths))
	defaultIface := filepath.Base(portPaths[0])
	for _, p := range portPaths {
		name := filepath.Base(p)
		allowedPorts[name] = true
		if data, err := os.ReadFile(filepath.Join(p, "operstate")); err == nil && strings.TrimSpace(string(data)) == "up" {
			if defaultIface == filepath.Base(portPaths[0]) {
				defaultIface = name
			}
		}
	}

	ifaceName := strings.TrimSpace(req.Interface)
	if ifaceName == "" {
		ifaceName = defaultIface
	}
	if ifaceName == "" || ifaceName == "." || ifaceName == "/" {
		ifaceName = "eth0"
	}
	if !allowedPorts[ifaceName] {
		Error(w, http.StatusBadRequest, "Invalid ethernet interface")
		return
	}

	// Apply via ethtool on live Linux hosts.
	if runtime.GOOS == "linux" && h.isDefaultLivePath() && !isRunningUnderGoTest() && os.Geteuid() == 0 {
		ethtoolPath, err := exec.LookPath("ethtool")
		if err != nil {
			Error(w, http.StatusInternalServerError, "ethtool is not installed on this router")
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
		defer cancel()
		var cmd *exec.Cmd
		if speedLimit == "auto" {
			cmd = exec.CommandContext(ctx, ethtoolPath, "-s", ifaceName, "autoneg", "on")
		} else {
			cmd = exec.CommandContext(ctx, ethtoolPath, "-s", ifaceName, "speed", speedLimit, "duplex", "full", "autoneg", "off")
		}
		if out, err := cmd.CombinedOutput(); err != nil {
			detail := strings.TrimSpace(string(out))
			if detail == "" {
				detail = err.Error()
			}
			Error(w, http.StatusInternalServerError, fmt.Sprintf("Failed to apply speed on %s: %s", ifaceName, detail))
			return
		}
	}

	h.mu.Lock()
	h.loadSavedLimitsLocked()
	h.speedLimit = speedLimit
	h.speedLimits[ifaceName] = speedLimit
	h.saveLimitsLocked()
	h.mu.Unlock()

	JSON(w, http.StatusOK, map[string]interface{}{
		"success":                   true,
		"interface":                 ifaceName,
		"speed_limit":               speedLimit,
		"disconnect_window_seconds": 8,
		"message":                   fmt.Sprintf("Ethernet speed updated on %s", ifaceName),
	})
}
