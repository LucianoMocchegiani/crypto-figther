package main

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"crypto-fighter/game/combat"
	cip30 "github.com/cardano-foundation/go-cip-30"
	"github.com/gorilla/websocket"
)

type message struct {
	Type            string                `json:"type"`
	Player          *int                  `json:"player,omitempty"`
	Match           *combat.Match         `json:"match,omitempty"`
	Message         string                `json:"message,omitempty"`
	Token           string                `json:"token,omitempty"`
	MatchID         string                `json:"matchId,omitempty"`
	Mode            string                `json:"mode,omitempty"`
	Phase           string                `json:"phase,omitempty"`
	Deadline        int64                 `json:"deadline,omitempty"`
	Appearance      *[2]appearanceLoadout `json:"appearance,omitempty"`
	WalletAddresses *[2]string            `json:"walletAddresses,omitempty"`
	Challenge       string                `json:"challenge,omitempty"`
	Accepted        bool                  `json:"accepted,omitempty"`
}

type incomingMessage struct {
	kind int
	raw  []byte
	err  error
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

type walletIdentityRequest struct {
	Type      string `json:"type"`
	MatchID   string `json:"matchId"`
	Signature string `json:"signature"`
	Key       string `json:"key"`
}

func resultClaimMessage(matchID string, playerID int, match *combat.Match) ([]byte, error) {
	if match == nil || !match.Done || (playerID != 0 && playerID != 1) || match.Result == nil {
		return nil, errors.New("la partida no admite una declaración de wallet")
	}
	result := "draw"
	if match.Result.Winner != nil {
		if *match.Result.Winner != 0 && *match.Result.Winner != 1 {
			return nil, errors.New("resultado de partida inválido")
		}
		result = "winner-" + strconv.Itoa(*match.Result.Winner)
	}
	return []byte("crypto-fighter/claim/v1|" + matchID + "|player-" + strconv.Itoa(playerID) + "|" + result), nil
}

func bindWalletKey(keys *[2]string, playerID int, keyHash string) error {
	if playerID != 0 && playerID != 1 {
		return errors.New("puesto de jugador inválido")
	}
	if keys[1-playerID] == keyHash {
		return errors.New("cada puesto debe usar una clave de pago distinta")
	}
	if keys[playerID] != "" && keys[playerID] != keyHash {
		return errors.New("este puesto ya está vinculado a otra wallet")
	}
	keys[playerID] = keyHash
	return nil
}

func (r *room) verifyWalletIdentity(s *session, request walletIdentityRequest) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.mode != "onchain" {
		return errors.New("las declaraciones de wallet solo están disponibles en partidas on-chain")
	}
	if s.id < 0 || s.id > 1 || r.closed || r.clients[s.id] != s || request.Type != "wallet.identity" || request.MatchID != r.matchID {
		return errors.New("la prueba no corresponde a esta partida")
	}
	payload, err := resultClaimMessage(r.matchID, s.id, r.match)
	if err != nil {
		return err
	}
	result, err := cip30.Verify(cip30.DataSignature{Signature: request.Signature, Key: request.Key}, cip30.WithMessage(payload), cip30.WithEmbeddedAddress(), cip30.StrictAddress())
	if err != nil || !result.Valid() || result.Address.MatchedVia != cip30.CredentialPayment || result.Address.Network != cip30.Testnet {
		return errors.New("la firma CIP-30 no es válida para este puesto y resultado")
	}
	return bindWalletKey(&r.walletKeyHashes, s.id, hex.EncodeToString(result.KeyHash))
}

func (r *room) handleClientMessage(s *session, raw []byte) error {
	var envelope struct {
		Type string `json:"type"`
	}
	if err := json.Unmarshal(raw, &envelope); err != nil {
		return err
	}
	if envelope.Type == "keepalive" {
		return nil
	}
	if envelope.Type == "appearance.set" {
		var request struct {
			Type    string            `json:"type"`
			Loadout appearanceLoadout `json:"loadout"`
		}
		dec := json.NewDecoder(bytes.NewReader(raw))
		dec.DisallowUnknownFields()
		if err := dec.Decode(&request); err != nil {
			return err
		}
		if err := dec.Decode(&struct{}{}); err != io.EOF {
			return errors.New("appearance message must contain exactly one JSON value")
		}
		if request.Type != envelope.Type {
			return errors.New("expected appearance update")
		}
		return r.setAppearance(s, request.Loadout)
	}
	if envelope.Type != "wallet.identity" {
		return r.input(s.id, raw)
	}
	var request walletIdentityRequest
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&request); err != nil {
		return err
	}
	if err := dec.Decode(&struct{}{}); err != io.EOF {
		return errors.New("identity message must contain exactly one JSON value")
	}
	err := r.verifyWalletIdentity(s, request)
	response := message{Type: "wallet.identity", Accepted: err == nil}
	if err != nil {
		response.Message = err.Error()
	}
	return s.send(response)
}

func (r *room) runConnection(s *session, messages <-chan incomingMessage) {
	conn := s.conn
	_ = conn.SetReadDeadline(time.Now().Add(30 * time.Second))
	for incoming := range messages {
		if incoming.err != nil || incoming.kind != websocket.TextMessage {
			return
		}
		_ = conn.SetReadDeadline(time.Now().Add(30 * time.Second))
		if err := r.handleClientMessage(s, incoming.raw); err != nil {
			_ = s.send(message{Type: "error", Message: err.Error()})
			return
		}
	}
}

func isKeepaliveMessage(raw []byte) bool {
	var envelope struct {
		Type string `json:"type"`
	}
	return json.Unmarshal(raw, &envelope) == nil && envelope.Type == "keepalive"
}

func waitForAssignment(queued *queuedClient, messages <-chan incomingMessage) (*room, *session) {
	for {
		select {
		case incoming, ok := <-messages:
			if !ok || incoming.err != nil {
				return nil, nil
			}
			if incoming.kind == websocket.TextMessage && isKeepaliveMessage(incoming.raw) {
				continue
			}
			_ = queued.conn.WriteJSON(message{Type: "error", Message: "cannot send input while queued"})
			return nil, nil
		case assignment := <-queued.assigned:
			return assignment.room, assignment.session
		}
	}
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
	game.platformTreasury = strings.TrimSpace(os.Getenv("PLATFORM_TREASURY"))
	if game.platformTreasury == "" {
		game.platformTreasury = platformTreasuryAddress
	}
	if observerURL := strings.TrimSpace(os.Getenv("ESCROW_OBSERVER_URL")); isLocalObserverURL(observerURL) && strings.HasPrefix(game.platformTreasury, "addr_test1") {
		game.fundingVerifier = localEscrowVerifier(observerURL)
	} else {
		log.Printf("on-chain funding disabled: a local observer and testnet treasury are required")
	}
	http.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok\n"))
	})
	http.HandleFunc("/ws", func(w http.ResponseWriter, req *http.Request) {
		conn, err := upgrader.Upgrade(w, req, nil)
		if err != nil {
			return
		}
		conn.SetReadLimit(4 << 10)
		resumeToken := req.URL.Query().Get("resume")
		mode := req.URL.Query().Get("mode")
		if resumeToken == "" && mode == "" {
			mode = "casual"
		}
		if resumeToken == "" && mode != "casual" && mode != "onchain" {
			_ = conn.WriteJSON(message{Type: "error", Message: "modo de partida inválido"})
			_ = conn.Close()
			return
		}
		var r *room
		var s *session
		var queued *queuedClient
		var joinErr error
		var walletKeyHash string
		var walletIdentity queueWalletIdentity
		resuming := resumeToken != ""
		if resuming {
			r, s = game.reconnect(conn, resumeToken, time.Now())
			if r == nil {
				_ = conn.WriteJSON(message{Type: "error", Message: "reconnection expired or invalid"})
				_ = conn.Close()
				return
			}
		} else {
			if mode == "onchain" {
				challenge, err := newQueueChallenge()
				if err != nil {
					_ = conn.Close()
					return
				}
				_ = conn.SetReadDeadline(time.Now().Add(30 * time.Second))
				if err := conn.WriteJSON(message{Type: "wallet.challenge", Mode: mode, Challenge: challenge}); err != nil {
					_ = conn.Close()
					return
				}
				kind, raw, err := conn.ReadMessage()
				if err != nil || kind != websocket.TextMessage {
					_ = conn.Close()
					return
				}
				walletIdentity, err = verifyQueueWalletIdentity(mode, challenge, raw)
				walletKeyHash = walletIdentity.KeyHash
				if err != nil {
					_ = conn.WriteJSON(message{Type: "error", Message: err.Error()})
					_ = conn.Close()
					return
				}
				_ = conn.SetReadDeadline(time.Time{})
			}
			r, s, queued, joinErr = game.join(conn, mode, walletKeyHash)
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
		if !resuming && mode == "onchain" {
			r.bindWalletAddress(s.id, walletIdentity.Address)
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
		if err := s.send(message{Type: "assigned", Player: &s.id, Token: s.token, Mode: r.mode}); err != nil {
			return
		}
		if resuming {
			if other := r.peer(s); other != nil {
				_ = other.send(message{Type: "opponent.reconnected"})
			}
		}
		waiting, started := r.snapshot()
		if !started {
			if err := s.send(message{Type: "waiting", Match: &waiting, MatchID: r.matchID, Mode: r.mode}); err != nil {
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
