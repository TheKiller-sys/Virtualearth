import { clamp01, dist2, wrapAngle } from '../util/math.js';
import { WORLD_CONFIG } from '../world/config.js';
import { biomeOfIndex } from '../world/biomes.js';

// Sensores del organismo. Devuelven SOLO lo que el cuerpo puede percibir:
// visión limitada por FOV y línea de visión, audición atenuada por distancia,
// olfato por gradiente, tacto en la celda actual, propiocepción e interocepción.

export function visionField(human, world) {
  const { grid, flora, fauna, humans, structures } = world;
  const vis = human.sensors.vision;
  const px = human.position.x;
  const py = human.position.y;
  const layer = human.position.layer;
  const awareness = human.autonomic.consciousness;
  const acuity = vis.acuity * (0.25 + human.autonomic.vigilance * 0.75) * awareness;
  const range = vis.rangeTiles * (0.5 + acuity * 0.5);
  const halfFov = (vis.fieldOfView * Math.PI) / 360;
  const facing = human.position.facing;

  // Luz ambiente: de noche solo se ve lo cercano.
  const hour = world.clock.hour;
  const light = world.clock.sunlight;
  const effectiveRange = Math.max(2, range * (0.25 + light * 0.75 + (human.position.layer < 0 ? -0.15 : 0)));

  const seen = [];
  const R = Math.ceil(effectiveRange);

  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      const tx = Math.round(px) + dx;
      const ty = Math.round(py) + dy;
      if (!grid.inBounds(tx, ty)) continue;
      const d = Math.hypot(dx, dy);
      if (d > effectiveRange || d < 0.001) continue;
      const angle = Math.atan2(dy, dx);
      const delta = Math.abs(wrapAngle(angle - facing));
      if (delta > halfFov) continue;
      // Línea de visión: los obstáculos altos bloquean.
      if (!hasLineOfSight(grid, px, py, tx, ty)) continue;
      const i = grid.idx(tx, ty);
      const biome = grid.biome[i];
      seen.push({
        x: tx, y: ty,
        distance: Math.round(d * 10) / 10,
        biome: biomeOfIndex(biome).name,
        elevation: Math.round(grid.elevation[i] * 1000) / 1000,
        water: grid.elevation[i] < WORLD_CONFIG.seaLevel || grid.isFreshWater[i] === 1 ? 1 : 0,
        vegetation: Math.round(clamp01(grid.vegetation[i]) * 100) / 100,
        fire: grid.fire[i] > 0.05 ? Math.round(grid.fire[i] * 100) / 100 : 0,
        snow: grid.snow[i] > 0.5 ? Math.round(grid.snow[i]) : 0,
      });
    }
  }

  // Entidades visibles
  const entities = [];
  const addEntities = (list, kind) => {
    for (const e of list) {
      if (e === human) continue;
      if (e.alive === false || e.life?.alive === false) continue;
      const ex = e.x ?? e.position?.x;
      const ey = e.y ?? e.position?.y;
      if (ex === undefined) continue;
      const dx = ex - px;
      const dy = ey - py;
      const d = Math.hypot(dx, dy);
      if (d > effectiveRange) continue;
      const delta = Math.abs(wrapAngle(Math.atan2(dy, dx) - facing));
      if (delta > halfFov && d > 2) continue;
      // Ocultación nocturna: de noche solo se distingue lo muy cercano.
      if (light < 0.1 && d > 6 && !(e === human)) continue;
      if (!hasLineOfSight(grid, px, py, Math.round(ex), Math.round(ey))) continue;
      entities.push({
        id: e.id ?? null,
        kind,
        species: e.species ?? e.name ?? null,
        distance: Math.round(d * 10) / 10,
        bearing: Math.round((Math.atan2(dy, dx) * 180) / Math.PI),
        relative: { dx: Math.round((ex - px) * 10) / 10, dy: Math.round((ey - py) * 10) / 10 },
        size: e.spec?.massKg ?? e.anatomy?.massKg ?? 1,
        health: e.health ?? null,
      });
    }
  };
  if (flora) addEntities(flora.plants.filter((p) => p.alive), 'plant');
  if (fauna) addEntities(fauna.animals, 'animal');
  if (humans) addEntities(humans.humans.filter((h) => h.life.alive), 'human');
  if (structures) addEntities(structures.list, 'structure');

  return {
    light: Math.round(light * 100) / 100,
    rangeTiles: Math.round(effectiveRange * 10) / 10,
    peripheral: Math.round(acuity * 100) / 100,
    tiles: seen.slice(0, 400),
    entities: entities.slice(0, 80),
  };
}

export function hasLineOfSight(grid, x0, y0, x1, y1) {
  const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0)) * 2;
  if (steps <= 1) return true;
  let maxElev = -Infinity;
  const baseElev = grid.elevationAt(x0, y0);
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const x = Math.round(x0 + (x1 - x0) * t);
    const y = Math.round(y0 + (y1 - y0) * t);
    if (x === Math.round(x0) && y === Math.round(y0)) continue;
    if (x === Math.round(x1) && y === Math.round(y1)) break;
    const e = grid.elevationAt(x, y);
    // Una cresta 0.12 más alta que la línea de visión bloquea.
    const lineElev = baseElev + (grid.elevationAt(x1, y1) - baseElev) * t;
    if (e > lineElev + 0.12) return false;
    if (e > maxElev) maxElev = e;
  }
  return true;
}

// Audición: los eventos sonoros llegan atenuados según distancia e intensidad.
export function hearEvents(human, events, tick) {
  const he = human.sensors.hearing;
  const px = human.position.x;
  const py = human.position.y;
  const out = [];
  for (const ev of events) {
    if (tick - ev.tick > 30) continue;
    const d = dist2(px, py, ev.x, ev.y);
    if (d > he.rangeTiles * he.sensitivity) continue;
    const attenuation = he.sensitivity / (1 + d * 0.35);
    const loudness = ev.intensity * attenuation;
    if (loudness < 0.05) continue;
    out.push({
      type: ev.type,
      distance: Math.round(d * 10) / 10,
      bearing: Math.round((Math.atan2(ev.y - py, ev.x - px) * 180) / Math.PI),
      loudness: Math.round(loudness * 100) / 100,
    });
  }
  return out.slice(0, 24);
}

// Olfato: detección de fuentes por proximidad (comida, agua, fuego, cadáveres, otros humanos).
export function smellField(human, world) {
  const { grid, flora, fauna, structures } = world;
  const ol = human.sensors.olfaction;
  const px = human.position.x;
  const py = human.position.y;
  const R = ol.rangeTiles * ol.sensitivity;
  const scents = [];
  const wind = grid.sampleWind(px, py);

  const consider = (x, y, kind, strength) => {
    const dx = x - px;
    const dy = y - py;
    const d = Math.hypot(dx, dy);
    if (d > R || d < 0.01) return;
    // El viento trae el olor solo si sopla desde la fuente hacia el cuerpo.
    const toSource = Math.atan2(dy, dx);
    const windDir = Math.atan2(wind.y, wind.x);
    const upwind = Math.cos(toSource - windDir) < -0.1 ? 0.35 : 1;
    const intensity = strength * (1 - d / R) * upwind;
    if (intensity < 0.05) return;
    scents.push({ kind, distance: Math.round(d * 10) / 10, bearing: Math.round((toSource * 180) / Math.PI), intensity: Math.round(intensity * 100) / 100 });
  };

  for (const p of flora?.plants ?? []) {
    if (!p.alive) continue;
    if (p.x < px - R || p.x > px + R || p.y < py - R || p.y > py + R) continue;
    if (p.spec.edible?.fruit) consider(p.x, p.y, 'fruit', 0.5 + p.biomass * 0.01);
    if (p.spec.kind === 'flower') consider(p.x, p.y, 'flowers', 0.7);
  }
  for (const a of fauna?.animals ?? []) {
    if (!a.alive) continue;
    if (Math.abs(a.x - px) > R || Math.abs(a.y - py) > R) continue;
    consider(a.x, a.y, a.health < 0.4 ? 'wounded_animal' : 'animal', 0.4 + a.spec.massKg * 0.01);
  }
  for (const s of structures?.list ?? []) {
    if (Math.abs(s.x - px) > R || Math.abs(s.y - py) > R) continue;
    if (s.type === 'campfire' && s.lit) consider(s.x, s.y, 'smoke', 1.0);
    if (s.type === 'storage' && s.storedKj > 0) consider(s.x, s.y, 'food_store', 0.6);
  }
  // Agua y fuego del terreno
  const ci = grid.idx(Math.round(px), Math.round(py));
  if (grid.isFreshWater[ci] || grid.elevation[ci] < WORLD_CONFIG.seaLevel) {
    scents.push({ kind: 'water', distance: 0, bearing: 0, intensity: 0.4 });
  }
  for (let dy = -6; dy <= 6; dy += 2) {
    for (let dx = -6; dx <= 6; dx += 2) {
      const tx = Math.round(px) + dx;
      const ty = Math.round(py) + dy;
      if (!grid.inBounds(tx, ty)) continue;
      const i = grid.idx(tx, ty);
      if (grid.fire[i] > 0.3) consider(tx, ty, 'fire', 1.0);
      if (grid.decay[i] > 0.6) consider(tx, ty, 'decay', 0.5);
    }
  }

  // Ordena por intensidad y limita.
  scents.sort((a, b) => b.intensity - a.intensity);
  return scents.slice(0, 10);
}

// Tacto: lo que toca el cuerpo ahora mismo.
export function touchField(human, world) {
  const { grid, flora, structures } = world;
  const x = Math.round(human.position.x);
  const y = Math.round(human.position.y);
  if (!grid.inBounds(x, y)) return { ground: 'void', temperatureC: 0, wet: 0, objects: [] };
  const i = grid.idx(x, y);
  const water = grid.elevation[i] < WORLD_CONFIG.seaLevel || grid.isFreshWater[i] === 1;
  const objects = [];
  for (const p of flora?.plantsAtCell(x, y) ?? []) {
    if (p.alive) objects.push({ kind: 'plant', species: p.species, contact: 'tactile', biomass: Math.round(p.biomass * 10) / 10 });
  }
  for (const s of structures?.list ?? []) {
    if (Math.round(s.x) === x && Math.round(s.y) === y) objects.push({ kind: 'structure', type: s.type, solid: !!s.solid });
  }
  return {
    ground: water ? 'water' : biomeOfIndex(grid.biome[i]).name,
    temperatureC: Math.round(grid.temperature[i] * 10) / 10,
    wet: Math.round(clamp01(grid.soilWater[i]) * 100) / 100,
    snowCm: Math.round(grid.snow[i]),
    fire: Math.round(clamp01(grid.fire[i]) * 100) / 100,
    objects,
  };
}

// Propiocepción: posición del cuerpo, postura, movimiento, fatiga.
export function proprioceptionField(human) {
  const m = human.position;
  const motor = human.motor;
  const musculo = human.anatomy.musculature;
  return {
    position: { x: Math.round(m.x * 100) / 100, y: Math.round(m.y * 100) / 100, layer: m.layer },
    facingDeg: Math.round((m.facing * 180) / Math.PI),
    speedMps: Math.round(motor.currentSpeedMps * 100) / 100,
    posture: human.action?.type === 'rest' ? 'lying' : human.action?.type === 'sleep' ? 'sleeping' : 'standing',
    balance: Math.round(motor.balance * 100) / 100,
    muscleRecruitment: Math.round(musculo.fibreRecruitment * 100) / 100,
    muscleFatigue: Math.round(musculo.fatigue * 100) / 100,
    strain: Math.round(musculo.strain * 100) / 100,
    carryingKg: Math.round((human.inventory.totalMassKg ?? 0) * 10) / 10,
    limbsIntact: Object.values(human.anatomy.skeleton.joints).every((v) => v > 0.3),
  };
}

// Percepción completa: es el paquete que recibe un cerebro externo.
export function perceive(human, world) {
  return {
    tick: world.clock.tick,
    humanId: human.id,
    sensors: {
      vision: visionField(human, world),
      hearing: hearEvents(human, world.auditoryEvents ?? [], world.clock.tick),
      olfaction: smellField(human, world),
      touch: touchField(human, world),
      proprioception: proprioceptionField(human),
    },
    body: {
      heartbeat: Math.round(human.cardiovascular.heartRateBpm),
      temperature: Math.round(human.metabolism.coreTempC * 100) / 100,
      stamina: Math.round(human.motor.stamina * 100) / 100,
      consciousness: Math.round(human.autonomic.consciousness * 100) / 100,
      status: human.health.status,
      actionInProgress: human.action ? { type: human.action.type, ticksLeft: human.action.ticksLeft } : null,
    },
  };
}


