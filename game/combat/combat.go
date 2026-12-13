package combat

// Package combat contains the deterministic, transport-independent combat rules.
const (
	TicksPerSecond       = 60
	MatchTicks           = 10_800
	mainMinX             = -6_000
	mainMaxX             = 6_000
	upperMinX            = -1_000
	upperMaxX            = 1_000
	upperY               = 2_000
	blastX               = 10_000
	blastY               = -10_000
	runSpeed             = 225
	gravity              = 12
	fastFallGravity      = 24
	jumpSpeed            = 300
	defenseSpeed         = 300
	defenseTicks         = 4
	defenseCooldown      = 30
	startup              = 3
	active               = 2
	recovery             = 5
	heavyStartup         = 6
	heavyActive          = 2
	heavyRecovery        = 10
	maxCharge            = 60
	heavyBaseDamage      = 14
	damagePerHit         = 10
	hitstunTicks         = 6
	lightComboWindow     = 5
	lightKnockback       = 20
	heavyKnockback       = 300
	heavyChargeKnockback = 8
	knockbackPerDamage   = 5
	respawnInvulnerable  = 30
)

type Input struct {
	Move    int  `json:"move"`
	Jump    bool `json:"jump"`
	Down    bool `json:"down"`
	Defense bool `json:"defense"`
	Light   bool `json:"light"`
	Heavy   bool `json:"heavy"`
}

type hitbox struct{ minX, maxX, minY, maxY int }

var swordHitboxes = map[string]hitbox{
	"light-neutral-ground": {0, 1_050, -250, 1_000}, "light-neutral-air": {-800, 800, -800, 800},
	"light-side-ground": {0, 1_300, -350, 350}, "light-side-air": {0, 1_100, -500, 500},
	"light-down-ground": {-500, 500, -400, 150}, "light-down-air": {0, 850, -1_000, 0},
	"heavy-neutral-ground": {0, 1_200, -250, 1_400}, "heavy-neutral-air": {-1_050, 1_050, -1_050, 1_050},
	"heavy-side-ground": {0, 1_600, -450, 450}, "heavy-side-air": {0, 1_350, -650, 650},
	"heavy-down-ground": {-750, 750, -700, 200}, "heavy-down-air": {0, 1_000, -1_400, 0},
}

func swordVariant(in Input, grounded bool) string {
	direction := "neutral"
	if in.Down {
		direction = "down"
	} else if in.Move != 0 {
		direction = "side"
	}
	state := "air"
	if grounded {
		state = "ground"
	}
	return direction + "-" + state
}

func attackFacing(p Player, in Input) int {
	if in.Move != 0 {
		return in.Move
	}
	return p.Facing
}

func overlapsHitbox(a, target Player) bool {
	box := swordHitboxes[a.Attack+"-"+a.AttackVariant]
	dx := (target.X - a.X) * a.attackFacing
	dy := target.Y - a.Y
	return dx >= box.minX && dx <= box.maxX && dy >= box.minY && dy <= box.maxY
}

func startAttack(p *Player, kind string, in Input, tick int) {
	p.Attack, p.AttackVariant, p.AttackTick = kind, swordVariant(in, p.Grounded), 0
	p.attackStarted, p.attackHit, p.attackFacing = tick, false, attackFacing(*p, in)
}

type Result struct {
	Winner *int   `json:"winner"`
	Reason string `json:"reason"`
}

type Player struct {
	ID               int    `json:"id"`
	X                int    `json:"x"`
	Y                int    `json:"y"`
	Facing           int    `json:"facing"`
	Grounded         bool   `json:"grounded"`
	Jumps            int    `json:"jumps"`
	Stocks           int    `json:"stocks"`
	Damage           int    `json:"damage"`
	Defending        bool   `json:"defending"`
	Crouching        bool   `json:"crouching"`
	Charging         bool   `json:"charging"`
	Charge           int    `json:"charge"`
	Attack           string `json:"attack"`
	AttackVariant    string `json:"attackVariant,omitempty"`
	AttackTick       int    `json:"attackTick"`
	attackStarted    int
	attackFacing     int
	attackHit        bool
	attackDamage     int
	heavyChargeAt    int
	defenseUntil     int
	defenseReadyAt   int
	hitstunUntil     int
	invulnerableTo   int
	heldJump         bool
	heldDefense      bool
	heldLight        bool
	heldHeavy        bool
	comboStep        int
	comboWindowUntil int
	vx               int
	vy               int
}

type Match struct {
	Tick       int       `json:"tick"`
	LeftPlayer int       `json:"leftPlayer"`
	Players    [2]Player `json:"players"`
	Done       bool      `json:"done"`
	Result     *Result   `json:"result"`
}

func NewMatch(leftPlayer int) *Match {
	if leftPlayer != 0 && leftPlayer != 1 {
		leftPlayer = 0
	}
	return &Match{LeftPlayer: leftPlayer, Players: [2]Player{
		newPlayer(0, leftPlayer), newPlayer(1, leftPlayer),
	}}
}

func newPlayer(id, leftPlayer int) Player {
	if id == leftPlayer {
		return Player{ID: id, X: -3_000, Facing: 1, Grounded: true, Jumps: 2, Stocks: 3, attackStarted: -1, heavyChargeAt: -1}
	}
	return Player{ID: id, X: 3_000, Facing: -1, Grounded: true, Jumps: 2, Stocks: 3, attackStarted: -1, heavyChargeAt: -1}
}

func (p Player) inDefense(tick int) bool { return tick < p.defenseUntil }

func attackStartup(p Player) int {
	if p.Attack == "heavy" {
		return heavyStartup
	}
	return startup
}

func attackDuration(p Player) int {
	if p.Attack == "heavy" {
		return heavyStartup + heavyActive + heavyRecovery
	}
	return startup + active + recovery
}

func canAct(p Player, tick int) bool {
	locked := p.Charging || p.Attack != "" && tick < p.attackStarted+attackDuration(p)
	return !p.inDefense(tick) && tick >= p.hitstunUntil && !locked
}

func (m *Match) Step(inputs [2]Input) {
	if m.Done {
		return
	}
	t := m.Tick
	for i := range m.Players {
		p, in := &m.Players[i], inputs[i]
		if in.Move < -1 || in.Move > 1 {
			in.Move = 0
		}
		if in.Defense && !p.heldDefense && t >= p.defenseReadyAt && !p.inDefense(t) {
			p.attackStarted, p.attackHit, p.hitstunUntil = -1, false, t
			p.Attack, p.AttackVariant, p.AttackTick, p.Charging, p.Charge = "", "", 0, false, 0
			p.heavyChargeAt, p.comboStep, p.comboWindowUntil = -1, 0, 0
			p.defenseUntil, p.defenseReadyAt = t+defenseTicks, t+defenseCooldown
			p.vx = p.Facing * defenseSpeed
			if !p.Grounded {
				p.Jumps = 1
			}
		}
	}
	for i := range m.Players {
		p, in := &m.Players[i], inputs[i]
		if p.comboStep == 1 && t >= p.comboWindowUntil {
			p.comboStep = 0
		}
		comboInput := p.comboStep == 1 && p.Attack == "light" && t < p.comboWindowUntil && !p.Charging && !p.inDefense(t) && t >= p.hitstunUntil && in.Light && !p.heldLight
		if canAct(*p, t) && in.Jump && !p.heldJump && p.Jumps > 0 {
			p.Jumps--
			p.Grounded, p.vy = false, jumpSpeed
		}
		if p.Charging {
			if !in.Heavy {
				p.Charge = min(t-p.heavyChargeAt, maxCharge)
				p.Charging, p.heavyChargeAt = false, -1
				startAttack(p, "heavy", in, t)
				p.attackDamage = heavyBaseDamage + p.Charge/12
			} else {
				p.Charge = min(t-p.heavyChargeAt, maxCharge)
			}
		} else if comboInput {
			startAttack(p, "light", in, t)
			p.attackDamage, p.comboStep = damagePerHit, 2
		} else if canAct(*p, t) {
			if in.Heavy && !p.heldHeavy {
				p.Charging, p.heavyChargeAt, p.Charge = true, t, 0
			} else if in.Light && !p.heldLight {
				startAttack(p, "light", in, t)
				p.attackDamage, p.comboStep = damagePerHit, 0
			}
		}
	}
	for i := range m.Players {
		m.movePlayer(&m.Players[i], inputs[i], t)
	}
	m.resolveHits(t)
	m.checkKnockouts()
	for i, in := range inputs {
		p := &m.Players[i]
		p.heldJump, p.heldDefense, p.heldLight, p.heldHeavy = in.Jump, in.Defense, in.Light, in.Heavy
		if p.Attack != "" {
			p.AttackTick = t - p.attackStarted
			if p.AttackTick >= attackDuration(*p) {
				p.Attack, p.AttackVariant, p.AttackTick, p.Charge = "", "", 0, 0
				p.comboStep, p.comboWindowUntil = 0, 0
			}
		}
	}
	m.Tick++
	if !m.Done && m.Tick >= MatchTicks {
		m.resolveTimeout()
	}
}

func (m *Match) movePlayer(p *Player, in Input, t int) {
	defending := p.inDefense(t)
	if t >= p.hitstunUntil && in.Move != 0 {
		if defending {
			p.vx = p.Facing * defenseSpeed
		} else {
			p.vx, p.Facing = in.Move*runSpeed, in.Move
		}
	} else if t >= p.hitstunUntil && !defending {
		p.vx = 0
	}
	oldY := p.Y
	p.X += p.vx
	minX, maxX := mainMinX, mainMaxX
	if p.Y == upperY {
		minX, maxX = upperMinX, upperMaxX
	}
	if p.Grounded && (p.X < minX || p.X > maxX) {
		p.Grounded = false
	}
	if !p.Grounded {
		if in.Down {
			p.vy -= fastFallGravity
		} else {
			p.vy -= gravity
		}
		p.Y += p.vy
		if p.vy <= 0 {
			if oldY >= upperY && p.Y <= upperY && p.X >= upperMinX && p.X <= upperMaxX {
				p.Y, p.vy, p.Grounded, p.Jumps = upperY, 0, true, 2
			} else if oldY >= 0 && p.Y <= 0 && p.X >= mainMinX && p.X <= mainMaxX {
				p.Y, p.vy, p.Grounded, p.Jumps = 0, 0, true, 2
			}
		}
	}
	p.Defending = defending
	p.Crouching = p.Grounded && in.Down
}

func (m *Match) resolveHits(t int) {
	hits, launchers := [2]bool{}, [2]bool{}
	for i := range m.Players {
		a, target := m.Players[i], m.Players[1-i]
		elapsed := t - a.attackStarted
		attackActive := active
		if a.Attack == "heavy" {
			attackActive = heavyActive
		}
		if a.attackStarted < 0 || a.Attack == "" || a.attackHit || elapsed < attackStartup(a) || elapsed >= attackStartup(a)+attackActive || t < target.invulnerableTo || target.inDefense(t) || !overlapsHitbox(a, target) {
			continue
		}
		hits[i] = true
		launchers[i] = a.Attack == "light" && a.comboStep == 2
	}
	for i, hit := range hits {
		if !hit {
			continue
		}
		a, target := &m.Players[i], &m.Players[1-i]
		a.attackHit = true
		if a.Attack == "light" && a.comboStep == 0 {
			a.comboStep, a.comboWindowUntil = 1, t+1+lightComboWindow
		}
		damage := a.attackDamage
		if damage == 0 {
			damage = damagePerHit
		}
		target.Damage += damage
		target.Charging, target.Charge, target.heavyChargeAt = false, 0, -1
		target.comboStep, target.comboWindowUntil = 0, 0
		target.hitstunUntil = t + 1 + hitstunTicks
		baseKnockback := lightKnockback
		if a.Attack == "heavy" {
			baseKnockback = heavyKnockback + a.Charge*heavyChargeKnockback
		}
		push := baseKnockback + target.Damage*knockbackPerDamage
		target.vx = a.attackFacing * push
		launchSpeed := jumpSpeed / 2
		if launchers[i] {
			launchSpeed = jumpSpeed
		}
		target.vy, target.Grounded = launchSpeed, false
	}
}

func (m *Match) checkKnockouts() {
	var out [2]bool
	for i, p := range m.Players {
		out[i] = abs(p.X) > blastX || p.Y < blastY
	}
	if !out[0] && !out[1] {
		return
	}
	for i := range m.Players {
		if out[i] {
			m.Players[i].Stocks--
		}
	}
	if m.Players[0].Stocks == 0 || m.Players[1].Stocks == 0 {
		if m.Players[0].Stocks == m.Players[1].Stocks {
			m.finish(nil, "draw")
		} else if m.Players[0].Stocks > m.Players[1].Stocks {
			w := 0
			m.finish(&w, "stocks")
		} else {
			w := 1
			m.finish(&w, "stocks")
		}
		return
	}
	for i := range m.Players {
		if out[i] {
			stocks := m.Players[i].Stocks
			m.Players[i] = newPlayer(i, m.LeftPlayer)
			m.Players[i].Stocks = stocks
			m.Players[i].invulnerableTo = m.Tick + 1 + respawnInvulnerable
		}
	}
}

func (m *Match) resolveTimeout() {
	a, b := m.Players[0], m.Players[1]
	if a.Stocks != b.Stocks {
		if a.Stocks > b.Stocks {
			w := 0
			m.finish(&w, "time")
		} else {
			w := 1
			m.finish(&w, "time")
		}
		return
	}
	if a.Damage != b.Damage {
		if a.Damage < b.Damage {
			w := 0
			m.finish(&w, "time")
		} else {
			w := 1
			m.finish(&w, "time")
		}
		return
	}
	m.finish(nil, "draw")
}

func (m *Match) finish(winner *int, reason string) {
	m.Done, m.Result = true, &Result{Winner: winner, Reason: reason}
}
func abs(n int) int {
	if n < 0 {
		return -n
	}
	return n
}
