package handlers

import (
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"

	"qmanager/internal/atengine"
)

// FplmnEntry represents a forbidden PLMN (MCC + MNC) with optional operator name.
type FplmnEntry struct {
	Index    int    `json:"index"`
	MCC      string `json:"mcc"`
	MNC      string `json:"mnc"`
	PLMN     string `json:"plmn"`
	Operator string `json:"operator,omitempty"`
}

// CellularFplmnHandler handles FPLMN reading and clearing via SIM (AT+CRSM).
type CellularFplmnHandler struct {
	engine     *atengine.Engine
	copnMu     sync.RWMutex
	copnMap    map[string]string
	copnLoaded bool
}

// NewCellularFplmnHandler creates a new CellularFplmnHandler.
func NewCellularFplmnHandler(engine *atengine.Engine) *CellularFplmnHandler {
	return &CellularFplmnHandler{engine: engine}
}

var copnLineRe = regexp.MustCompile(`\+COPN:\s*"([0-9]+)"\s*,\s*"([^"]+)"`)

// parseCOPNOutput parses AT+COPN lines into a PLMN -> operator name map.
func parseCOPNOutput(raw string) map[string]string {
	result := make(map[string]string)
	for _, line := range strings.Split(raw, "\n") {
		line = strings.TrimSpace(line)
		if !strings.HasPrefix(line, "+COPN:") {
			continue
		}
		if m := copnLineRe.FindStringSubmatch(line); len(m) == 3 {
			plmn := strings.TrimSpace(m[1])
			name := strings.TrimSpace(m[2])
			if plmn != "" && name != "" {
				if _, exists := result[plmn]; !exists {
					result[plmn] = name
				}
			}
		}
	}
	return result
}

// getCOPNMap returns the cached 3GPP operator table from the modem's AT+COPN command.
// Best-effort and non-fatal so callers still succeed if AT+COPN is unavailable.
func (h *CellularFplmnHandler) getCOPNMap() map[string]string {
	h.copnMu.RLock()
	if h.copnLoaded {
		cached := h.copnMap
		h.copnMu.RUnlock()
		return cached
	}
	h.copnMu.RUnlock()

	if h.engine == nil {
		return nil
	}

	res, err := h.engine.Exec("AT+COPN")
	if err != nil || res == nil || !strings.Contains(res.Raw, "+COPN:") {
		return nil
	}

	parsed := parseCOPNOutput(res.Raw)
	if len(parsed) == 0 {
		return nil
	}

	h.copnMu.Lock()
	h.copnMap = parsed
	h.copnLoaded = true
	h.copnMu.Unlock()
	return parsed
}

// queryFplmnLength queries EF_FPLMN (0x6F7B / 28539) file size safely for both
// 4G USIM FCP TLV headers (starting with 0x62) and legacy 2G GSM 11.11 headers.
func (h *CellularFplmnHandler) queryFplmnLength() (int, bool) {
	res, err := h.engine.Exec("AT+CRSM=192,28539,0,0,15")
	if err != nil || res == nil || !strings.Contains(res.Raw, "+CRSM:") {
		return 12, false
	}

	raw := res.Raw
	hexData := strings.ToUpper(parseCRSMHexData(raw))
	// Modern 4G USIM returns FCP TLV starting with 0x62; P3=15 truncates it before tag 0x80.
	// Query P3=0 to read the full FCP template so tag 0x80 (file size) is included.
	if strings.HasPrefix(hexData, "62") {
		if fullRes, fullErr := h.engine.Exec("AT+CRSM=192,28539,0,0,0"); fullErr == nil && fullRes != nil && strings.Contains(fullRes.Raw, "+CRSM:") {
			if fullHex := strings.ToUpper(parseCRSMHexData(fullRes.Raw)); strings.HasPrefix(fullHex, "62") && len(fullHex) > len(hexData) {
				raw = fullRes.Raw
			}
		}
	}

	return parseCRSMFileLength(raw), true
}

// GetFPLMN handles GET /api/v1/cellular/fplmn and GET /cgi-bin/quecmanager/cellular/fplmn.sh
func (h *CellularFplmnHandler) GetFPLMN(w http.ResponseWriter, r *http.Request) {
	length, ok := h.queryFplmnLength()
	if !ok {
		Error(w, http.StatusInternalServerError, "Failed to query SIM FPLMN file information")
		return
	}

	// Read FPLMN data: AT+CRSM=176,28539,0,0,<length>
	readCmd := fmt.Sprintf("AT+CRSM=176,28539,0,0,%d", length)
	res, err := h.engine.Exec(readCmd)
	if err != nil || res == nil || !strings.Contains(res.Raw, "+CRSM:") {
		Error(w, http.StatusInternalServerError, "Failed to read FPLMN data from SIM")
		return
	}

	hexData := parseCRSMHexData(res.Raw)
	entries := ParseFplmnHex(hexData)
	if entries == nil {
		entries = []FplmnEntry{}
	}

	if len(entries) > 0 {
		if copn := h.getCOPNMap(); len(copn) > 0 {
			for i := range entries {
				if name, found := copn[entries[i].PLMN]; found {
					entries[i].Operator = name
				}
			}
		}
	}

	hasEntries := len(entries) > 0
	JSON(w, http.StatusOK, map[string]interface{}{
		"success":     true,
		"has_entries": hasEntries,
		"fplmns":      entries,
		"count":       len(entries),
		"raw_data":    hexData,
		"file_length": length,
	})
}

// ClearFPLMN handles POST /api/v1/cellular/fplmn/clear and POST /cgi-bin/quecmanager/cellular/fplmn.sh
func (h *CellularFplmnHandler) ClearFPLMN(w http.ResponseWriter, r *http.Request) {
	length, ok := h.queryFplmnLength()
	if !ok {
		length = 12
	}

	// Create all-FF hex string of required length
	ffData := strings.Repeat("F", length*2)

	// Write back via AT+CRSM=214,28539,0,0,<length>,"<ffData>"
	writeCmd := fmt.Sprintf(`AT+CRSM=214,28539,0,0,%d,"%s"`, length, ffData)
	res, err := h.engine.Exec(writeCmd)
	if err != nil || res == nil || !strings.Contains(res.Raw, "+CRSM:") {
		Error(w, http.StatusInternalServerError, "Failed to clear FPLMN list on SIM")
		return
	}

	// Check status word (SW1=144 / 0x90, SW2=0 / 0x00 is success)
	sw1, sw2 := parseCRSMStatus(res.Raw)
	if sw1 != 144 && sw1 != 145 { // 144 = 0x90, 145 = 0x91
		Error(w, http.StatusInternalServerError, fmt.Sprintf("CRSM write error: SW1=%d SW2=%d", sw1, sw2))
		return
	}

	JSON(w, http.StatusOK, map[string]interface{}{
		"success": true,
		"message": "FPLMN list cleared successfully",
	})
}

// ParseFplmnHex parses EF_FPLMN raw hex data into FPLMN entries.
// EF_FPLMN format: each PLMN is 3 bytes (6 hex chars).
// Byte 1: MCC digit 2 (high nibble) + MCC digit 1 (low nibble)
// Byte 2: MNC digit 3 (high nibble, 'F' if 2-digit MNC) + MCC digit 3 (low nibble)
// Byte 3: MNC digit 2 (high nibble) + MNC digit 1 (low nibble)
func ParseFplmnHex(hex string) []FplmnEntry {
	hex = strings.ToUpper(strings.TrimSpace(hex))
	entries := make([]FplmnEntry, 0)
	idx := 1

	for i := 0; i+6 <= len(hex); i += 6 {
		chunk := hex[i : i+6]
		if chunk == "FFFFFF" {
			continue // Empty slot
		}

		b1 := chunk[0:2]
		b2 := chunk[2:4]
		b3 := chunk[4:6]

		// b1 = [mcc2][mcc1]
		mcc1 := string(b1[1])
		mcc2 := string(b1[0])

		// b2 = [mnc3][mcc3]
		mcc3 := string(b2[1])
		mnc3 := string(b2[0])

		// b3 = [mnc2][mnc1]
		mnc1 := string(b3[1])
		mnc2 := string(b3[0])

		mcc := mcc1 + mcc2 + mcc3
		mnc := mnc1 + mnc2
		if mnc3 != "F" {
			mnc += mnc3
		}

		plmn := mcc + mnc
		entries = append(entries, FplmnEntry{
			Index: idx,
			MCC:   mcc,
			MNC:   mnc,
			PLMN:  plmn,
		})
		idx++
	}

	return entries
}

func clampFplmnLength(val int) int {
	if val < 12 || val > 255 {
		return 12
	}
	// EF_FPLMN stores 3-byte records; round down to a multiple of 3.
	return (val / 3) * 3
}

func parseCRSMFileLength(raw string) int {
	hexData := strings.ToUpper(parseCRSMHexData(raw))
	if len(hexData) < 8 {
		return 12
	}

	// 4G USIM FCP TLV template starts with tag 0x62 ("62<totalLen>...").
	// Walk TLV elements to locate tag 0x80 (File Size, 2 bytes).
	if strings.HasPrefix(hexData, "62") {
		pos := 4
		for pos+4 <= len(hexData) {
			tag := hexData[pos : pos+2]
			tlen, err := strconv.ParseInt(hexData[pos+2:pos+4], 16, 32)
			if err != nil || tlen < 0 {
				break
			}
			valStart := pos + 4
			valEnd := valStart + int(tlen)*2
			if valEnd > len(hexData) {
				break
			}
			if tag == "80" && tlen == 2 {
				if val, err := strconv.ParseInt(hexData[valStart:valEnd], 16, 32); err == nil {
					return clampFplmnLength(int(val))
				}
			}
			pos = valEnd
		}
		return 12
	}

	// Legacy 2G GSM 11.11 GET RESPONSE header: file length at bytes 2-3 (hex chars 4..8).
	if val, err := strconv.ParseInt(hexData[4:8], 16, 32); err == nil {
		return clampFplmnLength(int(val))
	}
	return 12
}

var crsmDataRe = regexp.MustCompile(`\+CRSM:\s*\d+,\d+(?:,\d+)?,"?([0-9A-Fa-f]+)"?`)

func parseCRSMHexData(raw string) string {
	lines := strings.Split(raw, "\n")
	for _, l := range lines {
		l = strings.TrimSpace(l)
		if strings.HasPrefix(l, "+CRSM:") {
			if m := crsmDataRe.FindStringSubmatch(l); len(m) > 1 {
				return m[1]
			}
		}
	}
	return ""
}

func parseCRSMStatus(raw string) (int, int) {
	lines := strings.Split(raw, "\n")
	for _, l := range lines {
		l = strings.TrimSpace(l)
		if strings.HasPrefix(l, "+CRSM:") {
			parts := strings.Split(strings.TrimPrefix(l, "+CRSM:"), ",")
			if len(parts) >= 2 {
				sw1, _ := strconv.Atoi(strings.TrimSpace(parts[0]))
				sw2, _ := strconv.Atoi(strings.TrimSpace(parts[1]))
				return sw1, sw2
			}
		}
	}
	return 0, 0
}
