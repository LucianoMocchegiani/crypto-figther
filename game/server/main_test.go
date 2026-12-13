package main

import (
	"encoding/json"
	"errors"
	"sync/atomic"
	"testing"
	"time"

	"crypto-fighter/game/combat"
)

func TestMatchSettlementOutcomeRequiresFinalServerResult(t *testing.T) {
	winner := 1
	for _, test := range []struct {
		match *combat.Match
		want  string
		bad   bool
	}{
		{match: &combat.Match{Done: true, Result: &combat.Result{Winner: &winner}}, want: "winner-1"},
		{match: &combat.Match{Done: true, Result: &combat.Result{}}, want: "draw"},
		{match: &combat.Match{Done: false, Result: &combat.Result{Winner: &winner}}, bad: true},
		{match: nil, bad: true},
	} {
		got, err := matchSettlementOutcome(test.match)
		if (err != nil) != test.bad || (!test.bad && got != test.want) {
			t.Fatalf("matchSettlementOutcome(%+v) = %q, %v; want %q, bad=%v", test.match, got, err, test.want, test.bad)
		}
	}
	invalidWinner := 2
	if _, err := matchSettlementOutcome(&combat.Match{Done: true, Result: &combat.Result{Winner: &invalidWinner}}); err == nil {
		t.Fatal("invalid winner must not be settled")
	}
}

func TestSettlementConfigurationFailsClosedOutsideLocalYaci(t *testing.T) {
	token := "01234567890123456789012345678901"
	for _, test := range []struct {
		observerURL string
		token       string
		treasury    string
		want        bool
	}{
		{"http://escrow-observer:8090", token, platformTreasuryAddress, true},
		{"https://public.example", token, platformTreasuryAddress, false},
		{"http://escrow-observer:8090", "short", platformTreasuryAddress, false},
		{"http://escrow-observer:8090", token, "addr1invalid", false},
	} {
		if got := localSettlementConfigured(test.observerURL, test.token, test.treasury); got != test.want {
			t.Errorf("localSettlementConfigured(%q, token, %q) = %v; want %v", test.observerURL, test.treasury, got, test.want)
		}
	}
}

func waitForSettlementIdle(t *testing.T, room *room) {
	t.Helper()
	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		room.mu.Lock()
		inFlight := room.settlementInFlight
		room.mu.Unlock()
		if !inFlight {
			return
		}
		time.Sleep(time.Millisecond)
	}
	t.Fatal("settlement request did not finish")
}

func TestRoomSettlementRetriesAndStopsAfterSuccess(t *testing.T) {
	winner := 0
	room := newRoomForMode("onchain")
	room.matchID = "a-match-id"
	room.match.Done = true
	room.match.Result = &combat.Result{Winner: &winner}
	var calls atomic.Int32
	submit := func(matchID, outcome string) (string, error) {
		call := calls.Add(1)
		if matchID != room.matchID || outcome != "winner-0" {
			t.Errorf("unexpected settlement request: %s %s", matchID, outcome)
		}
		if call == 1 {
			return "", errors.New("temporary")
		}
		return "tx-hash", nil
	}
	start := time.Unix(1, 0)
	room.trySettlement(submit, start)
	waitForSettlementIdle(t, room)
	room.trySettlement(submit, start.Add(14*time.Second))
	if calls.Load() != 1 {
		t.Fatalf("retry happened too early: %d calls", calls.Load())
	}
	room.trySettlement(submit, start.Add(15*time.Second))
	waitForSettlementIdle(t, room)
	room.trySettlement(submit, start.Add(time.Minute))
	room.mu.Lock()
	done := room.settlementDone
	room.mu.Unlock()
	if calls.Load() != 2 || !done {
		t.Fatalf("settlement should stop after success: calls=%d done=%v", calls.Load(), done)
	}
}

func TestMatchIDIsStableAndIncludedInStateMessages(t *testing.T) {
	room := newRoom()
	if _, err := room.join(nil, ""); err != nil {
		t.Fatal(err)
	}
	id := room.matchID
	if len(id) != 64 {
		t.Fatalf("match ID must be 32-byte hex, got %q", id)
	}
	if _, err := room.join(nil, ""); err != nil {
		t.Fatal(err)
	}
	if room.matchID != id {
		t.Fatal("joining the opponent changed the match ID")
	}
	payload, err := json.Marshal(message{Type: "state", MatchID: room.matchID})
	if err != nil {
		t.Fatal(err)
	}
	var state map[string]any
	if err := json.Unmarshal(payload, &state); err != nil || state["matchId"] != id {
		t.Fatalf("match ID missing from state envelope: %s (%v)", payload, err)
	}
}

func TestRoomWaitsForTwoPlayersBeforeAdvancing(t *testing.T) {
	room := newRoom()
	room.advance()
	if room.match.Tick != 0 {
		t.Fatal("match advanced before either player joined")
	}
	if _, err := room.join(nil, ""); err != nil {
		t.Fatal(err)
	}
	if room.started {
		t.Fatal("match started with only one player")
	}
	waiting, started := room.snapshot()
	if started || waiting.Players[0].X == waiting.Players[1].X {
		t.Fatal("waiting snapshot should show both fighters in their starting positions")
	}
	if _, err := room.join(nil, ""); err != nil {
		t.Fatal(err)
	}
	if !room.started {
		t.Fatal("match did not start after the second player joined")
	}
}

func TestOnchainRoomRequiresExactChainFundingBeforePreparation(t *testing.T) {
	room := newRoomForMode("onchain")
	_, _ = room.join(nil, "wallet-a")
	_, _ = room.join(nil, "wallet-b")
	room.walletAddresses = [2]string{"addr_test_player0", "addr_test_player1"}
	room.phaseDeadline = time.Now().Add(fundingTime)
	deadline := room.phaseDeadline.UnixMilli()
	verify := func(status escrowFundingStatus) escrowFundingVerifier {
		return func(string) (escrowFundingStatus, error) { return status, nil }
	}
	base := escrowFundingStatus{Found: true, Player0: room.walletAddresses[0], Player1: room.walletAddresses[1], Treasury: platformTreasuryAddress, Deposited0: true, Deposited1: true, FundingDeadline: deadline, Lovelace: "6300000"}
	bad := base
	bad.Lovelace = "6300001"
	room.checkFunding(verify(bad), time.Now(), platformTreasuryAddress)
	room.advanceAt(time.Now())
	if room.phase != phaseFunding || room.match.Tick != 0 {
		t.Fatal("room advanced with a non-exact escrow amount")
	}
	room.checkFunding(verify(base), time.Now().Add(time.Second), platformTreasuryAddress)
	room.advanceAt(time.Now().Add(time.Second))
	if room.phase != phasePreparation || room.match.Tick != 0 {
		t.Fatal("fully funded escrow did not start preparation")
	}
}

func TestOnchainRoomWaitsThroughPreparationAndCountdown(t *testing.T) {
	if countdownTime != 30*time.Second {
		t.Fatalf("on-chain countdown should last 30 seconds, got %s", countdownTime)
	}
	room := newRoomForMode("onchain")
	if _, err := room.join(nil, "wallet-a"); err != nil {
		t.Fatal(err)
	}
	start := time.Now()
	room.phaseDeadline = time.Time{}
	if _, err := room.join(nil, "wallet-b"); err != nil {
		t.Fatal(err)
	}
	room.phase = phasePreparation
	room.phaseDeadline = start.Add(preparationTime)
	if err := room.input(0, []byte(`{"type":"input","input":{"move":1}}`)); err != nil {
		t.Fatal(err)
	}
	if room.inputs[0] != (combat.Input{}) {
		t.Fatal("accepted combat input during preparation")
	}
	room.advanceAt(start.Add(preparationTime - time.Second))
	if room.phase != phasePreparation || room.match.Tick != 0 {
		t.Fatalf("on-chain match advanced before preparation ended: phase=%s tick=%d", room.phase, room.match.Tick)
	}
	room.advanceAt(start.Add(preparationTime))
	if room.phase != phaseCountdown || room.match.Tick != 0 {
		t.Fatalf("preparation did not transition to countdown: phase=%s tick=%d", room.phase, room.match.Tick)
	}
	room.advanceAt(start.Add(preparationTime + countdownTime))
	if room.phase != phaseCombat || room.match.Tick != 1 {
		t.Fatalf("combat did not begin after countdown: phase=%s tick=%d", room.phase, room.match.Tick)
	}
}

func TestOnchainPreparationDeadlineContinuesAcrossReconnect(t *testing.T) {
	room := newRoomForMode("onchain")
	first, _ := room.join(nil, "wallet-a")
	second, _ := room.join(nil, "wallet-b")
	start := time.Now()
	prepDeadline := start.Add(5 * time.Second)
	room.phase = phasePreparation
	room.phaseDeadline = prepDeadline
	if _, retained := room.disconnect(first, start); !retained {
		t.Fatal("on-chain room was not retained for reconnect")
	}
	room.advanceAt(start.Add(10 * time.Second))
	if room.phase != phaseCountdown || !room.phaseDeadline.Equal(prepDeadline.Add(countdownTime)) || room.match.Tick != 0 {
		t.Fatalf("phase timer did not remain authoritative through disconnect: phase=%s deadline=%s tick=%d", room.phase, room.phaseDeadline, room.match.Tick)
	}
	if _, ok := room.reconnect(nil, first.token, start.Add(11*time.Second)); !ok {
		t.Fatal("player could not reconnect during countdown")
	}
	room.advanceAt(start.Add(11 * time.Second))
	if room.phase != phaseCountdown || room.match.Tick != 0 || room.clients[1] != second {
		t.Fatal("reconnection reset the countdown or advanced combat early")
	}
}

func TestOnchainAppearanceIsAllowlistedAndLockedAtDeadline(t *testing.T) {
	room := newRoomForMode("onchain")
	first, _ := room.join(nil, "wallet-a")
	_, _ = room.join(nil, "wallet-b")
	room.phase = phasePreparation
	room.phaseDeadline = time.Now().Add(time.Minute)
	valid := []byte(`{"type":"appearance.set","loadout":{"version":1,"body":"feminine","head":"horns","torso":"jacket","legs":"greaves","accessory":"wings","weapon":"sunblade","jewelry":"moon-pendant"}}`)
	if err := room.handleClientMessage(first, valid); err != nil {
		t.Fatal(err)
	}
	if room.appearances[0].Body != "feminine" || room.appearances[0].Head == nil || *room.appearances[0].Head != "horns" || room.appearances[0].Accessory == nil || *room.appearances[0].Accessory != "wings" || room.appearances[0].Weapon == nil || *room.appearances[0].Weapon != "sunblade" || room.appearances[0].Jewelry == nil || *room.appearances[0].Jewelry != "moon-pendant" {
		t.Fatalf("valid appearance was not synchronized: %+v", room.appearances[0])
	}
	for _, raw := range []string{
		`{"type":"appearance.set","loadout":{"version":1,"body":"feminine","head":"custom","torso":"jacket","legs":"greaves","accessory":null}}`,
		`{"type":"appearance.set","loadout":{"version":1,"body":"feminine","head":"horns","torso":"jacket","legs":"greaves","accessory":"wings","weapon":"arbitrary"}}`,
		`{"type":"appearance.set","loadout":{"version":2,"body":"feminine","head":"horns","torso":"jacket","legs":"greaves","accessory":null}}`,
		`{"type":"appearance.set","loadout":{"version":1,"body":"feminine","head":"horns","torso":"jacket","legs":"greaves","accessory":null,"extra":true}}`,
	} {
		if err := room.handleClientMessage(first, []byte(raw)); err == nil {
			t.Errorf("accepted invalid appearance %s", raw)
		}
	}
	room.phaseDeadline = time.Now().Add(-time.Second)
	if err := room.handleClientMessage(first, valid); err == nil {
		t.Fatal("accepted appearance update after preparation deadline")
	}
}

func TestCasualAppearanceIsSharedOnceAndThenFrozen(t *testing.T) {
	room := newRoomForMode("casual")
	first, _ := room.join(nil, "")
	_, _ = room.join(nil, "")
	appearance := []byte(`{"type":"appearance.set","loadout":{"version":1,"body":"masculine","head":"crest","torso":"tunic","legs":"pants","accessory":"wings","weapon":"sunblade","jewelry":"moon-pendant"}}`)
	if err := room.handleClientMessage(first, appearance); err != nil {
		t.Fatal(err)
	}
	if room.appearances[0].Weapon == nil || *room.appearances[0].Weapon != "sunblade" {
		t.Fatalf("casual appearance was not accepted by the room: %+v", room.appearances[0])
	}
	payload, err := json.Marshal(message{Type: "state", Appearance: &room.appearances})
	if err != nil {
		t.Fatal(err)
	}
	var state message
	if err := json.Unmarshal(payload, &state); err != nil || state.Appearance == nil || (*state.Appearance)[0].Jewelry == nil || *(*state.Appearance)[0].Jewelry != "moon-pendant" {
		t.Fatalf("accepted appearance is not in the room state: %s (%v)", payload, err)
	}
	if err := room.handleClientMessage(first, appearance); err == nil {
		t.Fatal("accepted a second casual appearance update")
	}
}

func TestRoomManagerCreatesRoomsOnDemandAndQueuesAtLimit(t *testing.T) {
	manager := newRoomManager(2)
	firstRoom, _, _, err := manager.join(nil, "casual", "")
	if err != nil {
		t.Fatal(err)
	}
	if joinedRoom, _, queued, err := manager.join(nil, "casual", ""); err != nil || joinedRoom != firstRoom || queued != nil || !firstRoom.started {
		t.Fatalf("second player did not join first room: room=%p queued=%v err=%v", joinedRoom, queued != nil, err)
	}
	secondRoom, _, _, err := manager.join(nil, "casual", "")
	if err != nil || secondRoom == firstRoom {
		t.Fatalf("new room was not allocated on demand: room=%p err=%v", secondRoom, err)
	}
	if joinedRoom, _, queued, err := manager.join(nil, "casual", ""); err != nil || joinedRoom != secondRoom || queued != nil || !secondRoom.started {
		t.Fatalf("fourth player did not join second room: room=%p queued=%v err=%v", joinedRoom, queued != nil, err)
	}
	if room, session, queued, err := manager.join(nil, "casual", ""); err != nil || room != nil || session != nil || queued == nil || len(manager.queue) != 1 {
		t.Fatalf("at capacity, player was not queued: room=%p queued=%v err=%v", room, queued != nil, err)
	}
}

func TestQueuedPlayerEntersWhenRoomCapacityIsReleased(t *testing.T) {
	manager := newRoomManager(1)
	room, first, _, err := manager.join(nil, "casual", "")
	if err != nil {
		t.Fatal(err)
	}
	_, _, _, err = manager.join(nil, "casual", "")
	if err != nil {
		t.Fatal(err)
	}
	_, _, firstQueued, err := manager.join(nil, "casual", "")
	if err != nil || firstQueued == nil {
		t.Fatalf("third player was not queued: queued=%v err=%v", firstQueued != nil, err)
	}
	_, _, secondQueued, err := manager.join(nil, "casual", "")
	if err != nil || secondQueued == nil {
		t.Fatalf("fourth player was not queued: queued=%v err=%v", secondQueued != nil, err)
	}
	room.leave(first)
	manager.remove(room)
	firstAssignment := <-firstQueued.assigned
	if firstAssignment.room == room || firstAssignment.session.id != 0 || len(manager.queue) != 1 {
		t.Fatal("first queued player was not assigned a fresh room in FIFO order")
	}
	firstAssignment.room.leave(firstAssignment.session)
	manager.remove(firstAssignment.room)
	secondAssignment := <-secondQueued.assigned
	if secondAssignment.room == firstAssignment.room || len(manager.queue) != 0 {
		t.Fatal("second queued player was not promoted after the next slot became available")
	}
}

func TestCancelledQueuedPlayerIsSkipped(t *testing.T) {
	manager := newRoomManager(1)
	room, first, _, _ := manager.join(nil, "casual", "")
	manager.join(nil, "casual", "")
	_, _, cancelled, _ := manager.join(nil, "casual", "")
	_, _, next, _ := manager.join(nil, "casual", "")
	manager.cancel(cancelled)
	if len(manager.queue) != 1 {
		t.Fatal("cancelled player was not removed from the queue")
	}
	room.leave(first)
	manager.remove(room)
	if assignment := <-next.assigned; assignment.room == nil {
		t.Fatal("next queued player was not assigned after cancellation")
	}
	select {
	case <-cancelled.assigned:
		t.Fatal("cancelled player was assigned a room")
	default:
	}
}

func TestLeavingQueueReleasesRoomCapacity(t *testing.T) {
	manager := newRoomManager(1)
	room, first, _, err := manager.join(nil, "casual", "")
	if err != nil {
		t.Fatal(err)
	}
	if other := room.leave(first); other != nil {
		t.Fatal("leaving the queue should not have an opponent to disconnect")
	}
	manager.remove(room)
	joiningRoom, _, queued, err := manager.join(nil, "casual", "")
	if err != nil || joiningRoom == room || queued != nil {
		t.Fatalf("new player did not get a fresh room after cancellation: room=%p queued=%v err=%v", joiningRoom, queued != nil, err)
	}
}

func TestLeavingMatchRemovesRoomAndReleasesCapacity(t *testing.T) {
	manager := newRoomManager(1)
	room, first, _, _ := manager.join(nil, "casual", "")
	_, second, _, _ := manager.join(nil, "casual", "")
	room.match.Tick = 42
	if other := room.leave(first); other != second {
		t.Fatal("leaving player should notify the remaining opponent")
	}
	manager.remove(room)
	match, started := room.snapshot()
	if started || match.Tick != 42 || len(manager.rooms) != 0 {
		t.Fatal("room was not removed or continued as a live match")
	}
	fresh, _, queued, err := manager.join(nil, "casual", "")
	if err != nil || fresh == room || queued != nil {
		t.Fatalf("capacity was not released after leaving the match: room=%p queued=%v err=%v", fresh, queued != nil, err)
	}
	if paired, _, queued, err := manager.join(nil, "casual", ""); err != nil || paired != fresh || queued != nil || !fresh.started {
		t.Fatalf("released capacity did not accept a fresh match: room=%p queued=%v err=%v", paired, queued != nil, err)
	}
}

func TestDisconnectPausesAndAllowsTokenBasedReconnect(t *testing.T) {
	room := newRoom()
	first, _ := room.join(nil, "")
	second, _ := room.join(nil, "")
	now := time.Now()
	matchID := room.matchID
	room.match.Tick = 42
	tick := room.match.Tick
	if other, retained := room.disconnect(first, now); !retained || other != second {
		t.Fatal("active match was not retained for reconnection")
	}
	room.advance()
	if room.match.Tick != tick {
		t.Fatal("match advanced while a player was disconnected")
	}
	if _, err := room.join(nil, ""); err == nil {
		t.Fatal("unrelated player took the disconnected player's slot")
	}
	if _, ok := room.reconnect(nil, "invalid", now.Add(time.Second)); ok {
		t.Fatal("accepted an invalid resume token")
	}
	resumed, ok := room.reconnect(nil, first.token, now.Add(time.Second))
	if !ok || resumed.id != first.id || resumed.token != first.token {
		t.Fatal("valid player could not resume the same match")
	}
	if room.clients[first.id] != resumed || !room.started || room.match.Tick != tick || room.matchID != matchID {
		t.Fatal("reconnected player did not restore the paused match with its original ID")
	}
	if _, expired := room.expire(now.Add(reconnectGrace)); expired {
		t.Fatal("reconnected player was still treated as disconnected")
	}
}

func TestExpiredReconnectGraceClosesMatch(t *testing.T) {
	room := newRoom()
	first, _ := room.join(nil, "")
	second, _ := room.join(nil, "")
	now := time.Now()
	if _, retained := room.disconnect(first, now); !retained {
		t.Fatal("active match was not retained")
	}
	other, expired := room.expire(now.Add(reconnectGrace))
	if !expired || other != second || !room.closed {
		t.Fatal("expired match did not close and return the connected opponent")
	}
	if _, ok := room.reconnect(nil, first.token, now.Add(reconnectGrace)); ok {
		t.Fatal("accepted reconnect after the grace period")
	}
}

func TestClosedRoomRejectsNewPlayers(t *testing.T) {
	room := newRoom()
	first, _ := room.join(nil, "")
	room.leave(first)
	if _, err := room.join(nil, ""); err == nil {
		t.Fatal("closed room accepted a new player")
	}
}

func TestKeepaliveDoesNotChangeMatchInput(t *testing.T) {
	room := newRoom()
	session := &session{id: 0}
	room.inputs[0] = combat.Input{Move: 1, Jump: true}
	if err := room.handleClientMessage(session, []byte(`{"type":"keepalive"}`)); err != nil {
		t.Fatal(err)
	}
	if room.inputs[0] != (combat.Input{Move: 1, Jump: true}) {
		t.Fatalf("keepalive changed player input: %+v", room.inputs[0])
	}
}

func TestKeepaliveIsAllowedWhileQueued(t *testing.T) {
	if !isKeepaliveMessage([]byte(`{"type":"keepalive"}`)) {
		t.Fatal("keepalive was not recognized")
	}
	for _, raw := range []string{`{"type":"input"}`, `{`} {
		if isKeepaliveMessage([]byte(raw)) {
			t.Errorf("accepted non-keepalive queued message %s", raw)
		}
	}
}

func TestInputRejectsInvalidOrAmbiguousMessages(t *testing.T) {
	room := newRoom()
	for _, raw := range []string{
		`{"type":"input","input":{"move":2}}`,
		`{"type":"input","input":{"move":0,"unknown":true}}`,
		`{"type":"input","input":{"move":0}} {"type":"input"}`,
		`{"type":"wrong","input":{"move":0}}`,
	} {
		if err := room.input(0, []byte(raw)); err == nil {
			t.Errorf("accepted invalid message %s", raw)
		}
	}
	if room.inputs[0].Move != 0 {
		t.Fatal("invalid message changed player input")
	}
}

func TestInputAcceptsValidatedControls(t *testing.T) {
	room := newRoom()
	room.phase = phaseCombat
	err := room.input(1, []byte(`{"type":"input","input":{"move":-1,"jump":true,"down":false,"defense":false,"light":true,"heavy":true}}`))
	if err != nil {
		t.Fatal(err)
	}
	if room.inputs[1].Move != -1 || !room.inputs[1].Jump || !room.inputs[1].Light || !room.inputs[1].Heavy {
		t.Fatalf("input not stored: %+v", room.inputs[1])
	}
}

func TestQueueChallengeAndSignatureValidation(t *testing.T) {
	challenge, err := newQueueChallenge()
	if err != nil || len(challenge) != 64 {
		t.Fatalf("invalid queue challenge %q (%v)", challenge, err)
	}
	payload, err := queueClaimMessage("onchain", challenge)
	if err != nil || string(payload) != "crypto-fighter/queue/v1|onchain|"+challenge {
		t.Fatalf("unexpected queue signature payload %q (%v)", payload, err)
	}
	for _, mode := range []string{"casual", "unknown"} {
		if _, err := queueClaimMessage(mode, challenge); err == nil {
			t.Errorf("accepted mode %q for wallet auth", mode)
		}
	}
	if _, err := queueClaimMessage("onchain", "not-a-challenge"); err == nil {
		t.Fatal("accepted malformed challenge")
	}
	if _, err := verifyQueueIdentity("onchain", challenge, []byte(`{"type":"wallet.authenticate","challenge":"`+challenge+`","signature":"00","key":"00"}`)); err == nil {
		t.Fatal("accepted a malformed CIP-30 signature")
	}
}

func TestRoomManagerKeepsModesSeparateAndKeysDistinct(t *testing.T) {
	manager := newRoomManager(4)
	casualRoom, _, queued, err := manager.join(nil, "casual", "")
	if err != nil || queued != nil {
		t.Fatalf("could not create casual room: %v", err)
	}
	onchainRoom, _, queued, err := manager.join(nil, "onchain", "wallet-a")
	if err != nil || queued != nil || onchainRoom == casualRoom || onchainRoom.mode != "onchain" {
		t.Fatalf("on-chain player joined wrong room: room=%p queued=%v err=%v", onchainRoom, queued != nil, err)
	}
	sameKeyRoom, _, queued, err := manager.join(nil, "onchain", "wallet-a")
	if err != nil || queued != nil || sameKeyRoom == onchainRoom || onchainRoom.started {
		t.Fatalf("same payment key occupied both seats: room=%p queued=%v err=%v", sameKeyRoom, queued != nil, err)
	}
	differentKeyRoom, _, queued, err := manager.join(nil, "onchain", "wallet-b")
	if err != nil || queued != nil || differentKeyRoom.mode != "onchain" || !differentKeyRoom.started || differentKeyRoom == casualRoom {
		t.Fatalf("distinct key did not join a compatible room: room=%p queued=%v err=%v", differentKeyRoom, queued != nil, err)
	}
}

func TestQueuedRoomPreservesModeAndWalletIdentity(t *testing.T) {
	manager := newRoomManager(1)
	room, first, _, err := manager.join(nil, "casual", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, _, _, err := manager.join(nil, "casual", ""); err != nil {
		t.Fatal(err)
	}
	_, _, queued, err := manager.join(nil, "onchain", "wallet-a")
	if err != nil || queued == nil || queued.mode != "onchain" || queued.walletKeyHash != "wallet-a" {
		t.Fatalf("queued on-chain identity was not preserved: %+v (%v)", queued, err)
	}
	room.leave(first)
	manager.remove(room)
	assignment := <-queued.assigned
	if assignment.room.mode != "onchain" || assignment.room.walletKeyHashes[0] != "wallet-a" {
		t.Fatalf("promoted room lost its mode or wallet identity: %+v", assignment.room)
	}
}
