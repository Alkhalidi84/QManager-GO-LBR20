package handlers

import (
	"context"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"qmanager/internal/atengine"
)

// CellScanItem represents one detected cell.
type CellScanItem struct {
	ID             string `json:"id"`
	NetworkType    string `json:"networkType"`
	EARFCN         int    `json:"earfcn"`
	PCI            int    `json:"pci"`
	Band           int    `json:"band"`
	Bandwidth      int    `json:"bandwidth"`
	CellID         int    `json:"cellID"`
	TAC            int    `json:"tac"`
	SignalStrength int    `json:"signalStrength"`
	RSRQ           *int   `json:"rsrq"`
	RSSI           *int   `json:"rssi,omitempty"`
	SINR           *int   `json:"sinr,omitempty"`
	IsServing      bool   `json:"isServing,omitempty"`
	MCC            int    `json:"mcc"`
	MNC            int    `json:"mnc"`
	Provider       string `json:"provider"`
	SCS            *int   `json:"scs,omitempty"`
}

// CellScannerHandler manages asynchronous AT+QSCAN sweeps in memory (RAM-First).
type CellScannerHandler struct {
	engine   *atengine.Engine
	mu       sync.RWMutex
	scanning bool
	status   string // "idle", "running", "complete", "error"
	results  []CellScanItem
	err      string
}

// NewCellScannerHandler creates a new CellScannerHandler.
func NewCellScannerHandler(engine *atengine.Engine) *CellScannerHandler {
	return &CellScannerHandler{
		engine: engine,
		status: "idle",
	}
}

type servingCellInfo struct {
	NetworkType string
	MCC         int
	MNC         int
	CellID      int
	PCI         int
	EARFCN      int
	Band        int
	Bandwidth   int
	TAC         int
	RSRP        int
	RSRQ        *int
	RSSI        *int
	SINR        *int
	Valid       bool
}

type caCarrierInfo struct {
	EARFCN    int
	PCI       int
	Bandwidth int
	RSRP      int
	RSRQ      *int
	RSSI      *int
	SINR      *int
	IsPCC     bool
}

func lteBwCodeToMhz(code string) int {
	switch strings.TrimSpace(code) {
	case "0":
		return 1
	case "1":
		return 3
	case "2":
		return 5
	case "3":
		return 10
	case "4":
		return 15
	case "5":
		return 20
	default:
		return parseBandwidth(code)
	}
}

func parseServingCellForScan(raw string) servingCellInfo {
	for _, l := range strings.Split(raw, "\n") {
		l = strings.TrimSpace(l)
		if !strings.HasPrefix(l, "+QENG:") || !strings.Contains(l, "servingcell") {
			continue
		}
		trimmed := strings.TrimPrefix(l, "+QENG:")
		parts := strings.Split(trimmed, ",")
		for i := range parts {
			parts[i] = strings.Trim(strings.TrimSpace(parts[i]), "\"")
		}
		// LTE format:
		// "servingcell",state,"LTE","FDD"|"TDD",mcc,mnc,cellid,pci,earfcn,band,ul_bw,dl_bw,tac,rsrp,rsrq,rssi,sinr,...
		if len(parts) < 16 || !strings.EqualFold(parts[2], "LTE") {
			continue
		}
		mcc, _ := strconv.Atoi(parts[4])
		mnc, _ := strconv.Atoi(parts[5])
		cellID := parseHexOrDec(parts[6])
		pci, _ := strconv.Atoi(parts[7])
		earfcn, _ := strconv.Atoi(parts[8])
		band, _ := strconv.Atoi(parts[9])
		bw := lteBwCodeToMhz(parts[11])
		if bw == 0 {
			bw = lteBwCodeToMhz(parts[10])
		}
		tac := parseHexOrDec(parts[12])
		rsrp, _ := strconv.Atoi(parts[13])

		var rsrqPtr, rssiPtr, sinrPtr *int
		if v, err := strconv.Atoi(parts[14]); err == nil {
			rsrqPtr = &v
		}
		if v, err := strconv.Atoi(parts[15]); err == nil {
			rssiPtr = &v
		}
		if len(parts) >= 17 {
			if v, err := strconv.Atoi(parts[16]); err == nil {
				sinrPtr = &v
			}
		}

		return servingCellInfo{
			NetworkType: "LTE",
			MCC:         mcc,
			MNC:         mnc,
			CellID:      cellID,
			PCI:         pci,
			EARFCN:      earfcn,
			Band:        band,
			Bandwidth:   bw,
			TAC:         tac,
			RSRP:        rsrp,
			RSRQ:        rsrqPtr,
			RSSI:        rssiPtr,
			SINR:        sinrPtr,
			Valid:       earfcn > 0 || pci > 0,
		}
	}
	return servingCellInfo{}
}

func parseCAInfoForScan(raw string) map[string]caCarrierInfo {
	out := make(map[string]caCarrierInfo)
	for _, l := range strings.Split(raw, "\n") {
		l = strings.TrimSpace(l)
		if !strings.HasPrefix(l, "+QCAINFO:") {
			continue
		}
		trimmed := strings.TrimPrefix(l, "+QCAINFO:")
		parts := strings.Split(trimmed, ",")
		for i := range parts {
			parts[i] = strings.Trim(strings.TrimSpace(parts[i]), "\"")
		}
		// +QCAINFO: "PCC"|"SCC",<earfcn>,<bw_rb>,<band_str>,<state>,<pci>,<rsrp>,<rsrq>,<rssi>,<sinr>
		if len(parts) < 7 {
			continue
		}
		role := strings.ToUpper(parts[0])
		earfcn, _ := strconv.Atoi(parts[1])
		bw := parseBandwidth(parts[2])
		pci, _ := strconv.Atoi(parts[5])
		rsrp, _ := strconv.Atoi(parts[6])

		var rsrqPtr, rssiPtr, sinrPtr *int
		if len(parts) >= 8 {
			if v, err := strconv.Atoi(parts[7]); err == nil {
				rsrqPtr = &v
			}
		}
		if len(parts) >= 9 {
			if v, err := strconv.Atoi(parts[8]); err == nil {
				rssiPtr = &v
			}
		}
		if len(parts) >= 10 {
			if v, err := strconv.Atoi(parts[9]); err == nil {
				sinrPtr = &v
			}
		}

		if earfcn > 0 {
			key := fmt.Sprintf("%d:%d", earfcn, pci)
			out[key] = caCarrierInfo{
				EARFCN:    earfcn,
				PCI:       pci,
				Bandwidth: bw,
				RSRP:      rsrp,
				RSRQ:      rsrqPtr,
				RSSI:      rssiPtr,
				SINR:      sinrPtr,
				IsPCC:     role == "PCC",
			}
		}
	}
	return out
}

// StartScan handles POST /api/v1/cellular/scanner/start and /cgi-bin/quecmanager/at_cmd/cell_scan_start.sh
func (h *CellScannerHandler) StartScan(w http.ResponseWriter, r *http.Request) {
	h.mu.Lock()
	if h.scanning {
		h.mu.Unlock()
		Error(w, http.StatusConflict, "Scan already in progress")
		return
	}
	h.scanning = true
	h.status = "running"
	h.results = nil
	h.err = ""
	h.mu.Unlock()

	// Launch async scan with 120s timeout and PriorityHigh
	go func() {
		defer func() {
			h.mu.Lock()
			h.scanning = false
			h.mu.Unlock()
		}()

		ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
		defer cancel()

		// Try QSCAN modes in order: 2,1 (LTE-only EG18/4G), 3,1 (5G+LTE)
		var res *atengine.Result
		var err error
		for _, cmd := range []string{`AT+QSCAN=2,1`, `AT+QSCAN=3,1`} {
			res, err = h.engine.ExecContextWithPriority(ctx, cmd, atengine.PriorityHigh)
			if err == nil && res != nil && strings.Contains(res.Raw, "+QSCAN:") {
				break
			}
		}

		var cells []CellScanItem
		scanFailed := false
		errMsg := ""
		if err == nil && res != nil && strings.Contains(res.Raw, "+QSCAN:") {
			cells = ParseQScanOutput(res.Raw)
		} else {
			// Fallback for modems without AT+QSCAN (e.g. Quectel EG18-EA):
			// query AT+QENG="neighbourcell" and enrich with AT+QENG="servingcell" + AT+QCAINFO.
			nRes, nErr := h.engine.ExecContextWithPriority(ctx, `AT+QENG="neighbourcell"`, atengine.PriorityHigh)
			if nErr != nil || nRes == nil || !strings.Contains(nRes.Raw, "+QENG:") {
				scanFailed = true
				errMsg = "QSCAN execution failed"
				if err != nil {
					errMsg = err.Error()
				}
			} else {
				var serving servingCellInfo
				if sRes, sErr := h.engine.ExecContextWithPriority(ctx, `AT+QENG="servingcell"`, atengine.PriorityHigh); sErr == nil && sRes != nil {
					serving = parseServingCellForScan(sRes.Raw)
				}
				var caMap map[string]caCarrierInfo
				if cRes, cErr := h.engine.ExecContextWithPriority(ctx, `AT+QCAINFO`, atengine.PriorityHigh); cErr == nil && cRes != nil {
					caMap = parseCAInfoForScan(cRes.Raw)
				}

				nCells := ParseNeighbourCellOutput(nRes.Raw)
				servingMatched := false
				for i, nc := range nCells {
					item := CellScanItem{
						ID:             fmt.Sprintf("nb-%d-%d-%d", nc.EARFCN, nc.PCI, i),
						NetworkType:    nc.NetworkType,
						EARFCN:         nc.EARFCN,
						PCI:            nc.PCI,
						Band:           nc.Band,
						SignalStrength: nc.RSRP,
						RSRQ:           nc.RSRQ,
						RSSI:           nc.RSSI,
						SINR:           nc.SINR,
						Provider:       nc.CellType,
					}

					if serving.Valid && nc.EARFCN == serving.EARFCN && nc.PCI == serving.PCI {
						servingMatched = true
						item.IsServing = true
						item.Provider = "serving"
						item.CellID = serving.CellID
						item.TAC = serving.TAC
						item.Bandwidth = serving.Bandwidth
						item.MCC = serving.MCC
						item.MNC = serving.MNC
						if item.Band <= 0 {
							item.Band = serving.Band
						}
						if item.RSRQ == nil {
							item.RSRQ = serving.RSRQ
						}
						if item.RSSI == nil {
							item.RSSI = serving.RSSI
						}
						if item.SINR == nil {
							item.SINR = serving.SINR
						}
					}

					if caMap != nil {
						if ca, ok := caMap[fmt.Sprintf("%d:%d", nc.EARFCN, nc.PCI)]; ok {
							if item.Bandwidth == 0 && ca.Bandwidth > 0 {
								item.Bandwidth = ca.Bandwidth
							}
							if item.SINR == nil && ca.SINR != nil {
								item.SINR = ca.SINR
							}
							if item.MCC == 0 && serving.Valid {
								item.MCC = serving.MCC
								item.MNC = serving.MNC
							}
							if ca.IsPCC && !item.IsServing {
								item.IsServing = true
								item.Provider = "serving"
							}
						}
					}

					cells = append(cells, item)
				}

				if serving.Valid && !servingMatched {
					servingItem := CellScanItem{
						ID:             fmt.Sprintf("srv-%d-%d", serving.EARFCN, serving.PCI),
						NetworkType:    serving.NetworkType,
						EARFCN:         serving.EARFCN,
						PCI:            serving.PCI,
						Band:           serving.Band,
						Bandwidth:      serving.Bandwidth,
						CellID:         serving.CellID,
						TAC:            serving.TAC,
						SignalStrength: serving.RSRP,
						RSRQ:           serving.RSRQ,
						RSSI:           serving.RSSI,
						SINR:           serving.SINR,
						IsServing:      true,
						MCC:            serving.MCC,
						MNC:            serving.MNC,
						Provider:       "serving",
					}
					cells = append([]CellScanItem{servingItem}, cells...)
				}

				sort.SliceStable(cells, func(i, j int) bool {
					if cells[i].IsServing != cells[j].IsServing {
						return cells[i].IsServing
					}
					if cells[i].SignalStrength != 0 && cells[j].SignalStrength != 0 {
						return cells[i].SignalStrength > cells[j].SignalStrength
					}
					return cells[i].SignalStrength != 0
				})
			}
		}

		h.mu.Lock()
		defer h.mu.Unlock()

		if scanFailed {
			h.status = "error"
			h.err = errMsg
			return
		}
		h.results = cells
		h.status = "complete"
		h.err = ""
	}()

	JSON(w, http.StatusOK, map[string]interface{}{
		"success": true,
		"message": "Cell scan initiated",
	})
}

// ScanStatus handles GET /api/v1/cellular/scanner/status and /cgi-bin/quecmanager/at_cmd/cell_scan_status.sh
func (h *CellScannerHandler) ScanStatus(w http.ResponseWriter, r *http.Request) {
	h.mu.RLock()
	defer h.mu.RUnlock()

	if h.scanning || h.status == "running" {
		JSON(w, http.StatusOK, map[string]interface{}{
			"status": "running",
		})
		return
	}

	if h.status == "error" {
		JSON(w, http.StatusOK, map[string]interface{}{
			"status": "error",
			"error":  h.err,
		})
		return
	}

	if h.status == "complete" {
		JSON(w, http.StatusOK, map[string]interface{}{
			"status":  "complete",
			"results": h.results,
			"count":   len(h.results),
		})
		return
	}

	JSON(w, http.StatusOK, map[string]interface{}{
		"status": "idle",
	})
}

func parseHexOrDec(val string) int {
	val = strings.TrimSpace(val)
	if val == "" || val == "-" {
		return 0
	}
	// Try parsing hex first if it has letters or looks like hex
	if strings.HasPrefix(val, "0x") || strings.HasPrefix(val, "0X") {
		if n, err := strconv.ParseInt(val[2:], 16, 64); err == nil {
			return int(n)
		}
	}
	// If it contains A-F hex chars
	hasHexChar := false
	for _, c := range val {
		if (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F') {
			hasHexChar = true
			break
		}
	}
	if hasHexChar {
		if n, err := strconv.ParseInt(val, 16, 64); err == nil {
			return int(n)
		}
	}
	if n, err := strconv.Atoi(val); err == nil {
		return n
	}
	if n, err := strconv.ParseInt(val, 16, 64); err == nil {
		return int(n)
	}
	return 0
}

func parseBandwidth(val string) int {
	val = strings.TrimSpace(val)
	if val == "" || val == "-" {
		return 0
	}
	bw, _ := strconv.Atoi(val)
	// Normalise LTE resource blocks to MHz: 100->20, 75->15, 50->10, 25->5, 15->3, 6->1
	switch bw {
	case 100:
		return 20
	case 75:
		return 15
	case 50:
		return 10
	case 25:
		return 5
	case 15:
		return 3
	case 6:
		return 1
	default:
		return bw
	}
}

// ParseQScanOutput parses AT+QSCAN response into CellScanItem slice.
// Hardware response format:
// +QSCAN: "LTE",<mcc>,<mnc>,<earfcn>,<pci>,<rsrp>,<rsrq>,<srxlev>,<s_qual>,<cellid_hex>,<tac_hex>,<bandwidth>,<band>
// +QSCAN: "LTE",<mcc>,<mnc>,<earfcn>,<pci>,<rsrp>,<rsrq>,<cellid>,<tac>,<bandwidth>,<band>
// +QSCAN: "NR5G",<mcc>,<mnc>,<arfcn>,<pci>,<rsrp>,<rsrq>,<sinr>,<s_qual>,<cellid_hex>,<tac_hex>,<bandwidth>,<band>,<scs>
func ParseQScanOutput(raw string) []CellScanItem {
	var items []CellScanItem
	lines := strings.Split(raw, "\n")
	idx := 1

	for _, l := range lines {
		l = strings.TrimSpace(l)
		if !strings.HasPrefix(l, "+QSCAN:") {
			continue
		}

		trimmed := strings.TrimPrefix(l, "+QSCAN:")
		parts := strings.Split(trimmed, ",")
		if len(parts) < 7 {
			continue
		}

		netType := strings.Trim(parts[0], "\" ")
		mcc, _ := strconv.Atoi(strings.TrimSpace(parts[1]))
		mnc, _ := strconv.Atoi(strings.TrimSpace(parts[2]))
		earfcn, _ := strconv.Atoi(strings.TrimSpace(parts[3]))
		pci, _ := strconv.Atoi(strings.TrimSpace(parts[4]))
		rsrp, _ := strconv.Atoi(strings.TrimSpace(parts[5]))

		var rsrqPtr *int
		if r, err := strconv.Atoi(strings.TrimSpace(parts[6])); err == nil {
			rsrqPtr = &r
		}

		var cellID, tac, bw, band int
		var scsPtr *int

		if len(parts) >= 13 {
			// Format: "LTE",mcc,mnc,earfcn,pci,rsrp,rsrq,srxlev,s_qual,cellid,tac,bw,band,[scs]
			cellID = parseHexOrDec(parts[9])
			tac = parseHexOrDec(parts[10])
			bw = parseBandwidth(parts[11])
			band, _ = strconv.Atoi(strings.TrimSpace(parts[12]))
			if len(parts) >= 14 {
				if scs, err := strconv.Atoi(strings.TrimSpace(parts[13])); err == nil {
					scsPtr = &scs
				}
			}
		} else if len(parts) >= 11 {
			// Format: "LTE",mcc,mnc,earfcn,pci,rsrp,rsrq,cellid,tac,bw,band
			cellID = parseHexOrDec(parts[7])
			tac = parseHexOrDec(parts[8])
			bw = parseBandwidth(parts[9])
			band, _ = strconv.Atoi(strings.TrimSpace(parts[10]))
			if len(parts) >= 12 {
				if scs, err := strconv.Atoi(strings.TrimSpace(parts[11])); err == nil {
					scsPtr = &scs
				}
			}
		}

		// Fallback band calculation if band not reported
		if band <= 0 {
			if strings.EqualFold(netType, "LTE") {
				calc := CalculateLTEFrequency(earfcn)
				if len(calc.MatchingBands) > 0 {
					bStr := strings.TrimPrefix(calc.MatchingBands[0].Band, "B")
					band, _ = strconv.Atoi(bStr)
				}
			} else {
				calc := CalculateNRFrequency(earfcn)
				if len(calc.MatchingBands) > 0 {
					bStr := strings.TrimPrefix(calc.MatchingBands[0].Band, "n")
					band, _ = strconv.Atoi(bStr)
				}
			}
		}

		provider := fmt.Sprintf("%03d/%02d", mcc, mnc)

		items = append(items, CellScanItem{
			ID:             strconv.Itoa(idx),
			NetworkType:    netType,
			EARFCN:         earfcn,
			PCI:            pci,
			Band:           band,
			Bandwidth:      bw,
			CellID:         cellID,
			TAC:            tac,
			SignalStrength: rsrp,
			RSRQ:           rsrqPtr,
			MCC:            mcc,
			MNC:            mnc,
			Provider:       provider,
			SCS:            scsPtr,
		})
		idx++
	}

	return items
}
