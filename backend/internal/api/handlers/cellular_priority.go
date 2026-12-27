package handlers

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	"qmanager/internal/atengine"
)

// NetworkPriorityHandler handles RAT acquisition order settings.
type NetworkPriorityHandler struct {
	engine *atengine.Engine
}

// NewNetworkPriorityHandler creates a NetworkPriorityHandler.
func NewNetworkPriorityHandler(engine *atengine.Engine) *NetworkPriorityHandler {
	return &NetworkPriorityHandler{engine: engine}
}

// parseEG18NwScanSeq decodes Quectel EG18 AT+QCFG="nwscanseq" hex sequence (e.g. 0403010502)
// into colon-separated RAT names (e.g. "LTE:WCDMA").
func parseEG18NwScanSeq(raw string) string {
	for _, l := range strings.Split(raw, "\n") {
		l = strings.TrimSpace(l)
		if !strings.HasPrefix(l, "+QCFG:") || !strings.Contains(l, "nwscanseq") {
			continue
		}
		parts := strings.Split(l, ",")
		if len(parts) < 2 {
			continue
		}
		seq := strings.Trim(strings.TrimSpace(parts[1]), "\" \r\n")
		seq = strings.TrimPrefix(strings.TrimPrefix(seq, "0x"), "0X")
		if len(seq) < 2 {
			continue
		}
		seen := make(map[string]bool)
		var rats []string
		for i := 0; i+1 < len(seq); i += 2 {
			code := seq[i : i+2]
			var rat string
			switch code {
			case "04":
				rat = "LTE"
			case "03", "02":
				rat = "WCDMA"
			case "01":
				rat = "GSM"
			}
			if rat != "" && !seen[rat] {
				seen[rat] = true
				rats = append(rats, rat)
			}
		}
		if len(rats) > 0 {
			return strings.Join(rats, ":")
		}
	}
	return ""
}

// encodeEG18NwScanSeq encodes colon-separated RAT order (e.g. "LTE:WCDMA") into EG18 nwscanseq digits.
func encodeEG18NwScanSeq(order string) string {
	var b strings.Builder
	for _, token := range strings.Split(strings.ToUpper(order), ":") {
		switch strings.TrimSpace(token) {
		case "LTE":
			b.WriteString("04")
		case "WCDMA":
			b.WriteString("03")
		case "GSM":
			b.WriteString("01")
		}
	}
	if b.Len() == 0 {
		return "00"
	}
	return b.String()
}

// GetPriority handles GET /api/v1/cellular/priority and GET /cgi-bin/quecmanager/cellular/network_priority.sh
func (h *NetworkPriorityHandler) GetPriority(w http.ResponseWriter, r *http.Request) {
	res, err := h.engine.Exec(`AT+QNWPREFCFG="rat_acq_order"`)
	if err != nil || res == nil || !strings.Contains(res.Raw, "+QNWPREFCFG:") {
		// EG18-EA primary fallback: AT+QCFG="nwscanseq"
		if seqRes, seqErr := h.engine.Exec(`AT+QCFG="nwscanseq"`); seqErr == nil && seqRes != nil && strings.Contains(seqRes.Raw, "+QCFG:") {
			if order := parseEG18NwScanSeq(seqRes.Raw); order != "" {
				JSON(w, http.StatusOK, map[string]interface{}{
					"success":       true,
					"order":         order,
					"rat_acq_order": order,
				})
				return
			}
		}
		// Secondary fallback: AT+QCFG="nwscanmode" (0=AUTO, 2=WCDMA, 3=LTE)
		legRes, legErr := h.engine.Exec(`AT+QCFG="nwscanmode"`)
		if legErr == nil && legRes != nil && strings.Contains(legRes.Raw, "+QCFG:") {
			order := "LTE:WCDMA"
			if strings.Contains(legRes.Raw, ",3") {
				order = "LTE"
			} else if strings.Contains(legRes.Raw, ",2") {
				order = "WCDMA"
			}
			JSON(w, http.StatusOK, map[string]interface{}{
				"success":       true,
				"order":         order,
				"rat_acq_order": order,
			})
			return
		}
		Error(w, http.StatusInternalServerError, "Failed to read RAT acquisition order")
		return
	}

	order := parseRatAcqOrder(res.Raw)
	if order == "" {
		Error(w, http.StatusInternalServerError, "Could not parse rat_acq_order response")
		return
	}

	JSON(w, http.StatusOK, map[string]interface{}{
		"success":       true,
		"order":         order,
		"rat_acq_order": order,
	})
}

// SetPriorityPayload represents POST payload for setting RAT acquisition order.
type SetPriorityPayload struct {
	Order string `json:"order"`
}

// SetPriority handles POST /api/v1/cellular/priority and POST /cgi-bin/quecmanager/cellular/network_priority.sh
func (h *NetworkPriorityHandler) SetPriority(w http.ResponseWriter, r *http.Request) {
	var p SetPriorityPayload
	if err := json.NewDecoder(r.Body).Decode(&p); err != nil || p.Order == "" {
		Error(w, http.StatusBadRequest, "order field is required")
		return
	}

	order := strings.TrimSpace(p.Order)
	if !isValidRatAcqOrder(order) {
		Error(w, http.StatusBadRequest, "Invalid rat_acq_order format (e.g. NR5G:LTE:WCDMA)")
		return
	}

	cmd := fmt.Sprintf(`AT+QNWPREFCFG="rat_acq_order",%s`, order)
	res, err := h.engine.Exec(cmd)
	if err != nil || res == nil || !strings.Contains(res.Raw, "OK") {
		// EG18-EA primary fallback: AT+QCFG="nwscanseq",<seq>,1
		seq := encodeEG18NwScanSeq(order)
		seqCmd := fmt.Sprintf(`AT+QCFG="nwscanseq",%s,1`, seq)
		seqRes, seqErr := h.engine.Exec(seqCmd)
		if seqErr != nil || seqRes == nil || !strings.Contains(seqRes.Raw, "OK") {
			// Secondary fallback: AT+QCFG="nwscanmode"
			mode := 0
			upper := strings.ToUpper(order)
			if upper == "LTE" {
				mode = 3
			} else if upper == "WCDMA" {
				mode = 2
			}
			legCmd := fmt.Sprintf(`AT+QCFG="nwscanmode",%d,1`, mode)
			if legRes, legErr := h.engine.Exec(legCmd); legErr != nil || legRes == nil || !strings.Contains(legRes.Raw, "OK") {
				Error(w, http.StatusInternalServerError, fmt.Sprintf("Failed to set RAT priority: %v", err))
				return
			}
		}
	}

	scheduleWWANRecovery()
	Success(w, map[string]interface{}{
		"message": "RAT acquisition order updated successfully",
		"order":   order,
	})
}

func parseRatAcqOrder(raw string) string {
	lines := strings.Split(raw, "\n")
	for _, l := range lines {
		l = strings.TrimSpace(l)
		if strings.HasPrefix(l, "+QNWPREFCFG:") && (strings.Contains(l, "rat_acq_order") || strings.Contains(l, "rat_order_pref")) {
			parts := strings.Split(l, ",")
			if len(parts) >= 2 {
				return strings.Trim(parts[1], "\" \r\n")
			}
		}
	}
	return ""
}

func isValidRatAcqOrder(order string) bool {
	if order == "" {
		return false
	}
	validRATs := map[string]bool{
		"NR5G":  true,
		"LTE":   true,
		"WCDMA": true,
		"GSM":   true,
		"AUTO":  true,
	}

	tokens := strings.Split(order, ":")
	for _, t := range tokens {
		t = strings.TrimSpace(strings.ToUpper(t))
		if !validRATs[t] {
			return false
		}
	}
	return true
}
