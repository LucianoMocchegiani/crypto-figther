package combat

import "testing"

func TestReplayIsDeterministic(t *testing.T) {
	a, b := NewMatch(1), NewMatch(1)
	for tick := 0; tick < 120; tick++ {
		var input [2]Input
		if tick == 0 {
			input[0].Jump = true
		}
		if tick == 1 {
			input[0].Jump = false
		}
		if tick == 2 {
			input[0].Light = true
		}
		if tick == 4 {
			input[1].Defense = true
		}
		a.Step(input)
		b.Step(input)
	}
	if *a != *b {
		t.Fatalf("replays differ: %#v != %#v", a, b)
	}
}

func TestAirDefenseRestoresJumpWithoutLanding(t *testing.T) {
	m := NewMatch(0)
	m.Step([2]Input{{Jump: true}})
	m.Step([2]Input{})
	m.Step([2]Input{{Jump: true}})
	if m.Players[0].Jumps != 0 || m.Players[0].Grounded {
		t.Fatal("expected to be airborne with no jumps")
	}
	m.Step([2]Input{{Defense: true}})
	if m.Players[0].Jumps != 1 || m.Players[0].Grounded {
		t.Fatal("air defense must restore a jump without landing")
	}
}

func TestDefenseCancelsHitstunAndProtectsOnCurrentTick(t *testing.T) {
	m := NewMatch(0)
	m.Players[0].hitstunUntil = 10
	m.Step([2]Input{{Defense: true}})
	if m.Players[0].hitstunUntil != 0 {
		t.Fatal("defense did not cancel hitstun")
	}

	m = NewMatch(0)
	m.Players[0].X, m.Players[1].X = 0, 1_000
	m.Step([2]Input{{Light: true}, {}})
	for i := 1; i < startup; i++ {
		m.Step([2]Input{})
	}
	m.Step([2]Input{{}, {Defense: true}})
	if m.Players[1].Damage != 0 {
		t.Fatal("defense did not avoid active hit")
	}
}

func TestHitKnockbackStartsMovingNextTick(t *testing.T) {
	m := NewMatch(0)
	m.Players[0].X, m.Players[1].X = 0, 1_000
	m.Step([2]Input{{Light: true}, {}})
	for i := 1; i < startup; i++ {
		m.Step([2]Input{})
	}
	beforeHit := m.Players[1].X
	m.Step([2]Input{})
	if m.Players[1].Damage != damagePerHit || m.Players[1].X != beforeHit {
		t.Fatal("hit effects must be applied after movement for that tick")
	}
	m.Step([2]Input{})
	if m.Players[1].X == beforeHit {
		t.Fatal("knockback must affect movement on the following tick")
	}
}

func TestLightHitAllowsOneFollowupDuringComboWindow(t *testing.T) {
	m := NewMatch(0)
	m.Players[0].X, m.Players[1].X = 0, 300
	m.Step([2]Input{{Light: true}, {}})
	for i := 1; i <= startup; i++ {
		m.Step([2]Input{})
	}
	if m.Players[1].Damage != damagePerHit || m.Players[0].comboStep != 1 || m.Players[1].vy != jumpSpeed/2 {
		t.Fatal("a confirmed light should open a combo window and apply normal hit launch")
	}
	m.Step([2]Input{{Light: true}, {}})
	if m.Players[0].attackStarted != m.Tick-1 || m.Players[0].comboStep != 2 {
		t.Fatal("follow-up light did not cancel recovery")
	}
	for i := 0; i < startup; i++ {
		m.Step([2]Input{})
	}
	if m.Players[1].Damage != damagePerHit*2 || m.Players[1].vy != jumpSpeed {
		t.Fatalf("launcher follow-up did not connect: damage=%d vy=%d", m.Players[1].Damage, m.Players[1].vy)
	}
	m.Step([2]Input{{Light: true}, {}})
	if m.Players[0].attackStarted != startup+1 || m.Players[0].comboStep != 2 {
		t.Fatal("the follow-up must not open a third attack")
	}
}

func TestLightComboNeedsAHitAndCanBeEscapedWithDefense(t *testing.T) {
	m := NewMatch(0)
	m.Players[0].X, m.Players[1].X = 0, 3_000
	m.Step([2]Input{{Light: true}, {}})
	for i := 1; i <= startup; i++ {
		m.Step([2]Input{})
	}
	m.Step([2]Input{{Light: true}, {}})
	if m.Players[0].attackStarted != 0 {
		t.Fatal("a whiff must not allow a recovery cancel")
	}

	m = NewMatch(0)
	m.Players[0].X, m.Players[1].X = 0, 300
	m.Step([2]Input{{Light: true}, {}})
	for i := 1; i <= startup; i++ {
		m.Step([2]Input{})
	}
	for i := 0; i < lightComboWindow; i++ {
		m.Step([2]Input{})
	}
	m.Step([2]Input{{Light: true}, {}})
	if m.Players[0].attackStarted != 0 {
		t.Fatal("the combo input must expire after five ticks")
	}

	m = NewMatch(0)
	m.Players[0].X, m.Players[1].X = 0, 300
	m.Step([2]Input{{Light: true}, {}})
	for i := 1; i <= startup; i++ {
		m.Step([2]Input{})
	}
	m.Step([2]Input{{Light: true}, {Defense: true}})
	for i := 0; i < startup; i++ {
		m.Step([2]Input{})
	}
	if m.Players[1].Damage != damagePerHit {
		t.Fatal("defense should escape the combo follow-up")
	}
}

func TestHeavyAttackChargesAndReleasesWithScaledDamage(t *testing.T) {
	m := NewMatch(0)
	m.Players[0].X, m.Players[1].X = 0, 1_000
	for i := 0; i < 24; i++ {
		m.Step([2]Input{{Heavy: true}, {}})
	}
	if !m.Players[0].Charging || m.Players[0].Charge != 23 {
		t.Fatalf("unexpected charge state: %+v", m.Players[0])
	}
	m.Step([2]Input{})
	if m.Players[0].Charging || m.Players[0].Attack != "heavy" || m.Players[0].Charge != 24 {
		t.Fatalf("heavy attack did not start on release: %+v", m.Players[0])
	}
	for i := 0; i < heavyStartup; i++ {
		m.Step([2]Input{})
	}
	if m.Players[1].Damage != heavyBaseDamage+2 {
		t.Fatalf("charged heavy dealt %d damage", m.Players[1].Damage)
	}
	if want := heavyKnockback + m.Players[1].Damage*knockbackPerDamage + 24*heavyChargeKnockback; m.Players[1].vx != want {
		t.Fatalf("charged heavy pushed with %d, want %d", m.Players[1].vx, want)
	}
}

func TestSwordVariantsSelectDistinctHitboxes(t *testing.T) {
	m := NewMatch(0)
	m.Players[0].Grounded = false
	m.Step([2]Input{{Move: -1, Down: true, Light: true}})
	if m.Players[0].AttackVariant != "down-air" || m.Players[0].attackFacing != -1 {
		t.Fatalf("down should win direction selection and capture facing: %+v", m.Players[0])
	}

	attacker, target := Player{Attack: "light", AttackVariant: "neutral-ground", attackFacing: 1}, Player{X: 1_100}
	if overlapsHitbox(attacker, target) {
		t.Fatal("neutral ground slash should not reach the side hitbox extent")
	}
	attacker.AttackVariant = "side-ground"
	if !overlapsHitbox(attacker, target) {
		t.Fatal("side ground slash should reach farther horizontally")
	}
}

func TestChargedHeavyAddsChargeToKnockback(t *testing.T) {
	knockbackAtCharge := func(charge int) int {
		m := NewMatch(0)
		m.Players[0].X, m.Players[1].X = 0, 1_000
		m.Tick = charge
		m.Players[0].Charging, m.Players[0].heavyChargeAt = true, 0
		m.Step([2]Input{})
		for i := 0; i < heavyStartup; i++ {
			m.Step([2]Input{})
		}
		return m.Players[1].vx
	}
	if got, want := knockbackAtCharge(24)-knockbackAtCharge(0), 24/12*knockbackPerDamage+24*heavyChargeKnockback; got != want {
		t.Fatalf("24 ticks of charge should add %d knockback, got %d", want, got)
	}
	if got, want := knockbackAtCharge(maxCharge)-knockbackAtCharge(0), maxCharge/12*knockbackPerDamage+maxCharge*heavyChargeKnockback; got != want {
		t.Fatalf("full charge should add %d knockback, got %d", want, got)
	}
	light := NewMatch(0)
	light.Players[0].X, light.Players[1].X = 0, 300
	light.Step([2]Input{{Light: true}, {}})
	for i := 0; i <= startup; i++ {
		light.Step([2]Input{})
	}
	if got := knockbackAtCharge(maxCharge); got <= light.Players[1].vx*5 {
		t.Fatalf("full charged heavy should push far more than a light: heavy=%d light=%d", got, light.Players[1].vx)
	}
}

func TestMoreDamageMakesTargetMoreVulnerableToKnockback(t *testing.T) {
	knockbackAtDamage := func(damage int) int {
		m := NewMatch(0)
		m.Players[0].X, m.Players[1].X = 0, 300
		m.Players[1].Damage = damage
		m.Step([2]Input{{Light: true}, {}})
		for i := 0; i <= startup; i++ {
			m.Step([2]Input{})
		}
		return m.Players[1].vx
	}
	if got, want := knockbackAtDamage(20)-knockbackAtDamage(0), 20*knockbackPerDamage; got != want {
		t.Fatalf("20 accumulated damage should add %d knockback, got %d", want, got)
	}
}

func TestHeavyChargeCapsAndDefenseCancelsIt(t *testing.T) {
	m := NewMatch(0)
	for i := 0; i < maxCharge+10; i++ {
		m.Step([2]Input{{Heavy: true}, {}})
	}
	if !m.Players[0].Charging || m.Players[0].Charge != maxCharge {
		t.Fatalf("charge did not cap: %+v", m.Players[0])
	}
	m.Step([2]Input{{Heavy: true, Defense: true}, {}})
	if m.Players[0].Charging || m.Players[0].Attack != "" {
		t.Fatal("defense should cancel a charged heavy")
	}
}

func TestTakingHitCancelsHeavyCharge(t *testing.T) {
	m := NewMatch(0)
	m.Players[0].X, m.Players[1].X = 0, 1_000
	m.Step([2]Input{{Light: true}, {Heavy: true}})
	for i := 1; i <= startup; i++ {
		m.Step([2]Input{{}, {Heavy: true}})
	}
	if m.Players[1].Charging || m.Players[1].Charge != 0 || m.Players[1].Damage != damagePerHit {
		t.Fatalf("hit should interrupt heavy charge: %+v", m.Players[1])
	}
}

func TestWalkingOffUpperPlatformStartsFalling(t *testing.T) {
	m := NewMatch(0)
	p := &m.Players[0]
	p.X, p.Y, p.Grounded = upperMaxX-runSpeed/2, upperY, true
	m.Step([2]Input{{Move: 1}})
	if p.Grounded || p.Y >= upperY {
		t.Fatalf("walking off the upper platform should start falling: %+v", p)
	}
}

func TestGroundDownCrouchesButAirDownFastFalls(t *testing.T) {
	m := NewMatch(0)
	m.Step([2]Input{{Down: true}, {}})
	if !m.Players[0].Crouching {
		t.Fatal("holding down on the ground should crouch")
	}
	m.Step([2]Input{{Jump: true}, {}})
	if m.Players[0].Crouching {
		t.Fatal("airborne player should not remain crouched")
	}
}

func TestLowerBlastZoneAllowsRecoveryUntilBelowMinusTenThousand(t *testing.T) {
	m := NewMatch(0)
	p := &m.Players[0]
	p.Y, p.Grounded = blastY, true
	m.Step([2]Input{})
	if p.Stocks != 3 {
		t.Fatal("standing on the lower blast-zone limit must not cause a KO")
	}
	p.Y = blastY - 1
	m.Step([2]Input{})
	if m.Players[0].Stocks != 2 {
		t.Fatal("crossing below the lower blast-zone limit must cause a KO")
	}
}

func TestSimultaneousHitsAndTimeout(t *testing.T) {
	m := NewMatch(0)
	m.Players[0].X, m.Players[1].X = 0, 1_000
	for i := 0; i <= startup; i++ {
		m.Step([2]Input{{Light: i == 0}, {Light: i == 0}})
	}
	if m.Players[0].Damage != damagePerHit || m.Players[1].Damage != damagePerHit {
		t.Fatal("simultaneous attacks must both connect")
	}

	m = NewMatch(0)
	m.Tick = MatchTicks - 1
	m.Players[0].Damage, m.Players[1].Damage = 10, 20
	m.Step([2]Input{})
	if !m.Done || m.Result.Winner == nil || *m.Result.Winner != 0 {
		t.Fatal("timeout should award the lower-damage player")
	}
}

func TestThreeMinuteMatchEndsAfterExactTickCount(t *testing.T) {
	m := NewMatch(0)
	for i := 0; i < MatchTicks; i++ {
		m.Step([2]Input{})
	}
	if m.Tick != MatchTicks || !m.Done || m.Result.Reason != "draw" {
		t.Fatalf("unexpected final state: %#v", m)
	}
}
