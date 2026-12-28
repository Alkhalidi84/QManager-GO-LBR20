package handlers

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"

	"qmanager/internal/atengine"
	"qmanager/internal/platform"
)

var (
	defaultScenariosDir       = "/etc/qmanager/scenarios"
	defaultActiveScenarioPath = "/etc/qmanager/active_scenario"
)

// ScenarioConfig matches the frontend ConnectionScenario.config shape.
type ScenarioConfig struct {
	NetworkMode  string `json:"network_mode"`
	AtModeValue  string `json:"atModeValue"`
	Mode         string `json:"mode"`
	Optimization string `json:"optimization"`
	LTEBands     string `json:"lte_bands"`
	NSANRBands   string `json:"nsa_nr_bands"`
	SANRBands    string `json:"sa_nr_bands"`
}

// ScenarioDefinition represents a custom or built-in scenario configuration.
type ScenarioDefinition struct {
	ID          string          `json:"id"`
	Name        string          `json:"name"`
	Description string          `json:"description,omitempty"`
	Icon        string          `json:"icon,omitempty"`
	ModePref    string          `json:"mode_pref"` // "AUTO", "LTE", "NR5G", "LTE:NR5G", etc.
	LTEBands    []string        `json:"lte_bands,omitempty"`
	NRNSABands  []string        `json:"nr_nsa_bands,omitempty"`
	NRSABands   []string        `json:"nr_sa_bands,omitempty"`
	Config      *ScenarioConfig `json:"config,omitempty"`
	IsBuiltin   bool            `json:"is_builtin,omitempty"`
	CreatedAt   int64           `json:"created_at,omitempty"`
	UpdatedAt   int64           `json:"updated_at,omitempty"`
}

func normalizeScenarioConfig(s *ScenarioDefinition) {
	if s.Config == nil {
		mode := strings.TrimSpace(s.ModePref)
		if mode == "" {
			mode = "AUTO"
		}
		s.Config = &ScenarioConfig{
			NetworkMode:  mode,
			AtModeValue:  mode,
			Mode:         mode,
			Optimization: "Custom",
			LTEBands:     strings.Join(s.LTEBands, ":"),
			NSANRBands:   strings.Join(s.NRNSABands, ":"),
			SANRBands:    strings.Join(s.NRSABands, ":"),
		}
	} else {
		if s.ModePref == "" {
			if s.Config.AtModeValue != "" {
				s.ModePref = s.Config.AtModeValue
			} else if s.Config.NetworkMode != "" {
				s.ModePref = s.Config.NetworkMode
			} else if s.Config.Mode != "" {
				s.ModePref = s.Config.Mode
			}
		}
		if len(s.LTEBands) == 0 && strings.TrimSpace(s.Config.LTEBands) != "" {
			s.LTEBands = splitNonEmpty(s.Config.LTEBands, ":")
		}
		if len(s.NRNSABands) == 0 && strings.TrimSpace(s.Config.NSANRBands) != "" {
			s.NRNSABands = splitNonEmpty(s.Config.NSANRBands, ":")
		}
		if len(s.NRSABands) == 0 && strings.TrimSpace(s.Config.SANRBands) != "" {
			s.NRSABands = splitNonEmpty(s.Config.SANRBands, ":")
		}
		mode := strings.TrimSpace(s.ModePref)
		if mode == "" {
			mode = "AUTO"
		}
		s.Config.NetworkMode = mode
		s.Config.AtModeValue = mode
		s.Config.Mode = mode
		if strings.TrimSpace(s.Config.Optimization) == "" {
			s.Config.Optimization = "Custom"
		}
		s.Config.LTEBands = strings.Join(s.LTEBands, ":")
		s.Config.NSANRBands = strings.Join(s.NRNSABands, ":")
		s.Config.SANRBands = strings.Join(s.NRSABands, ":")
	}
}

func splitNonEmpty(raw, sep string) []string {
	var out []string
	for _, p := range strings.Split(raw, sep) {
		if t := strings.TrimSpace(p); t != "" {
			out = append(out, t)
		}
	}
	return out
}

// ScenarioHandler handles connection scenarios CRUD, activation, and status.
type ScenarioHandler struct {
	engine             *atengine.Engine
	scenariosDir       string
	activeScenarioPath string
	mu                 sync.Mutex
}

// NewScenarioHandler creates a new ScenarioHandler.
func NewScenarioHandler(engine *atengine.Engine, optionalConfigDir ...string) *ScenarioHandler {
	scenDir := defaultScenariosDir
	activePath := defaultActiveScenarioPath
	if len(optionalConfigDir) > 0 && optionalConfigDir[0] != "" {
		scenDir = filepath.Join(optionalConfigDir[0], "scenarios")
		activePath = filepath.Join(optionalConfigDir[0], "active_scenario")
	}
	return &ScenarioHandler{
		engine:             engine,
		scenariosDir:       scenDir,
		activeScenarioPath: activePath,
	}
}

// SetStoragePaths allows customizing paths for isolated unit tests.
func (h *ScenarioHandler) SetStoragePaths(scenariosDir, activePath string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.scenariosDir = scenariosDir
	h.activeScenarioPath = activePath
}

func (h *ScenarioHandler) getActiveScenarioID() string {
	data, err := os.ReadFile(h.activeScenarioPath)
	if err != nil {
		return "balanced"
	}
	id := strings.TrimSpace(string(data))
	if id == "" {
		return "balanced"
	}
	return id
}

func (h *ScenarioHandler) setActiveScenarioID(id string) error {
	if id == "" {
		id = "balanced"
	}
	return platform.AtomicWriteFile(h.activeScenarioPath, []byte(id), 0644)
}

// Builtin scenarios
var builtinScenarios = map[string]ScenarioDefinition{
	"balanced": {
		ID:          "balanced",
		Name:        "Balanced",
		Description: "Automatic RAT selection with carrier aggregation and full band access",
		ModePref:    "AUTO",
		IsBuiltin:   true,
	},
	"gaming": {
		ID:          "gaming",
		Name:        "Low Latency Gaming",
		Description: "Lock to 4G LTE only for lower latency and ping stability",
		ModePref:    "LTE",
		IsBuiltin:   true,
	},
	"streaming": {
		ID:          "streaming",
		Name:        "High Throughput Streaming",
		Description: "4G LTE with full carrier aggregation for maximum bandwidth",
		ModePref:    "LTE",
		IsBuiltin:   true,
	},
}

// List handles GET /api/v1/cellular/scenarios and GET /cgi-bin/quecmanager/scenarios/list.sh
func (h *ScenarioHandler) List(w http.ResponseWriter, r *http.Request) {
	h.mu.Lock()
	defer h.mu.Unlock()

	activeID := h.getActiveScenarioID()
	var scenarios []ScenarioDefinition

	_ = os.MkdirAll(h.scenariosDir, 0755)
	entries, err := os.ReadDir(h.scenariosDir)
	if err == nil {
		for _, e := range entries {
			if e.IsDir() || !strings.HasSuffix(e.Name(), ".json") {
				continue
			}
			path := filepath.Join(h.scenariosDir, e.Name())
			data, err := os.ReadFile(path)
			if err != nil {
				continue
			}
			var s ScenarioDefinition
			if err := json.Unmarshal(data, &s); err != nil {
				continue
			}
			normalizeScenarioConfig(&s)
			scenarios = append(scenarios, s)
		}
	}

	if scenarios == nil {
		scenarios = []ScenarioDefinition{}
	}

	JSON(w, http.StatusOK, map[string]interface{}{
		"scenarios":          scenarios,
		"active_scenario_id": activeID,
	})
}

// Active handles GET /api/v1/cellular/scenarios/active and GET /cgi-bin/quecmanager/scenarios/active.sh
func (h *ScenarioHandler) Active(w http.ResponseWriter, r *http.Request) {
	h.mu.Lock()
	activeID := h.getActiveScenarioID()
	h.mu.Unlock()

	JSON(w, http.StatusOK, map[string]interface{}{
		"active_scenario_id": activeID,
	})
}

// Save handles POST /api/v1/cellular/scenarios and POST /cgi-bin/quecmanager/scenarios/save.sh
func (h *ScenarioHandler) Save(w http.ResponseWriter, r *http.Request) {
	var s ScenarioDefinition
	if err := json.NewDecoder(r.Body).Decode(&s); err != nil {
		Error(w, http.StatusBadRequest, "Invalid scenario payload")
		return
	}

	s.Name = strings.TrimSpace(s.Name)
	if s.Name == "" {
		Error(w, http.StatusBadRequest, "Scenario name is required")
		return
	}

	normalizeScenarioConfig(&s)
	s.ModePref = strings.ToUpper(strings.TrimSpace(s.ModePref))
	if s.ModePref == "" {
		s.ModePref = "AUTO"
	}
	normalizeScenarioConfig(&s)

	h.mu.Lock()
	defer h.mu.Unlock()
	_ = os.MkdirAll(h.scenariosDir, 0755)

	isNew := s.ID == ""
	if isNew {
		s.ID = fmt.Sprintf("custom-%d", time.Now().Unix())
		s.CreatedAt = time.Now().Unix()
	} else if _, isBuiltin := builtinScenarios[s.ID]; isBuiltin {
		Error(w, http.StatusBadRequest, "Cannot overwrite built-in scenario")
		return
	}

	s.UpdatedAt = time.Now().Unix()
	if s.CreatedAt == 0 {
		s.CreatedAt = s.UpdatedAt
	}

	_ = os.MkdirAll(h.scenariosDir, 0755)
	path := filepath.Join(h.scenariosDir, s.ID+".json")
	data, err := json.MarshalIndent(s, "", "  ")
	if err != nil {
		Error(w, http.StatusInternalServerError, "Failed to encode scenario JSON")
		return
	}

	if err := platform.AtomicWriteFile(path, data, 0644); err != nil {
		Error(w, http.StatusInternalServerError, "Failed to write scenario file")
		return
	}

	JSON(w, http.StatusOK, map[string]interface{}{
		"success":  true,
		"id":       s.ID,
		"scenario": s,
		"message":  "Scenario saved successfully",
	})
}

// Delete handles DELETE /api/v1/cellular/scenarios/{id} and POST /cgi-bin/quecmanager/scenarios/delete.sh
func (h *ScenarioHandler) Delete(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if id == "" {
		id = r.URL.Query().Get("id")
	}
	if id == "" && r.Method == http.MethodPost {
		var req struct {
			ID string `json:"id"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		id = req.ID
	}
	if id == "" {
		parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
		if len(parts) > 0 && parts[len(parts)-1] != "scenarios" && !strings.HasSuffix(parts[len(parts)-1], ".sh") {
			id = parts[len(parts)-1]
		}
	}
	id = strings.TrimSpace(id)
	if id == "" {
		Error(w, http.StatusBadRequest, "Missing scenario ID")
		return
	}

	if _, isBuiltin := builtinScenarios[id]; isBuiltin {
		Error(w, http.StatusBadRequest, "Cannot delete built-in scenario")
		return
	}

	h.mu.Lock()
	defer h.mu.Unlock()

	path := filepath.Join(h.scenariosDir, id+".json")
	if _, err := os.Stat(path); err != nil {
		Error(w, http.StatusNotFound, "Scenario not found")
		return
	}

	_ = os.Remove(path)

	// If active scenario was deleted, reset to balanced
	if h.getActiveScenarioID() == id {
		_ = h.setActiveScenarioID("balanced")
	}

	JSON(w, http.StatusOK, map[string]interface{}{
		"success": true,
		"message": "Scenario deleted",
	})
}

// Activate handles POST /api/v1/cellular/scenarios/activate and POST /cgi-bin/quecmanager/scenarios/activate.sh
func (h *ScenarioHandler) Activate(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ID         string `json:"id"`
		ScenarioID string `json:"scenario_id"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	id := req.ID
	if id == "" {
		id = req.ScenarioID
	}
	id = strings.TrimSpace(id)
	if id == "" {
		Error(w, http.StatusBadRequest, "Missing scenario ID")
		return
	}

	var scn ScenarioDefinition
	if b, ok := builtinScenarios[id]; ok {
		scn = b
	} else {
		h.mu.Lock()
		path := filepath.Join(h.scenariosDir, id+".json")
		data, err := os.ReadFile(path)
		h.mu.Unlock()
		if err != nil {
			Error(w, http.StatusNotFound, "Scenario not found")
			return
		}
		if err := json.Unmarshal(data, &scn); err != nil {
			Error(w, http.StatusInternalServerError, "Malformed scenario definition")
			return
		}
	}

	// Apply mode preference: try AT+QNWPREFCFG first, fall back to EG18-EA AT+QCFG="nwscanmode"
	if scn.ModePref != "" {
		modePrefCmd := fmt.Sprintf(`AT+QNWPREFCFG="mode_pref",%s`, scn.ModePref)
		resMode, err := h.engine.Exec(modePrefCmd)
		if err != nil || (resMode != nil && strings.Contains(resMode.Raw, "ERROR")) {
			scanMode := 0 // AUTO
			if strings.Contains(strings.ToUpper(scn.ModePref), "LTE") {
				scanMode = 3 // LTE only
			}
			if _, legErr := h.engine.Exec(fmt.Sprintf(`AT+QCFG="nwscanmode",%d,1`, scanMode)); legErr != nil {
				Error(w, http.StatusInternalServerError, fmt.Sprintf("Failed to set mode preference: %v", legErr))
				return
			}
		}
	}

	// Apply LTE bands if configured (with EG18-EA AT+QCFG="band" hex bitmask fallback)
	if len(scn.LTEBands) > 0 {
		lteMask := strings.Join(scn.LTEBands, ":")
		resBand, errBand := h.engine.Exec(fmt.Sprintf(`AT+QNWPREFCFG="lte_band",%s`, lteMask))
		if errBand != nil || (resBand != nil && strings.Contains(resBand.Raw, "ERROR")) {
			var hexMask uint64
			for _, bStr := range scn.LTEBands {
				if bNum, convErr := strconv.Atoi(strings.TrimSpace(bStr)); convErr == nil && bNum >= 1 && bNum <= 64 {
					hexMask |= (1 << uint(bNum-1))
				}
			}
			if hexMask > 0 {
				wcdmaMask, tdsMask := "0", "0"
				if curRes, curErr := h.engine.Exec(`AT+QCFG="band"`); curErr == nil && curRes != nil {
					for _, line := range strings.Split(curRes.Raw, "\n") {
						if strings.Contains(line, "+QCFG:") && strings.Contains(line, `"band"`) {
							parts := strings.Split(line, ",")
							if len(parts) >= 4 {
								wcdmaMask = strings.TrimPrefix(strings.TrimSpace(parts[1]), "0x")
								tdsMask = strings.TrimPrefix(strings.TrimSpace(parts[3]), "0x")
							}
						}
					}
				}
				_, _ = h.engine.Exec(fmt.Sprintf(`AT+QCFG="band",%s,%x,%s,1`, wcdmaMask, hexMask, tdsMask))
			}
		}
	}

	// Apply NR NSA bands if configured
	if len(scn.NRNSABands) > 0 {
		nsaMask := strings.Join(scn.NRNSABands, ":")
		_, _ = h.engine.Exec(fmt.Sprintf(`AT+QNWPREFCFG="nsa_nr5g_band",%s`, nsaMask))
	}

	// Apply NR SA bands if configured
	if len(scn.NRSABands) > 0 {
		saMask := strings.Join(scn.NRSABands, ":")
		_, _ = h.engine.Exec(fmt.Sprintf(`AT+QNWPREFCFG="nr5g_band",%s`, saMask))
	}

	h.mu.Lock()
	_ = h.setActiveScenarioID(id)
	h.mu.Unlock()

	JSON(w, http.StatusOK, map[string]interface{}{
		"success":            true,
		"active_scenario_id": id,
		"applied": map[string]interface{}{
			"mode_pref":     scn.ModePref,
			"lte_bands":     scn.LTEBands,
			"nr_nsa_bands":  scn.NRNSABands,
			"nr_sa_bands":   scn.NRSABands,
		},
		"message": fmt.Sprintf("Scenario %s activated", scn.Name),
	})
}
