// Cerebro instintivo: comportamiento autónomo de un organismo humano cuando
// no hay un cerebro externo conectado. No es una IA simbólica: es un conjunto
// de instintos priorizados (huir, beber, comer, dormir, reproducirse, explorar,
// extraer recursos) que compiten por el control del cuerpo.
//
// El instinto NO salta la física: emite los mismos comandos que un cerebro
// externo y pasan por validateCommand/stepActionTick, así que el cuerpo solo
// hace lo que puede hacer.

import { clamp, clamp01 } from '../util/math.js';
import { WORLD_CONFIG } from '../world/config.js';

// --- Búsquedas espaciales --------------------------------------------------

function findWater(human, world, radius = 14) {
  const { grid } = world;
  const px = Math.round(human.position.x);
  const py = Math.round(human.position.y);
  let best = null;
  let bestD = Infinity;
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      const x = px + dx;
      const y = py + dy;
      if (!grid.inBounds(x, y)) continue;
      const i = grid.idx(x, y);
      const fresh = grid.isFreshWater[i] === 1;
      const sea = grid.elevation[i] < WORLD_CONFIG.seaLevel;
      if (!fresh && !sea) continue;
      const d = dx * dx + dy * dy;
      // El agua dulce vale más que el mar.
      const score = fresh ? d : d * 2.5;
      if (score < bestD) { bestD = score; best = { x, y, fresh }; }
    }
  }
  return best;
}

function findFruitPlant(human, world, radius = 16) {
  const px = Math.round(human.position.x);
  const py = Math.round(human.position.y);
  let best = null;
  let bestD = Infinity;
  const { grid, flora } = world;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const x = px + dx;
      const y = py + dy;
      if (!grid.inBounds(x, y)) continue;
      const arr = flora.byCell.get(grid.idx(x, y));
      if (!arr) continue;
      for (const p of arr) {
        if (!p.alive || !p.isMature) continue;
        const fruit = p.harvestable();
        if (!fruit) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = { kind: 'plant', id: p.id, x: p.x, y: p.y, distance: Math.sqrt(d), nutrition: fruit.nutrition }; }
      }
    }
  }
  return best;
}

function findGame(human, world, radius = 20) {
  const px = human.position.x;
  const py = human.position.y;
  const myMass = human.anatomy.massKg;
  const cands = [];
  const list = world.fauna.nearby ? world.fauna.nearby(px, py, radius) : world.fauna.animals;
  for (const a of list) {
    if (!a.alive) continue;
    const sp = a.spec;
    // No cazar algo que te supere mucho en masa.
    if (sp.massKg > myMass * 1.1) continue;
    if (sp.aquatic || sp.class === 'insect') continue;
    const d = Math.hypot(a.x - px, a.y - py);
    if (d > radius) continue;
    const value = (a.energy ?? 0.5) + (sp.meatKj / 200000);
    cands.push({ kind: 'animal', id: a.id, x: a.x, y: a.y, distance: d, value, massKg: sp.massKg });
  }
  cands.sort((a, b) => (a.distance - b.distance) - (a.value - b.value) * 2);
  return cands[0] ?? null;
}

function findPredator(human, world, radius = 12) {
  const px = human.position.x;
  const py = human.position.y;
  const myMass = human.anatomy.massKg;
  let worst = null;
  let worstThreat = 0;
  const list = world.fauna.nearby ? world.fauna.nearby(px, py, radius) : world.fauna.animals;
  for (const a of list) {
    if (!a.alive) continue;
    const sp = a.spec;
    if (sp.diet !== 'carnivore' && sp.diet !== 'omnivore') continue;
    if (sp.aquatic) continue;
    const d = Math.hypot(a.x - px, a.y - py);
    if (d > radius) continue;
    const hungry = 1 - (a.energy ?? 1);
    const aggression = a.genome?.genes?.aggression ?? 0.4;
    const threat = (sp.massKg / (myMass + 1)) * (0.5 + hungry) * (0.5 + aggression) / (1 + d * 0.4);
    if (threat > worstThreat && sp.massKg > myMass * 0.4) {
      worstThreat = threat;
      worst = { animal: a, x: a.x, y: a.y, distance: d, massKg: sp.massKg, threat };
    }
  }
  return worst;
}

function findMate(human, world, radius = 22) {
  if (!human.reproductive?.fertile) return null;
  if (human.reproductive.gestational) return null;
  if (human.life.ageYears < 15 || human.life.ageYears > 55) return null;
  if (human.health.status === 'critical') return null;
  const px = human.position.x;
  const py = human.position.y;
  let best = null;
  let bestD = Infinity;
  for (const o of world.humans.humans) {
    if (o === human || !o.life.alive) continue;
    if (o.sex === human.sex) continue;
    if (!o.reproductive?.fertile || o.reproductive.gestational) continue;
    if (o.life.ageYears < 15 || o.life.ageYears > 55) continue;
    const d = Math.hypot(o.position.x - px, o.position.y - py);
    if (d > radius) continue;
    const compat = world.dna ? world.dna.compatibility(human.genome, o.genome) : 1;
    const score = d / Math.max(0.2, compat);
    if (score < bestD) { bestD = score; best = { human: o, x: o.position.x, y: o.position.y, distance: d }; }
  }
  return best;
}

// --- Decisión --------------------------------------------------------------

function travelTo(human, x, y, maxMinutes = 30) {
  const dx = x - human.position.x;
  const dy = y - human.position.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.75) return null;
  // ~4 tiles por tick: visible y sin teletransporte.
  return { type: 'travel', x, y, minutes: clamp(Math.ceil(dist / 4) + 1, 1, maxMinutes) };
}

// Celda transitable (no agua) más cercana a (x,y), retrocediendo hacia `human`.
function landCellNear(human, world, x, y) {
  const g = world.grid;
  const px = human.position.x;
  const py = human.position.y;
  const dx = x - px;
  const dy = y - py;
  const d = Math.hypot(dx, dy) || 1;
  const nx = dx / d;
  const ny = dy / d;
  for (let back = 0.5; back <= 4; back += 0.5) {
    const sx = clamp(x - nx * back, 0, g.width - 1);
    const sy = clamp(y - ny * back, 0, g.height - 1);
    const i = g.idx(Math.round(sx), Math.round(sy));
    if (g.elevation[i] >= WORLD_CONFIG.seaLevel && g.isFreshWater[i] !== 1) return { x: sx, y: sy };
  }
  return null;
}

// Si el organismo quedó sobre una celda de agua, busca tierra firme cercana.
function escapeWater(human, world) {
  const g = world.grid;
  const px = Math.round(human.position.x);
  const py = Math.round(human.position.y);
  const i = g.idx(px, py);
  if (g.elevation[i] >= WORLD_CONFIG.seaLevel && g.isFreshWater[i] !== 1) return null;
  for (let r = 1; r <= 8; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = px + dx;
        const y = py + dy;
        if (!g.inBounds(x, y)) continue;
        const ni = g.idx(x, y);
        if (g.elevation[ni] >= WORLD_CONFIG.seaLevel && g.isFreshWater[ni] !== 1) {
          return travelTo(human, x, y, 20);
        }
      }
    }
  }
  return null;
}

function flee(human, world, from) {
  const dx = human.position.x - from.x;
  const dy = human.position.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const dist = 12;
  let tx = clamp(human.position.x + (dx / len) * dist, 0, world.grid.width - 1);
  let ty = clamp(human.position.y + (dy / len) * dist, 0, world.grid.height - 1);
  return { type: 'travel', x: tx, y: ty, minutes: 20 };
}

// Devuelve un comando (o null si no hay nada urgente que hacer).
export function instinctCommand(human, world) {
  if (!human.life.alive) return null;
  if (human.action) return null;
  if (human.autonomic.consciousness < 0.35) return null;

  const needs = human.needs;
  const px = human.position.x;
  const py = human.position.y;
  const genes = human.genome?.genes ?? {};
  const curiosity = genes.curiosity ?? 0.6;
  const aggression = genes.aggression ?? 0.45;

  // 0) Si está sobre agua (no sabe nadar), salir a tierra firme.
  const esc = escapeWater(human, world);
  if (esc) return esc;

  // 1) Peligro: depredador cerca.
  const pred = findPredator(human, world, 10);
  if (pred) {
    const canFight = pred.massKg < human.anatomy.massKg * 1.2 && (aggression > 0.55 || human.health.status === 'healthy');
    if (canFight && pred.distance < 3.5) {
      return { type: 'attack', target: pred.animal.id };
    }
    if (canFight && aggression > 0.7) {
      return travelTo(human, pred.x, pred.y, 12) ?? { type: 'attack', target: pred.animal.id };
    }
    return flee(human, world, pred);
  }

  // 2) Sed.
  if (needs.thirst > 0.4) {
    const water = findWater(human, world, 14);
    if (water) {
      const d = Math.hypot(water.x - px, water.y - py);
      if (d <= 2) return { type: 'drink', x: water.x, y: water.y };
      // Parar en tierra firme junto al agua, no dentro del agua.
      const stand = landCellNear(human, world, water.x, water.y);
      if (stand) return travelTo(human, stand.x, stand.y, 30);
      return travelTo(human, water.x, water.y, 30);
    }
  }

  // 3) Hambre.
  if (needs.hunger > 0.3) {
    // 3a) Comer de la mochila si hay algo comestible.
    const hasFood = human.inventory.items.some((it) => ['berries', 'meat_raw', 'meat_cooked', 'mushroom_food', 'seeds'].includes(it.id));
    if (hasFood) return { type: 'eat' };
    // 3b) Fruta/planta madura cerca.
    const fruit = findFruitPlant(human, world, 16);
    if (fruit) {
      if (fruit.distance <= 2.2) return { type: 'eat' };
      return travelTo(human, fruit.x, fruit.y, 25);
    }
    // 3c) Cazar un animal.
    const game = findGame(human, world, 22);
    if (game) {
      if (game.distance <= 2.5) return { type: 'attack', target: game.id };
      return travelTo(human, game.x, game.y, 25);
    }
  }

  // 4) Sueño / fatiga.
  const night = world.clock.sunlight < 0.15;
  if ((needs.sleepiness > 0.8 && night) || needs.fatigue > 0.9) {
    return { type: 'sleep', minutes: 180 };
  }

  // 5) Reproducción.
  if (human.reproductive?.fertile && !human.reproductive.gestational && human.life.ageYears >= 15) {
    const mate = findMate(human, world, 20);
    if (mate) {
      if (mate.distance <= 2.5) return { type: 'reproduce', target: mate.human.id };
      return travelTo(human, mate.x, mate.y, 25);
    }
  }

  // 6) Explorar / extraer recursos (curiosidad).
  // El cuerpo ya no está en peligro; decide si explorar o descansar.
  if (needs.hunger < 0.2 && needs.thirst < 0.2 && needs.fatigue > 0.7) {
    return { type: 'rest', minutes: 20 };
  }

  // Extraer recurso si hay una planta grande cerca (madera/fibra).
  const { grid, flora } = world;
  const cx = Math.round(px);
  const cy = Math.round(py);
  if (curiosity > 0.35) {
    for (let r = 1; r <= 3; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const x = cx + dx;
          const y = cy + dy;
          if (!grid.inBounds(x, y)) continue;
          const arr = flora.byCell.get(grid.idx(x, y));
          if (!arr) continue;
          const tree = arr.find((p) => p.alive && p.isMature && (p.spec.kind === 'tree' || p.spec.kind === 'shrub'));
          if (tree) return { type: 'gather' };
        }
      }
    }
  }

  // 7) Exploración: moverse hacia un punto aleatorio cercano (RNG del mundo).
  const rng = world.rng;
  if (rng.next() < 0.7) {
    const ang = rng.next() * Math.PI * 2;
    const dist = 6 + rng.next() * 16;
    let tx = clamp(px + Math.cos(ang) * dist, 0, world.grid.width - 1);
    let ty = clamp(py + Math.sin(ang) * dist, 0, world.grid.height - 1);
    // No elegir como destino una celda de agua (no puede nadar).
    const gi = world.grid.idx(Math.round(tx), Math.round(ty));
    const g = world.grid;
    if (g.elevation[gi] < WORLD_CONFIG.seaLevel || g.isFreshWater[gi] === 1) {
      tx = clamp(px + Math.cos(ang) * 2.5, 0, world.grid.width - 1);
      ty = clamp(py + Math.sin(ang) * 2.5, 0, world.grid.height - 1);
    }
    return { type: 'travel', x: tx, y: ty, minutes: 12 };
  }
  return null;
}
