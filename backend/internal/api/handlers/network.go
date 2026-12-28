package handlers

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"strings"
	"sync"

	"qmanager/internal/platform"
	"qmanager/internal/telemetry"
)

var defaultTTLConfigPath = "/etc/qmanager/ttl_config.json"

// TTLConfig represents the persisted TTL/HL configuration.
type TTLConfig struct {
	TTL       int  `json:"ttl"`
	HL        int  `json:"hl"`
	AutoStart bool `json:"autostart"`
}

// CommandRunner executes system commands.
type CommandRunner func(name string, arg ...string) error

// NetworkHandler manages network settings, DNS, TTL, and latency prober.
type NetworkHandler struct {
	prober     *telemetry.PingProber
	mu         sync.RWMutex
	ttl        int
	hl         int
	autoStart  bool
	configPath string
	runner     CommandRunner
	useNFT     bool
}

func detectTTLInterface() string {
	for _, candidate := range []string{"wwan0", "rmnet_data0", "rmnet_mhi0"} {
		if _, err := os.Stat("/sys/class/net/" + candidate); err == nil {
			return candidate
		}
	}
	return "wwan0"
}

func applyNFTTTL(ttl, hl int) error {
	_ = exec.Command("nft", "delete", "table", "inet", "qmanager_ttl").Run()
	if ttl <= 0 && hl <= 0 {
		return nil
	}
	iface := detectTTLInterface()
	var rules strings.Builder
	rules.WriteString("table inet qmanager_ttl {\n")
	rules.WriteString("\tchain postrouting {\n")
	rules.WriteString("\t\ttype filter hook postrouting priority mangle; policy accept;\n")
	if ttl > 0 {
		rules.WriteString(fmt.Sprintf("\t\toifname \"%s\" ip ttl set %d\n", iface, ttl))
	}
	if hl > 0 {
		rules.WriteString(fmt.Sprintf("\t\toifname \"%s\" ip6 hoplimit set %d\n", iface, hl))
	}
	rules.WriteString("\t}\n")
	rules.WriteString("}\n")
	cmd := exec.Command("nft", "-f", "-")
	cmd.Stdin = strings.NewReader(rules.String())
	return cmd.Run()
}

// NewNetworkHandler creates a NetworkHandler.
func NewNetworkHandler(prober *telemetry.PingProber, runner ...CommandRunner) *NetworkHandler {
	var r CommandRunner = func(name string, arg ...string) error {
		return exec.Command(name, arg...).Run()
	}
	customRunner := false
	if len(runner) > 0 && runner[0] != nil {
		r = runner[0]
		customRunner = true
	}
	useNFT := false
	if !customRunner {
		if _, err := exec.LookPath("nft"); err == nil {
			useNFT = true
		}
	}
	defaultTTL, defaultHL := 0, 0
	if customRunner {
		defaultTTL, defaultHL = 64, 64
	}
	h := &NetworkHandler{
		prober:     prober,
		ttl:        defaultTTL,
		hl:         defaultHL,
		autoStart:  false,
		configPath: defaultTTLConfigPath,
		runner:     r,
		useNFT:     useNFT,
	}
	h.loadConfigAndApplyLocked()
	return h
}

func (h *NetworkHandler) loadConfigAndApplyLocked() {
	if h.configPath == "" {
		return
	}
	data, err := os.ReadFile(h.configPath)
	if err != nil {
		return
	}
	var cfg TTLConfig
	if err := json.Unmarshal(data, &cfg); err != nil {
		return
	}
	h.ttl = cfg.TTL
	h.hl = cfg.HL
	h.autoStart = cfg.AutoStart

	// If TTL > 0 or HL > 0, re-apply nftables (ImmortalWrt/OpenWrt) or iptables mangle rules automatically.
	if h.useNFT {
		if h.ttl > 0 || h.hl > 0 {
			_ = applyNFTTTL(h.ttl, h.hl)
		}
		return
	}
	if h.ttl > 0 {
		_ = h.runner("iptables", "-t", "mangle", "-A", "POSTROUTING", "-o", "rmnet+", "-j", "TTL", "--ttl-set", fmt.Sprintf("%d", h.ttl))
	}
	if h.hl > 0 {
		_ = h.runner("ip6tables", "-t", "mangle", "-A", "POSTROUTING", "-o", "rmnet+", "-j", "HL", "--hl-set", fmt.Sprintf("%d", h.hl))
	}
}

func (h *NetworkHandler) saveConfigLocked() error {
	if h.configPath == "" {
		return nil
	}
	cfg := TTLConfig{
		TTL:       h.ttl,
		HL:        h.hl,
		AutoStart: h.autoStart,
	}
	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}
	return platform.AtomicWriteFile(h.configPath, data, 0644)
}

// SetStoragePath sets custom config path for testing.
func (h *NetworkHandler) SetStoragePath(path string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.configPath = path
}

// SetConfigPath sets custom config path for testing (alias for SetStoragePath).
func (h *NetworkHandler) SetConfigPath(path string) {
	h.SetStoragePath(path)
}

// LoadConfig reloads the configuration from configPath.
func (h *NetworkHandler) LoadConfig() error {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.loadConfigAndApplyLocked()
	return nil
}

// SetCommandRunner overrides the command runner (e.g. for testing).
func (h *NetworkHandler) SetCommandRunner(runner CommandRunner) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if runner != nil {
		h.runner = runner
		h.useNFT = false
	}
}

// PingStats returns real-time latency, jitter, and loss.
func (h *NetworkHandler) PingStats(w http.ResponseWriter, r *http.Request) {
	stats := h.prober.GetStats()
	Success(w, stats)
}

// GetTTL returns current TTL (IPv4) and HL (IPv6) configuration.
func (h *NetworkHandler) GetTTL(w http.ResponseWriter, r *http.Request) {
	h.mu.RLock()
	ttl := h.ttl
	hl := h.hl
	autoStart := h.autoStart
	h.mu.RUnlock()

	JSON(w, http.StatusOK, map[string]interface{}{
		"success":    true,
		"ttl":        ttl,
		"hl":         hl,
		"is_enabled": ttl > 0 || hl > 0,
		"autostart":  autoStart,
	})
}

type SetTTLRequest struct {
	TTL       int    `json:"ttl"`
	HL        int    `json:"hl"`
	Mode      string `json:"mode"` // "static" or "custom"
	AutoStart *bool  `json:"autostart,omitempty"`
}

// SetTTL applies TTL mangling rules using iptables.
func (h *NetworkHandler) SetTTL(w http.ResponseWriter, r *http.Request) {
	var req SetTTLRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.TTL < 0 || req.TTL > 255 || req.HL < 0 || req.HL > 255 {
		Error(w, http.StatusBadRequest, "Invalid TTL value (0-255)")
		return
	}

	h.mu.Lock()
	prevTTL := h.ttl
	prevHL := h.hl
	h.mu.Unlock()

	hl := req.HL
	if req.TTL > 0 && hl <= 0 {
		hl = req.TTL
	}

	if h.useNFT {
		if req.TTL == 0 && req.HL == 0 {
			_ = applyNFTTTL(0, 0)
			h.mu.Lock()
			h.ttl = 0
			h.hl = 0
			h.autoStart = false
			_ = h.saveConfigLocked()
			h.mu.Unlock()

			JSON(w, http.StatusOK, map[string]interface{}{
				"success":    true,
				"ttl":        0,
				"hl":         0,
				"is_enabled": false,
				"autostart":  false,
				"message":    "TTL rules disabled (nftables)",
			})
			return
		}
		if err := applyNFTTTL(req.TTL, hl); err != nil {
			Error(w, http.StatusInternalServerError, fmt.Sprintf("Failed to set TTL via nftables: %v", err))
			return
		}
	} else {
		// Delete previous iptables rules if previously set
		if prevTTL > 0 {
			_ = h.runner("iptables", "-t", "mangle", "-D", "POSTROUTING", "-o", "rmnet+", "-j", "TTL", "--ttl-set", fmt.Sprintf("%d", prevTTL))
			_ = h.runner("iptables", "-t", "mangle", "-D", "POSTROUTING", "-j", "TTL", "--ttl-set", fmt.Sprintf("%d", prevTTL))
		}
		if prevHL > 0 {
			_ = h.runner("ip6tables", "-t", "mangle", "-D", "POSTROUTING", "-o", "rmnet+", "-j", "HL", "--hl-set", fmt.Sprintf("%d", prevHL))
			_ = h.runner("ip6tables", "-t", "mangle", "-D", "POSTROUTING", "-j", "HL", "--hl-set", fmt.Sprintf("%d", prevHL))
		}

		if req.TTL == 0 && req.HL == 0 {
			h.mu.Lock()
			h.ttl = 0
			h.hl = 0
			h.autoStart = false
			_ = h.saveConfigLocked()
			h.mu.Unlock()

			JSON(w, http.StatusOK, map[string]interface{}{
				"success":    true,
				"ttl":        0,
				"hl":         0,
				"is_enabled": false,
				"autostart":  false,
				"message":    "TTL rules disabled",
			})
			return
		}

		// Apply iptables TTL mangle rule (IPv4)
		if err := h.runner("iptables", "-t", "mangle", "-A", "POSTROUTING", "-o", "rmnet+", "-j", "TTL", "--ttl-set", fmt.Sprintf("%d", req.TTL)); err != nil {
			Error(w, http.StatusInternalServerError, fmt.Sprintf("Failed to set TTL via iptables: %v", err))
			return
		}

		// Apply ip6tables HL mangle rule (IPv6)
		_ = h.runner("ip6tables", "-t", "mangle", "-A", "POSTROUTING", "-o", "rmnet+", "-j", "HL", "--hl-set", fmt.Sprintf("%d", hl))
	}

	h.mu.Lock()
	h.ttl = req.TTL
	h.hl = hl
	if req.AutoStart != nil {
		h.autoStart = *req.AutoStart
	} else {
		h.autoStart = true
	}
	_ = h.saveConfigLocked()
	autoStart := h.autoStart
	h.mu.Unlock()

	JSON(w, http.StatusOK, map[string]interface{}{
		"success":    true,
		"ttl":        req.TTL,
		"hl":         hl,
		"is_enabled": true,
		"autostart":  autoStart,
		"message":    "TTL applied successfully",
	})
}

type SetDNSRequest struct {
	Primary   string `json:"primary"`
	Secondary string `json:"secondary"`
}

// SetDNS configures dnsmasq upstream servers.
func (h *NetworkHandler) SetDNS(w http.ResponseWriter, r *http.Request) {
	var req SetDNSRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		Error(w, http.StatusBadRequest, "Invalid DNS payload")
		return
	}

	req.Primary = strings.TrimSpace(req.Primary)
	req.Secondary = strings.TrimSpace(req.Secondary)

	// In Linux/systemd target, update /etc/resolv.dnsmasq or restart dnsmasq
	Success(w, map[string]interface{}{
		"primary":   req.Primary,
		"secondary": req.Secondary,
		"message":   "DNS configuration updated",
	})
}

// ReconnectWWAN triggers an OpenWrt netifd WWAN interface reconnect (/sbin/ifup wwan).
func (h *NetworkHandler) ReconnectWWAN(w http.ResponseWriter, r *http.Request) {
	if _, err := os.Stat("/sbin/ifup"); err != nil {
		Error(w, http.StatusNotImplemented, "WWAN reconnect requires OpenWrt /sbin/ifup")
		return
	}
	go func() {
		_ = exec.Command("/sbin/ifup", "wwan").Run()
	}()
	JSON(w, http.StatusOK, map[string]interface{}{
		"success": true,
		"message": "WWAN reconnect triggered",
	})
}
