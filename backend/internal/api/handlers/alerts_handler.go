package handlers

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/smtp"
	"os"
	"strings"
	"sync"
	"time"

	"qmanager/internal/atengine"
	"qmanager/internal/platform"
	"qmanager/internal/telegram"
)

var defaultAlertsConfigPath = "/etc/qmanager/alerts_config.json"
var defaultRebootHistoryPath = "/etc/qmanager/reboot_history.json"
var defaultRebootCausePath = "/etc/qmanager/reboot_cause.tmp"
var defaultLastBootIDPath = "/etc/qmanager/last_boot_id"

// RebootHistoryEntry records a device boot with its inferred or explicit cause.
type RebootHistoryEntry struct {
	Epoch int64  `json:"epoch"`
	Cause string `json:"cause"`
}

// AlertsConfig represents the persisted alerts configuration.
type AlertsConfig struct {
	SMS     map[string]interface{} `json:"sms"`
	Email   map[string]interface{} `json:"email"`
	Discord map[string]interface{} `json:"discord"`
	Routing map[string]interface{} `json:"routing"`
}

// AlertsHandler handles GET/POST /cgi-bin/quecmanager/monitoring/alerts.sh
type AlertsHandler struct {
	mu            sync.Mutex
	engine        *atengine.Engine
	deps          telegram.BotDeps
	bot           *telegram.Bot
	watcherActive bool
	sms           map[string]interface{}
	email         map[string]interface{}
	discord       map[string]interface{}
	routing       map[string]interface{}
	logs          []map[string]interface{}
	reboots       []RebootHistoryEntry
	configPath    string
}

// NewAlertsHandler creates a new AlertsHandler.
func NewAlertsHandler() *AlertsHandler {
	h := &AlertsHandler{
		sms: map[string]interface{}{
			"enabled":           false,
			"recipient_phone":   "",
			"threshold_minutes": 5,
			"configured":        false,
		},
		email: map[string]interface{}{
			"enabled":           false,
			"sender_email":      "",
			"recipient_email":   "",
			"app_password_set":  false,
			"threshold_minutes": 5,
			"msmtp_installed":   true,
			"configured":        false,
		},
		discord: map[string]interface{}{
			"enabled":           false,
			"owner_discord_id":  "",
			"token_set":         false,
			"threshold_minutes": 5,
			"connected":         false,
			"configured":        false,
		},
		routing: map[string]interface{}{
			"events": map[string]interface{}{
				"connection_lost":     map[string]bool{"sms": true, "email": false, "discord": false},
				"connection_restored": map[string]bool{"sms": true, "email": false, "discord": false},
				"reboot":              map[string]bool{"sms": false, "email": false, "discord": false},
			},
		},
		logs:       make([]map[string]interface{}, 0),
		reboots:    make([]RebootHistoryEntry, 0),
		configPath: defaultAlertsConfigPath,
	}
	h.loadConfigLocked()
	return h
}

// SetEngine attaches the live AT engine for real SMS alert delivery.
func (h *AlertsHandler) SetEngine(eng *atengine.Engine) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.engine = eng
	h.deps.Engine = eng
	if h.bot != nil {
		h.bot.UpdateDeps(h.deps)
	}
}

// AttachServices binds live telemetry, modem, and network services for automatic alerts and Telegram bot control.
func (h *AlertsHandler) AttachServices(deps telegram.BotDeps) {
	h.mu.Lock()
	h.deps = deps
	if deps.Engine != nil {
		h.engine = deps.Engine
	}
	if h.bot == nil {
		h.bot = telegram.NewBot(deps)
	} else {
		h.bot.UpdateDeps(deps)
	}

	enabled := mapBool(h.discord, "enabled")
	token := mapStr(h.discord, "bot_token")
	chatID := mapStr(h.discord, "owner_discord_id")
	configured := token != "" && chatID != ""
	if configured {
		h.discord["configured"] = true
		h.discord["connected"] = true
	}

	startLive := !isRunningUnderGoTest()
	h.bot.Configure(enabled, token, chatID, startLive)

	if startLive && !h.watcherActive {
		h.watcherActive = true
		cause := h.recordCurrentBootLocked()
		h.mu.Unlock()
		go h.watcherLoop(cause)
		return
	}
	h.mu.Unlock()
}

func (h *AlertsHandler) recordCurrentBootLocked() string {
	if data, err := os.ReadFile(defaultRebootHistoryPath); err == nil {
		var list []RebootHistoryEntry
		if json.Unmarshal(data, &list) == nil {
			h.reboots = list
		}
	}
	bootID := ""
	if rawID, err := os.ReadFile("/proc/sys/kernel/random/boot_id"); err == nil {
		bootID = strings.TrimSpace(string(rawID))
	}
	if bootID != "" {
		if prevRaw, err := os.ReadFile(defaultLastBootIDPath); err == nil {
			if strings.TrimSpace(string(prevRaw)) == bootID {
				// Same kernel boot (e.g., qmanager restarted during opkg upgrade).
				return ""
			}
		}
		_ = platform.AtomicWriteFile(defaultLastBootIDPath, []byte(bootID+"\n"), 0644)
	}
	cause := "unplanned"
	if raw, err := os.ReadFile(defaultRebootCausePath); err == nil {
		c := strings.TrimSpace(string(raw))
		if c == "watchdog" || c == "user" || c == "scheduled" || c == "unplanned" {
			cause = c
		}
		_ = os.Remove(defaultRebootCausePath)
	}
	entry := RebootHistoryEntry{
		Epoch: time.Now().Unix(),
		Cause: cause,
	}
	h.reboots = append([]RebootHistoryEntry{entry}, h.reboots...)
	if len(h.reboots) > 30 {
		h.reboots = h.reboots[:30]
	}
	if encoded, err := json.MarshalIndent(h.reboots, "", "  "); err == nil {
		_ = platform.AtomicWriteFile(defaultRebootHistoryPath, encoded, 0644)
	}
	return cause
}

func (h *AlertsHandler) loadConfigLocked() {
	if h.configPath == "" {
		return
	}
	data, err := os.ReadFile(h.configPath)
	if err != nil {
		return
	}
	var cfg AlertsConfig
	if err := json.Unmarshal(data, &cfg); err != nil {
		return
	}
	if cfg.SMS != nil {
		for k, v := range cfg.SMS {
			h.sms[k] = v
		}
	}
	if cfg.Email != nil {
		for k, v := range cfg.Email {
			h.email[k] = v
		}
	}
	if cfg.Discord != nil {
		for k, v := range cfg.Discord {
			h.discord[k] = v
		}
		if mapStr(h.discord, "bot_token") != "" && mapStr(h.discord, "owner_discord_id") != "" {
			h.discord["token_set"] = true
			h.discord["configured"] = true
			h.discord["connected"] = true
		}
	}
	if cfg.Routing != nil {
		h.routing = cfg.Routing
	}
	// Note: h.logs is explicitly NOT loaded from disk, maintaining RAM-only volatility
}

func (h *AlertsHandler) saveConfigLocked() error {
	if h.configPath == "" {
		return nil
	}
	cfg := AlertsConfig{
		SMS:     h.sms,
		Email:   h.email,
		Discord: h.discord,
		Routing: h.routing,
	}
	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}
	return platform.AtomicWriteFile(h.configPath, data, 0644)
}

// SetStoragePath sets the configuration file path.
func (h *AlertsHandler) SetStoragePath(path string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.configPath = path
}

// SetConfigPath sets the configuration file path (alias for SetStoragePath).
func (h *AlertsHandler) SetConfigPath(path string) {
	h.SetStoragePath(path)
}

// LoadConfig reloads the configuration from disk.
func (h *AlertsHandler) LoadConfig() error {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.loadConfigLocked()
	return nil
}

func mapStr(m map[string]interface{}, key string) string {
	if m == nil {
		return ""
	}
	if s, ok := m[key].(string); ok {
		return strings.TrimSpace(s)
	}
	return ""
}

func mapBool(m map[string]interface{}, key string) bool {
	if m == nil {
		return false
	}
	if b, ok := m[key].(bool); ok {
		return b
	}
	return false
}

func mapInt(m map[string]interface{}, key string, fallback int) int {
	if m == nil {
		return fallback
	}
	switch v := m[key].(type) {
	case int:
		if v > 0 {
			return v
		}
	case float64:
		if int(v) > 0 {
			return int(v)
		}
	}
	return fallback
}

func sanitizeChannelForResponse(src map[string]interface{}, secretKeys ...string) map[string]interface{} {
	out := make(map[string]interface{}, len(src))
	secretSet := make(map[string]bool, len(secretKeys))
	for _, k := range secretKeys {
		secretSet[k] = true
	}
	for k, v := range src {
		if secretSet[k] {
			continue
		}
		out[k] = v
	}
	return out
}

func (h *AlertsHandler) isEventRoutedLocked(eventKey, channel string) bool {
	eventsRaw, ok := h.routing["events"]
	if !ok || eventsRaw == nil {
		return false
	}
	switch evMap := eventsRaw.(type) {
	case map[string]interface{}:
		rowRaw, exists := evMap[eventKey]
		if !exists || rowRaw == nil {
			return false
		}
		switch row := rowRaw.(type) {
		case map[string]bool:
			return row[channel]
		case map[string]interface{}:
			b, _ := row[channel].(bool)
			return b
		}
	}
	return false
}

func (h *AlertsHandler) sendRealSMS(ctx context.Context, eng *atengine.Engine, phone, msg string) error {
	if eng == nil {
		return fmt.Errorf("AT engine unavailable")
	}
	if phone == "" {
		return fmt.Errorf("recipient phone number is empty")
	}
	reqCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	if _, err := eng.ExecContext(reqCtx, "AT+CMGF=1"); err != nil {
		return fmt.Errorf("AT+CMGF=1 failed: %w", err)
	}
	cmgsCmd := fmt.Sprintf("AT+CMGS=\"%s\"\r%s\x1A", phone, msg)
	if _, err := eng.ExecContext(reqCtx, cmgsCmd); err != nil {
		return fmt.Errorf("AT+CMGS failed: %w", err)
	}
	return nil
}

func sendRealEmail(sender, recipient, appPassword, subject, body string) error {
	if sender == "" || recipient == "" || appPassword == "" {
		return fmt.Errorf("email sender, recipient, and app password are required")
	}
	host := "smtp.gmail.com"
	port := 587
	auth := smtp.PlainAuth("", sender, appPassword, host)
	addr := fmt.Sprintf("%s:%d", host, port)
	raw := fmt.Sprintf("From: %s\r\nTo: %s\r\nSubject: %s\r\n\r\n%s\r\n", sender, recipient, subject, body)
	return smtp.SendMail(addr, auth, sender, []string{recipient}, []byte(raw))
}

func sendRealTelegram(ctx context.Context, botToken, chatID, body string) error {
	return telegram.SendMessageDirect(ctx, nil, "", botToken, chatID, body, nil)
}

func (h *AlertsHandler) recordLog(trigger, channel, recipient, message string, sendErr error) {
	status := "sent"
	if sendErr != nil {
		status = "failed"
	}
	entry := map[string]interface{}{
		"timestamp": time.Now().Format("2006-01-02 15:04:05"),
		"trigger":   trigger,
		"channel":   channel,
		"recipient": recipient,
		"message":   message,
		"status":    status,
	}
	if sendErr != nil {
		entry["error"] = sendErr.Error()
	}
	h.mu.Lock()
	h.logs = append(h.logs, entry)
	if len(h.logs) > 500 {
		h.logs = h.logs[len(h.logs)-500:]
	}
	h.mu.Unlock()
}

func (h *AlertsHandler) dispatchChannel(parentCtx context.Context, trigger, channel, plainMsg, htmlMsg string) {
	ctx, cancel := context.WithTimeout(parentCtx, 20*time.Second)
	defer cancel()
	h.mu.Lock()
	eng := h.engine
	smsEnabled := mapBool(h.sms, "enabled")
	phone := mapStr(h.sms, "recipient_phone")
	emailEnabled := mapBool(h.email, "enabled")
	sender := mapStr(h.email, "sender_email")
	recipient := mapStr(h.email, "recipient_email")
	appPass := mapStr(h.email, "app_password")
	tgEnabled := mapBool(h.discord, "enabled")
	botToken := mapStr(h.discord, "bot_token")
	chatID := mapStr(h.discord, "owner_discord_id")
	routed := h.isEventRoutedLocked(trigger, channel)
	h.mu.Unlock()

	if !routed {
		return
	}

	switch channel {
	case "sms":
		if !smsEnabled || phone == "" {
			return
		}
		err := h.sendRealSMS(ctx, eng, phone, plainMsg)
		h.recordLog(trigger, "sms", phone, plainMsg, err)
	case "email":
		if !emailEnabled || sender == "" || recipient == "" || appPass == "" {
			return
		}
		err := sendRealEmail(sender, recipient, appPass, "QManager Alert: "+trigger, plainMsg)
		h.recordLog(trigger, "email", recipient, plainMsg, err)
	case "discord":
		if !tgEnabled || botToken == "" || chatID == "" {
			return
		}
		err := sendRealTelegram(ctx, botToken, chatID, htmlMsg)
		h.recordLog(trigger, "discord", chatID, plainMsg, err)
	}
}

func (h *AlertsHandler) watcherLoop(bootCause string) {
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()

	var outageStart time.Time
	var smsLostSent bool
	var rebootAlertSent bool

	for range ticker.C {
		h.mu.Lock()
		prober := h.deps.Prober
		poller := h.deps.Poller
		smsWaitMin := mapInt(h.sms, "threshold_minutes", 5)
		emailWaitMin := mapInt(h.email, "threshold_minutes", 5)
		tgWaitMin := mapInt(h.discord, "threshold_minutes", 5)
		h.mu.Unlock()

		online := false
		var rttMs float64
		if prober != nil {
			ps := prober.GetStats()
			if len(ps.RecentPoints) > 0 {
				online = ps.LossPct < 100.0
				rttMs = ps.AvgMs
			}
		} else if poller != nil {
			if st := poller.GetStatus(); st != nil {
				online = st.Online
			}
		}

		if online && !rebootAlertSent {
			rebootAlertSent = true
			plain := fmt.Sprintf("Orbi LBR20 modem/router rebooted (cause: %s) and is back online.", bootCause)
			htmlMsg := fmt.Sprintf("ًں”„ <b>Modem/Router Rebooted â€” Orbi LBR20</b>\nCause: <code>%s</code>\nStatus: Online (RTT %.0f ms)", bootCause, rttMs)
			go h.dispatchChannel(context.Background(), "reboot", "sms", plain, htmlMsg)
			go h.dispatchChannel(context.Background(), "reboot", "email", plain, htmlMsg)
			go h.dispatchChannel(context.Background(), "reboot", "discord", plain, htmlMsg)
		}

		if !online {
			if outageStart.IsZero() {
				outageStart = time.Now()
				smsLostSent = false
			}
			elapsed := time.Since(outageStart)
			if !smsLostSent && elapsed >= time.Duration(smsWaitMin)*time.Minute {
				smsLostSent = true
				plain := fmt.Sprintf("Orbi LBR20 internet connection lost for %d min.", int(elapsed.Minutes()))
				go h.dispatchChannel(context.Background(), "connection_lost", "sms", plain, plain)
			}
		} else if !outageStart.IsZero() {
			outageDur := time.Since(outageStart).Round(time.Second)
			outageStart = time.Time{}
			smsLostSent = false

			plain := fmt.Sprintf("Orbi LBR20 connection restored after %s (RTT %.0f ms).", outageDur, rttMs)
			htmlMsg := fmt.Sprintf("ًںں¢ <b>Connection Restored â€” Orbi LBR20</b>\nOutage duration: <code>%s</code>\nLatency: <code>%.0f ms</code>", outageDur, rttMs)

			if outageDur >= time.Duration(smsWaitMin)*time.Minute {
				go h.dispatchChannel(context.Background(), "connection_restored", "sms", plain, htmlMsg)
			}
			if outageDur >= time.Duration(emailWaitMin)*time.Minute {
				go h.dispatchChannel(context.Background(), "connection_restored", "email", plain, htmlMsg)
			}
			if outageDur >= time.Duration(tgWaitMin)*time.Minute {
				go h.dispatchChannel(context.Background(), "connection_restored", "discord", plain, htmlMsg)
			}
		}
	}
}

// HandleAlerts handles GET/POST /cgi-bin/quecmanager/monitoring/alerts.sh
func (h *AlertsHandler) HandleAlerts(w http.ResponseWriter, r *http.Request) {
	h.mu.Lock()

	if r.Method == http.MethodGet {
		action := r.URL.Query().Get("action")
		if action == "get_log" {
			entries := h.logs
			if entries == nil {
				entries = make([]map[string]interface{}, 0)
			}
			h.mu.Unlock()
			JSON(w, http.StatusOK, map[string]interface{}{
				"success":         true,
				"entries":         entries,
				"total":           len(entries),
				"total_events":    len(entries),
				"filtered_events": len(entries),
			})
			return
		}

		reboots := h.reboots
		if reboots == nil {
			reboots = make([]RebootHistoryEntry, 0)
		}
		resp := map[string]interface{}{
			"success": true,
			"channels": map[string]interface{}{
				"sms":     sanitizeChannelForResponse(h.sms),
				"email":   sanitizeChannelForResponse(h.email, "app_password"),
				"discord": sanitizeChannelForResponse(h.discord, "bot_token"),
			},
			"routing": h.routing,
			"capabilities": map[string]interface{}{
				"connection_lost": map[string]interface{}{
					"sms":            true,
					"email":          false,
					"discord":        false,
					"email_reason":   "requires_internet",
					"discord_reason": "requires_internet",
				},
				"connection_restored": map[string]interface{}{
					"sms":     true,
					"email":   true,
					"discord": true,
				},
				"reboot": map[string]interface{}{
					"sms":     true,
					"email":   true,
					"discord": true,
				},
			},
			"reboots": reboots,
		}
		h.mu.Unlock()
		JSON(w, http.StatusOK, resp)
		return
	}

	if r.Method == http.MethodPost {
		var payload struct {
			Action  string                 `json:"action"`
			Channel string                 `json:"channel,omitempty"`
			Message string                 `json:"message,omitempty"`
			SMS     map[string]interface{} `json:"sms"`
			Email   map[string]interface{} `json:"email"`
			Discord map[string]interface{} `json:"discord"`
			Routing map[string]interface{} `json:"routing"`
		}

		if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
			h.mu.Unlock()
			Error(w, http.StatusBadRequest, "Invalid JSON payload")
			return
		}

		action := payload.Action
		if action == "" {
			action = r.URL.Query().Get("action")
		}

		switch action {
		case "get_log":
			entries := h.logs
			if entries == nil {
				entries = make([]map[string]interface{}, 0)
			}
			h.mu.Unlock()
			JSON(w, http.StatusOK, map[string]interface{}{
				"success":         true,
				"entries":         entries,
				"total":           len(entries),
				"total_events":    len(entries),
				"filtered_events": len(entries),
			})
			return

		case "clear_log":
			h.logs = make([]map[string]interface{}, 0)
			h.mu.Unlock()
			JSON(w, http.StatusOK, map[string]interface{}{
				"success": true,
				"message": "Alert log cleared",
			})
			return

		case "clear_logs", "clear_activity":
			h.logs = make([]map[string]interface{}, 0)
			h.reboots = make([]RebootHistoryEntry, 0)
			if !isRunningUnderGoTest() {
				_ = os.Remove(defaultRebootHistoryPath)
			}
			h.mu.Unlock()
			JSON(w, http.StatusOK, map[string]interface{}{
				"success": true,
				"message": "Activity cleared",
			})
			return

		case "test", "send_test":
			channel := payload.Channel
			if channel == "" {
				channel = "all"
			}
			msg := payload.Message
			if msg == "" {
				msg = "QManager test alert from Orbi LBR20"
			}
			eng := h.engine
			phone := mapStr(h.sms, "recipient_phone")
			sender := mapStr(h.email, "sender_email")
			recipient := mapStr(h.email, "recipient_email")
			appPass := mapStr(h.email, "app_password")
			botToken := mapStr(h.discord, "bot_token")
			chatID := mapStr(h.discord, "owner_discord_id")
			h.mu.Unlock()

			var sendErr error
			target := "admin"
			if !isRunningUnderGoTest() {
				switch channel {
				case "sms":
					target = phone
					if eng != nil {
						sendErr = h.sendRealSMS(r.Context(), eng, phone, msg)
					}
				case "email":
					target = recipient
					sendErr = sendRealEmail(sender, recipient, appPass, "QManager Test Alert", msg)
				case "discord":
					target = chatID
					htmlMsg := fmt.Sprintf("ًں”” <b>QManager Test Alert</b>\n%s\n\nSend <code>/menu</code> to open the full router control panel.", msg)
					sendErr = sendRealTelegram(r.Context(), botToken, chatID, htmlMsg)
				}
			}

			h.recordLog("test", channel, target, msg, sendErr)

			if sendErr != nil {
				JSON(w, http.StatusOK, map[string]interface{}{
					"success": false,
					"error":   sendErr.Error(),
					"detail":  sendErr.Error(),
				})
				return
			}
			JSON(w, http.StatusOK, map[string]interface{}{
				"success": true,
				"message": "Test alert sent",
			})
			return

		default:
			if payload.SMS != nil {
				for k, v := range payload.SMS {
					h.sms[k] = v
				}
				if _, explicit := payload.SMS["configured"]; !explicit {
					h.sms["configured"] = mapStr(h.sms, "recipient_phone") != ""
				}
			}
			if payload.Email != nil {
				for k, v := range payload.Email {
					if k == "app_password" {
						if pw, ok := v.(string); ok && strings.TrimSpace(pw) != "" {
							h.email["app_password"] = strings.TrimSpace(pw)
							h.email["app_password_set"] = true
						}
						continue
					}
					h.email[k] = v
				}
				if _, explicit := payload.Email["configured"]; !explicit {
					pwSet, _ := h.email["app_password_set"].(bool)
					h.email["configured"] = mapStr(h.email, "sender_email") != "" && mapStr(h.email, "recipient_email") != "" && pwSet
				}
			}
			if payload.Discord != nil {
				for k, v := range payload.Discord {
					if k == "bot_token" {
						if tok, ok := v.(string); ok && strings.TrimSpace(tok) != "" {
							h.discord["bot_token"] = strings.TrimSpace(tok)
							h.discord["token_set"] = true
						}
						continue
					}
					h.discord[k] = v
				}
				tokSet, _ := h.discord["token_set"].(bool)
				configured := mapStr(h.discord, "owner_discord_id") != "" && tokSet
				if _, explicit := payload.Discord["configured"]; !explicit {
					h.discord["configured"] = configured
				}
				h.discord["connected"] = configured
			}
			if payload.Routing != nil {
				h.routing = payload.Routing
			}

			_ = h.saveConfigLocked()

			if h.bot != nil {
				h.bot.Configure(
					mapBool(h.discord, "enabled"),
					mapStr(h.discord, "bot_token"),
					mapStr(h.discord, "owner_discord_id"),
					!isRunningUnderGoTest(),
				)
			}
			h.mu.Unlock()

			Success(w, map[string]interface{}{"success": true, "message": "Alerts configuration saved"})
			return
		}
	}

	h.mu.Unlock()
}
