import { consume, hasItems, countItem } from './inventory.js';
import { WORLD_CONFIG } from '../world/config.js';
import { clamp, clamp01, dist2 } from '../util/math.js';

// Construcción: estructuras colocables en el mundo con propiedades físicas.
// Requieren materiales, tiempo y un terreno válido.

export const BLUEPRINTS = {
  campfire: {
    id: 'campfire', type: 'campfire', name: 'Hogueras',
    inputs: { wood: 3, stone: 2 }, ticks: 40,
    solid: false, blocksMovement: false, providesLight: true, providesHeat: true,
    warmthC: 12, lightRadius: 5, fuelPerHour: 0.4,
  },
  shelter: {
    id: 'shelter', type: 'shelter', name: 'Refugio',
    inputs: { wood: 12, fiber: 4 }, ticks: 180,
    solid: true, blocksMovement: false, contains: true, insulation: 0.7,
  },
  house: {
    id: 'house', type: 'house', name: 'Casa',
    inputs: { wood: 30, stone: 10 }, ticks: 480,
    solid: true, blocksMovement: false, contains: true, insulation: 0.85,
  },
  wall: {
    id: 'wall', type: 'wall', name: 'Pared',
    inputs: { stone: 6 }, ticks: 90,
    solid: true, blocksMovement: true, insulation: 0.6,
  },
  door: {
    id: 'door', type: 'door', name: 'Puerta',
    inputs: { door: 1 }, ticks: 30,
    solid: true, blocksMovement: false, passable: true, insulation: 0.5,
  },
  window: {
    id: 'window', type: 'window', name: 'Ventana',
    inputs: { window: 1 }, ticks: 30,
    solid: true, blocksMovement: false, insulation: 0.2, providesLight: true,
  },
  bridge: {
    id: 'bridge', type: 'bridge', name: 'Puente',
    inputs: { wood: 8, stone: 4 }, ticks: 120,
    solid: false, blocksMovement: false, passable: true, overWater: true,
  },
  road: {
    id: 'road', type: 'road', name: 'Camino',
    inputs: { stone: 2 }, ticks: 25,
    solid: false, blocksMovement: false, passable: true, moveBonus: 1.3,
  },
  storage: {
    id: 'storage', type: 'storage', name: 'Almacén',
    inputs: { wood: 8 }, ticks: 90,
    solid: true, blocksMovement: false, stores: true, capacityKg: 200,
  },
};

export function canBuild(world, human, blueprint, x, y) {
  const grid = world.grid;
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (!grid.inBounds(ix, iy)) return { ok: false, reason: 'out_of_bounds' };

  if (!hasItems(human.inventory, blueprint.inputs)) {
    return { ok: false, reason: 'missing_materials' };
  }
  const i = grid.idx(ix, iy);
  const isWater = grid.elevation[i] < WORLD_CONFIG.seaLevel || grid.isFreshWater[i] === 1;

  if (isWater && !blueprint.overWater) return { ok: false, reason: 'needs_land' };
  if (!isWater && blueprint.overWater) return { ok: false, reason: 'needs_water' };
  if (grid.elevation[i] > 0.9 && blueprint.solid) return { ok: false, reason: 'too_steep' };

  // No construir sobre otra estructura.
  for (const s of world.structures.list) {
    if (Math.round(s.x) === ix && Math.round(s.y) === iy) return { ok: false, reason: 'occupied' };
  }

  // El peso total no debe superar lo que la persona puede cargar.
  if (blueprint.inputs.stone && countItem(human.inventory, 'stone') < blueprint.inputs.stone) {
    return { ok: false, reason: 'missing_materials' };
  }
  return { ok: true };
}

let nextStructureId = 1;

export function placeStructure(world, human, blueprint, x, y) {
  const check = canBuild(world, human, blueprint, x, y);
  if (!check.ok) return check;
  consume(human.inventory, blueprint.inputs);

  const structure = {
    id: `STR_${String(nextStructureId++).padStart(5, '0')}`,
    type: blueprint.type,
    name: blueprint.name,
    x: Math.round(x),
    y: Math.round(y),
    solid: blueprint.solid ?? false,
    blocksMovement: blueprint.blocksMovement ?? false,
    passable: blueprint.passable ?? false,
    insulation: blueprint.insulation ?? 0,
    contains: blueprint.contains ?? false,
    providesLight: blueprint.providesLight ?? false,
    providesHeat: blueprint.providesHeat ?? false,
    lit: blueprint.type === 'campfire',
    warmthC: blueprint.warmthC ?? 0,
    fuelRemaining: blueprint.type === 'campfire' ? 100 : 0,
    stored: [],
    storedKj: 0,
    capacityKg: blueprint.capacityKg ?? 0,
    builtBy: human.id,
    builtTick: world.clock.tick,
    integrity: 1,
    alive: true,
  };
  world.structures.list.push(structure);

  // Un puente modifica la transitabilidad del agua; un camino, la velocidad.
  if (blueprint.type === 'bridge') world.structures.bridges.add(`${structure.x},${structure.y}`);
  if (blueprint.type === 'road') world.structures.roads.add(`${structure.x},${structure.y}`);

  return { ok: true, structure };
}

// Actualiza las estructuras: consumo de combustible, decaimiento, calor.
export function stepStructures(world, dtTicks) {
  const { structures, grid } = world;
  const dtHours = dtTicks / 60;
  let changed = false;

  for (let i = structures.list.length - 1; i >= 0; i--) {
    const s = structures.list[i];

    if (s.type === 'campfire' && s.lit) {
      s.fuelRemaining -= (0.4 / 60) * dtTicks * 60 / 60 * 60;
      // Consume ~0.4 unidades de leña por hora simulada.
      s.fuelRemaining = Math.max(0, s.fuelRemaining - 0.4 * dtHours);
      if (s.fuelRemaining <= 0) {
        s.lit = false;
      } else {
        const ci = grid.idx(clamp(s.x, 0, grid.width - 1), clamp(s.y, 0, grid.height - 1));
        grid.temperature[ci] = Math.min(150, grid.temperature[ci] + 0.2 * dtTicks);
        // Riesgo de incendio en seco.
        if (grid.soilWater[ci] < 0.15 && grid.vegetation[ci] > 0.3 && Math.random() < 0.0002 * dtTicks) {
          world.emit({ type: 'fire_started', x: s.x, y: s.y, cause: 'campfire' });
          world.igniteAt?.(ci);
        }
        changed = true;
      }
    }

    // Decaimiento por lluvia y tiempo.
    const ci = grid.idx(clamp(s.x, 0, grid.width - 1), clamp(s.y, 0, grid.height - 1));
    if (grid.precip[ci] > 2 && s.type !== 'bridge' && s.type !== 'road') {
      s.integrity = Math.max(0, s.integrity - 0.0002 * dtTicks);
    }
    if (grid.fire[ci] > 0.5) s.integrity = Math.max(0, s.integrity - 0.01 * dtTicks);

    if (s.integrity <= 0.05) {
      structures.list.splice(i, 1);
      structures.bridges.delete(`${s.x},${s.y}`);
      structures.roads.delete(`${s.x},${s.y}`);
      world.emit({ type: 'structure_destroyed', id: s.id, x: s.x, y: s.y });
      changed = true;
    }
  }
  return changed;
}

export function createStructureSystem() {
  return { list: [], bridges: new Set(), roads: new Set(), toJSON, loadJSON };
}

function toJSON() {
  return { list: this.list, bridges: [...this.bridges], roads: [...this.roads] };
}

function loadJSON(data) {
  this.list = data.list ?? [];
  this.bridges = new Set(data.bridges ?? []);
  this.roads = new Set(data.roads ?? []);
}

// ¿Hay una estructura que bloquea el paso en esa celda? Las paredes son
// sólidas de verdad: antes `blocksMovement` se declaraba y no se consultaba.
export function blockingAt(structures, x, y) {
  if (!structures?.list?.length) return null;
  const ix = Math.round(x);
  const iy = Math.round(y);
  for (const s of structures.list) {
    if (!s.blocksMovement) continue;
    if (s.x === ix && s.y === iy) return s;
  }
  return null;
}

// Efecto de un refugio sobre el ambiente del organismo.
// Un techo aísla; las paredes alrededor cortan la convección y refuerzan el
// aislamiento. Una hoguera encendida aporta calor real.
export function shelterEffect(structures, x, y) {
  let warmth = 0;
  let roof = 0;
  let walls = 0;
  for (const s of structures.list) {
    const d = dist2(x, y, s.x, s.y);
    if (d > 2.2) continue;
    if (s.contains && d <= 1.5) roof = Math.max(roof, s.insulation ?? 0);
    if (s.blocksMovement) walls++;
    if (s.providesHeat && s.lit && d <= 1.8) warmth += s.warmthC ?? 0;
  }
  // El techo da casi todo el aislamiento; cada pared suma un poco hasta un tope.
  const insulation = clamp01(roof + Math.min(0.25, walls * 0.05));
  return { warmthC: warmth, insulation, walls };
}
