package main

import (
	"bytes"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"crypto-fighter/game/combat"
	"github.com/gorilla/websocket"
)

type message struct {
	Type    string        `json:"type"`
	Player  *int          `json:"player,omitempty"`
	Match   *combat.Match `json:"match,omitempty"`
	Message string        `json:"message,omitempty"`
	Token   string        `json:"token,omitempty"`
}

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

type room struct {
	mu                sync.Mutex
	match             *combat.Match
	clients           [2]*session
	tokens            [2]string
	disconnectedUntil [2]time.Time
	inputs            [2]combat.Input
	started           bool
	closed            bool
}

type roomAssignment struct {
	room    *room
	session *session
}

type queuedClient struct {
	conn       *websocket.Conn
	assigned   chan roomAssignment
	assignment *roomAssignment
}

type incomingMessage struct {
	kind int
	raw  []byte
	err  error
}

type roomManager struct {
	mu       sync.Mutex
	rooms    map[*room]struct{}
	queue    []*queuedClient
	maxRooms int
}

func newRoom() *room { return &room{match: combat.NewMatch(0)} }

func newRoomManager(maxRooms int) *roomManager {
	return &roomManager{rooms: make(map[*room]struct{}), maxRooms: maxRooms}
}

func (m *roomManager) join(conn *websocket.Conn) (*room, *session, *queuedClient, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for r := range m.rooms {
		if s, err := r.join(conn); err == nil {
			return r, s, nil, nil
		} else if r.isClosed() {
			delete(m.rooms, r)
			m.promoteLocked()
		}
	}
	if len(m.rooms) >= m.maxRooms {
		queued := &queuedClient{conn: conn, assigned: make(chan roomAssignment, 1)}
		m.queue = append(m.queue, queued)
		return nil, nil, queued, nil
	}
	r := newRoom()
	s, err := r.join(conn)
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
		r := newRoom()
		s, err := r.join(queued.conn)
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

func readMessages(conn *websocket.Conn, done <-chan struct{}) <-chan incomingMessage {
	messages := make(chan incomingMessage, 1)
	go func() {
		defer close(messages)
		for {
			kind, raw, err := conn.ReadMessage()
			select {
			case messages <- incomingMessage{kind, raw, err}:
			case <-done:
				return
			}
			if err != nil {
				return
			}
		}
	}()
	return messages
}

func (r *room) runConnection(s *session, messages <-chan incomingMessage) {
	conn := s.conn
	_ = conn.SetReadDeadline(time.Now().Add(30 * time.Second))
	for incoming := range messages {
		if incoming.err != nil || incoming.kind != websocket.TextMessage {
			return
		}
		_ = conn.SetReadDeadline(time.Now().Add(30 * time.Second))
		if err := r.input(s.id, incoming.raw); err != nil {
			_ = s.send(message{Type: "error", Message: err.Error()})
			return
		}
	}
}

func waitForAssignment(queued *queuedClient, messages <-chan incomingMessage) (*room, *session) {
	select {
	case incoming, ok := <-messages:
		if ok && incoming.err == nil {
			_ = queued.conn.WriteJSON(message{Type: "error", Message: "cannot send input while queued"})
		}
		return nil, nil
	case assignment := <-queued.assigned:
		return assignment.room, assignment.session
	}
}

func (m *roomManager) advance() {
	m.mu.Lock()
	rooms := make([]*room, 0, len(m.rooms))
	for r := range m.rooms {
		rooms = append(rooms, r)
	}
	m.mu.Unlock()
	for _, r := range rooms {
		if other, expired := r.expire(time.Now()); expired {
			if other != nil {
				_ = other.send(message{Type: "match.cancelled", Message: "Se agotó el plazo de reconexión. La partida fue anulada sin penalización."})
			}
			m.remove(r)
			continue
		}
		r.advance()
	}
}

func newResumeToken() (string, error) {
	var token [32]byte
	if _, err := rand.Read(token[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(token[:]), nil
}

func (r *room) join(conn *websocket.Conn) (*session, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed {
		return nil, errors.New("match is full")
	}
	for id := range r.clients {
		if r.clients[id] == nil && r.disconnectedUntil[id].IsZero() {
			token, err := newResumeToken()
			if err != nil {
				return nil, err
			}
			s := &session{conn: conn, id: id, token: token}
			r.tokens[id] = token
			r.clients[id] = s
			r.started = r.clients[0] != nil && r.clients[1] != nil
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
	r.inputs[id] = input
	r.mu.Unlock()
}

func (r *room) advance() {
	r.mu.Lock()
	if !r.started || r.clients[0] == nil || r.clients[1] == nil {
		r.mu.Unlock()
		return
	}
	r.match.Step(r.inputs)
	state := *r.match
	clients := r.clients
	r.mu.Unlock()
	for _, client := range clients {
		if client != nil {
			if err := client.send(message{Type: "state", Match: &state}); err != nil {
				_ = client.conn.Close()
			}
		}
	}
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

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	if _, err := strconv.Atoi(port); err != nil {
		log.Fatal("PORT must be a number")
	}
	allowedOrigins := strings.Split(os.Getenv("ALLOWED_ORIGINS"), ",")
	if len(allowedOrigins) == 1 && allowedOrigins[0] == "" {
		allowedOrigins = []string{"http://localhost:5173"}
	}
	maxRooms := 32
	if value := os.Getenv("MAX_ROOMS"); value != "" {
		parsed, err := strconv.Atoi(value)
		if err != nil || parsed < 1 {
			log.Fatal("MAX_ROOMS must be a positive integer")
		}
		maxRooms = parsed
	}
	upgrader := websocket.Upgrader{CheckOrigin: func(r *http.Request) bool {
		origin := r.Header.Get("Origin")
		if origin == "" {
			return true
		}
		for _, allowed := range allowedOrigins {
			if origin == strings.TrimSpace(allowed) {
				return true
			}
		}
		return false
	}}
	game := newRoomManager(maxRooms)
	http.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok\n"))
	})
	http.HandleFunc("/ws", func(w http.ResponseWriter, req *http.Request) {
		conn, err := upgrader.Upgrade(w, req, nil)
		if err != nil {
			return
		}
		conn.SetReadLimit(1 << 10)
		resumeToken := req.URL.Query().Get("resume")
		var r *room
		var s *session
		var queued *queuedClient
		var joinErr error
		resuming := resumeToken != ""
		if resuming {
			r, s = game.reconnect(conn, resumeToken, time.Now())
			if r == nil {
				_ = conn.WriteJSON(message{Type: "error", Message: "reconnection expired or invalid"})
				_ = conn.Close()
				return
			}
		} else {
			r, s, queued, joinErr = game.join(conn)
			if joinErr != nil {
				_ = conn.WriteJSON(message{Type: "error", Message: joinErr.Error()})
				_ = conn.Close()
				return
			}
		}
		done := make(chan struct{})
		defer close(done)
		messages := readMessages(conn, done)
		if queued != nil {
			_ = conn.WriteJSON(message{Type: "queued", Message: "Todas las salas están ocupadas. Te asignaremos la próxima disponible."})
			r, s = waitForAssignment(queued, messages)
			if r == nil {
				game.cancel(queued)
				_ = conn.Close()
				return
			}
			queued = nil
		}
		defer func() {
			if other, retained := r.disconnect(s, time.Now()); retained {
				if other != nil {
					_ = other.send(message{Type: "opponent.disconnected", Message: "El rival perdió conexión. La partida queda pausada hasta 30 segundos para reconectarse."})
				}
			} else {
				game.remove(r)
			}
			_ = conn.Close()
		}()
		if err := s.send(message{Type: "assigned", Player: &s.id, Token: s.token}); err != nil {
			return
		}
		if resuming {
			if other := r.peer(s); other != nil {
				_ = other.send(message{Type: "opponent.reconnected"})
			}
		}
		waiting, started := r.snapshot()
		if !started {
			if err := s.send(message{Type: "waiting", Match: &waiting}); err != nil {
				return
			}
		}
		r.runConnection(s, messages)
	})
	go func() {
		ticker := time.NewTicker(time.Second / combat.TicksPerSecond)
		defer ticker.Stop()
		for range ticker.C {
			game.advance()
		}
	}()
	log.Printf("game server listening on :%s", port)
	log.Fatal(http.ListenAndServe(":"+port, nil))
}
