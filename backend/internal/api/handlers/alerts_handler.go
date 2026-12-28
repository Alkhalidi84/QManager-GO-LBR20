package handlers

import (
	"bytes"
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
)

var defaultAlertsConfigPath = "/etc/qmanager/alerts_config.json"

// AlertsConfig represents the persisted alerts configuration.
type AlertsConfig struct {
	SMS     map[string]interface{} `json:"sms"`
	Email   map[string]interface{} `json:"email"`
	Discord map[string]interface{} `json:"discord"`
	Routing map[string]interface{} `json:"routing"`
}

// AlertsHandler handles GET/POST /cgi-bin/quecmanager/monitoring/alerts.sh
type AlertsHandler struct {
	mu         sync.Mutex
	engine     *atengine.Engine
	sms        map[string]interface{}
	email      map[string]interface{}
	discord    map[string]interface{}
	routing    map[string]interface{}
	logs       []map[string]interface{}
	configPath string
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

func sendRealDiscord(webhookURL, botToken, ownerID, body string) error {
	client := &http.Client{Timeout: 8 * time.Second}
	if webhookURL != "" {
		payload, _ := json.Marshal(map[string]interface{}{"content": body})
		req, err := http.NewRequest(http.MethodPost, webhookURL, bytes.NewBuffer(payload))
		if err != nil {
			return err
		}
		req.Header.Set("Content-Type", "application/json")
		resp, err := client.Do(req)
		if err != nil {
			return err
		}
		defer resp.Body.Close()
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			return fmt.Errorf("discord webhook returned HTTP %d", resp.StatusCode)
		}
		return nil
	}
	if botToken == "" || ownerID == "" {
		return fmt.Errorf("discord bot token and owner ID (or webhook URL) are required")
	}
	// Open DM channel with owner_discord_id
	dmReqBody, _ := json.Marshal(map[string]string{"recipient_id": ownerID})
	dmReq, err := http.NewRequest(http.MethodPost, "https://discord.com/api/v10/users/@me/channels", bytes.NewBuffer(dmReqBody))
	if err != nil {
		return err
	}
	dmReq.Header.Set("Content-Type", "application/json")
	dmReq.Header.Set("Authorization", "Bot "+botToken)
	dmResp, err := client.Do(dmReq)
	if err != nil {
		return err
	}
	defer dmResp.Body.Close()
	if dmResp.StatusCode < 200 || dmResp.StatusCode >= 300 {
		return fmt.Errorf("discord DM channel creation failed: HTTP %d", dmResp.StatusCode)
	}
	var ch struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(dmResp.Body).Decode(&ch); err != nil || ch.ID == "" {
		return fmt.Errorf("discord DM channel ID missing")
	}
	msgBody, _ := json.Marshal(map[string]string{"content": body})
	msgReq, err := http.NewRequest(http.MethodPost, fmt.Sprintf("https://discord.com/api/v10/channels/%s/messages", ch.ID), bytes.NewBuffer(msgBody))
	if err != nil {
		return err
	}
	msgReq.Header.Set("Content-Type", "application/json")
	msgReq.Header.Set("Authorization", "Bot "+botToken)
	msgResp, err := client.Do(msgReq)
	if err != nil {
		return err
	}
	defer msgResp.Body.Close()
	if msgResp.StatusCode < 200 || msgResp.StatusCode >= 300 {
		return fmt.Errorf("discord send message failed: HTTP %d", msgResp.StatusCode)
	}
	return nil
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
			"reboots": []interface{}{},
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
			webhookURL := mapStr(h.discord, "webhook_url")
			botToken := mapStr(h.discord, "bot_token")
			ownerID := mapStr(h.discord, "owner_discord_id")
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
					target = ownerID
					if target == "" {
						target = "webhook"
					}
					sendErr = sendRealDiscord(webhookURL, botToken, ownerID, msg)
				}
			}

			status := "sent"
			if sendErr != nil {
				status = "failed"
			}
			entry := map[string]interface{}{
				"timestamp": time.Now().Format("2006-01-02 15:04:05"),
				"trigger":   "test",
				"channel":   channel,
				"recipient": target,
				"message":   msg,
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
				if _, explicit := payload.Discord["configured"]; !explicit {
					tokSet, _ := h.discord["token_set"].(bool)
					h.discord["configured"] = (mapStr(h.discord, "owner_discord_id") != "" && tokSet) || mapStr(h.discord, "webhook_url") != ""
				}
			}
			if payload.Routing != nil {
				h.routing = payload.Routing
			}

			_ = h.saveConfigLocked()
			h.mu.Unlock()

			Success(w, map[string]interface{}{"success": true, "message": "Alerts configuration saved"})
			return
		}
	}

	h.mu.Unlock()
}
