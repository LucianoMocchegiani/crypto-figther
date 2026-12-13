// Laboratory-only deterministic reference simulation; these numbers are not protocol constants.
export const LAB = Object.freeze({
  scale: 1_000,
  ticksPerSecond: 60,
  matchTicks: 10_800,
  mainPlatform: { minX: -6_000, maxX: 6_000, y: 0 },
  upperPlatform: { minX: -1_000, maxX: 1_000, y: 2_000 },
  blastX: 10_000,
  blastY: -10_000,
  runSpeed: 225,
  gravity: 12,
  fastFallGravity: 24,
  jumpSpeed: 300,
  defenseSpeed: 300,
  defenseTicks: 4,
  defenseCooldown: 30,
  startup: 3,
  active: 2,
  recovery: 5,
  heavyStartup: 6,
  heavyActive: 2,
  heavyRecovery: 10,
  maxCharge: 60,
  heavyBaseDamage: 14,
  damagePerHit: 10,
  hitstunTicks: 6,
  lightComboWindow: 5,
  lightKnockback: 20,
  heavyKnockback: 300,
  heavyChargeKnockback: 8,
  knockbackPerDamage: 5,
  respawnInvulnerability: 30,
});

const EMPTY_INPUT = Object.freeze({});
const PLATFORMS = [LAB.upperPlatform, LAB.mainPlatform];
const SWORD_HITBOXES = Object.freeze({
  "light-neutral-ground": [0, 1_050, -250, 1_000], "light-neutral-air": [-800, 800, -800, 800],
  "light-side-ground": [0, 1_300, -350, 350], "light-side-air": [0, 1_100, -500, 500],
  "light-down-ground": [-500, 500, -400, 150], "light-down-air": [0, 850, -1_000, 0],
  "heavy-neutral-ground": [0, 1_200, -250, 1_400], "heavy-neutral-air": [-1_050, 1_050, -1_050, 1_050],
  "heavy-side-ground": [0, 1_600, -450, 450], "heavy-side-air": [0, 1_350, -650, 650],
  "heavy-down-ground": [-750, 750, -700, 200], "heavy-down-air": [0, 1_000, -1_400, 0],
});

function swordVariant(input, grounded) {
  const direction = input.down ? "down" : input.move !== 0 ? "side" : "neutral";
  return `${direction}-${grounded ? "ground" : "air"}`;
}

function startAttack(player, kind, input, tick) {
  player.attack = kind;
  player.attackVariant = swordVariant(input, player.grounded);
  player.attackFacing = input.move || player.facing;
  player.attackStarted = tick;
  player.attackHit = false;
  player.attackDamage = kind === "heavy" ? LAB.heavyBaseDamage + Math.floor(player.charge / 12) : LAB.damagePerHit;
}

function attackStartup(player) {
  return player.attack === "heavy" ? LAB.heavyStartup : LAB.startup;
}

function attackDuration(player) {
  return attackStartup(player) + (player.attack === "heavy" ? LAB.heavyActive + LAB.heavyRecovery : LAB.active + LAB.recovery);
}


function createPlayer(id, leftPlayer) {
  const isLeft = id === leftPlayer;
  return {
    id,
    x: isLeft ? -3_000 : 3_000,
    y: 0,
    vx: 0,
    vy: 0,
    facing: isLeft ? 1 : -1,
    grounded: true,
    jumps: 2,
    stocks: 3,
    damage: 0,
    attack: "",
    attackVariant: "",
    attackFacing: isLeft ? 1 : -1,
    attackStarted: null,
    attackHit: false,
    attackDamage: 0,
    charging: false,
    charge: 0,
    heavyChargeAt: null,
    defenseUntil: 0,
    defenseReadyAt: 0,
    hitstunUntil: 0,
    comboStep: 0,
    comboWindowUntil: 0,
    invulnerableUntil: 0,
    held: { jump: false, defense: false, light: false, heavy: false },
  };
}

export function createMatch(leftPlayer = 0) {
  if (leftPlayer !== 0 && leftPlayer !== 1) throw new RangeError("leftPlayer must be 0 or 1");
  return {
    tick: 0,
    leftPlayer,
    players: [createPlayer(0, leftPlayer), createPlayer(1, leftPlayer)],
    done: false,
    result: null,
  };
}

function normalizeInputs(inputs) {
  if (!Array.isArray(inputs) || inputs.length !== 2) throw new TypeError("expected inputs for both players");
  return inputs.map((raw) => {
    if (raw == null) raw = EMPTY_INPUT;
    if (typeof raw !== "object" || Array.isArray(raw)) throw new TypeError("player input must be an object");
    const input = {
      move: raw.move ?? 0,
      jump: raw.jump ?? false,
      down: raw.down ?? false,
      defense: raw.defense ?? false,
      light: raw.light ?? false,
      heavy: raw.heavy ?? false,
    };
    if (!Number.isInteger(input.move) || input.move < -1 || input.move > 1) throw new RangeError("move must be -1, 0, or 1");
    for (const key of ["jump", "down", "defense", "light", "heavy"]) {
      if (typeof input[key] !== "boolean") throw new TypeError(`${key} must be boolean`);
    }
    return input;
  });
}

function activeDefense(player, tick) {
  return tick < player.defenseUntil;
}

function canStartAction(player, tick) {
  const attackLocked = player.attackStarted !== null && tick < player.attackStarted + attackDuration(player);
  return !player.charging && !activeDefense(player, tick) && tick >= player.hitstunUntil && !attackLocked;
}

function land(player, oldY) {
  if (player.vy > 0) return;
  const platform = PLATFORMS.find(({ minX, maxX, y }) =>
    oldY >= y && player.y <= y && player.x >= minX && player.x <= maxX,
  );
  if (platform) {
    player.y = platform.y;
    player.vy = 0;
    player.grounded = true;
    player.jumps = 2;
  }
}

function movePlayer(player, input, tick) {
  const inHitstun = tick < player.hitstunUntil;
  const inDefense = activeDefense(player, tick);
  if (!inHitstun && input.move !== 0) {
    player.vx = inDefense ? player.facing * LAB.defenseSpeed : input.move * LAB.runSpeed;
    if (!inDefense) player.facing = input.move;
  } else if (!inHitstun && !inDefense) {
    player.vx = 0;
  }

  const oldY = player.y;
  player.x += player.vx;
  const { minX, maxX } = player.y === LAB.upperPlatform.y ? LAB.upperPlatform : LAB.mainPlatform;
  if (player.grounded && (player.x < minX || player.x > maxX)) player.grounded = false;
  if (!player.grounded) {
    player.vy -= input.down ? LAB.fastFallGravity : LAB.gravity;
    player.y += player.vy;
    land(player, oldY);
  }
}

function overlapsHitbox(attacker, target) {
  const [minX, maxX, minY, maxY] = SWORD_HITBOXES[`${attacker.attack}-${attacker.attackVariant}`];
  const dx = (target.x - attacker.x) * attacker.attackFacing;
  const dy = target.y - attacker.y;
  return dx >= minX && dx <= maxX && dy >= minY && dy <= maxY;
}

function resolveHits(players, tick) {
  const hits = [];
  for (const attacker of players) {
    if (attacker.attackStarted === null || attacker.attackHit) continue;
    const elapsed = tick - attacker.attackStarted;
    if (elapsed < attackStartup(attacker) || elapsed >= attackStartup(attacker) + (attacker.attack === "heavy" ? LAB.heavyActive : LAB.active)) continue;
    const target = players[1 - attacker.id];
    if (tick < target.invulnerableUntil || activeDefense(target, tick) || !overlapsHitbox(attacker, target)) continue;
    hits.push({ attacker, target, launcher: attacker.attack === "light" && attacker.comboStep === 2 });
  }

  for (const { attacker, target, launcher } of hits) {
    attacker.attackHit = true;
    if (attacker.attack === "light" && attacker.comboStep === 0) {
      attacker.comboStep = 1;
      attacker.comboWindowUntil = tick + 1 + LAB.lightComboWindow;
    }
    target.comboStep = 0;
    target.comboWindowUntil = 0;
    target.damage += attacker.attackDamage;
    target.charging = false;
    target.charge = 0;
    target.heavyChargeAt = null;
    target.hitstunUntil = tick + 1 + LAB.hitstunTicks;
    const baseKnockback = attacker.attack === "heavy"
      ? LAB.heavyKnockback + attacker.charge * LAB.heavyChargeKnockback
      : LAB.lightKnockback;
    const push = baseKnockback + target.damage * LAB.knockbackPerDamage;
    target.vx = attacker.attackFacing * push;
    target.vy = attacker.attack === "light" && attacker.comboStep === 2
      ? LAB.jumpSpeed
      : LAB.jumpSpeed / 2;
    target.grounded = false;
  }
}

function respawn(player, leftPlayer, tick) {
  const fresh = createPlayer(player.id, leftPlayer);
  fresh.stocks = player.stocks;
  fresh.invulnerableUntil = tick + 1 + LAB.respawnInvulnerability;
  return fresh;
}

function checkKnockouts(match) {
  const knockedOut = match.players.filter((player) =>
    Math.abs(player.x) > LAB.blastX || player.y < LAB.blastY,
  );
  if (knockedOut.length === 0) return;

  for (const player of knockedOut) player.stocks--;
  if (match.players.some((player) => player.stocks === 0)) {
    const [a, b] = match.players;
    match.done = true;
    match.result = a.stocks === b.stocks
      ? { winner: null, reason: "draw" }
      : { winner: a.stocks > b.stocks ? a.id : b.id, reason: "stocks" };
    return;
  }
  for (const player of knockedOut) {
    match.players[player.id] = respawn(player, match.leftPlayer, match.tick);
  }
}

function resolveTimeout(match) {
  const [a, b] = match.players;
  match.done = true;
  match.result = a.stocks !== b.stocks
    ? { winner: a.stocks > b.stocks ? a.id : b.id, reason: "time" }
    : a.damage !== b.damage
      ? { winner: a.damage < b.damage ? a.id : b.id, reason: "time" }
      : { winner: null, reason: "draw" };
}

export function step(match, rawInputs = [EMPTY_INPUT, EMPTY_INPUT]) {
  if (match.done) return match;
  const inputs = normalizeInputs(rawInputs);
  const tick = match.tick;

  // Defense is resolved first and protects against hits later in this same tick.
  for (const [index, player] of match.players.entries()) {
    const input = inputs[index];
    if (input.defense && !player.held.defense && tick >= player.defenseReadyAt && !activeDefense(player, tick)) {
      player.attack = "";
      player.attackVariant = "";
      player.attackStarted = null;
      player.attackHit = false;
      player.charging = false;
      player.charge = 0;
      player.heavyChargeAt = null;
      player.hitstunUntil = tick;
      player.comboStep = 0;
      player.comboWindowUntil = 0;
      player.defenseUntil = tick + LAB.defenseTicks;
      player.defenseReadyAt = tick + LAB.defenseCooldown;
      player.vx = player.facing * LAB.defenseSpeed;
      if (!player.grounded) player.jumps = 1;
    }
  }

  // Process directional sword attacks and charged heavies after defense.
  for (const [index, player] of match.players.entries()) {
    const input = inputs[index];
    if (player.comboStep === 1 && tick >= player.comboWindowUntil) player.comboStep = 0;
    const comboInput = player.comboStep === 1 && player.attack === "light"
      && tick < player.comboWindowUntil && !player.charging && !activeDefense(player, tick)
      && tick >= player.hitstunUntil && input.light && !player.held.light;
    const canAct = canStartAction(player, tick);
    if (canAct && input.jump && !player.held.jump && player.jumps > 0) {
      player.jumps--;
      player.grounded = false;
      player.vy = LAB.jumpSpeed;
    }
    if (player.charging) {
      if (!input.heavy) {
        player.charge = Math.min(tick - player.heavyChargeAt, LAB.maxCharge);
        player.charging = false;
        player.heavyChargeAt = null;
        startAttack(player, "heavy", input, tick);
      } else {
        player.charge = Math.min(tick - player.heavyChargeAt, LAB.maxCharge);
      }
    } else if (comboInput) {
      startAttack(player, "light", input, tick);
      player.comboStep = 2;
    } else if (canAct) {
      if (input.heavy && !player.held.heavy) {
        player.charging = true;
        player.heavyChargeAt = tick;
        player.charge = 0;
      } else if (input.light && !player.held.light) {
        startAttack(player, "light", input, tick);
        player.comboStep = 0;
      }
    }
  }

  match.players.forEach((player, index) => movePlayer(player, inputs[index], tick));
  resolveHits(match.players, tick);
  checkKnockouts(match);

  for (const [index, player] of match.players.entries()) {
    player.held = {
      jump: inputs[index].jump,
      defense: inputs[index].defense,
      light: inputs[index].light,
      heavy: inputs[index].heavy,
    };
    if (player.attackStarted !== null && tick - player.attackStarted >= attackDuration(player)) {
      player.attack = "";
      player.attackVariant = "";
      player.attackStarted = null;
      player.charge = 0;
      player.comboStep = 0;
      player.comboWindowUntil = 0;
    }
  }
  match.tick++;
  if (!match.done && match.tick >= LAB.matchTicks) resolveTimeout(match);
  return match;
}

export function replay(frames, leftPlayer = 0) {
  if (!Array.isArray(frames)) throw new TypeError("frames must be an array");
  const match = createMatch(leftPlayer);
  for (const frame of frames) {
    step(match, frame);
    if (match.done) break;
  }
  return match;
}
