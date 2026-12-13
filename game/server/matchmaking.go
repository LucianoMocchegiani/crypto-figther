package main

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"sync"
	"time"

	"crypto-fighter/game/combat"
	"github.com/gorilla/websocket"
)

type session struct {
	conn  *websocket.Conn
	id    int
	token string
	mu    sync.Mutex
}

func (s *session) send(v any) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	_ = s.conn.SetWriteDeadline(time.Now().Add(3 * time.Second))
	return s.conn.WriteJSON(v)
}

const reconnectGrace = 30 * time.Second

type appearanceLoadout struct {
	Version   int     `json:"version"`
	Body      string  `json:"body"`
	Head      *string `json:"head"`
	Torso     *string `json:"torso"`
	Legs      *string `json:"legs"`
	Accessory *string `json:"accessory"`
	Weapon    *string `json:"weapon"`
	Jewelry   *string `json:"jewelry"`
}

type room struct {
	mu                 sync.Mutex
	match              *combat.Match
	matchID            string
	mode               string
	clients            [2]*session
	tokens             [2]string
	walletKeyHashes    [2]string
	walletAddresses    [2]string
	disconnectedUntil  [2]time.Time
	lastFundingCheck   time.Time
	fundingReady       bool
	settlementInFlight bool
	settlementDone     bool
	lastSettlementTry  time.Time
	inputs             [2]combat.Input
	appearances        [2]appearanceLoadout
	appearanceSet      [2]bool
	phase              string
	phaseDeadline      time.Time
	started            bool
	closed             bool
}

type roomAssignment struct {
	room    *room
	session *session
}

type queuedClient struct {
	conn          *websocket.Conn
	mode          string
	walletKeyHash string
	assigned      chan roomAssignment
	assignment    *roomAssignment
}

type roomManager struct {
	mu                  sync.Mutex
	rooms               map[*room]struct{}
	queue               []*queuedClient
	maxRooms            int
	fundingVerifier     escrowFundingVerifier
	settlementSubmitter settlementSubmitter
	platformTreasury    string
}

const (
	phaseWaiting     = "waiting"
	phaseFunding     = "funding"
	phaseCancelled   = "cancelled"
	phasePreparation = "preparation"
	phaseCountdown   = "countdown"
	phaseCombat      = "combat"
	phaseDone        = "done"
	fundingTime      = 2 * time.Minute
	preparationTime  = 2 * time.Minute
	countdownTime    = 30 * time.Second
)

func newRoom() *room { return newRoomForMode("casual") }

func newRoomForMode(mode string) *room {
	return &room{match: combat.NewMatch(0), mode: mode, phase: phaseWaiting, appearances: [2]appearanceLoadout{defaultAppearance(), defaultAppearance()}}
}

func defaultAppearance() appearanceLoadout {
	return appearanceLoadout{Version: 1, Body: "masculine", Head: stringPointer("crest"), Torso: stringPointer("tunic"), Legs: stringPointer("pants"), Accessory: stringPointer("cape")}
}

func stringPointer(value string) *string { return &value }

func validAppearanceItem(slot string, value *string) bool {
	if value == nil {
		return true
	}
	switch slot {
	case "head":
		return *value == "crest" || *value == "horns"
	case "torso":
		return *value == "tunic" || *value == "jacket"
	case "legs":
		return *value == "pants" || *value == "greaves"
	case "accessory":
		return *value == "cape" || *value == "wings" || *value == "pauldron"
	case "weapon":
		return *value == "sunblade"
	case "jewelry":
		return *value == "moon-pendant"
	default:
		return false
	}
}

func validateAppearance(loadout appearanceLoadout) error {
	if loadout.Version != 1 || (loadout.Body != "masculine" && loadout.Body != "feminine") ||
		!validAppearanceItem("head", loadout.Head) || !validAppearanceItem("torso", loadout.Torso) ||
		!validAppearanceItem("legs", loadout.Legs) || !validAppearanceItem("accessory", loadout.Accessory) ||
		!validAppearanceItem("weapon", loadout.Weapon) || !validAppearanceItem("jewelry", loadout.Jewelry) {
		return errors.New("loadout inválido")
	}
	return nil
}

func newRoomManager(maxRooms int) *roomManager {
	return &roomManager{rooms: make(map[*room]struct{}), maxRooms: maxRooms, platformTreasury: platformTreasuryAddress}
}

func (m *roomManager) join(conn *websocket.Conn, mode, walletKeyHash string) (*room, *session, *queuedClient, error) {
	if mode != "casual" && mode != "onchain" {
		return nil, nil, nil, errors.New("modo de partida inválido")
	}
	if mode == "casual" && walletKeyHash != "" {
		return nil, nil, nil, errors.New("las salas casuales no aceptan identidad de wallet")
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	for r := range m.rooms {
		if r.mode != mode {
			continue
		}
		if s, err := r.join(conn, walletKeyHash); err == nil {
			return r, s, nil, nil
		} else if r.isClosed() {
			delete(m.rooms, r)
			m.promoteLocked()
		}
	}
	if len(m.rooms) >= m.maxRooms {
		queued := &queuedClient{conn: conn, mode: mode, walletKeyHash: walletKeyHash, assigned: make(chan roomAssignment, 1)}
		m.queue = append(m.queue, queued)
		return nil, nil, queued, nil
	}
	r := newRoomForMode(mode)
	s, err := r.join(conn, walletKeyHash)
	if err != nil {
		return nil, nil, nil, err
	}
	m.rooms[r] = struct{}{}
	return r, s, nil, nil
}

func (m *roomManager) reconnect(conn *websocket.Conn, token string, now time.Time) (*room, *session) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for r := range m.rooms {
		if s, ok := r.reconnect(conn, token, now); ok {
			return r, s
		}
	}
	return nil, nil
}

func (m *roomManager) promoteLocked() {
	for len(m.rooms) < m.maxRooms && len(m.queue) > 0 {
		queued := m.queue[0]
		m.queue = m.queue[1:]
		r := newRoomForMode(queued.mode)
		s, err := r.join(queued.conn, queued.walletKeyHash)
		if err != nil {
			continue
		}
		assignment := roomAssignment{room: r, session: s}
		queued.assignment = &assignment
		m.rooms[r] = struct{}{}
		queued.assigned <- assignment
	}
}

func (m *roomManager) remove(r *room) {
	m.mu.Lock()
	delete(m.rooms, r)
	m.promoteLocked()
	m.mu.Unlock()
}

func (m *roomManager) cancel(queued *queuedClient) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if queued.assignment == nil {
		for i, waiting := range m.queue {
			if waiting == queued {
				m.queue = append(m.queue[:i], m.queue[i+1:]...)
				return
			}
		}
		return
	}
	assignment := queued.assignment
	delete(m.rooms, assignment.room)
	assignment.room.leave(assignment.session)
	m.promoteLocked()
}

func (m *roomManager) advance() {
	m.mu.Lock()
	rooms := make([]*room, 0, len(m.rooms))
	for r := range m.rooms {
		rooms = append(rooms, r)
	}
	m.mu.Unlock()
	for _, r := range rooms {
		now := time.Now()
		r.checkFunding(m.fundingVerifier, now, m.platformTreasury)
		if other, expired := r.expire(now); expired {
			if other != nil {
				_ = other.send(message{Type: "match.cancelled", Message: "Se agotó el plazo de reconexión. La partida fue anulada sin penalización."})
			}
			m.remove(r)
			continue
		}
		r.advance()
		r.trySettlement(m.settlementSubmitter, now)
	}
}

func newResumeToken() (string, error) {
	var token [32]byte
	if _, err := rand.Read(token[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(token[:]), nil
}

func (r *room) join(conn *websocket.Conn, walletKeyHash string) (*session, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed {
		return nil, errors.New("match is full")
	}
	for id := range r.clients {
		if r.clients[id] == nil && r.disconnectedUntil[id].IsZero() {
			if walletKeyHash != "" && r.walletKeyHashes[1-id] == walletKeyHash {
				continue
			}
			token, err := newResumeToken()
			if err != nil {
				return nil, err
			}
			s := &session{conn: conn, id: id, token: token}
			if r.matchID == "" {
				digest := sha256.Sum256([]byte(token))
				r.matchID = hex.EncodeToString(digest[:])
			}
			r.tokens[id] = token
			r.clients[id] = s
			if walletKeyHash != "" {
				r.walletKeyHashes[id] = walletKeyHash
			}
			r.started = r.clients[0] != nil && r.clients[1] != nil
			if r.started {
				if r.mode == "onchain" {
					r.phase, r.phaseDeadline = phaseFunding, time.Now().Add(fundingTime)
				} else {
					r.phase = phaseCombat
				}
			}
			return s, nil
		}
	}
	return nil, errors.New("match is full")
}

func (r *room) reconnect(conn *websocket.Conn, token string, now time.Time) (*session, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for id, expected := range r.tokens {
		if len(token) != len(expected) || subtle.ConstantTimeCompare([]byte(token), []byte(expected)) != 1 || r.closed || r.clients[id] != nil || r.disconnectedUntil[id].IsZero() || !now.Before(r.disconnectedUntil[id]) {
			continue
		}
		s := &session{conn: conn, id: id, token: expected}
		r.clients[id] = s
		r.disconnectedUntil[id] = time.Time{}
		return s, true
	}
	return nil, false
}

func (r *room) disconnect(s *session, now time.Time) (*session, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.clients[s.id] != s {
		return nil, false
	}
	if !r.started || r.match.Done {
		r.clients[s.id] = nil
		r.closed = true
		return nil, false
	}
	r.clients[s.id] = nil
	r.inputs[s.id] = combat.Input{}
	r.disconnectedUntil[s.id] = now.Add(reconnectGrace)
	return r.clients[1-s.id], true
}

func (r *room) expire(now time.Time) (*session, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for id, deadline := range r.disconnectedUntil {
		if !deadline.IsZero() && !now.Before(deadline) {
			r.closed = true
			r.started = false
			return r.clients[1-id], true
		}
	}
	return nil, false
}

func (r *room) isClosed() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.closed
}

func (r *room) leave(s *session) *session {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.clients[s.id] != s {
		return nil
	}
	r.clients[s.id], r.inputs[s.id] = nil, combat.Input{}
	r.closed = true
	if !r.started {
		return nil
	}
	other := r.clients[1-s.id]
	r.clients = [2]*session{}
	r.inputs = [2]combat.Input{}
	r.started = false
	return other
}

func (r *room) snapshot() (combat.Match, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return *r.match, r.started
}

func (r *room) peer(s *session) *session {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.clients[1-s.id]
}

func (r *room) setInput(id int, input combat.Input) {
	r.mu.Lock()
	if r.phase == phaseCombat && id >= 0 && id < len(r.inputs) {
		r.inputs[id] = input
	}
	r.mu.Unlock()
}

func (r *room) advance() { r.advanceAt(time.Now()) }

func (r *room) advanceAt(now time.Time) {
	r.mu.Lock()
	if !r.started {
		r.mu.Unlock()
		return
	}
	if r.mode == "onchain" {
		if r.phase == phaseFunding && r.fundingReady {
			r.phase, r.phaseDeadline = phasePreparation, now.Add(preparationTime)
		} else if !r.phaseDeadline.IsZero() && !now.Before(r.phaseDeadline) {
			switch r.phase {
			case phaseFunding:
				r.phase, r.phaseDeadline = phaseCancelled, time.Time{}
			case phasePreparation:
				r.phase, r.phaseDeadline = phaseCountdown, r.phaseDeadline.Add(countdownTime)
				r.inputs = [2]combat.Input{}
			case phaseCountdown:
				r.phase, r.phaseDeadline = phaseCombat, time.Time{}
				r.inputs = [2]combat.Input{}
			}
		}
	}
	if r.phase == phaseCombat && r.clients[0] != nil && r.clients[1] != nil {
		r.match.Step(r.inputs)
		if r.match.Done {
			r.phase = phaseDone
		}
	}
	state := *r.match
	matchID := r.matchID
	clients := r.clients
	phase := r.phase
	var deadline int64
	if !r.phaseDeadline.IsZero() {
		deadline = r.phaseDeadline.UnixMilli()
	}
	appearances := r.appearances
	walletAddresses := r.walletAddresses
	mode := r.mode
	r.mu.Unlock()
	for _, client := range clients {
		if client != nil && client.conn != nil {
			var addresses *[2]string
			if mode == "onchain" {
				addresses = &walletAddresses
			}
			if err := client.send(message{Type: "state", Match: &state, MatchID: matchID, Mode: mode, Phase: phase, Deadline: deadline, Appearance: &appearances, WalletAddresses: addresses}); err != nil {
				_ = client.conn.Close()
			}
		}
	}
}

func (r *room) setAppearance(s *session, loadout appearanceLoadout) error {
	if err := validateAppearance(loadout); err != nil {
		return err
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if s.id < 0 || s.id > 1 || r.clients[s.id] != s {
		return errors.New("jugador de apariencia inválido")
	}
	if r.mode == "onchain" {
		if r.phase != phasePreparation || !time.Now().Before(r.phaseDeadline) {
			return errors.New("el loadout solo puede cambiarse durante la preparación on-chain")
		}
	} else if r.phase != phaseCombat || r.appearanceSet[s.id] {
		return errors.New("la apariencia casual solo puede sincronizarse una vez al comenzar la partida")
	}
	r.appearances[s.id] = loadout
	r.appearanceSet[s.id] = true
	return nil
}

func (r *room) input(id int, raw []byte) error {
	var msg struct {
		Type  string        `json:"type"`
		Input *combat.Input `json:"input"`
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&msg); err != nil {
		return err
	}
	if err := dec.Decode(&struct{}{}); err != io.EOF {
		return errors.New("input must contain exactly one JSON value")
	}
	if msg.Type != "input" || msg.Input == nil {
		return errors.New("expected input message")
	}
	if msg.Input.Move < -1 || msg.Input.Move > 1 {
		return errors.New("move must be -1, 0, or 1")
	}
	r.setInput(id, *msg.Input)
	return nil
}
