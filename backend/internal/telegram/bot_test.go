package telegram

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestEncodeLTEBandMask(t *testing.T) {
	mask, err := EncodeLTEBandMask([]int{1, 3})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if mask != "5" {
		t.Errorf("expected hex mask 5 for B1+B3, got %s", mask)
	}

	if _, err := EncodeLTEBandMask([]int{0}); err == nil {
		t.Errorf("expected error for invalid band 0")
	}
	if _, err := EncodeLTEBandMask([]int{65}); err == nil {
		t.Errorf("expected error for invalid band 65")
	}
}

func TestIsSafeATCommand(t *testing.T) {
	if !IsSafeATCommand("AT+CSQ") {
		t.Errorf("expected AT+CSQ to be allowed")
	}
	if !IsSafeATCommand(`AT+QENG="servingcell"`) {
		t.Errorf("expected AT+QENG to be allowed")
	}
	if IsSafeATCommand(`AT+EGMR=1,7,"123456789012345"`) {
		t.Errorf("expected AT+EGMR=1 to be blocked")
	}
	if IsSafeATCommand("AT+CFUN=1,1") {
		t.Errorf("expected AT+CFUN=1,1 to be blocked via /at")
	}
	if IsSafeATCommand("reboot") {
		t.Errorf("expected non-AT command to be blocked")
	}
}

func TestSendMessageDirectAndAuth(t *testing.T) {
	var receivedChatID, receivedText string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]interface{}
		_ = json.NewDecoder(r.Body).Decode(&body)
		receivedChatID, _ = body["chat_id"].(string)
		receivedText, _ = body["text"].(string)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"ok":true,"result":{"message_id":1}}`))
	}))
	defer srv.Close()

	bot := NewBot(BotDeps{})
	bot.SetAPIBase(srv.URL)
	bot.Configure(true, "123456:TESTTOKEN", "987654321", false)

	if !bot.isAuthorized(987654321) {
		t.Errorf("expected owner chat ID to be authorized")
	}
	if bot.isAuthorized(111111111) {
		t.Errorf("expected foreign chat ID to be rejected")
	}

	if err := bot.SendAlert(context.Background(), "<b>Hello LBR20</b>"); err != nil {
		t.Fatalf("SendAlert failed: %v", err)
	}
	if receivedChatID != "987654321" || receivedText != "<b>Hello LBR20</b>" {
		t.Errorf("unexpected payload: chat=%q text=%q", receivedChatID, receivedText)
	}
}
