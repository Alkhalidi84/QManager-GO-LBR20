package handlers

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// TailscaleSelf reflects this device in the tailnet.
type TailscaleSelf struct {
	Hostname     string   `json:"hostname"`
	DNSName      string   `json:"dns_name"`
	TailscaleIPs []string `json:"tailscale_ips"`
	Online       bool     `json:"online"`
	OS           string   `json:"os"`
	Relay        string   `json:"relay"`
}

// TailscaleTailnet reflects the tailnet domain / MagicDNS.
type TailscaleTailnet struct {
	Name            string `json:"name"`
	MagicDNSSuffix  string `json:"magic_dns_suffix"`
	MagicDNSEnabled bool   `json:"magic_dns_enabled"`
}

// TailscalePeer reflects an individual machine on the tailnet.
type TailscalePeer struct {
	Hostname     string   `json:"hostname"`
	DNSName      string   `json:"dns_name"`
	TailscaleIPs []string `json:"tailscale_ips"`
	OS           string   `json:"os"`
	Online       bool     `json:"online"`
	LastSeen     string   `json:"last_seen"`
	Relay        string   `json:"relay"`
	ExitNode     bool     `json:"exit_node"`
}

// TailscaleStatus reflects the frontend use-tailscale.ts contract.
type TailscaleStatus struct {
	Success       bool              `json:"success"`
	Installed     bool              `json:"installed"`
	DaemonRunning bool              `json:"daemon_running"`
	EnabledOnBoot bool              `json:"enabled_on_boot"`
	SSHEnabled          bool              `json:"ssh_enabled"`
	SubnetRouterEnabled bool              `json:"subnet_router_enabled"`
	LanSubnet           string            `json:"lan_subnet,omitempty"`
	Version       string            `json:"version,omitempty"`
	BackendState  string            `json:"backend_state,omitempty"`
	AuthURL       string            `json:"auth_url,omitempty"`
	Self          *TailscaleSelf    `json:"self,omitempty"`
	Tailnet       *TailscaleTailnet `json:"tailnet,omitempty"`
	Peers         []TailscalePeer   `json:"peers"`
	Health        []string          `json:"health"`
	InstallHint   string            `json:"install_hint,omitempty"`
	ErrorDetail   string            `json:"error_detail,omitempty"`
}

// TailscaleRawStatus models the CLI output of `tailscale status --json`.
type TailscaleRawStatus struct {
	Version      string `json:"Version"`
	BackendState string `json:"BackendState"`
	AuthURL      string `json:"AuthURL"`
	Self         struct {
		HostName     string   `json:"HostName"`
		DNSName      string   `json:"DNSName"`
		TailscaleIPs []string `json:"TailscaleIPs"`
		OS           string   `json:"OS"`
		Online       bool     `json:"Online"`
		Relay        string   `json:"Relay"`
	} `json:"Self"`
	Health         []string `json:"Health"`
	MagicDNSSuffix string   `json:"MagicDNSSuffix"`
	CurrentTailnet *struct {
		Name            string `json:"Name"`
		MagicDNSSuffix  string `json:"MagicDNSSuffix"`
		MagicDNSEnabled bool   `json:"MagicDNSEnabled"`
	} `json:"CurrentTailnet"`
	Peer map[string]struct {
		HostName     string   `json:"HostName"`
		DNSName      string   `json:"DNSName"`
		TailscaleIPs []string `json:"TailscaleIPs"`
		OS           string   `json:"OS"`
		Online       bool     `json:"Online"`
		LastSeen     string   `json:"LastSeen"`
		Relay        string   `json:"Relay"`
		ExitNode     bool     `json:"ExitNode"`
	} `json:"Peer"`
}

var (
	tailscaleInstallJSON = "/tmp/qmanager_tailscale_install.json"
	tailscaleInstallLog  = "/tmp/qmanager_tailscale_install.log"
)

const (
	tailscaleInitScript = "/etc/init.d/tailscale"
	tailscaleInstallCmd = "opkg update && opkg install --force-space tailscale && /etc/init.d/tailscale enable && /etc/init.d/tailscale start"
)

// TailscaleHandler manages Tailscale VPN daemon interactions on OpenWrt/ImmortalWrt.
type TailscaleHandler struct {
	mu            sync.Mutex
	isInstalling  bool
	statusExec    func() ([]byte, error)
	systemctlExec func(action string) error
}

// NewTailscaleHandler creates a new TailscaleHandler.
func NewTailscaleHandler() *TailscaleHandler {
	return &TailscaleHandler{
		statusExec: func() ([]byte, error) {
			ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
			defer cancel()
			return exec.CommandContext(ctx, "tailscale", "status", "--json").Output()
		},
		systemctlExec: func(action string) error {
			ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
			defer cancel()
			if _, err := os.Stat(tailscaleInitScript); err == nil {
				return exec.CommandContext(ctx, tailscaleInitScript, action).Run()
			}
			return exec.CommandContext(ctx, "systemctl", action, "tailscaled").Run()
		},
	}
}

// isTailscaleInstalled checks if the tailscale binary exists in PATH or standard OpenWrt locations.
func isTailscaleInstalled() bool {
	if _, err := exec.LookPath("tailscale"); err == nil {
		return true
	}
	for _, p := range []string{"/usr/sbin/tailscale", "/usr/bin/tailscale"} {
		if _, err := os.Stat(p); err == nil {
			return true
		}
	}
	return false
}

// isTailscaleRunning checks if the tailscaled daemon is active.
func isTailscaleRunning() bool {
	out, err := exec.Command("pidof", "tailscaled").Output()
	if err == nil && len(strings.TrimSpace(string(out))) > 0 {
		return true
	}
	out, err = exec.Command("systemctl", "is-active", "tailscaled").Output()
	return err == nil && strings.TrimSpace(string(out)) == "active"
}

// isTailscaleBootEnabled checks if the OpenWrt init script or systemd unit is enabled on boot.
func isTailscaleBootEnabled() bool {
	if matches, err := filepath.Glob("/etc/rc.d/S*tailscale*"); err == nil && len(matches) > 0 {
		return true
	}
	if _, err := os.Stat(tailscaleInitScript); err == nil {
		return exec.Command(tailscaleInitScript, "enabled").Run() == nil
	}
	out, err := exec.Command("systemctl", "is-enabled", "tailscaled").Output()
	return err == nil && strings.TrimSpace(string(out)) == "enabled"
}

// isSSHEnabled checks if Tailscale SSH is enabled in debug prefs.
func isSSHEnabled() bool {
	out, err := exec.Command("tailscale", "debug", "prefs").Output()
	if err == nil {
		var prefs struct {
			RunSSH bool `json:"RunSSH"`
		}
		if err := json.Unmarshal(out, &prefs); err == nil {
			return prefs.RunSSH
		}
	}
	return false
}

// HandleTailscale handles GET/POST /cgi-bin/quecmanager/vpn/tailscale.sh and /api/vpn/tailscale
func (h *TailscaleHandler) HandleTailscale(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		h.handleGetStatus(w, r)
		return
	}

	if r.Method == http.MethodPost {
		h.handlePostAction(w, r)
		return
	}

	Error(w, http.StatusMethodNotAllowed, "Method not allowed")
}

func (h *TailscaleHandler) handleGetStatus(w http.ResponseWriter, r *http.Request) {
	installed := isTailscaleInstalled()
	if !installed {
		JSON(w, http.StatusOK, TailscaleStatus{
			Success:       true,
			Installed:     false,
			DaemonRunning: false,
			EnabledOnBoot: false,
			SSHEnabled:    false,
			BackendState:  "NoState",
			Peers:         []TailscalePeer{},
			Health:        []string{},
			InstallHint:   tailscaleInstallCmd,
		})
		return
	}

	running := isTailscaleRunning()
	bootEnabled := isTailscaleBootEnabled()
	sshOn := isSSHEnabled()
	lanSubnet := detectLanSubnet()
	subnetOn := isSubnetRouterEnabled()

	if !running {
		JSON(w, http.StatusOK, TailscaleStatus{
			Success:             true,
			Installed:           true,
			DaemonRunning:       false,
			EnabledOnBoot:       bootEnabled,
			SSHEnabled:          sshOn,
			SubnetRouterEnabled: subnetOn,
			LanSubnet:           lanSubnet,
			BackendState:        "Stopped",
			Peers:               []TailscalePeer{},
			Health:              []string{},
		})
		return
	}

	out, err := h.statusExec()
	if err != nil {
		JSON(w, http.StatusOK, TailscaleStatus{
			Success:       true,
			Installed:     true,
			DaemonRunning: true,
			EnabledOnBoot: bootEnabled,
			SSHEnabled:    sshOn,
			BackendState:  "Starting",
			Peers:         []TailscalePeer{},
			Health:        []string{"Waiting for Tailscale socket..."},
		})
		return
	}

	var raw TailscaleRawStatus
	if err := json.Unmarshal(out, &raw); err != nil {
		JSON(w, http.StatusOK, TailscaleStatus{
			Success:       true,
			Installed:     true,
			DaemonRunning: true,
			EnabledOnBoot: bootEnabled,
			SSHEnabled:    sshOn,
			BackendState:  "Unknown",
			Peers:         []TailscalePeer{},
			Health:        []string{},
		})
		return
	}

	status := TailscaleStatus{
		Success:             true,
		Installed:           true,
		DaemonRunning:       true,
		EnabledOnBoot:       bootEnabled,
		SSHEnabled:          sshOn,
		SubnetRouterEnabled: subnetOn,
		LanSubnet:           lanSubnet,
		Version:             raw.Version,
		BackendState:  raw.BackendState,
		AuthURL:       raw.AuthURL,
		Peers:         make([]TailscalePeer, 0),
		Health:        raw.Health,
	}
	if status.Health == nil {
		status.Health = make([]string, 0)
	}

	ips := raw.Self.TailscaleIPs
	if ips == nil {
		ips = make([]string, 0)
	}
	status.Self = &TailscaleSelf{
		Hostname:     raw.Self.HostName,
		DNSName:      raw.Self.DNSName,
		TailscaleIPs: ips,
		Online:       raw.Self.Online,
		OS:           raw.Self.OS,
		Relay:        raw.Self.Relay,
	}

	if raw.CurrentTailnet != nil {
		status.Tailnet = &TailscaleTailnet{
			Name:            raw.CurrentTailnet.Name,
			MagicDNSSuffix:  raw.CurrentTailnet.MagicDNSSuffix,
			MagicDNSEnabled: raw.CurrentTailnet.MagicDNSEnabled,
		}
	} else if raw.MagicDNSSuffix != "" {
		status.Tailnet = &TailscaleTailnet{
			Name:            raw.MagicDNSSuffix,
			MagicDNSSuffix:  raw.MagicDNSSuffix,
			MagicDNSEnabled: true,
		}
	}

	for _, p := range raw.Peer {
		peerIPs := p.TailscaleIPs
		if peerIPs == nil {
			peerIPs = make([]string, 0)
		}
		status.Peers = append(status.Peers, TailscalePeer{
			Hostname:     p.HostName,
			DNSName:      p.DNSName,
			TailscaleIPs: peerIPs,
			OS:           p.OS,
			Online:       p.Online,
			LastSeen:     p.LastSeen,
			Relay:        p.Relay,
			ExitNode:     p.ExitNode,
		})
	}

	JSON(w, http.StatusOK, status)
}

func (h *TailscaleHandler) handlePostAction(w http.ResponseWriter, r *http.Request) {
	var payload struct {
		Action    string `json:"action"`
		AuthKey   string `json:"auth_key,omitempty"`
		Hostname  string `json:"hostname,omitempty"`
		EnableSSH    bool   `json:"enable_ssh,omitempty"`
		AdvertiseLAN bool   `json:"advertise_lan,omitempty"`
		Enabled      *bool  `json:"enabled,omitempty"`
	}

	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		Error(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}

	switch payload.Action {
	case "connect", "up":
		if !isTailscaleRunning() {
			_ = h.systemctlExec("start")
			time.Sleep(1 * time.Second)
		}

		// Always keep --accept-dns=false so MagicDNS does not override local DNS proxies (e.g., CoreTunnel 127.0.0.1#6053).
		args := []string{"up", "--reset", "--accept-dns=false"}
		if payload.AuthKey != "" {
			args = append(args, "--authkey="+payload.AuthKey)
		}
		if payload.Hostname != "" {
			args = append(args, "--hostname="+payload.Hostname)
		}
		if payload.EnableSSH {
			args = append(args, "--ssh")
		}
		if payload.AdvertiseLAN || isSubnetRouterEnabled() {
			if cidr := detectLanSubnet(); cidr != "" {
				args = append(args, "--advertise-routes="+cidr)
			}
			ensureTailscaleFirewall(true)
		} else {
			ensureTailscaleFirewall(false)
		}

		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
			defer cancel()
			_ = exec.CommandContext(ctx, "tailscale", args...).Run()
		}()

		authURL := ""
		alreadyAuth := false
		if !isRunningUnderGoTest() {
			deadline := time.Now().Add(6 * time.Second)
			for {
				time.Sleep(500 * time.Millisecond)
				out, err := h.statusExec()
				if err == nil {
					var raw TailscaleRawStatus
					if json.Unmarshal(out, &raw) == nil {
						authURL = raw.AuthURL
						if raw.BackendState == "Running" {
							alreadyAuth = true
						}
					}
				}
				if authURL != "" || alreadyAuth || time.Now().After(deadline) {
					break
				}
			}
		}

		JSON(w, http.StatusOK, map[string]interface{}{
			"success":               true,
			"auth_url":              authURL,
			"already_authenticated": alreadyAuth,
			"message":               "Tailscale connecting",
		})

	case "disconnect", "down":
		_ = exec.Command("tailscale", "down").Run()
		JSON(w, http.StatusOK, map[string]interface{}{
			"success": true,
			"message": "Tailscale disconnected",
		})

	case "logout":
		_ = exec.Command("tailscale", "logout").Run()
		JSON(w, http.StatusOK, map[string]interface{}{
			"success": true,
			"message": "Tailscale logged out",
		})

	case "start_service":
		if err := h.systemctlExec("start"); err != nil {
			Error(w, http.StatusInternalServerError, "Failed to start tailscale service")
			return
		}
		JSON(w, http.StatusOK, map[string]interface{}{
			"success": true,
			"message": "Service started",
		})

	case "stop_service":
		if err := h.systemctlExec("stop"); err != nil {
			Error(w, http.StatusInternalServerError, "Failed to stop tailscale service")
			return
		}
		JSON(w, http.StatusOK, map[string]interface{}{
			"success": true,
			"message": "Service stopped",
		})

	case "set_boot_enabled":
		enable := true
		if payload.Enabled != nil {
			enable = *payload.Enabled
		}
		action := "enable"
		if !enable {
			action = "disable"
		}
		_ = h.systemctlExec(action)
		JSON(w, http.StatusOK, map[string]interface{}{
			"success": true,
			"message": fmt.Sprintf("Service %sd on boot", action),
		})

	case "set_ssh":
		enable := true
		if payload.Enabled != nil {
			enable = *payload.Enabled
		}
		val := "true"
		if !enable {
			val = "false"
		}
		_ = exec.Command("tailscale", "set", fmt.Sprintf("--ssh=%s", val)).Run()
		JSON(w, http.StatusOK, map[string]interface{}{
			"success": true,
			"message": "SSH setting updated",
		})

	case "set_subnet_router":
		enable := true
		if payload.Enabled != nil {
			enable = *payload.Enabled
		}
		cidr := detectLanSubnet()
		if enable && cidr != "" {
			_ = exec.Command("tailscale", "set", "--advertise-routes="+cidr).Run()
			ensureTailscaleFirewall(true)
		} else {
			_ = exec.Command("tailscale", "set", "--advertise-routes=").Run()
			ensureTailscaleFirewall(false)
		}
		JSON(w, http.StatusOK, map[string]interface{}{
			"success": true,
			"lan_subnet": cidr,
			"message": "LAN subnet router setting updated",
		})

	case "install":
		h.mu.Lock()
		if h.isInstalling {
			h.mu.Unlock()
			JSON(w, http.StatusOK, map[string]interface{}{
				"success": true,
				"status":  "running",
				"message": "Installation already in progress",
			})
			return
		}
		h.isInstalling = true
		h.mu.Unlock()

		go h.performInstallation()

		JSON(w, http.StatusOK, map[string]interface{}{
			"success": true,
			"status":  "running",
			"message": "Installation started via opkg",
		})

	case "install_status":
		h.handleInstallStatus(w)

	case "uninstall":
		_ = h.systemctlExec("stop")
		_ = h.systemctlExec("disable")
		if _, err := exec.LookPath("opkg"); err == nil {
			_ = exec.Command("opkg", "remove", "tailscale").Run()
		}
		_ = exec.Command("sync").Run()

		JSON(w, http.StatusOK, map[string]interface{}{
			"success": true,
			"message": "Tailscale uninstalled successfully",
		})

	default:
		JSON(w, http.StatusOK, map[string]interface{}{
			"success": true,
		})
	}
}

func (h *TailscaleHandler) handleInstallStatus(w http.ResponseWriter) {
	data, err := os.ReadFile(tailscaleInstallJSON)
	if err != nil {
		JSON(w, http.StatusOK, map[string]interface{}{
			"success": true,
			"status":  "idle",
		})
		return
	}

	var res map[string]interface{}
	if err := json.Unmarshal(data, &res); err != nil {
		JSON(w, http.StatusOK, map[string]interface{}{
			"success": true,
			"status":  "idle",
		})
		return
	}

	if logData, err := os.ReadFile(tailscaleInstallLog); err == nil {
		res["log"] = string(logData)
	}

	res["success"] = true
	JSON(w, http.StatusOK, res)
}

func writeInstallProgress(status, message, detail string) {
	entry := map[string]interface{}{
		"status":  status,
		"message": message,
		"detail":  detail,
		"time":    time.Now().Format(time.RFC3339),
	}
	bytes, _ := json.Marshal(entry)
	_ = os.WriteFile(tailscaleInstallJSON, bytes, 0644)

	logLine := fmt.Sprintf("[%s] %s: %s\n", time.Now().Format("15:04:05"), message, detail)
	f, err := os.OpenFile(tailscaleInstallLog, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0644)
	if err == nil {
		_, _ = f.WriteString(logLine)
		_ = f.Close()
	}
}

func (h *TailscaleHandler) performInstallation() {
	defer func() {
		h.mu.Lock()
		h.isInstalling = false
		h.mu.Unlock()
	}()

	_ = os.Remove(tailscaleInstallLog)
	writeInstallProgress("running", "Preparing ImmortalWrt opkg", "Refreshing package lists (opkg update)")

	if _, err := exec.LookPath("opkg"); err != nil {
		writeInstallProgress("error", "opkg not found", "This installer requires OpenWrt / ImmortalWrt opkg")
		return
	}

	ctxUpd, cancelUpd := context.WithTimeout(context.Background(), 90*time.Second)
	outUpd, err := exec.CommandContext(ctxUpd, "opkg", "update").CombinedOutput()
	cancelUpd()
	if err != nil {
		writeInstallProgress("error", "opkg update failed", strings.TrimSpace(string(outUpd)))
		return
	}

	writeInstallProgress("running", "Installing Tailscale package", "Running opkg install --force-space tailscale")
	ctxInst, cancelInst := context.WithTimeout(context.Background(), 180*time.Second)
	outInst, err := exec.CommandContext(ctxInst, "opkg", "install", "--force-space", "tailscale").CombinedOutput()
	cancelInst()
	if err != nil {
		writeInstallProgress("error", "opkg install failed", strings.TrimSpace(string(outInst)))
		return
	}

	writeInstallProgress("running", "Enabling Tailscale service", "Configuring /etc/init.d/tailscale")
	if _, err := os.Stat(tailscaleInitScript); err == nil {
		_ = exec.Command(tailscaleInitScript, "enable").Run()
		if err := exec.Command(tailscaleInitScript, "start").Run(); err != nil {
			writeInstallProgress("error", "Failed to start Tailscale service", err.Error())
			return
		}
	}
	_ = exec.Command("sync").Run()

	writeInstallProgress("complete", "Installation successful", "Tailscale installed via opkg and service is running")
}

// detectLanSubnet returns the primary br-lan IPv4 CIDR (e.g. 192.168.8.0/24).
func detectLanSubnet() string {
	out, err := exec.Command("ip", "-4", "-o", "addr", "show", "dev", "br-lan").Output()
	if err == nil {
		for _, field := range strings.Fields(string(out)) {
			if strings.Contains(field, "/") {
				if _, ipNet, parseErr := net.ParseCIDR(field); parseErr == nil && ipNet != nil {
					return ipNet.String()
				}
			}
		}
	}
	return "192.168.8.0/24"
}

// isSubnetRouterEnabled reports whether Tailscale currently advertises any subnet routes.
func isSubnetRouterEnabled() bool {
	out, err := exec.Command("tailscale", "debug", "prefs").Output()
	if err != nil {
		return false
	}
	var prefs struct {
		AdvertiseRoutes []string `json:"AdvertiseRoutes"`
	}
	if err := json.Unmarshal(out, &prefs); err != nil {
		return false
	}
	for _, r := range prefs.AdvertiseRoutes {
		if strings.TrimSpace(r) != "" {
			return true
		}
	}
	return false
}

// ensureTailscaleFirewall configures OpenWrt UCI firewall rules for tailscale0
// so tailnet peers can always reach the router itself and, when enabled, LAN devices.
func ensureTailscaleFirewall(forwardLan bool) {
	if isRunningUnderGoTest() {
		return
	}
	if _, err := exec.LookPath("uci"); err != nil {
		return
	}
	cmds := [][]string{
		{"uci", "set", "firewall.tailscale=zone"},
		{"uci", "set", "firewall.tailscale.name=tailscale"},
		{"uci", "set", "firewall.tailscale.device=tailscale0"},
		{"uci", "set", "firewall.tailscale.input=ACCEPT"},
		{"uci", "set", "firewall.tailscale.output=ACCEPT"},
		{"uci", "set", "firewall.tailscale.forward=ACCEPT"},
		{"uci", "set", "firewall.tailscale.masq=1"},
		{"uci", "set", "firewall.tailscale.mtu_fix=1"},
	}
	if forwardLan {
		cmds = append(cmds,
			[]string{"uci", "set", "firewall.tailscale_to_lan=forwarding"},
			[]string{"uci", "set", "firewall.tailscale_to_lan.src=tailscale"},
			[]string{"uci", "set", "firewall.tailscale_to_lan.dest=lan"},
			[]string{"uci", "set", "firewall.lan_to_tailscale=forwarding"},
			[]string{"uci", "set", "firewall.lan_to_tailscale.src=lan"},
			[]string{"uci", "set", "firewall.lan_to_tailscale.dest=tailscale"},
		)
	} else {
		cmds = append(cmds,
			[]string{"uci", "-q", "delete", "firewall.tailscale_to_lan"},
			[]string{"uci", "-q", "delete", "firewall.lan_to_tailscale"},
		)
	}
	cmds = append(cmds, []string{"uci", "commit", "firewall"})
	for _, c := range cmds {
		_ = exec.Command(c[0], c[1:]...).Run()
	}
	if _, err := os.Stat("/etc/init.d/firewall"); err == nil {
		_ = exec.Command("/etc/init.d/firewall", "reload").Run()
	}
}
