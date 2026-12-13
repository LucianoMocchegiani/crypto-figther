import assert from "node:assert/strict";
import test from "node:test";

import { createMatch, LAB, replay, step } from "./combat.mjs";

const empty = () => [{}, {}];

test("replaying the same inputs and initial side gives the same state", () => {
  const frames = Array.from({ length: 24 }, () => empty());
  frames[0][0] = { jump: true };
  frames[2][0] = { jump: false, light: true };
  frames[5][1] = { defense: true };
  assert.deepEqual(replay(frames, 1), replay(frames, 1));
});

test("air defense restores the air jump without landing or resetting its cooldown", () => {
  const match = createMatch();
  step(match, [{ jump: true }, {}]);
  step(match, [{}, {}]);
  step(match, [{ jump: true }, {}]);
  assert.equal(match.players[0].jumps, 0);
  assert.equal(match.players[0].grounded, false);

  step(match, [{ defense: true }, {}]);
  assert.equal(match.players[0].jumps, 1);
  assert.equal(match.players[0].grounded, false);
  assert.equal(match.players[0].defenseReadyAt, 3 + LAB.defenseCooldown);

  for (let tick = 0; tick < LAB.defenseTicks - 1; tick++) step(match, empty());
  step(match, [{ jump: true }, {}]);
  assert.equal(match.players[0].jumps, 0);
});

test("defense cancels hitstun", () => {
  const match = createMatch();
  match.players[0].hitstunUntil = 10;
  step(match, [{ defense: true }, {}]);
  assert.equal(match.players[0].hitstunUntil, 0);
});

test("the upper platform catches falls from above but not jumps from below", () => {
  const falling = createMatch();
  Object.assign(falling.players[0], { x: 0, y: 2_010, vy: -20, grounded: false });
  step(falling);
  assert.equal(falling.players[0].y, LAB.upperPlatform.y);
  assert.equal(falling.players[0].grounded, true);

  const rising = createMatch();
  Object.assign(rising.players[0], { x: 0, y: 1_900, vy: 100, grounded: false });
  step(rising);
  step(rising);
  assert.ok(rising.players[0].y > LAB.upperPlatform.y);
  assert.equal(rising.players[0].grounded, false);
});

test("walking off the upper platform starts falling", () => {
  const match = createMatch();
  Object.assign(match.players[0], { x: LAB.upperPlatform.maxX - LAB.runSpeed / 2, y: LAB.upperPlatform.y, grounded: true });
  step(match, [{ move: 1 }, {}]);
  assert.equal(match.players[0].grounded, false);
  assert.ok(match.players[0].y < LAB.upperPlatform.y);
});

test("a sword light attack connects after startup", () => {
  const match = createMatch();
  Object.assign(match.players[0], { x: 0, facing: 1 });
  Object.assign(match.players[1], { x: 1_000, facing: -1 });
  step(match, [{ light: true }, {}]);
  for (let tick = 1; tick <= LAB.startup; tick++) step(match, empty());
  assert.equal(match.players[1].damage, LAB.damagePerHit);
  assert.equal(match.players[1].hitstunUntil, LAB.startup + 1 + LAB.hitstunTicks);
});

test("a confirmed light opens a five-tick window for one follow-up that can connect", () => {
  const match = createMatch();
  Object.assign(match.players[0], { x: 0 });
  Object.assign(match.players[1], { x: 300 });
  step(match, [{ light: true }, {}]);
  for (let tick = 1; tick <= LAB.startup; tick++) step(match, empty());
  assert.equal(match.players[1].damage, LAB.damagePerHit);
  assert.equal(match.players[1].vy, LAB.jumpSpeed / 2);
  assert.equal(match.players[0].comboStep, 1);

  step(match, [{ light: true }, {}]);
  assert.equal(match.players[0].attackStarted, LAB.startup + 1);
  assert.equal(match.players[0].comboStep, 2);
  for (let tick = 0; tick < LAB.startup; tick++) step(match, empty());
  assert.equal(match.players[1].damage, LAB.damagePerHit * 2);
  assert.equal(match.players[1].vy, LAB.jumpSpeed, "the combo follow-up launches upward");
  step(match, [{ light: true }, {}]);
  assert.equal(match.players[0].attackStarted, LAB.startup + 1);
  assert.equal(match.players[0].comboStep, 2);
});

test("a whiff cannot combo, and defense escapes a confirmed follow-up", () => {
  const miss = createMatch();
  miss.players[1].x = 3_000;
  step(miss, [{ light: true }, {}]);
  for (let tick = 1; tick <= LAB.startup; tick++) step(miss, empty());
  step(miss, [{ light: true }, {}]);
  assert.equal(miss.players[0].attackStarted, 0);

  const expired = createMatch();
  Object.assign(expired.players[0], { x: 0 });
  Object.assign(expired.players[1], { x: 300 });
  step(expired, [{ light: true }, {}]);
  for (let tick = 1; tick <= LAB.startup; tick++) step(expired, empty());
  for (let tick = 0; tick < LAB.lightComboWindow; tick++) step(expired, empty());
  step(expired, [{ light: true }, {}]);
  assert.equal(expired.players[0].attackStarted, 0);

  const match = createMatch();
  Object.assign(match.players[0], { x: 0 });
  Object.assign(match.players[1], { x: 300 });
  step(match, [{ light: true }, {}]);
  for (let tick = 1; tick <= LAB.startup; tick++) step(match, empty());
  step(match, [{ light: true }, { defense: true }]);
  for (let tick = 0; tick < LAB.startup; tick++) step(match, empty());
  assert.equal(match.players[1].damage, LAB.damagePerHit);
});

test("sword direction selection prioritizes down and variants use distinct hitboxes", () => {
  const selected = createMatch();
  selected.players[0].grounded = false;
  step(selected, [{ light: true, move: -1, down: true }, {}]);
  assert.equal(selected.players[0].attackVariant, "down-air");
  assert.equal(selected.players[0].attackFacing, -1);

  const attackAtRange = (move) => {
    const match = createMatch();
    Object.assign(match.players[0], { x: 0, facing: 1 });
    Object.assign(match.players[1], { x: 1_400, facing: -1 });
    step(match, [{ light: true, move }, {}]);
    for (let tick = 1; tick <= LAB.startup; tick++) step(match, empty());
    return match.players[1].damage;
  };
  assert.equal(attackAtRange(0), 0, "neutral attack should have shorter reach");
  assert.equal(attackAtRange(1), LAB.damagePerHit, "side attack should reach farther");
});

test("heavy charges on press, executes on release, and scales damage and push", () => {
  const match = createMatch();
  Object.assign(match.players[0], { x: 0 });
  Object.assign(match.players[1], { x: 1_000, facing: -1 });
  for (let tick = 0; tick < 24; tick++) step(match, [{ heavy: true }, {}]);
  assert.equal(match.players[0].charging, true);
  assert.equal(match.players[0].charge, 23);

  step(match, empty());
  assert.equal(match.players[0].attack, "heavy");
  assert.equal(match.players[0].attackVariant, "neutral-ground");
  assert.equal(match.players[0].charge, 24);
  for (let tick = 0; tick < LAB.heavyStartup; tick++) step(match, empty());
  assert.equal(match.players[1].damage, LAB.heavyBaseDamage + 2);
  assert.equal(match.players[1].vx, LAB.heavyKnockback + match.players[1].damage * LAB.knockbackPerDamage + 24 * LAB.heavyChargeKnockback);
});

test("charged heavy knockback scales with charge", () => {
  const knockbackAtCharge = (charge) => {
    const match = createMatch();
    Object.assign(match.players[0], { x: 0, charging: true, heavyChargeAt: 0 });
    Object.assign(match.players[1], { x: 1_000, facing: -1 });
    match.tick = charge;
    step(match, empty());
    for (let tick = 0; tick < LAB.heavyStartup; tick++) step(match, empty());
    return match.players[1].vx;
  };
  assert.equal(knockbackAtCharge(24) - knockbackAtCharge(0), 24 / 12 * LAB.knockbackPerDamage + 24 * LAB.heavyChargeKnockback);
  assert.equal(knockbackAtCharge(LAB.maxCharge) - knockbackAtCharge(0), Math.floor(LAB.maxCharge / 12) * LAB.knockbackPerDamage + LAB.maxCharge * LAB.heavyChargeKnockback);

  const light = createMatch();
  Object.assign(light.players[0], { x: 0 });
  Object.assign(light.players[1], { x: 300 });
  step(light, [{ light: true }, {}]);
  for (let tick = 0; tick <= LAB.startup; tick++) step(light, empty());
  assert.ok(knockbackAtCharge(LAB.maxCharge) > light.players[1].vx * 5, "full charge should push far more than a light");
});

test("more accumulated damage makes the target more vulnerable to knockback", () => {
  const knockbackAtDamage = (damage) => {
    const match = createMatch();
    Object.assign(match.players[0], { x: 0 });
    Object.assign(match.players[1], { x: 300, damage });
    step(match, [{ light: true }, {}]);
    for (let tick = 0; tick <= LAB.startup; tick++) step(match, empty());
    return match.players[1].vx;
  };
  assert.equal(knockbackAtDamage(20) - knockbackAtDamage(0), 20 * LAB.knockbackPerDamage);
});

test("both attacks that connect on the same tick are applied", () => {
  const match = createMatch();
  Object.assign(match.players[0], { x: 0, facing: 1 });
  Object.assign(match.players[1], { x: 1_000, facing: -1 });
  step(match, [{ light: true }, { light: true }]);
  for (let tick = 1; tick <= LAB.startup; tick++) step(match, empty());
  assert.deepEqual(match.players.map(({ damage }) => damage), [LAB.damagePerHit, LAB.damagePerHit]);
});

test("defense on an active tick avoids the hit", () => {
  const match = createMatch();
  Object.assign(match.players[0], { x: 0, facing: 1 });
  Object.assign(match.players[1], { x: 1_000, facing: -1 });
  step(match, [{ light: true }, {}]);
  for (let tick = 1; tick < LAB.startup; tick++) step(match, empty());
  step(match, [{}, { defense: true }]);
  assert.equal(match.players[1].damage, 0);
});

test("a KO consumes one stock and respawns in the assigned zone", () => {
  const match = createMatch(1);
  match.players[1].x = LAB.blastX + 1;
  step(match);
  assert.equal(match.players[1].stocks, 2);
  assert.equal(match.players[1].damage, 0);
  assert.equal(match.players[1].x, -3_000);
  assert.ok(match.players[1].invulnerableUntil > match.tick);
});

test("the lower blast zone allows recovery until the player falls below -10,000", () => {
  const match = createMatch();
  Object.assign(match.players[0], { y: LAB.blastY, grounded: true });
  step(match);
  assert.equal(match.players[0].stocks, 3);

  match.players[0].y = LAB.blastY - 1;
  step(match);
  assert.equal(match.players[0].stocks, 2);
});

test("simultaneous loss of the final stock is a draw", () => {
  const match = createMatch();
  for (const player of match.players) {
    player.stocks = 1;
    player.x = LAB.blastX + 1;
  }
  step(match);
  assert.deepEqual(match.result, { winner: null, reason: "draw" });
});

test("timeout prefers stocks, then lower damage", () => {
  const stocks = createMatch();
  stocks.tick = LAB.matchTicks - 1;
  stocks.players[0].stocks = 3;
  stocks.players[1].stocks = 2;
  step(stocks);
  assert.deepEqual(stocks.result, { winner: 0, reason: "time" });

  const damage = createMatch();
  damage.tick = LAB.matchTicks - 1;
  damage.players[0].damage = 10;
  damage.players[1].damage = 20;
  step(damage);
  assert.deepEqual(damage.result, { winner: 0, reason: "time" });
});

test("three minutes resolve after exactly 10,800 ticks", () => {
  const match = createMatch();
  for (let i = 0; i < LAB.matchTicks; i++) step(match);
  assert.equal(match.tick, 10_800);
  assert.deepEqual(match.result, { winner: null, reason: "draw" });
});

test("invalid movement input is rejected", () => {
  assert.throws(() => step(createMatch(), [{ move: 2 }, {}]), /move must be/);
});
