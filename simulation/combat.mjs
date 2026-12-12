// Laboratory-only deterministic reference simulation; these numbers are not protocol constants.
export const LAB = Object.freeze({
  scale: 1_000,
  ticksPerSecond: 60,
  matchTicks: 10_800,
  mainPlatform: { minX: -6_000, maxX: 6_000, y: 0 },
  upperPlatform: { minX: -1_000, maxX: 1_000, y: 2_000 },
  blastX: 10_000,
  blastY: -5_000,
  runSpeed: 240,
  gravity: 12,
  fastFallGravity: 24,
  jumpSpeed: 300,
  defenseSpeed: 300,
  defenseTicks: 4,
  defenseCooldown: 30,
  startup: 3,
  active: 2,
  recovery: 5,
  attackReach: 1_300,
  attackHeight: 1_000,
  damagePerHit: 10,
  hitstunTicks: 6,
  knockback: 120,
  knockbackPerDamage: 5,
  respawnInvulnerability: 30,
});

const EMPTY_INPUT = Object.freeze({});
const PLATFORMS = [LAB.upperPlatform, LAB.mainPlatform];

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
    attackStarted: null,
    attackHit: false,
    defenseUntil: 0,
    defenseReadyAt: 0,
    hitstunUntil: 0,
    invulnerableUntil: 0,
    held: { jump: false, defense: false, light: false },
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
    };
    if (!Number.isInteger(input.move) || input.move < -1 || input.move > 1) throw new RangeError("move must be -1, 0, or 1");
    for (const key of ["jump", "down", "defense", "light"]) {
      if (typeof input[key] !== "boolean") throw new TypeError(`${key} must be boolean`);
    }
    return input;
  });
}

function activeDefense(player, tick) {
  return tick < player.defenseUntil;
}

function canStartAction(player, tick) {
  const attackLocked = player.attackStarted !== null
    && tick < player.attackStarted + LAB.startup + LAB.active + LAB.recovery;
  return !activeDefense(player, tick) && tick >= player.hitstunUntil && !attackLocked;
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

  if (player.grounded && (player.x < LAB.mainPlatform.minX || player.x > LAB.mainPlatform.maxX)) {
    player.grounded = false;
  }
  const oldY = player.y;
  player.x += player.vx;
  if (!player.grounded) {
    player.vy -= input.down ? LAB.fastFallGravity : LAB.gravity;
    player.y += player.vy;
    land(player, oldY);
  }
}

function inFront(attacker, target) {
  const delta = target.x - attacker.x;
  return delta * attacker.facing > 0 && Math.abs(delta) <= LAB.attackReach
    && Math.abs(target.y - attacker.y) <= LAB.attackHeight;
}

function resolveHits(players, tick) {
  const hits = [];
  for (const attacker of players) {
    if (attacker.attackStarted === null || attacker.attackHit) continue;
    const elapsed = tick - attacker.attackStarted;
    if (elapsed < LAB.startup || elapsed >= LAB.startup + LAB.active) continue;
    const target = players[1 - attacker.id];
    if (tick < target.invulnerableUntil || activeDefense(target, tick) || !inFront(attacker, target)) continue;
    hits.push({ attacker, target });
  }

  for (const { attacker, target } of hits) {
    attacker.attackHit = true;
    target.damage += LAB.damagePerHit;
    target.hitstunUntil = tick + 1 + LAB.hitstunTicks;
    target.vx = attacker.facing * (LAB.knockback + target.damage * LAB.knockbackPerDamage);
    target.vy = LAB.jumpSpeed / 2;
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
      player.attackStarted = null;
      player.attackHit = false;
      player.hitstunUntil = tick;
      player.defenseUntil = tick + LAB.defenseTicks;
      player.defenseReadyAt = tick + LAB.defenseCooldown;
      player.vx = player.facing * LAB.defenseSpeed;
      if (!player.grounded) player.jumps = 1;
    }
  }

  // Then process jumps and a single neutral sword light attack.
  for (const [index, player] of match.players.entries()) {
    const input = inputs[index];
    const canAct = canStartAction(player, tick);
    if (canAct && input.jump && !player.held.jump && player.jumps > 0) {
      player.jumps--;
      player.grounded = false;
      player.vy = LAB.jumpSpeed;
    }
    if (canAct && input.light && !player.held.light) {
      player.attackStarted = tick;
      player.attackHit = false;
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
    };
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
