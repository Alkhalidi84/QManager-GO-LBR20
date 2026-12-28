package telegram

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"log"
	"net/http"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"time"

	"qmanager/internal/atengine"
	"qmanager/internal/config"
	"qmanager/internal/dpi"
	"qmanager/internal/platform"
	"qmanager/internal/telemetry"
	"qmanager/internal/telemetry/bandwidth"
)

const defaultAPIBase = "https://api.telegram.org"

// BotDeps bundles the live QManager services that the Telegram bot can inspect and control.
type BotDeps struct {
	Engine    *atengine.Engine
	Poller    *telemetry.Poller
	Prober    *telemetry.PingProber
	Watchdog  *telemetry.Watchdog
	Bandwidth *bandwidth.Collector
	ConfigMgr *config.Manager
	Identity  platform.Identity
}

// InlineButton represents one Telegram inline keyboard button.
type InlineButton struct {
	Text         string `json:"text"`
	CallbackData string `json:"callback_data,omitempty"`
}

// InlineKeyboardMarkup represents a Telegram inline button grid.
type InlineKeyboardMarkup struct {
	InlineKeyboard [][]InlineButton `json:"inline_keyboard"`
}

// Bot manages bidirectional Telegram alerts and interactive router/modem control.
type Bot struct {
	mu       sync.RWMutex
	deps     BotDeps
	apiBase  string
	token    string
	chatID   string
	enabled  bool
	botUser  string
	running  bool
	cancel   context.CancelFunc
	client   *http.Client
	pollHTTP *http.Client
}

// NewBot creates a new Telegram controller bound to live QManager services.
func NewBot(deps BotDeps) *Bot {
	return &Bot{
		deps:    deps,
		apiBase: defaultAPIBase,
		client:  &http.Client{Timeout: 12 * time.Second},
		pollHTTP: &http.Client{
			Timeout: 35 * time.Second,
		},
	}
}

// SetAPIBase overrides the Telegram Bot API base URL (used in unit tests).
func (b *Bot) SetAPIBase(base string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if strings.TrimSpace(base) != "" {
		b.apiBase = strings.TrimRight(strings.TrimSpace(base), "/")
	}
}

// UpdateDeps updates the live service pointers.
func (b *Bot) UpdateDeps(deps BotDeps) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.deps = deps
}

// Configure updates token/chatID/enabled state and starts or stops background long polling.
func (b *Bot) Configure(enabled bool, token, chatID string, startLoop bool) {
	b.mu.Lock()
	changed := b.enabled != enabled || b.token != token || b.chatID != chatID
	b.enabled = enabled
	b.token = strings.TrimSpace(token)
	b.chatID = strings.TrimSpace(chatID)

	shouldRun := startLoop && b.enabled && b.token != "" && b.chatID != ""
	if !shouldRun {
		if b.cancel != nil {
			b.cancel()
			b.cancel = nil
		}
		b.running = false
		b.mu.Unlock()
		return
	}

	if b.running && !changed {
		b.mu.Unlock()
		return
	}
	if b.cancel != nil {
		b.cancel()
		b.cancel = nil
	}
	ctx, cancel := context.WithCancel(context.Background())
	b.cancel = cancel
	b.running = true
	b.mu.Unlock()

	go b.pollLoop(ctx)
}

// Stop halts background polling cleanly.
func (b *Bot) Stop() {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.cancel != nil {
		b.cancel()
		b.cancel = nil
	}
	b.running = false
}

// IsConfigured returns true when token and chat ID are populated.
func (b *Bot) IsConfigured() bool {
	b.mu.RLock()
	defer b.mu.RUnlock()
	return b.token != "" && b.chatID != ""
}

// SendAlert sends a formatted HTML alert message to the configured owner chat ID.
func (b *Bot) SendAlert(ctx context.Context, htmlText string) error {
	b.mu.RLock()
	token := b.token
	chatID := b.chatID
	apiBase := b.apiBase
	client := b.client
	b.mu.RUnlock()
	return SendMessageDirect(ctx, client, apiBase, token, chatID, htmlText, nil)
}

// SendMessageDirect sends a Telegram HTML message using explicit credentials.
func SendMessageDirect(ctx context.Context, client *http.Client, apiBase, token, chatID, htmlText string, kb *InlineKeyboardMarkup) error {
	if strings.TrimSpace(token) == "" || strings.TrimSpace(chatID) == "" {
		return fmt.Errorf("telegram bot token and chat ID are required")
	}
	if client == nil {
		client = &http.Client{Timeout: 12 * time.Second}
	}
	if strings.TrimSpace(apiBase) == "" {
		apiBase = defaultAPIBase
	}
	payload := map[string]interface{}{
		"chat_id":                  chatID,
		"text":                     htmlText,
		"parse_mode":               "HTML",
		"disable_web_page_preview": true,
	}
	if kb != nil {
		payload["reply_markup"] = kb
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	endpoint := fmt.Sprintf("%s/bot%s/sendMessage", strings.TrimRight(apiBase, "/"), token)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("telegram API HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}
	var res struct {
		OK          bool   `json:"ok"`
		Description string `json:"description"`
	}
	if err := json.Unmarshal(raw, &res); err == nil && !res.OK {
		return fmt.Errorf("telegram API error: %s", res.Description)
	}
	return nil
}

func (b *Bot) editMessage(ctx context.Context, chatID string, messageID int64, htmlText string, kb *InlineKeyboardMarkup) error {
	b.mu.RLock()
	token := b.token
	apiBase := b.apiBase
	client := b.client
	b.mu.RUnlock()

	payload := map[string]interface{}{
		"chat_id":                  chatID,
		"message_id":               messageID,
		"text":                     htmlText,
		"parse_mode":               "HTML",
		"disable_web_page_preview": true,
	}
	if kb != nil {
		payload["reply_markup"] = kb
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	endpoint := fmt.Sprintf("%s/bot%s/editMessageText", apiBase, token)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, resp.Body)
	return nil
}

func (b *Bot) answerCallback(ctx context.Context, callbackID, text string) {
	b.mu.RLock()
	token := b.token
	apiBase := b.apiBase
	client := b.client
	b.mu.RUnlock()

	payload := map[string]interface{}{
		"callback_query_id": callbackID,
		"text":              text,
	}
	body, _ := json.Marshal(payload)
	endpoint := fmt.Sprintf("%s/bot%s/answerCallbackQuery", apiBase, token)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, resp.Body)
}

func (b *Bot) registerCommands(ctx context.Context) {
	b.mu.RLock()
	token := b.token
	apiBase := b.apiBase
	client := b.client
	b.mu.RUnlock()

	cmds := []map[string]string{
		{"command": "menu", "description": "Open main control panel"},
		{"command": "status", "description": "Full modem & router status"},
		{"command": "signal", "description": "4G LTE signal & Carrier Aggregation"},
		{"command": "net", "description": "Latency, bandwidth, Ethernet, DNS & TTL"},
		{"command": "bands", "description": "View or lock LTE bands (e.g. /bands 1,3,41)"},
		{"command": "cell", "description": "View, lock, or unlock serving cell"},
		{"command": "sms", "description": "Read latest SMS inbox messages"},
		{"command": "sendsms", "description": "Send SMS (/sendsms +phone text)"},
		{"command": "services", "description": "Control TTL, DPI, Watchdog & Tailscale"},
		{"command": "events", "description": "Recent network events"},
		{"command": "reconnect", "description": "Reconnect cellular data"},
		{"command": "reboot", "description": "Reboot modem or router"},
		{"command": "at", "description": "Run safe diagnostic AT command"},
		{"command": "help", "description": "Show all commands"},
	}
	body, _ := json.Marshal(map[string]interface{}{"commands": cmds})
	endpoint := fmt.Sprintf("%s/bot%s/setMyCommands", apiBase, token)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, resp.Body)
}

type tgUpdate struct {
	UpdateID int64 `json:"update_id"`
	Message  *struct {
		MessageID int64 `json:"message_id"`
		Chat      struct {
			ID int64 `json:"id"`
		} `json:"chat"`
		Text string `json:"text"`
	} `json:"message"`
	CallbackQuery *struct {
		ID      string `json:"id"`
		Data    string `json:"data"`
		Message *struct {
			MessageID int64 `json:"message_id"`
			Chat      struct {
				ID int64 `json:"id"`
			} `json:"chat"`
		} `json:"message"`
	} `json:"callback_query"`
}

func (b *Bot) pollLoop(ctx context.Context) {
	b.registerCommands(ctx)
	var offset int64
	backoff := 2 * time.Second

	for {
		select {
		case <-ctx.Done():
			return
		default:
		}

		b.mu.RLock()
		token := b.token
		apiBase := b.apiBase
		pollClient := b.pollHTTP
		b.mu.RUnlock()

		url := fmt.Sprintf("%s/bot%s/getUpdates?timeout=25&offset=%d", apiBase, token, offset)
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
		if err != nil {
			time.Sleep(backoff)
			continue
		}
		resp, err := pollClient.Do(req)
		if err != nil {
			select {
			case <-ctx.Done():
				return
			case <-time.After(backoff):
			}
			if backoff < 30*time.Second {
				backoff *= 2
			}
			continue
		}

		var result struct {
			OK     bool       `json:"ok"`
			Result []tgUpdate `json:"result"`
		}
		decErr := json.NewDecoder(resp.Body).Decode(&result)
		_ = resp.Body.Close()
		if decErr != nil || !result.OK {
			select {
			case <-ctx.Done():
				return
			case <-time.After(backoff):
			}
			if backoff < 30*time.Second {
				backoff *= 2
			}
			continue
		}

		backoff = 2 * time.Second
		for _, upd := range result.Result {
			if upd.UpdateID >= offset {
				offset = upd.UpdateID + 1
			}
			b.handleUpdate(ctx, upd)
		}
	}
}

func (b *Bot) isAuthorized(chatID int64) bool {
	b.mu.RLock()
	allowed := b.chatID
	b.mu.RUnlock()
	if allowed == "" {
		return false
	}
	return strconv.FormatInt(chatID, 10) == allowed
}

func (b *Bot) handleUpdate(ctx context.Context, upd tgUpdate) {
	if upd.Message != nil && strings.TrimSpace(upd.Message.Text) != "" {
		if !b.isAuthorized(upd.Message.Chat.ID) {
			log.Printf("telegram: ignored unauthorized message from chat %d", upd.Message.Chat.ID)
			return
		}
		chatID := strconv.FormatInt(upd.Message.Chat.ID, 10)
		text, kb := b.handleCommand(ctx, strings.TrimSpace(upd.Message.Text))
		if text != "" {
			b.mu.RLock()
			token, apiBase, client := b.token, b.apiBase, b.client
			b.mu.RUnlock()
			_ = SendMessageDirect(ctx, client, apiBase, token, chatID, text, kb)
		}
		return
	}

	if upd.CallbackQuery != nil && upd.CallbackQuery.Message != nil {
		if !b.isAuthorized(upd.CallbackQuery.Message.Chat.ID) {
			return
		}
		chatID := strconv.FormatInt(upd.CallbackQuery.Message.Chat.ID, 10)
		msgID := upd.CallbackQuery.Message.MessageID
		toast, text, kb := b.handleCallback(ctx, upd.CallbackQuery.Data)
		b.answerCallback(ctx, upd.CallbackQuery.ID, toast)
		if text != "" {
			_ = b.editMessage(ctx, chatID, msgID, text, kb)
		}
	}
}

func mainMenuKeyboard() *InlineKeyboardMarkup {
	return &InlineKeyboardMarkup{
		InlineKeyboard: [][]InlineButton{
			{{Text: "📊 Status", CallbackData: "menu:status"}, {Text: "📡 Signal & CA", CallbackData: "menu:signal"}},
			{{Text: "🌐 Network & Ping", CallbackData: "menu:network"}, {Text: "💬 SMS Inbox", CallbackData: "menu:sms"}},
			{{Text: "🎛️ LTE Bands", CallbackData: "menu:bands"}, {Text: "📍 Cell Lock", CallbackData: "menu:cell"}},
			{{Text: "🛡️ Services & Tools", CallbackData: "menu:services"}, {Text: "📋 Events", CallbackData: "menu:events"}},
			{{Text: "🔄 Reconnect", CallbackData: "menu:confirm_reconnect"}, {Text: "⚠️ Reboot", CallbackData: "menu:reboot"}},
		},
	}
}

func backRow(refreshCB string) []InlineButton {
	if refreshCB != "" {
		return []InlineButton{
			{Text: "🔄 Refresh", CallbackData: refreshCB},
			{Text: "⬅️ Main Menu", CallbackData: "menu:home"},
		}
	}
	return []InlineButton{{Text: "⬅️ Main Menu", CallbackData: "menu:home"}}
}

func (b *Bot) handleCommand(ctx context.Context, raw string) (string, *InlineKeyboardMarkup) {
	fields := strings.Fields(raw)
	if len(fields) == 0 {
		return "", nil
	}
	cmd := strings.ToLower(fields[0])
	if atIdx := strings.Index(cmd, "@"); atIdx > 0 {
		cmd = cmd[:atIdx]
	}
	args := strings.TrimSpace(strings.TrimPrefix(raw, fields[0]))

	switch cmd {
	case "/start", "/menu":
		return b.renderHome(), mainMenuKeyboard()
	case "/help":
		return b.renderHelp(), &InlineKeyboardMarkup{InlineKeyboard: [][]InlineButton{backRow("")}}
	case "/status":
		return b.renderStatus(), &InlineKeyboardMarkup{InlineKeyboard: [][]InlineButton{backRow("menu:status")}}
	case "/signal":
		return b.renderSignal(), &InlineKeyboardMarkup{InlineKeyboard: [][]InlineButton{backRow("menu:signal")}}
	case "/net", "/network", "/ping":
		return b.renderNetwork(), &InlineKeyboardMarkup{InlineKeyboard: [][]InlineButton{backRow("menu:network")}}
	case "/events":
		return b.renderEvents(), b.eventsKeyboard()
	case "/services":
		return b.renderServices(), b.servicesKeyboard()
	case "/sms":
		return b.renderSMS(ctx), &InlineKeyboardMarkup{InlineKeyboard: [][]InlineButton{backRow("menu:sms")}}
	case "/sendsms":
		return b.execSendSMS(ctx, args), &InlineKeyboardMarkup{InlineKeyboard: [][]InlineButton{backRow("menu:sms")}}
	case "/bands":
		if args == "" {
			return b.renderBands(ctx), b.bandsKeyboard()
		}
		return b.execBandsCommand(ctx, args), b.bandsKeyboard()
	case "/cell":
		if strings.EqualFold(args, "unlock") {
			return b.execCellUnlock(ctx), b.cellKeyboard()
		}
		if strings.EqualFold(args, "lock") {
			return b.execCellLockCurrent(ctx), b.cellKeyboard()
		}
		return b.renderCell(ctx), b.cellKeyboard()
	case "/ttl":
		if strings.EqualFold(args, "on") {
			return b.toggleTTL(true), b.servicesKeyboard()
		}
		if strings.EqualFold(args, "off") {
			return b.toggleTTL(false), b.servicesKeyboard()
		}
		return "Usage: <code>/ttl on</code> or <code>/ttl off</code>", b.servicesKeyboard()
	case "/reconnect":
		return b.renderConfirmReconnect(), b.confirmReconnectKeyboard()
	case "/reboot":
		return b.renderRebootMenu(), b.rebootKeyboard()
	case "/at":
		return b.execSafeAT(ctx, args), &InlineKeyboardMarkup{InlineKeyboard: [][]InlineButton{backRow("")}}
	default:
		return "Unknown command. Send /menu or /help to see available controls.", mainMenuKeyboard()
	}
}

func (b *Bot) handleCallback(ctx context.Context, data string) (string, string, *InlineKeyboardMarkup) {
	switch data {
	case "menu:home":
		return "Main Menu", b.renderHome(), mainMenuKeyboard()
	case "menu:status":
		return "Updated", b.renderStatus(), &InlineKeyboardMarkup{InlineKeyboard: [][]InlineButton{backRow("menu:status")}}
	case "menu:signal":
		return "Updated", b.renderSignal(), &InlineKeyboardMarkup{InlineKeyboard: [][]InlineButton{backRow("menu:signal")}}
	case "menu:network":
		return "Updated", b.renderNetwork(), &InlineKeyboardMarkup{InlineKeyboard: [][]InlineButton{backRow("menu:network")}}
	case "menu:sms":
		return "SMS Inbox loaded", b.renderSMS(ctx), &InlineKeyboardMarkup{InlineKeyboard: [][]InlineButton{backRow("menu:sms")}}
	case "menu:bands":
		return "LTE Bands", b.renderBands(ctx), b.bandsKeyboard()
	case "band:auto":
		return "Applying Auto LTE", b.execBandsCommand(ctx, "auto"), b.bandsKeyboard()
	case "band:1,3,41":
		return "Applying B1+B3+B41", b.execBandsCommand(ctx, "1,3,41"), b.bandsKeyboard()
	case "band:1,3,7,20":
		return "Applying B1+B3+B7+B20", b.execBandsCommand(ctx, "1,3,7,20"), b.bandsKeyboard()
	case "band:3,41":
		return "Applying B3+B41", b.execBandsCommand(ctx, "3,41"), b.bandsKeyboard()
	case "band:41":
		return "Applying B41", b.execBandsCommand(ctx, "41"), b.bandsKeyboard()
	case "menu:cell":
		return "Cell Lock", b.renderCell(ctx), b.cellKeyboard()
	case "cell:lock_current":
		return "Locking serving cell", b.execCellLockCurrent(ctx), b.cellKeyboard()
	case "cell:unlock":
		return "Unlocking cell", b.execCellUnlock(ctx), b.cellKeyboard()
	case "menu:events":
		return "Network Events", b.renderEvents(), b.eventsKeyboard()
	case "events:clear":
		telemetry.GetGlobalHistory().ClearEvents()
		return "Events cleared", b.renderEvents(), b.eventsKeyboard()
	case "menu:services":
		return "Services", b.renderServices(), b.servicesKeyboard()
	case "svc:ttl_on":
		return "TTL 64 enabled", b.toggleTTL(true), b.servicesKeyboard()
	case "svc:ttl_off":
		return "TTL disabled", b.toggleTTL(false), b.servicesKeyboard()
	case "svc:dpi_toggle":
		return "Toggling DPI", b.toggleDPI(), b.servicesKeyboard()
	case "svc:wd_toggle":
		return "Toggling Watchdog", b.toggleWatchdog(), b.servicesKeyboard()
	case "menu:confirm_reconnect":
		return "Confirm action", b.renderConfirmReconnect(), b.confirmReconnectKeyboard()
	case "act:reconnect":
		return "Reconnecting data...", b.execReconnect(ctx), &InlineKeyboardMarkup{InlineKeyboard: [][]InlineButton{backRow("menu:status")}}
	case "menu:reboot":
		return "Reboot options", b.renderRebootMenu(), b.rebootKeyboard()
	case "act:reboot_modem":
		return "Rebooting modem...", b.execRebootModem(ctx), &InlineKeyboardMarkup{InlineKeyboard: [][]InlineButton{backRow("menu:home")}}
	case "act:reboot_router":
		return "Rebooting router...", b.execRebootRouter(), &InlineKeyboardMarkup{InlineKeyboard: [][]InlineButton{backRow("menu:home")}}
	default:
		return "Unknown action", b.renderHome(), mainMenuKeyboard()
	}
}

func (b *Bot) renderHome() string {
	b.mu.RLock()
	deps := b.deps
	b.mu.RUnlock()

	model := deps.Identity.Model
	if model == "" {
		model = "Quectel Modem"
	}
	var st *telemetry.ModemStatus
	if deps.Poller != nil {
		st = deps.Poller.GetStatus()
	}
	if st == nil {
		return fmt.Sprintf("📡 <b>QManager · Orbi LBR20</b>\nModem: <code>%s</code>\nStatus: Waiting for telemetry...", html.EscapeString(model))
	}

	bands := formatActiveBands(st)
	rttStr := "—"
	lossStr := "—"
	if deps.Prober != nil {
		ps := deps.Prober.GetStats()
		if ps.AvgMs > 0 {
			rttStr = fmt.Sprintf("%.0f ms", ps.AvgMs)
		}
		lossStr = fmt.Sprintf("%.0f%%", ps.LossPct)
	}
	tempStr := "—"
	if st.System.TemperatureC > 0 {
		tempStr = fmt.Sprintf("%.0f°C", st.System.TemperatureC)
	}
	return fmt.Sprintf(
		"📡 <b>QManager · Orbi LBR20</b>\n\n"+
			"<b>Modem:</b> <code>%s</code> (%s)\n"+
			"<b>Bands:</b> <code>%s</code>\n"+
			"<b>Signal:</b> RSRP <code>%d dBm</code> · SINR <code>%d dB</code>\n"+
			"<b>Latency:</b> <code>%s</code> · Loss: <code>%s</code>\n"+
			"<b>Temp:</b> <code>%s</code> · Uptime: <code>%s</code>",
		html.EscapeString(model),
		html.EscapeString(nonEmpty(st.Network.Tech, st.Mode, "LTE")),
		html.EscapeString(bands),
		st.Signal.RSRP,
		st.Signal.SINR,
		rttStr,
		lossStr,
		tempStr,
		formatDurationSecs(st.System.UptimeSeconds),
	)
}

func (b *Bot) renderStatus() string {
	b.mu.RLock()
	deps := b.deps
	b.mu.RUnlock()

	if deps.Poller == nil {
		return "Telemetry poller is unavailable."
	}
	st := deps.Poller.GetStatus()
	if st == nil {
		return "No telemetry snapshot available yet."
	}
	stateEmoji := "🟢"
	if !st.Online {
		stateEmoji = "🔴"
	}
	wanIP := nonEmpty(st.Network.WanIPv4, st.Network.IPAddress, "—")
	return fmt.Sprintf(
		"%s <b>Full System & Modem Status</b>\n\n"+
			"<b>Device:</b> <code>%s</code>\n"+
			"<b>Firmware:</b> <code>%s</code>\n"+
			"<b>Carrier:</b> <code>%s</code> (%s)\n"+
			"<b>APN:</b> <code>%s</code>\n"+
			"<b>WAN IPv4:</b> <code>%s</code>\n"+
			"<b>Bands:</b> <code>%s</code>\n"+
			"<b>Signal:</b> RSRP <code>%d</code> · RSRQ <code>%d</code> · SINR <code>%d dB</code>\n"+
			"<b>CPU / RAM:</b> <code>%.0f%%</code> · <code>%.0f / %.0f MB</code>\n"+
			"<b>Temp / Uptime:</b> <code>%.0f°C</code> · <code>%s</code>",
		stateEmoji,
		html.EscapeString(nonEmpty(st.Device.Model, deps.Identity.Model, "Unknown")),
		html.EscapeString(nonEmpty(st.Device.Firmware, deps.Identity.Revision, "—")),
		html.EscapeString(nonEmpty(st.Network.Carrier, st.Operator, "Unknown")),
		html.EscapeString(nonEmpty(st.Network.Tech, st.Mode, "LTE")),
		html.EscapeString(nonEmpty(st.Network.APN, "—")),
		html.EscapeString(wanIP),
		html.EscapeString(formatActiveBands(st)),
		st.Signal.RSRP,
		st.Signal.RSRQ,
		st.Signal.SINR,
		st.System.CPUUsagePct,
		st.System.RAMUsedMB,
		st.System.RAMTotalMB,
		st.System.TemperatureC,
		formatDurationSecs(st.System.UptimeSeconds),
	)
}

func (b *Bot) renderSignal() string {
	b.mu.RLock()
	deps := b.deps
	b.mu.RUnlock()

	if deps.Poller == nil {
		return "Telemetry poller is unavailable."
	}
	st := deps.Poller.GetStatus()
	if st == nil {
		return "No signal telemetry yet."
	}

	var sb strings.Builder
	sb.WriteString("📡 <b>Radio Signal & Carrier Aggregation</b>\n\n")
	sb.WriteString(fmt.Sprintf("<b>Serving Band:</b> <code>%s</code> (%s)\n", html.EscapeString(nonEmpty(st.Cell.Band, st.Band, "—")), html.EscapeString(nonEmpty(st.Cell.Bandwidth, "—"))))
	sb.WriteString(fmt.Sprintf("<b>PCI / EARFCN:</b> <code>%d</code> / <code>%d</code>\n", st.Cell.PCID, st.Cell.EARFCN))
	sb.WriteString(fmt.Sprintf("<b>Cell ID / eNodeB:</b> <code>%s</code> / <code>%d</code>\n", html.EscapeString(nonEmpty(st.Cell.CellID, "—")), st.Cell.ENodeBID))
	sb.WriteString(fmt.Sprintf("<b>RSRP:</b> <code>%d dBm</code>  <b>RSRQ:</b> <code>%d dB</code>\n", st.Signal.RSRP, st.Signal.RSRQ))
	sb.WriteString(fmt.Sprintf("<b>SINR:</b> <code>%d dB</code>  <b>RSSI:</b> <code>%d dBm</code>\n", st.Signal.SINR, st.Signal.RSSI))

	if len(st.Network.CarrierComponents) > 0 {
		sb.WriteString(fmt.Sprintf("\n<b>Carrier Aggregation (%d carriers · %d MHz):</b>\n", len(st.Network.CarrierComponents), st.Network.TotalBandwidthMHz))
		for _, cc := range st.Network.CarrierComponents {
			sb.WriteString(fmt.Sprintf("• <b>%s</b> <code>%s</code> %s · PCI <code>%d</code> · EARFCN <code>%d</code>\n",
				html.EscapeString(cc.Type),
				html.EscapeString(cc.Band),
				html.EscapeString(cc.Bandwidth),
				cc.PCID,
				cc.EARFCN,
			))
		}
	}
	return sb.String()
}

func (b *Bot) renderNetwork() string {
	b.mu.RLock()
	deps := b.deps
	b.mu.RUnlock()

	var sb strings.Builder
	sb.WriteString("🌐 <b>Network, Latency & Bandwidth</b>\n\n")

	if deps.Prober != nil {
		ps := deps.Prober.GetStats()
		sb.WriteString(fmt.Sprintf("<b>Latency (%s):</b> Avg <code>%.1f ms</code> (Min %.1f / Max %.1f)\n",
			html.EscapeString(ps.Target), ps.AvgMs, ps.MinMs, ps.MaxMs))
		sb.WriteString(fmt.Sprintf("<b>Jitter / Loss:</b> <code>%.2f ms</code> · <code>%.1f%%</code>\n", ps.JitterMs, ps.LossPct))
	}

	if deps.Bandwidth != nil {
		snap := deps.Bandwidth.GetSnapshot()
		iface := snap.DefaultInterface
		if it, ok := snap.Interfaces[iface]; ok {
			sb.WriteString(fmt.Sprintf("\n<b>Interface (<code>%s</code>):</b>\n", html.EscapeString(iface)))
			sb.WriteString(fmt.Sprintf("<b>Live Rate:</b> ↓ <code>%s/s</code> · ↑ <code>%s/s</code>\n", formatBitsRate(it.CurrentRxBps), formatBitsRate(it.CurrentTxBps)))
			sb.WriteString(fmt.Sprintf("<b>Today:</b> ↓ <code>%s</code> · ↑ <code>%s</code>\n", formatBytes(it.TodayRxBytes), formatBytes(it.TodayTxBytes)))
			sb.WriteString(fmt.Sprintf("<b>Total:</b> ↓ <code>%s</code> · ↑ <code>%s</code>\n", formatBytes(it.TotalRxBytes), formatBytes(it.TotalTxBytes)))
		}
	}

	if dnsOut, err := exec.Command("uci", "-q", "get", "dhcp.@dnsmasq[0].server").CombinedOutput(); err == nil {
		dnsStr := strings.TrimSpace(string(dnsOut))
		if dnsStr != "" {
			sb.WriteString(fmt.Sprintf("\n<b>Upstream DNS:</b> <code>%s</code>\n", html.EscapeString(dnsStr)))
		}
	}
	if ttlActive() {
		sb.WriteString("<b>TTL Rewrite:</b> <code>Active (nftables qmanager_ttl)</code>\n")
	} else {
		sb.WriteString("<b>TTL Rewrite:</b> <code>Off</code>\n")
	}
	return sb.String()
}

func (b *Bot) bandsKeyboard() *InlineKeyboardMarkup {
	return &InlineKeyboardMarkup{
		InlineKeyboard: [][]InlineButton{
			{{Text: "Auto (All LTE)", CallbackData: "band:auto"}, {Text: "B1 + B3 + B41", CallbackData: "band:1,3,41"}},
			{{Text: "B1 + B3 + B7 + B20", CallbackData: "band:1,3,7,20"}, {Text: "B3 + B41", CallbackData: "band:3,41"}},
			{{Text: "B41 Only", CallbackData: "band:41"}},
			backRow("menu:bands"),
		},
	}
}

func (b *Bot) renderBands(ctx context.Context) string {
	b.mu.RLock()
	eng := b.deps.Engine
	poller := b.deps.Poller
	b.mu.RUnlock()

	var sb strings.Builder
	sb.WriteString("🎛️ <b>LTE Band Lock</b>\n\n")
	if poller != nil {
		if st := poller.GetStatus(); st != nil {
			sb.WriteString(fmt.Sprintf("<b>Currently Active:</b> <code>%s</code>\n", html.EscapeString(formatActiveBands(st))))
		}
	}
	if eng != nil {
		qCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()
		if res, err := eng.ExecContext(qCtx, `AT+QCFG="band"`); err == nil && res != nil {
			sb.WriteString(fmt.Sprintf("<b>Modem Mask:</b> <code>%s</code>\n", html.EscapeString(cleanATLine(res.Raw, "+QCFG:"))))
		}
	}
	sb.WriteString("\nTap a preset below or send <code>/bands 1,3,41</code> or <code>/bands auto</code>.")
	return sb.String()
}

// EncodeLTEBandMask converts a list of LTE band numbers (1..64) into a lowercase hex bitmask.
func EncodeLTEBandMask(bands []int) (string, error) {
	var mask uint64
	for _, b := range bands {
		if b < 1 || b > 64 {
			return "", fmt.Errorf("invalid LTE band %d (must be 1..64)", b)
		}
		mask |= uint64(1) << uint(b-1)
	}
	if mask == 0 {
		return "", fmt.Errorf("at least one valid LTE band is required")
	}
	return fmt.Sprintf("%x", mask), nil
}

func (b *Bot) execBandsCommand(ctx context.Context, arg string) string {
	b.mu.RLock()
	eng := b.deps.Engine
	b.mu.RUnlock()
	if eng == nil {
		return "AT engine unavailable."
	}

	arg = strings.TrimSpace(strings.ToLower(arg))
	var lteMaskHex string
	var label string
	if arg == "auto" || arg == "all" || arg == "reset" {
		lteMaskHex = "1a0080800d5"
		label = "Auto (All LTE)"
	} else {
		parts := strings.FieldsFunc(arg, func(r rune) bool {
			return r == ',' || r == ' ' || r == '+' || r == ':'
		})
		var nums []int
		var names []string
		for _, p := range parts {
			p = strings.TrimPrefix(strings.TrimPrefix(p, "b"), "lte_")
			n, err := strconv.Atoi(p)
			if err != nil {
				return fmt.Sprintf("Invalid band <code>%s</code>. Example: <code>/bands 1,3,41</code>", html.EscapeString(p))
			}
			nums = append(nums, n)
			names = append(names, fmt.Sprintf("B%d", n))
		}
		hexMask, err := EncodeLTEBandMask(nums)
		if err != nil {
			return html.EscapeString(err.Error())
		}
		lteMaskHex = hexMask
		label = strings.Join(names, "+")
	}

	qCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	wcdmaMask := "0"
	tdsMask := "0"
	if cur, err := eng.ExecContext(qCtx, `AT+QCFG="band"`); err == nil && cur != nil {
		line := cleanATLine(cur.Raw, "+QCFG:")
		segs := strings.Split(line, ",")
		if len(segs) >= 4 {
			wcdmaMask = strings.TrimPrefix(strings.TrimSpace(segs[1]), "0x")
			tdsMask = strings.TrimPrefix(strings.TrimSpace(segs[3]), "0x")
		}
	}
	cmd := fmt.Sprintf(`AT+QCFG="band",%s,%s,%s,1`, wcdmaMask, lteMaskHex, tdsMask)
	if _, err := eng.ExecContext(qCtx, cmd); err != nil {
		return fmt.Sprintf("❌ Band lock failed: <code>%s</code>", html.EscapeString(err.Error()))
	}
	return fmt.Sprintf("✅ <b>LTE Band Lock Applied:</b> <code>%s</code>\nMask: <code>0x%s</code>", html.EscapeString(label), lteMaskHex)
}

func (b *Bot) cellKeyboard() *InlineKeyboardMarkup {
	return &InlineKeyboardMarkup{
		InlineKeyboard: [][]InlineButton{
			{{Text: "🔒 Lock Current Cell", CallbackData: "cell:lock_current"}, {Text: "🔓 Unlock Cell", CallbackData: "cell:unlock"}},
			backRow("menu:cell"),
		},
	}
}

func (b *Bot) renderCell(ctx context.Context) string {
	b.mu.RLock()
	eng := b.deps.Engine
	poller := b.deps.Poller
	b.mu.RUnlock()

	var sb strings.Builder
	sb.WriteString("📍 <b>4G LTE Cell Lock</b>\n\n")
	if poller != nil {
		if st := poller.GetStatus(); st != nil {
			sb.WriteString(fmt.Sprintf("<b>Serving Cell:</b> Band <code>%s</code> · PCI <code>%d</code> · EARFCN <code>%d</code>\n",
				html.EscapeString(nonEmpty(st.Cell.Band, st.Band, "—")), st.Cell.PCID, st.Cell.EARFCN))
		}
	}
	if eng != nil {
		qCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()
		if res, err := eng.ExecContext(qCtx, `AT+QNWLOCK="common/4g"`); err == nil && res != nil {
			sb.WriteString(fmt.Sprintf("<b>Lock Status:</b> <code>%s</code>\n", html.EscapeString(cleanATLine(res.Raw, "+QNWLOCK:"))))
		}
	}
	return sb.String()
}

func (b *Bot) execCellLockCurrent(ctx context.Context) string {
	b.mu.RLock()
	eng := b.deps.Engine
	poller := b.deps.Poller
	b.mu.RUnlock()
	if eng == nil || poller == nil {
		return "Modem or telemetry unavailable."
	}
	st := poller.GetStatus()
	if st == nil || st.Cell.EARFCN <= 0 {
		return "No active serving cell EARFCN/PCI found."
	}
	qCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	cmd := fmt.Sprintf(`AT+QNWLOCK="common/4g",1,%d,%d`, st.Cell.EARFCN, st.Cell.PCID)
	if _, err := eng.ExecContext(qCtx, cmd); err != nil {
		return fmt.Sprintf("❌ Cell lock failed: <code>%s</code>", html.EscapeString(err.Error()))
	}
	return fmt.Sprintf("🔒 <b>Locked to Serving Cell:</b>\nEARFCN <code>%d</code> · PCI <code>%d</code>", st.Cell.EARFCN, st.Cell.PCID)
}

func (b *Bot) execCellUnlock(ctx context.Context) string {
	b.mu.RLock()
	eng := b.deps.Engine
	b.mu.RUnlock()
	if eng == nil {
		return "AT engine unavailable."
	}
	qCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	if _, err := eng.ExecContext(qCtx, `AT+QNWLOCK="common/4g",0`); err != nil {
		return fmt.Sprintf("❌ Cell unlock failed: <code>%s</code>", html.EscapeString(err.Error()))
	}
	return "🔓 <b>4G Cell Lock Cleared.</b> Modem can now freely select cells."
}

func (b *Bot) renderSMS(ctx context.Context) string {
	b.mu.RLock()
	eng := b.deps.Engine
	b.mu.RUnlock()
	if eng == nil {
		return "AT engine unavailable."
	}
	qCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	_, _ = eng.ExecContext(qCtx, "AT+CMGF=1")
	res, err := eng.ExecContext(qCtx, `AT+CMGL="ALL"`)
	if err != nil || res == nil {
		return "💬 <b>SMS Inbox</b>\nCould not read SMS messages from modem."
	}
	lines := strings.Split(strings.ReplaceAll(res.Raw, "\r\n", "\n"), "\n")
	type smsItem struct {
		Sender string
		Date   string
		Body   string
	}
	var items []smsItem
	for i := 0; i < len(lines); i++ {
		line := strings.TrimSpace(lines[i])
		if strings.HasPrefix(line, "+CMGL:") {
			parts := strings.Split(line, ",")
			sender := ""
			date := ""
			if len(parts) >= 3 {
				sender = strings.Trim(strings.TrimSpace(parts[2]), `"`)
			}
			if len(parts) >= 5 {
				date = strings.Trim(strings.TrimSpace(parts[4]), `"`)
			}
			body := ""
			if i+1 < len(lines) {
				body = strings.TrimSpace(lines[i+1])
				i++
			}
			items = append(items, smsItem{Sender: sender, Date: date, Body: body})
		}
	}

	var sb strings.Builder
	sb.WriteString(fmt.Sprintf("💬 <b>SMS Inbox (%d messages)</b>\n\n", len(items)))
	if len(items) == 0 {
		sb.WriteString("Inbox is empty.\n")
	} else {
		start := 0
		if len(items) > 5 {
			start = len(items) - 5
		}
		for i := len(items) - 1; i >= start; i-- {
			m := items[i]
			body := m.Body
			if len(body) > 120 {
				body = body[:120] + "..."
			}
			sb.WriteString(fmt.Sprintf("• <b>%s</b> (%s)\n  <code>%s</code>\n",
				html.EscapeString(nonEmpty(m.Sender, "Unknown")),
				html.EscapeString(m.Date),
				html.EscapeString(body),
			))
		}
	}
	sb.WriteString("\nSend SMS: <code>/sendsms +9647... Hello</code>")
	return sb.String()
}

func (b *Bot) execSendSMS(ctx context.Context, args string) string {
	parts := strings.SplitN(strings.TrimSpace(args), " ", 2)
	if len(parts) < 2 || strings.TrimSpace(parts[1]) == "" {
		return "Usage: <code>/sendsms +9647XXXXXXXX Message text</code>"
	}
	phone := strings.TrimSpace(parts[0])
	msg := strings.TrimSpace(parts[1])

	b.mu.RLock()
	eng := b.deps.Engine
	b.mu.RUnlock()
	if eng == nil {
		return "AT engine unavailable."
	}
	qCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	if _, err := eng.ExecContext(qCtx, "AT+CMGF=1"); err != nil {
		return fmt.Sprintf("❌ SMS failed: <code>%s</code>", html.EscapeString(err.Error()))
	}
	cmgsCmd := fmt.Sprintf("AT+CMGS=\"%s\"\r%s\x1A", phone, msg)
	if _, err := eng.ExecContext(qCtx, cmgsCmd); err != nil {
		return fmt.Sprintf("❌ SMS failed: <code>%s</code>", html.EscapeString(err.Error()))
	}
	return fmt.Sprintf("✅ <b>SMS sent</b> to <code>%s</code>", html.EscapeString(phone))
}

func (b *Bot) eventsKeyboard() *InlineKeyboardMarkup {
	return &InlineKeyboardMarkup{
		InlineKeyboard: [][]InlineButton{
			{{Text: "🗑️ Clear Events", CallbackData: "events:clear"}},
			backRow("menu:events"),
		},
	}
}

func (b *Bot) renderEvents() string {
	events := telemetry.GetGlobalHistory().GetEvents(10)
	var sb strings.Builder
	sb.WriteString(fmt.Sprintf("📋 <b>Network Events (last %d)</b>\n\n", len(events)))
	if len(events) == 0 {
		sb.WriteString("No events recorded.")
		return sb.String()
	}
	for i := len(events) - 1; i >= 0; i-- {
		e := events[i]
		ts := time.Unix(e.Timestamp, 0).Format("15:04:05")
		icon := "ℹ️"
		if e.Severity == "warning" {
			icon = "⚠️"
		} else if e.Severity == "error" {
			icon = "🔴"
		}
		sb.WriteString(fmt.Sprintf("%s <code>%s</code> %s\n", icon, ts, html.EscapeString(e.Message)))
	}
	return sb.String()
}

func (b *Bot) servicesKeyboard() *InlineKeyboardMarkup {
	ttlBtn := InlineButton{Text: "TTL 64: Turn ON", CallbackData: "svc:ttl_on"}
	if ttlActive() {
		ttlBtn = InlineButton{Text: "TTL 64: Turn OFF", CallbackData: "svc:ttl_off"}
	}
	dpiBtn := InlineButton{Text: "DPI Engine: Start", CallbackData: "svc:dpi_toggle"}
	if dpi.GetManager().IsRunning() {
		dpiBtn = InlineButton{Text: "DPI Engine: Stop", CallbackData: "svc:dpi_toggle"}
	}
	wdBtn := InlineButton{Text: "Watchdog: Start", CallbackData: "svc:wd_toggle"}
	b.mu.RLock()
	wd := b.deps.Watchdog
	b.mu.RUnlock()
	if wd != nil && wd.GetStatus().Running {
		wdBtn = InlineButton{Text: "Watchdog: Stop", CallbackData: "svc:wd_toggle"}
	}
	return &InlineKeyboardMarkup{
		InlineKeyboard: [][]InlineButton{
			{ttlBtn, dpiBtn},
			{wdBtn},
			backRow("menu:services"),
		},
	}
}

func (b *Bot) renderServices() string {
	b.mu.RLock()
	wd := b.deps.Watchdog
	b.mu.RUnlock()

	ttlState := "Off"
	if ttlActive() {
		ttlState = "Active (64)"
	}
	dpiState := "Stopped"
	if dpi.GetManager().IsRunning() {
		dpiState = "Running"
		if dpi.IsRedirectRuleActive() {
			dpiState = "Running (nftables redirect active)"
		}
	}
	wdState := "Unavailable"
	if wd != nil {
		ws := wd.GetStatus()
		if ws.Running {
			wdState = fmt.Sprintf("Running (state: %s, fails: %d)", ws.State, ws.Fails)
		} else {
			wdState = "Stopped"
		}
	}
	tsState := "Not installed"
	if out, err := exec.Command("tailscale", "status", "--peers=false").CombinedOutput(); err == nil {
		first := strings.TrimSpace(strings.Split(string(out), "\n")[0])
		tsState = nonEmpty(first, "Connected")
	} else if _, lpErr := exec.LookPath("tailscale"); lpErr == nil {
		tsState = "Logged out / Stopped"
	}

	return fmt.Sprintf(
		"🛡️ <b>Router Services & Tools</b>\n\n"+
			"<b>TTL Rewrite:</b> <code>%s</code>\n"+
			"<b>Traffic Engine (DPI):</b> <code>%s</code>\n"+
			"<b>Watchdog:</b> <code>%s</code>\n"+
			"<b>Tailscale VPN:</b> <code>%s</code>",
		ttlState,
		dpiState,
		html.EscapeString(wdState),
		html.EscapeString(tsState),
	)
}

func ttlActive() bool {
	out, err := exec.Command("nft", "list", "table", "inet", "qmanager_ttl").CombinedOutput()
	return err == nil && strings.Contains(string(out), "ttl set")
}

func (b *Bot) toggleTTL(enable bool) string {
	if !enable {
		_ = exec.Command("nft", "delete", "table", "inet", "qmanager_ttl").Run()
		return "✅ <b>TTL Rewrite disabled.</b>\n\n" + b.renderServices()
	}
	_ = exec.Command("nft", "delete", "table", "inet", "qmanager_ttl").Run()
	script := "table inet qmanager_ttl {\n  chain postrouting {\n    type filter hook postrouting priority mangle; policy accept;\n    oifname \"wwan0\" ip ttl set 64\n    oifname \"wwan0\" ip6 hoplimit set 64\n  }\n}\n"
	cmd := exec.Command("nft", "-f", "-")
	cmd.Stdin = strings.NewReader(script)
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Sprintf("❌ TTL apply failed: <code>%s</code>", html.EscapeString(strings.TrimSpace(string(out))))
	}
	return "✅ <b>TTL 64 enabled on wwan0.</b>\n\n" + b.renderServices()
}

func (b *Bot) toggleDPI() string {
	mgr := dpi.GetManager()
	if mgr.IsRunning() {
		mgr.StopEngine()
		return "✅ <b>Traffic Engine (DPI) stopped.</b>\n\n" + b.renderServices()
	}
	if err := mgr.StartEngine("hostlist"); err != nil {
		return fmt.Sprintf("❌ DPI start failed: <code>%s</code>\n\n%s", html.EscapeString(err.Error()), b.renderServices())
	}
	return "✅ <b>Traffic Engine (DPI) started.</b>\n\n" + b.renderServices()
}

func (b *Bot) toggleWatchdog() string {
	b.mu.RLock()
	wd := b.deps.Watchdog
	b.mu.RUnlock()
	if wd == nil {
		return "Watchdog service unavailable."
	}
	if wd.GetStatus().Running {
		wd.Stop()
		return "✅ <b>Watchdog stopped.</b>\n\n" + b.renderServices()
	}
	wd.Start()
	return "✅ <b>Watchdog started.</b>\n\n" + b.renderServices()
}

func (b *Bot) renderConfirmReconnect() string {
	return "🔄 <b>Reconnect Cellular Data?</b>\n\nThis toggles modem RF (<code>AT+CFUN=0</code> → <code>AT+CFUN=1</code>). Internet will pause for ~10 seconds."
}

func (b *Bot) confirmReconnectKeyboard() *InlineKeyboardMarkup {
	return &InlineKeyboardMarkup{
		InlineKeyboard: [][]InlineButton{
			{{Text: "✅ Confirm Reconnect", CallbackData: "act:reconnect"}, {Text: "❌ Cancel", CallbackData: "menu:home"}},
		},
	}
}

func (b *Bot) execReconnect(ctx context.Context) string {
	b.mu.RLock()
	eng := b.deps.Engine
	b.mu.RUnlock()
	if eng == nil {
		return "AT engine unavailable."
	}
	go func() {
		bgCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		_, _ = eng.ExecContext(bgCtx, "AT+CFUN=0")
		time.Sleep(2 * time.Second)
		_, _ = eng.ExecContext(bgCtx, "AT+CFUN=1")
	}()
	return "🔄 <b>Cellular reconnect triggered.</b> Modem is re-attaching to 4G LTE..."
}

func (b *Bot) renderRebootMenu() string {
	return "⚠️ <b>Reboot Control</b>\n\nChoose whether to restart only the Quectel modem or reboot the entire Orbi LBR20 router:"
}

func (b *Bot) rebootKeyboard() *InlineKeyboardMarkup {
	return &InlineKeyboardMarkup{
		InlineKeyboard: [][]InlineButton{
			{{Text: "📡 Reboot Modem Only", CallbackData: "act:reboot_modem"}},
			{{Text: "🔌 Reboot Entire Router", CallbackData: "act:reboot_router"}},
			{{Text: "❌ Cancel", CallbackData: "menu:home"}},
		},
	}
}

func (b *Bot) execRebootModem(ctx context.Context) string {
	b.mu.RLock()
	eng := b.deps.Engine
	b.mu.RUnlock()
	if eng == nil {
		return "AT engine unavailable."
	}
	_ = writeRebootCause("user")
	go func() {
		bgCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_, _ = eng.ExecContext(bgCtx, "AT+CFUN=1,1")
	}()
	return "📡 <b>Modem rebooting...</b> You will receive an alert once the connection is back."
}

func (b *Bot) execRebootRouter() string {
	_ = writeRebootCause("user")
	go func() {
		time.Sleep(1500 * time.Millisecond)
		_ = exec.Command("reboot").Run()
	}()
	return "🔌 <b>Router rebooting now...</b> Expect ~60 seconds before Orbi LBR20 is back online."
}

// IsSafeATCommand validates that an interactive Telegram /at command does not invoke restricted or destructive operations.
func IsSafeATCommand(cmd string) bool {
	u := strings.ToUpper(strings.TrimSpace(cmd))
	if !strings.HasPrefix(u, "AT") {
		return false
	}
	blocked := []string{
		"EGMR=1",
		"QPRTPARA",
		"QNVW",
		"QPOWD",
		"CFUN=1,1",
		"QFASTBOOT",
		"QDOWNLOAD",
	}
	for _, b := range blocked {
		if strings.Contains(u, b) {
			return false
		}
	}
	return true
}

func (b *Bot) execSafeAT(ctx context.Context, cmd string) string {
	cmd = strings.TrimSpace(cmd)
	if cmd == "" {
		return "Usage: <code>/at AT+CSQ</code>"
	}
	if !IsSafeATCommand(cmd) {
		return "⛔ Command blocked by safety policy. Use dedicated buttons for reboot/reconnect."
	}
	b.mu.RLock()
	eng := b.deps.Engine
	b.mu.RUnlock()
	if eng == nil {
		return "AT engine unavailable."
	}
	qCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	res, err := eng.ExecContext(qCtx, cmd)
	if err != nil {
		return fmt.Sprintf("❌ <code>%s</code>\nError: <code>%s</code>", html.EscapeString(cmd), html.EscapeString(err.Error()))
	}
	out := strings.TrimSpace(res.Raw)
	if len(out) > 1500 {
		out = out[:1500] + "\n..."
	}
	return fmt.Sprintf("💻 <code>%s</code>\n<pre>%s</pre>", html.EscapeString(cmd), html.EscapeString(out))
}

func (b *Bot) renderHelp() string {
	return "📖 <b>QManager Telegram Bot Commands</b>\n\n" +
		"<code>/menu</code> — Interactive control panel\n" +
		"<code>/status</code> — Full modem & router status\n" +
		"<code>/signal</code> — 4G LTE signal & Carrier Aggregation\n" +
		"<code>/net</code> — Latency, bandwidth, DNS & TTL\n" +
		"<code>/bands [1,3,41|auto]</code> — View or lock LTE bands\n" +
		"<code>/cell [lock|unlock]</code> — View, lock, or unlock serving cell\n" +
		"<code>/sms</code> — Read latest SMS messages\n" +
		"<code>/sendsms +phone text</code> — Send SMS from modem\n" +
		"<code>/services</code> — Toggle TTL, DPI, Watchdog & check Tailscale\n" +
		"<code>/events</code> — View or clear Network Events\n" +
		"<code>/reconnect</code> — Reconnect cellular data\n" +
		"<code>/reboot</code> — Reboot modem or router\n" +
		"<code>/at AT+CSQ</code> — Run diagnostic AT command"
}

func writeRebootCause(cause string) error {
	return platform.AtomicWriteFile("/etc/qmanager/reboot_cause.tmp", []byte(cause), 0644)
}

func formatActiveBands(st *telemetry.ModemStatus) string {
	if st == nil {
		return "—"
	}
	if len(st.Network.CarrierComponents) > 0 {
		var parts []string
		for _, cc := range st.Network.CarrierComponents {
			if cc.Band != "" {
				parts = append(parts, cc.Band)
			}
		}
		if len(parts) > 0 {
			return fmt.Sprintf("%s (%dCA)", strings.Join(parts, " + "), len(parts))
		}
	}
	return nonEmpty(st.Cell.Band, st.Band, "—")
}

func cleanATLine(raw, prefix string) string {
	for _, line := range strings.Split(strings.ReplaceAll(raw, "\r\n", "\n"), "\n") {
		t := strings.TrimSpace(line)
		if strings.HasPrefix(t, prefix) {
			return t
		}
	}
	return strings.TrimSpace(raw)
}

func nonEmpty(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}

func formatDurationSecs(secs float64) string {
	if secs <= 0 {
		return "—"
	}
	d := time.Duration(secs) * time.Second
	days := int(d.Hours()) / 24
	hours := int(d.Hours()) % 24
	mins := int(d.Minutes()) % 60
	if days > 0 {
		return fmt.Sprintf("%dd %dh %dm", days, hours, mins)
	}
	if hours > 0 {
		return fmt.Sprintf("%dh %dm", hours, mins)
	}
	return fmt.Sprintf("%dm", mins)
}

func formatBytes(b uint64) string {
	const unit = 1024
	if b < unit {
		return fmt.Sprintf("%d B", b)
	}
	div, exp := uint64(unit), 0
	for n := b / unit; n >= unit; n /= unit {
		div *= unit
		exp++
	}
	return fmt.Sprintf("%.2f %cB", float64(b)/float64(div), "KMGTPE"[exp])
}

func formatBitsRate(bps float64) string {
	if bps < 1000 {
		return fmt.Sprintf("%.0f b", bps)
	}
	if bps < 1_000_000 {
		return fmt.Sprintf("%.1f Kb", bps/1000)
	}
	return fmt.Sprintf("%.2f Mb", bps/1_000_000)
}
