import { clamp, clamp01, dist2 } from '../util/math.js';
import { WORLD_CONFIG } from '../world/config.js';
import { biomeOfIndex } from '../world/biomes.js';
import { addItem, removeItem, totalMass } from '../items/inventory.js';
import { RECIPES, craft } from '../items/crafting.js';
import { BLUEPRINTS, canBuild, placeStructure, blockingAt } from '../items/building.js';
import { ITEMS } from '../items/items.js';

// Capa de acciones: Digital Earth valida cada orden de un cerebro externo y
// calcula sus consecuencias físicas y biológicas.
//
// REGLA FUNDAMENTAL: sin cerebro conectado no se acepta ninguna orden.
// El cuerpo sigue vivo (respira, digiere, suda), pero no decide nada.

export const REJECT = {
  NO_BRAIN: 'no_brain_connected',
  DEAD: 'organism_dead',
  UNCONSCIOUS: 'unconscious',
  BUSY: 'action_in_progress',
  NOT_FOUND: 'target_not_found',
  OUT_OF_REACH: 'out_of_reach',
  NO_ITEM: 'item_not_available',
  NO_CAPABILITY: 'capability_missing',
  NO_RESOURCES: 'resources_missing',
  UNKNOWN: 'unknown_action',
  IMPOSSIBLE: 'physically_impossible',
};

const ok = (extra = {}) => ({ ok: true, ...extra });
const reject = (reason, detail = null) => ({ ok: false, reason, detail });

// --- Validación previa ---------------------------------------------------

export function canAct(human, internal = false) {
  if (!human.life.alive) return reject(REJECT.DEAD);
  // Las órdenes EXTERNAS exigen un cerebro conectado. El instinto interno
  // (internal=true) puede mover el cuerpo sin cerebro, pero el cuerpo sigue
  // sujeto a la misma física y validación.
  if (human.cognition.connected !== true && !internal) return reject(REJECT.NO_BRAIN);
  if (human.autonomic.consciousness < 0.25) return reject(REJECT.UNCONSCIOUS);
  return null;
}

function facingTo(human, x, y) {
  human.position.facing = Math.atan2(y - human.position.y, x - human.position.x);
}

function distanceToTarget(human, x, y) {
  return dist2(human.position.x, human.position.y, x, y);
}

// --- Órdenes -------------------------------------------------------------

export function validateCommand(human, world, cmd, opts = {}) {
  const c = canAct(human, opts.internal === true);
  if (c) return c;
  if (!cmd || typeof cmd !== 'object' || !cmd.type) return reject(REJECT.UNKNOWN);

  if (human.action && !opts.replace) return reject(REJECT.BUSY, human.action.type);

  switch (cmd.type) {
    case 'move': {
      if (!human.anatomy.skeleton.joints.hips || human.anatomy.skeleton.joints.hips < 0.3) {
        return reject(REJECT.NO_CAPABILITY, 'cannot_walk');
      }
      const dx = Number(cmd.dx ?? 0);
      const dy = Number(cmd.dy ?? 0);
      if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) return reject(REJECT.IMPOSSIBLE);
      const minutes = clamp(Number(cmd.minutes ?? 5), 1, 240);
      return ok({ action: { type: 'move', dx, dy, minutes, ticksLeft: minutes } });
    }

    case 'turn': {
      const angle = Number(cmd.angle);
      if (!Number.isFinite(angle)) return reject(REJECT.IMPOSSIBLE);
      return ok({ action: { type: 'turn', angle, ticksLeft: 1 } });
    }

    case 'drink': {
      const src = resolveWaterSource(human, world, cmd);
      if (!src) return reject(REJECT.NOT_FOUND, 'no_water_source');
      if (src.distance > 2.2) return reject(REJECT.OUT_OF_REACH, `distance_${src.distance.toFixed(1)}`);
      return ok({ action: { type: 'drink', target: src, ticksLeft: 6 } });
    }

    case 'eat': {
      const item = cmd.item ?? null;
      const inv = human.inventory.items;
      const found = item ? inv.find((it) => it.id === item) : inv.find((it) => (ITEMS[it.id]?.nutritionKj ?? 0) > 0);
      if (found) {
        return ok({ action: { type: 'eat', source: 'inventory', itemId: found.id, ticksLeft: 8 } });
      }
      // Comer del mundo: planta o animal cercano.
      const target = resolveFoodSource(human, world, cmd);
      if (!target) return reject(REJECT.NO_ITEM, 'no_food_in_reach');
      return ok({ action: { type: 'eat', source: 'world', target, ticksLeft: 12 } });
    }

    case 'pickup': {
      const x = Number(cmd.x);
      const y = Number(cmd.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return reject(REJECT.IMPOSSIBLE);
      const d = distanceToTarget(human, x, y);
      if (d > 2) return reject(REJECT.OUT_OF_REACH, `distance_${d.toFixed(1)}`);
      return ok({ action: { type: 'pickup', x, y, ticksLeft: 6 } });
    }

    case 'drop': {
      const itemId = cmd.item;
      if (!itemId || !human.inventory.items.some((i) => i.id === itemId)) return reject(REJECT.NO_ITEM);
      return ok({ action: { type: 'drop', itemId, ticksLeft: 3 } });
    }

    case 'gather': {
      const target = resolveGatherable(human, world, cmd);
      if (!target) return reject(REJECT.NOT_FOUND, 'nothing_to_gather');
      if (target.distance > 2.5) return reject(REJECT.OUT_OF_REACH, `distance_${target.distance.toFixed(1)}`);
      return ok({ action: { type: 'gather', target, ticksLeft: target.ticks ?? 15 } });
    }

    case 'craft': {
      const recipe = RECIPES[cmd.recipe];
      if (!recipe) return reject(REJECT.UNKNOWN, 'recipe');
      if ((human.motor.dexterity ?? 1) < 0.2) return reject(REJECT.NO_CAPABILITY, 'dexterity');
      const dryRun = craft(human.inventory, recipe, true);
      if (!dryRun.ok) return reject(REJECT.NO_RESOURCES, dryRun.reason);
      return ok({ action: { type: 'craft', recipe: cmd.recipe, ticksLeft: recipe.ticks ?? 30 } });
    }

    case 'build': {
      const bp = BLUEPRINTS[cmd.blueprint];
      if (!bp) return reject(REJECT.UNKNOWN, 'blueprint');
      const x = Number(cmd.x);
      const y = Number(cmd.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return reject(REJECT.IMPOSSIBLE);
      const d = distanceToTarget(human, x, y);
      if (d > 4) return reject(REJECT.OUT_OF_REACH, `distance_${d.toFixed(1)}`);
      const check = canBuild(world, human, bp, x, y);
      if (!check.ok) return reject(REJECT.NO_RESOURCES, check.reason);
      return ok({ action: { type: 'build', blueprint: cmd.blueprint, x, y, ticksLeft: bp.ticks ?? 60 } });
    }

    case 'use': {
      const target = resolveUsable(human, world, cmd);
      if (!target) return reject(REJECT.NOT_FOUND, 'nothing_to_use');
      if (target.distance > 2) return reject(REJECT.OUT_OF_REACH);
      return ok({ action: { type: 'use', target, ticksLeft: 5 } });
    }

    case 'interact': {
      const target = resolveAnyTarget(human, world, cmd);
      if (!target) return reject(REJECT.NOT_FOUND);
      if (target.distance > 2.5) return reject(REJECT.OUT_OF_REACH);
      return ok({ action: { type: 'interact', target, ticksLeft: 4 } });
    }

    case 'communicate': {
      if (!cmd.message || typeof cmd.message !== 'string') return reject(REJECT.IMPOSSIBLE, 'empty_message');
      if (cmd.message.length > 280) return reject(REJECT.IMPOSSIBLE, 'message_too_long');
      return ok({
        action: { type: 'communicate', message: cmd.message.slice(0, 280), channel: cmd.channel ?? 'local', ticksLeft: 3 },
      });
    }

    case 'rest': {
      return ok({ action: { type: 'rest', minutes: clamp(Number(cmd.minutes ?? 15), 1, 240), ticksLeft: clamp(Number(cmd.minutes ?? 15), 1, 240) } });
    }

    case 'sleep': {
      return ok({ action: { type: 'sleep', minutes: clamp(Number(cmd.minutes ?? 480), 30, 720), ticksLeft: clamp(Number(cmd.minutes ?? 480), 30, 720) } });
    }

    case 'wake': {
      human.autonomic.sleepState = 'awake';
      return ok({ action: null });
    }

    case 'eatItem': {
      if (!cmd.item || !human.inventory.items.some((i) => i.id === cmd.item)) return reject(REJECT.NO_ITEM);
      return ok({ action: { type: 'eat', source: 'inventory', itemId: cmd.item, ticksLeft: 8 } });
    }

    case 'wait': {
      return ok({ action: { type: 'wait', ticksLeft: clamp(Number(cmd.minutes ?? 5), 1, 120) } });
    }

    // --- Acciones autónomas (instinto) -----------------------------------
    case 'travel': {
      const x = Number(cmd.x);
      const y = Number(cmd.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return reject(REJECT.IMPOSSIBLE);
      const dx = x - human.position.x;
      const dy = y - human.position.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.4) return ok({ action: null });
      const minutes = clamp(Number(cmd.minutes ?? 10), 1, 240);
      return ok({ action: { type: 'travel', tx: x, ty: y, minutes, ticksLeft: minutes } });
    }

    case 'attack': {
      const targetId = cmd.target;
      const animal = world.fauna?.animals.find((a) => a.id === targetId && a.alive);
      if (!animal) {
        // ¿Es otro humano?
        const other = world.humans?.get?.(targetId);
        if (other && other.life.alive && other !== human) {
          const d = distanceToTarget(human, other.position.x, other.position.y);
          if (d > 2.5) return reject(REJECT.OUT_OF_REACH);
          return ok({ action: { type: 'attackHuman', targetId: other.id, ticksLeft: 4 } });
        }
        return reject(REJECT.NOT_FOUND, 'target_not_found');
      }
      const d = distanceToTarget(human, animal.x, animal.y);
      if (d > 3.2) return reject(REJECT.OUT_OF_REACH, `distance_${d.toFixed(1)}`);
      return ok({ action: { type: 'attack', targetId: animal.id, ticksLeft: 4 } });
    }

    case 'reproduce': {
      const other = world.humans?.get?.(cmd.target);
      if (!other || !other.life.alive) return reject(REJECT.NOT_FOUND, 'mate_not_found');
      if (other === human) return reject(REJECT.IMPOSSIBLE, 'self');
      if (other.sex === human.sex) return reject(REJECT.IMPOSSIBLE, 'same_sex');
      const d = distanceToTarget(human, other.position.x, other.position.y);
      if (d > 3) return reject(REJECT.OUT_OF_REACH, `distance_${d.toFixed(1)}`);
      return ok({ action: { type: 'reproduce', targetId: other.id, ticksLeft: 6 } });
    }

    default:
      return reject(REJECT.UNKNOWN, cmd.type);
  }
}

// --- Resolución de objetivos --------------------------------------------

function resolveWaterSource(human, world, cmd) {
  const { grid } = world;
  const px = human.position.x;
  const py = human.position.y;
  const ci = grid.idx(Math.round(px), Math.round(py));
  if (grid.isFreshWater[ci] || grid.elevation[ci] < WORLD_CONFIG.seaLevel) {
    return { kind: 'water', x: Math.round(px), y: Math.round(py), distance: 0, fresh: grid.isFreshWater[ci] === 1 };
  }
  // Busca agua en un radio de 12 tiles.
  let best = null;
  let bestD = Infinity;
  for (let dy = -12; dy <= 12; dy++) {
    for (let dx = -12; dx <= 12; dx++) {
      const x = Math.round(px) + dx;
      const y = Math.round(py) + dy;
      if (!grid.inBounds(x, y)) continue;
      const i = grid.idx(x, y);
      if (!(grid.isFreshWater[i] === 1 || grid.elevation[i] < WORLD_CONFIG.seaLevel)) continue;
      const d = Math.hypot(dx, dy);
      if (d < bestD) { bestD = d; best = { kind: 'water', x, y, distance: d, fresh: grid.isFreshWater[i] === 1 }; }
    }
  }
  if (cmd.x !== undefined && cmd.y !== undefined) {
    const d = distanceToTarget(human, Number(cmd.x), Number(cmd.y));
    if (d <= 2.2) {
      const i = grid.idx(Math.round(cmd.x), Math.round(cmd.y));
      if (grid.isFreshWater[i] === 1 || grid.elevation[i] < WORLD_CONFIG.seaLevel) {
        return { kind: 'water', x: Number(cmd.x), y: Number(cmd.y), distance: d, fresh: grid.isFreshWater[i] === 1 };
      }
    }
  }
  return best;
}

function resolveFoodSource(human, world, cmd) {
  const px = human.position.x;
  const py = human.position.y;
  const cands = [];
  for (const p of world.flora?.plants ?? []) {
    if (!p.alive || !p.isMature) continue;
    const fruit = p.harvestable();
    if (!fruit) continue;
    const d = Math.hypot(p.x - px, p.y - py);
    if (d <= 2.5) cands.push({ kind: 'plant', id: p.id, x: p.x, y: p.y, distance: d, nutritionKj: fruit.nutrition, waterMl: 30 });
  }
  for (const a of world.fauna?.animals ?? []) {
    if (!a.alive || a.health > 0.25) continue;
    const d = Math.hypot(a.x - px, a.y - py);
    if (d <= 2.5) cands.push({ kind: 'carcass', id: a.id, x: a.x, y: a.y, distance: d, nutritionKj: a.spec.meatKj * 0.2, waterMl: 200 });
  }
  cands.sort((a, b) => a.distance - b.distance);
  return cands[0] ?? null;
}

function resolveGatherable(human, world, cmd) {
  const px = human.position.x;
  const py = human.position.y;
  const { grid } = world;
  const cands = [];

  if (cmd.x !== undefined && cmd.y !== undefined) {
    const x = Math.round(Number(cmd.x));
    const y = Math.round(Number(cmd.y));
    if (grid.inBounds(x, y)) {
      const d = Math.hypot(x - px, y - py);
      const i = grid.idx(x, y);
      if (grid.mineral[i]) cands.push({ kind: 'mineral', x, y, distance: d, mask: grid.mineral[i], grade: grid.oreGrade[i], ticks: 25 });
      for (const p of world.flora?.plantsAtCell(x, y) ?? []) {
        if (p.alive) cands.push({ kind: 'plant', id: p.id, species: p.species, x: p.x, y: p.y, distance: d, biomass: p.biomass, ticks: 10 });
      }
    }
  }

  for (const p of world.flora?.plants ?? []) {
    if (!p.alive) continue;
    const d = Math.hypot(p.x - px, p.y - py);
    if (d <= 2.5) cands.push({ kind: 'plant', id: p.id, species: p.species, x: p.x, y: p.y, distance: d, biomass: p.biomass, ticks: 10 });
  }
  // Agua embotellable (si el inventario tiene recipiente)
  cands.sort((a, b) => a.distance - b.distance);
  return cands[0] ?? null;
}

function resolveUsable(human, world, cmd) {
  const px = human.position.x;
  const py = human.position.y;
  const cands = [];
  for (const s of world.structures?.list ?? []) {
    const d = Math.hypot(s.x - px, s.y - py);
    if (d <= 2) cands.push({ kind: 'structure', id: s.id, type: s.type, x: s.x, y: s.y, distance: d });
  }
  cands.sort((a, b) => a.distance - b.distance);
  return cands[0] ?? null;
}

function resolveAnyTarget(human, world, cmd) {
  const px = human.position.x;
  const py = human.position.y;
  const cands = [];
  for (const a of world.fauna?.animals ?? []) {
    if (!a.alive) continue;
    const d = Math.hypot(a.x - px, a.y - py);
    if (d <= 2.5) cands.push({ kind: 'animal', id: a.id, species: a.species, x: a.x, y: a.y, distance: d });
  }
  for (const o of world.humans?.humans ?? []) {
    if (o === human || !o.life.alive) continue;
    const d = Math.hypot(o.position.x - px, o.position.y - py);
    if (d <= 2.5) cands.push({ kind: 'human', id: o.id, name: o.name, x: o.position.x, y: o.position.y, distance: d });
  }
  for (const s of world.structures?.list ?? []) {
    const d = Math.hypot(s.x - px, s.y - py);
    if (d <= 2.5) cands.push({ kind: 'structure', id: s.id, type: s.type, x: s.x, y: s.y, distance: d });
  }
  cands.sort((a, b) => a.distance - b.distance);
  return cands[0] ?? null;
}

// --- Ejecución por tick --------------------------------------------------

// Aplica un tick de la acción activa. Devuelve eventos generados.
export function stepActionTick(human, world, dtTicks) {
  const a = human.action;
  if (!a) return [];
  const events = [];
  const dt = dtTicks;

  switch (a.type) {
    case 'move': {
      const dx = a.dx;
      const dy = a.dy;
      const len = Math.hypot(dx, dy) || 1;
      const nx = dx / len;
      const ny = dy / len;
      facingTo(human, human.position.x + nx, human.position.y + ny);

      // Velocidad limitada por capacidad física y fatiga.
      const baseSpeed = human.motor.maxSpeedMps; // m/s
      const tilesPerMeter = 1 / WORLD_CONFIG.metersPerTile;
      const speedTilesPerMin = baseSpeed * 60 * tilesPerMeter * (0.55 + human.motor.stamina * 0.45);
      const stepLen = Math.min(speedTilesPerMin * dt, Math.hypot(dx, dy) * 0.5);

      const tx = human.position.x + nx * stepLen;
      const ty = human.position.y + ny * stepLen;
      const cx = clamp(Math.round(tx), 0, world.grid.width - 1);
      const cy = clamp(Math.round(ty), 0, world.grid.height - 1);
      const i = world.grid.idx(cx, cy);
      const isWater = world.grid.elevation[i] < WORLD_CONFIG.seaLevel || world.grid.isFreshWater[i] === 1;
      const biome = biomeOfIndex(world.grid.biome[i]);

      if (isWater) {
        // Sin nadar: el cuerpo se detiene y empieza a sumergirse.
        human.position.y = ty;
        human.needs.dyspnea = clamp01(human.needs.dyspnea + 0.02 * dt);
        human.health.bodyCondition = clamp01(human.health.bodyCondition - 0.001 * dt);
        events.push({ type: 'water_entered', x: cx, y: cy });
        a.ticksLeft = 0;
        break;
      }
      // Una pared detiene el cuerpo: la colisión es física, no una sugerencia.
      if (blockingAt(world.structures, cx, cy)) {
        events.push({ type: 'blocked', x: cx, y: cy, humanId: human.id });
        a.ticksLeft = Math.min(a.ticksLeft, 1);
        break;
      }
      if (world.grid.elevation[i] > world.grid.elevationAt(human.position.x, human.position.y) + 0.25) {
        a.ticksLeft = Math.min(a.ticksLeft, 1); // pared demasiado empinada
        break;
      }
      human.position.x = tx;
      human.position.y = ty;
      human.motor.currentSpeedMps = (stepLen / dt) * WORLD_CONFIG.metersPerTile / 60;
      a.ticksLeft -= dt;
      break;
    }

    case 'drink': {
      const src = a.target;
      const i = world.grid.idx(Math.round(src.x), Math.round(src.y));
      const available = world.grid.isFreshWater[i] ? 0.9 : 0.35; // el agua salada hidrata mal
      const ml = Math.min(350 * dt * 0.5, 900);
      human.digestive.hydrated = clamp01(human.digestive.hydrated + (ml / 4200) * available);
      human.digestive.stomach.volumeMl = Math.min(human.digestive.stomach.capacityMl, human.digestive.stomach.volumeMl + ml);
      human.metabolism.totalBodyWaterMl += ml * available;
      if (available < 0.5) human.immune.pathogenLoad = clamp01(human.immune.pathogenLoad + 0.004 * dt);
      a.ticksLeft -= dt;
      break;
    }

    case 'eat': {
      if (a.source === 'inventory') {
        const item = removeItem(human.inventory, a.itemId, 1);
        if (item) {
          const info = ITEMS[item.id];
          ingest(human, info.name, info.nutritionKj ?? 0, info.waterMl ?? 0);
        }
      } else if (a.target) {
        if (a.target.kind === 'plant') {
          const p = world.flora?.plants.find((x) => x.id === a.target.id);
          if (p && p.alive) {
            const h = p.harvestable();
            const amount = Math.min(p.biomass * 0.3, 1.5);
            p.biomass -= amount * 0.5;
            ingest(human, `${p.spec.name}`, (h?.nutrition ?? 30) * amount, 40 * amount);
          }
        } else if (a.target.kind === 'carcass') {
          const animal = world.fauna?.animals.find((x) => x.id === a.target.id);
          if (animal && animal.alive === false) {
            ingest(human, `carne de ${animal.spec.name}`, animal.spec.meatKj * 0.6, 150);
            animal.health = 0;
            // Consume la carcasa
            const idx = world.fauna.animals.indexOf(animal);
            if (idx >= 0) world.fauna.animals.splice(idx, 1);
          }
        }
      }
      a.ticksLeft -= dt;
      break;
    }

    case 'pickup': {
      if (a.ticksLeft === 6) {
        const i = world.grid.idx(Math.round(a.x), Math.round(a.y));
        if (world.grid.mineral[i]) {
          const mask = world.grid.mineral[i];
          // Extrae el primer mineral disponible de la celda.
          for (const key of ['STONE', 'CLAY', 'COAL', 'IRON', 'COPPER', 'GOLD', 'SULFUR', 'CRYSTAL', 'SALT']) {
            if (mask & (1 << Object.keys(SECONDARY).indexOf(key))) {
              const qty = 1;
              addItem(human.inventory, key.toLowerCase(), qty);
              events.push({ type: 'resource_gathered', resource: key, quantity: qty });
              break;
            }
          }
        }
      }
      a.ticksLeft -= dt;
      break;
    }

    case 'drop': {
      removeItem(human.inventory, a.itemId, 1);
      a.ticksLeft -= dt;
      break;
    }

    case 'gather': {
      if (a.ticksLeft <= 0.5 || a.ticksLeft === a.target.ticks) {
        const t = a.target;
        if (t.kind === 'plant') {
          const p = world.flora?.plants.find((x) => x.id === t.id);
          if (p && p.alive) {
            const mass = Math.min(p.biomass * 0.4, 4);
            p.biomass = Math.max(0.05, p.biomass - mass);
            p.health = clamp01(p.health - 0.15);
            const wood = Math.max(0.2, mass * (p.spec.kind === 'tree' ? 1.6 : 0.4));
            addItem(human.inventory, 'wood', wood);
            if (p.spec.kind === 'flower' || p.spec.kind === 'grass') addItem(human.inventory, 'fiber', mass * 0.5);
            events.push({ type: 'harvested', species: p.species, wood: wood });
          }
        } else if (t.kind === 'mineral') {
          const i = world.grid.idx(t.x, t.y);
          const mask = world.grid.mineral[i];
          const keys = ['STONE', 'COAL', 'IRON', 'COPPER', 'GOLD', 'CLAY', 'SALT', 'SULFUR', 'CRYSTAL'];
          for (const k of keys) {
            if (mask & MINERAL_BIT[k]) {
              addItem(human.inventory, k.toLowerCase(), 1 + Math.round(t.grade * 2));
              events.push({ type: 'resource_gathered', resource: k });
              break;
            }
          }
        }
      }
      a.ticksLeft -= dt;
      break;
    }

    case 'craft': {
      if (a.ticksLeft <= 0.5) {
        const recipe = RECIPES[a.recipe];
        const result = craft(human.inventory, recipe, false);
        if (result.ok) events.push({ type: 'crafted', item: result.itemId, quantity: result.quantity ?? 1 });
      }
      a.ticksLeft -= dt;
      break;
    }

    case 'build': {
      if (a.ticksLeft <= 0.5) {
        const bp = BLUEPRINTS[a.blueprint];
        const placed = placeStructure(world, human, bp, a.x, a.y);
        if (placed.ok) events.push({ type: 'structure_built', type: bp.type, x: a.x, y: a.y });
      }
      a.ticksLeft -= dt;
      break;
    }

    case 'communicate': {
      events.push({
        type: 'communication',
        from: human.id,
        message: a.message,
        channel: a.channel,
        x: human.position.x,
        y: human.position.y,
        intensity: 0.6,
      });
      a.ticksLeft -= dt;
      break;
    }

    case 'rest': {
      human.anatomy.musculature.fibreRecruitment = 0.05;
      human.motor.currentSpeedMps = 0;
      a.ticksLeft -= dt;
      break;
    }

    case 'sleep': {
      human.autonomic.sleepState = 'deep';
      human.motor.currentSpeedMps = 0;
      a.ticksLeft -= dt;
      break;
    }

    case 'use': {
      if (a.ticksLeft === 5) {
        const s = world.structures?.list.find((st) => st.id === a.target?.id);
        if (s?.type === 'campfire') {
          s.lit = !s.lit;
          if (s.lit) human.health.injuries.push({ part: 'hand', severity: 0.1, bleeding: 0, infected: false, healTicksLeft: 200 });
          events.push({ type: 'fire_used', lit: s.lit });
        }
      }
      a.ticksLeft -= dt;
      break;
    }

    case 'travel': {
      const dx = a.tx - human.position.x;
      const dy = a.ty - human.position.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.4) { a.ticksLeft = 0; break; }
      const nx = dx / dist;
      const ny = dy / dist;
      facingTo(human, human.position.x + nx, human.position.y + ny);
      const baseSpeed = human.motor.maxSpeedMps;
      const tilesPerMeter = 1 / WORLD_CONFIG.metersPerTile;
      const speedTilesPerMin = baseSpeed * 60 * tilesPerMeter * (0.55 + human.motor.stamina * 0.45);
      // Paso acotado (≤4 tiles/tick) para un desplazamiento visible y sin saltos.
      const stepLen = Math.min(speedTilesPerMin * dt, dist, 4);
      const tx = human.position.x + nx * stepLen;
      const ty = human.position.y + ny * stepLen;
      const cx = clamp(Math.round(tx), 0, world.grid.width - 1);
      const cy = clamp(Math.round(ty), 0, world.grid.height - 1);
      const i = world.grid.idx(cx, cy);
      const isWater = world.grid.elevation[i] < WORLD_CONFIG.seaLevel || world.grid.isFreshWater[i] === 1;
      if (isWater) {
        // No puede vadear: rodea. Intenta deslizarse por un eje.
        const ax = human.position.x + nx * stepLen;
        const ay = human.position.y;
        const bx = human.position.x;
        const by = human.position.y + ny * stepLen;
        const ia = world.grid.idx(clamp(Math.round(ax), 0, world.grid.width - 1), clamp(Math.round(ay), 0, world.grid.height - 1));
        const ib = world.grid.idx(clamp(Math.round(bx), 0, world.grid.width - 1), clamp(Math.round(by), 0, world.grid.height - 1));
        if (world.grid.elevation[ia] >= WORLD_CONFIG.seaLevel && world.grid.isFreshWater[ia] !== 1) {
          human.position.x = ax;
        } else if (world.grid.elevation[ib] >= WORLD_CONFIG.seaLevel && world.grid.isFreshWater[ib] !== 1) {
          human.position.y = by;
        } else {
          a.ticksLeft = Math.min(a.ticksLeft, 1);
        }
      } else if (blockingAt(world.structures, cx, cy)) {
        // Pared en la celda de destino: se intenta rodear deslizando por un eje.
        const ax = human.position.x + nx * stepLen;
        const bx = human.position.y + ny * stepLen;
        if (!blockingAt(world.structures, ax, human.position.y)) {
          human.position.x = ax;
        } else if (!blockingAt(world.structures, human.position.x, bx)) {
          human.position.y = bx;
        } else {
          events.push({ type: 'blocked', x: cx, y: cy, humanId: human.id });
          a.ticksLeft = Math.min(a.ticksLeft, 1);
        }
      } else {
        human.position.x = tx;
        human.position.y = ty;
      }
      human.motor.currentSpeedMps = (stepLen / dt) * WORLD_CONFIG.metersPerTile / 60;
      a.ticksLeft -= dt;
      if (Math.hypot(a.tx - human.position.x, a.ty - human.position.y) < 0.6) a.ticksLeft = 0;
      break;
    }

    case 'attack': {
      const animal = world.fauna?.animals.find((x) => x.id === a.targetId);
      if (animal && animal.alive) {
        const d = Math.hypot(animal.x - human.position.x, animal.y - human.position.y);
        if (d <= 3.5) {
          const strength = human.motor.strength;
          // Un arma fabricada da bonus; la materia prima suelta no es un arma.
          const weapons = ['wooden_spear', 'stone_axe', 'stone_pickaxe', 'iron_knife'];
          const weapon = human.inventory.items.find((it) => weapons.includes(it.id));
          const weaponBonus = weapon ? 1.4 : 1;
          const dmg = (0.18 + strength * 0.22) * weaponBonus * (0.5 + a.ticksLeft * 0.1);
          animal.health -= dmg;
          animal.fear = 1;
          events.push({
            type: 'attack', attackerId: human.id, targetId: animal.id, targetSpecies: animal.species,
            x: animal.x, y: animal.y, intensity: 0.7,
          });
          if (animal.health <= 0) {
            // Caza exitosa: obtiene carne.
            const meat = Math.max(1, Math.round(animal.spec.meatKj / 300));
            addItem(human.inventory, 'meat_raw', Math.min(meat, 8));
            animal.alive = false;
            events.push({
              type: 'hunt', humanId: human.id, species: animal.species, x: animal.x, y: animal.y, intensity: 0.9,
            });
            a.ticksLeft = 0;
          }
        } else {
          a.ticksLeft = 0;
        }
      } else {
        a.ticksLeft = 0;
      }
      a.ticksLeft -= dt;
      break;
    }

    case 'attackHuman': {
      const other = world.humans?.get?.(a.targetId);
      if (other && other.life.alive) {
        const d = Math.hypot(other.position.x - human.position.x, other.position.y - human.position.y);
        if (d <= 3) {
          const dmg = 0.1 + human.motor.strength * 0.15;
          other.health.injuries.push({ part: 'body', severity: dmg, bleeding: 0.1, infected: false, healTicksLeft: 1440 });
          other.needs.pain = clamp01(other.needs.pain + dmg);
          other.health.bodyCondition = clamp01(other.health.bodyCondition - dmg * 0.5);
          events.push({ type: 'attack', attackerId: human.id, targetId: other.id, x: other.position.x, y: other.position.y, intensity: 0.8 });
        }
      }
      a.ticksLeft = 0;
      break;
    }

    case 'reproduce': {
      const other = world.humans?.get?.(a.targetId);
      if (other && other.life.alive && other.reproductive) {
        const d = Math.hypot(other.position.x - human.position.x, other.position.y - human.position.y);
        if (d <= 3.5) {
          // Determinar la hembra.
          const female = human.sex === 'F' ? human : other;
          const male = human.sex === 'F' ? other : human;
          if (female.sex === 'F' && !female.reproductive.gestational) {
            const compat = world.dna ? world.dna.compatibility(female.genome, male.genome) : 1;
            female.reproductive._pendingFather = male.id;
            female.reproductive._conceptionChance = clamp01(0.35 * compat * (female.reproductive.fertilityMul ?? 1));
            events.push({ type: 'courtship', a: female.id, b: male.id, x: female.position.x, y: female.position.y, intensity: 0.5 });
          }
        }
      }
      a.ticksLeft = 0;
      break;
    }

    default:
      a.ticksLeft -= dt;
  }

  if (a.ticksLeft <= 0) {
    human.motor.currentSpeedMps = 0;
    if (a.type === 'sleep') human.autonomic.sleepState = 'awake';
    human.action = null;
    events.push({ type: 'action_completed', action: a.type });
  }
  return events;
}

// Ingesta: pasa el alimento al estómago; la digestión es fisiológica, no instantánea.
export function ingest(human, name, kj, waterMl) {
  human.digestive.contents.push({
    name,
    kj: Math.max(0, kj),
    waterMl: Math.max(0, waterMl),
    digestTicksLeft: 60 + kj * 0.02,
  });
  human.digestive.stomach.volumeMl = Math.min(
    human.digestive.stomach.capacityMl,
    human.digestive.stomach.volumeMl + kj * 0.05 + waterMl
  );
  human.digestive.satiety = clamp01(human.digestive.satiety + kj / 8000);
}

export const MINERAL_BIT = {
  STONE: 1 << 0, COAL: 1 << 1, IRON: 1 << 2, COPPER: 1 << 3, GOLD: 1 << 4,
  CLAY: 1 << 5, SALT: 1 << 6, SULFUR: 1 << 7, CRYSTAL: 1 << 8,
};
const SECONDARY = MINERAL_BIT;
