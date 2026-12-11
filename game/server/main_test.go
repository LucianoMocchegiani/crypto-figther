package main

import (
	"testing"
	"time"
)

func TestRoomWaitsForTwoPlayersBeforeAdvancing(t *testing.T) {
	room := newRoom()
	room.advance()
	if room.match.Tick != 0 {
		t.Fatal("match advanced before either player joined")
	}
	if _, err := room.join(nil); err != nil {
		t.Fatal(err)
	}
	if room.started {
		t.Fatal("match started with only one player")
	}
	waiting, started := room.snapshot()
	if started || waiting.Players[0].X == waiting.Players[1].X {
		t.Fatal("waiting snapshot should show both fighters in their starting positions")
	}
	if _, err := room.join(nil); err != nil {
		t.Fatal(err)
	}
	if !room.started {
		t.Fatal("match did not start after the second player joined")
	}
}

func TestRoomManagerCreatesRoomsOnDemandAndQueuesAtLimit(t *testing.T) {
	manager := newRoomManager(2)
	firstRoom, _, _, err := manager.join(nil)
	if err != nil {
		t.Fatal(err)
	}
	if joinedRoom, _, queued, err := manager.join(nil); err != nil || joinedRoom != firstRoom || queued != nil || !firstRoom.started {
		t.Fatalf("second player did not join first room: room=%p queued=%v err=%v", joinedRoom, queued != nil, err)
	}
	secondRoom, _, _, err := manager.join(nil)
	if err != nil || secondRoom == firstRoom {
		t.Fatalf("new room was not allocated on demand: room=%p err=%v", secondRoom, err)
	}
	if joinedRoom, _, queued, err := manager.join(nil); err != nil || joinedRoom != secondRoom || queued != nil || !secondRoom.started {
		t.Fatalf("fourth player did not join second room: room=%p queued=%v err=%v", joinedRoom, queued != nil, err)
	}
	if room, session, queued, err := manager.join(nil); err != nil || room != nil || session != nil || queued == nil || len(manager.queue) != 1 {
		t.Fatalf("at capacity, player was not queued: room=%p queued=%v err=%v", room, queued != nil, err)
	}
}

func TestQueuedPlayerEntersWhenRoomCapacityIsReleased(t *testing.T) {
	manager := newRoomManager(1)
	room, first, _, err := manager.join(nil)
	if err != nil {
		t.Fatal(err)
	}
	_, _, _, err = manager.join(nil)
	if err != nil {
		t.Fatal(err)
	}
	_, _, firstQueued, err := manager.join(nil)
	if err != nil || firstQueued == nil {
		t.Fatalf("third player was not queued: queued=%v err=%v", firstQueued != nil, err)
	}
	_, _, secondQueued, err := manager.join(nil)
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
	room, first, _, _ := manager.join(nil)
	manager.join(nil)
	_, _, cancelled, _ := manager.join(nil)
	_, _, next, _ := manager.join(nil)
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
	room, first, _, err := manager.join(nil)
	if err != nil {
		t.Fatal(err)
	}
	if other := room.leave(first); other != nil {
		t.Fatal("leaving the queue should not have an opponent to disconnect")
	}
	manager.remove(room)
	joiningRoom, _, queued, err := manager.join(nil)
	if err != nil || joiningRoom == room || queued != nil {
		t.Fatalf("new player did not get a fresh room after cancellation: room=%p queued=%v err=%v", joiningRoom, queued != nil, err)
	}
}

func TestLeavingMatchRemovesRoomAndReleasesCapacity(t *testing.T) {
	manager := newRoomManager(1)
	room, first, _, _ := manager.join(nil)
	_, second, _, _ := manager.join(nil)
	room.match.Tick = 42
	if other := room.leave(first); other != second {
		t.Fatal("leaving player should notify the remaining opponent")
	}
	manager.remove(room)
	match, started := room.snapshot()
	if started || match.Tick != 42 || len(manager.rooms) != 0 {
		t.Fatal("room was not removed or continued as a live match")
	}
	fresh, _, queued, err := manager.join(nil)
	if err != nil || fresh == room || queued != nil {
		t.Fatalf("capacity was not released after leaving the match: room=%p queued=%v err=%v", fresh, queued != nil, err)
	}
	if paired, _, queued, err := manager.join(nil); err != nil || paired != fresh || queued != nil || !fresh.started {
		t.Fatalf("released capacity did not accept a fresh match: room=%p queued=%v err=%v", paired, queued != nil, err)
	}
}

func TestDisconnectPausesAndAllowsTokenBasedReconnect(t *testing.T) {
	room := newRoom()
	first, _ := room.join(nil)
	second, _ := room.join(nil)
	now := time.Now()
	room.match.Tick = 42
	tick := room.match.Tick
	if other, retained := room.disconnect(first, now); !retained || other != second {
		t.Fatal("active match was not retained for reconnection")
	}
	room.advance()
	if room.match.Tick != tick {
		t.Fatal("match advanced while a player was disconnected")
	}
	if _, err := room.join(nil); err == nil {
		t.Fatal("unrelated player took the disconnected player's slot")
	}
	if _, ok := room.reconnect(nil, "invalid", now.Add(time.Second)); ok {
		t.Fatal("accepted an invalid resume token")
	}
	resumed, ok := room.reconnect(nil, first.token, now.Add(time.Second))
	if !ok || resumed.id != first.id || resumed.token != first.token {
		t.Fatal("valid player could not resume the same match")
	}
	if room.clients[first.id] != resumed || !room.started || room.match.Tick != tick {
		t.Fatal("reconnected player did not restore the paused match")
	}
	if _, expired := room.expire(now.Add(reconnectGrace)); expired {
		t.Fatal("reconnected player was still treated as disconnected")
	}
}

func TestExpiredReconnectGraceClosesMatch(t *testing.T) {
	room := newRoom()
	first, _ := room.join(nil)
	second, _ := room.join(nil)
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
	first, _ := room.join(nil)
	room.leave(first)
	if _, err := room.join(nil); err == nil {
		t.Fatal("closed room accepted a new player")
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
	err := room.input(1, []byte(`{"type":"input","input":{"move":-1,"jump":true,"down":false,"defense":false,"light":true,"heavy":true}}`))
	if err != nil {
		t.Fatal(err)
	}
	if room.inputs[1].Move != -1 || !room.inputs[1].Jump || !room.inputs[1].Light || !room.inputs[1].Heavy {
		t.Fatalf("input not stored: %+v", room.inputs[1])
	}
}
