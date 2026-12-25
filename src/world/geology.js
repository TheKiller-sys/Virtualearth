import { WORLD_CONFIG } from './config.js';
import { fbm2D, valueNoise3D, ridged2D } from '../util/noise.js';
import { clamp, clamp01, smoothstep } from '../util/math.js';

// Geología: yacimientos, cuevas, erosión, sedimentación y formación de suelos.

export const MINERAL = {
  NONE: 0,
  STONE: 1 << 0,
  COAL: 1 << 1,
  IRON: 1 << 2,
  COPPER: 1 << 3,
  GOLD: 1 << 4,
  CLAY: 1 << 5,
  SALT: 1 << 6,
  SULFUR: 1 << 7,
  CRYSTAL: 1 << 8,
};

export const MINERAL_INFO = {
  [MINERAL.STONE]: { id: 'STONE', hardness: 0.55, value: 0.1 },
  [MINERAL.COAL]: { id: 'COAL', hardness: 0.35, value: 0.5, combustible: true },
  [MINERAL.IRON]: { id: 'IRON', hardness: 0.8, value: 0.9 },
  [MINERAL.COPPER]: { id: 'COPPER', hardness: 0.65, value: 0.8 },
  [MINERAL.GOLD]: { id: 'GOLD', hardness: 0.6, value: 3.0 },
  [MINERAL.CLAY]: { id: 'CLAY', hardness: 0.2, value: 0.3 },
  [MINERAL.SALT]: { id: 'SALT', hardness: 0.3, value: 0.4 },
  [MINERAL.SULFUR]: { id: 'SULFUR', hardness: 0.25, value: 0.7, combustible: true },
  [MINERAL.CRYSTAL]: { id: 'CRYSTAL', hardness: 0.5, value: 1.8 },
};

// Distribución inicial de minerales y sistemas de cuevas.
export function generateGeology(grid, seed) {
  const { width, height, size } = grid;
  let caveCells = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const e = grid.elevation[i];
      const land = e >= WORLD_CONFIG.seaLevel;

      // Cuevas: ruido 3D evaluado en una banda de profundidad fija.
      // Así las cuevas se agrupan en "sistemas" con entradas, no en celdas sueltas.
      const caveNoise = valueNoise3D(x * 0.055, y * 0.055, 0.5, seed + 4001);
      const tunnel = ridged2D(x * 0.03, y * 0.03, seed + 5002, { octaves: 3 });
      const isCave = land && e > WORLD_CONFIG.seaLevel + 0.01 && caveNoise > 0.66 && tunnel > 0.45 && e < 0.93;
      if (isCave) {
        grid.cave[i] = 1;
        grid.caveCeiling[i] = e;
        caveCells++;
      }

      // Volcanes activos: picos con ruido billow alto.
      if (land && e > 0.82) {
        const v = fbm2D(x * 0.04, y * 0.04, seed + 7007, { octaves: 3 });
        if (v > 0.72) grid.volcanic[i] = clamp01((v - 0.72) * 4);
      }

      if (!land) continue;

      // Yacimientos: la ley depende de la geología local y la profundidad.
      let mask = 0;
      let grade = 0;
      const bedrock = smoothstep(0.55, 0.95, e);
      const ironN = fbm2D(x * 0.035, y * 0.035, seed + 8100, { octaves: 3 });
      const coalN = fbm2D(x * 0.03, y * 0.03, seed + 8200, { octaves: 3 });
      const copperN = fbm2D(x * 0.04, y * 0.04, seed + 8300, { octaves: 3 });
      const goldN = fbm2D(x * 0.025, y * 0.025, seed + 8400, { octaves: 3 });

      if (bedrock > 0.25 || grid.cave[i]) mask |= MINERAL.STONE;
      if (coalN > 0.62 && e < 0.75) mask |= MINERAL.COAL;
      if (ironN > 0.68 && (bedrock > 0.2 || grid.cave[i])) mask |= MINERAL.IRON;
      if (copperN > 0.7 && grid.cave[i]) mask |= MINERAL.COPPER;
      if (goldN > 0.8 && grid.cave[i]) mask |= MINERAL.GOLD;
      if (grid.coastDistance[i] < 6 && e < WORLD_CONFIG.seaLevel + 0.08) mask |= MINERAL.CLAY;
      if (grid.isFreshWater[i] === 1 && e < WORLD_CONFIG.seaLevel + 0.1) mask |= MINERAL.CLAY;
      if (grid.soilWater[i] > 0.8 && grid.temperature[i] > 28) mask |= MINERAL.SALT;
      if (grid.volcanic[i] > 0.2) mask |= MINERAL.SULFUR | MINERAL.CRYSTAL;

      grade = clamp01((ironN + copperN + coalN) / 3 + bedrock * 0.3);
      grid.mineral[i] = mask;
      grid.oreGrade[i] = grade;
    }
  }
  return { caveCells };
}

// Erosión y sedimentación: transporte de material desde laderas a cuencas.
export function stepErosion(grid, dtTicks, rng) {
  const { size, elevation } = grid;
  const EROSION_RATE = 0.000035;
  let moved = 0;

  for (let i = 0; i < size; i++) {
    const e = elevation[i];
    if (e < WORLD_CONFIG.seaLevel) continue;
    const target = grid.flowDir[i];
    if (target < 0) continue;

    const hardness = 1 - grid.rockHardness[i] * 0.7;
    const vegProtection = 1 - grid.vegetation[i] * 0.85;
    const rain = Math.min(1, grid.precip[i] * 0.2 + grid.soilWater[i] * 0.4);
    const slope = Math.max(0, elevation[i] - elevation[target]);
    const capacity = slope * 4 + rain;

    let erode = EROSION_RATE * dtTicks * hardness * vegProtection * capacity;
    erode = Math.min(erode, grid.soilDepth[i] * 0.01 + 0.000002);

    if (erode > 0) {
      grid.soilDepth[i] = Math.max(0, grid.soilDepth[i] - erode * 6);
      elevation[i] = Math.max(WORLD_CONFIG.seaLevel, elevation[i] - erode);
      grid.sediment[i] += erode;
      moved += erode;
    }

    // Sedimentación en el destino: lo que llega, se deposita si baja la pendiente.
    const sed = grid.sediment[i];
    if (sed > 0.0005) {
      const deposit = sed * 0.06;
      grid.sediment[i] -= deposit;
      grid.sediment[target] += deposit * 0.7;
      grid.soilDepth[target] = Math.min(12, grid.soilDepth[target] + deposit * 4);
      // El destino se colmata: sube ligeramente.
      elevation[target] = Math.min(0.99, elevation[target] + deposit * 0.12);
    }
  }

  // Difusión lenta: suaviza pendientes extremas (erosión lateral).
  if (rng) {
    for (let k = 0; k < 3000; k++) {
      const i = (rng.next() * size) | 0;
      if (elevation[i] < WORLD_CONFIG.seaLevel) continue;
      const neigh = grid.neighborIndices(i);
      for (const n of neigh) {
        const d = elevation[i] - elevation[n];
        if (d > 0.06) {
          const transfer = (d - 0.06) * 0.004 * dtTicks * 0.1;
          elevation[i] -= transfer;
          elevation[n] += transfer * 0.85;
          grid.sediment[n] += transfer;
          break;
        }
      }
    }
  }

  return { moved };
}

// Formación lenta de suelo fértil y enriquecimiento de yacimientos.
export function stepSoilFormation(grid, dtTicks, rng) {
  const { size } = grid;
  for (let i = 0; i < size; i++) {
    if (grid.elevation[i] < WORLD_CONFIG.seaLevel) continue;
    const organic = grid.decay[i] * 0.5 + grid.vegetation[i] * 0.15;
    const rate = organic * 0.0004 * dtTicks;
    if (rate > 0) {
      grid.soilDepth[i] = Math.min(12, grid.soilDepth[i] + rate);
      grid.decay[i] = Math.max(0, grid.decay[i] - rate * 0.4);
      grid.nutrients[i] = clamp01(grid.nutrients[i] + rate * 0.6);
    }
    // Ceniza volcánica fertiliza.
    if (grid.ash[i] > 0.01) {
      grid.nutrients[i] = clamp01(grid.nutrients[i] + grid.ash[i] * 0.05);
      grid.ash[i] *= 0.97;
    }
    // Lixiviación en zonas muy lluviosas.
    if (grid.soilWater[i] > 0.85 && grid.temperature[i] > 20) {
      grid.nutrients[i] = clamp01(grid.nutrients[i] - 0.0006 * dtTicks);
    }
  }
  // Erosión eólica en desiertos: el suelo fino se pierde.
  if (rng) {
    for (let k = 0; k < 500; k++) {
      const i = (rng.next() * size) | 0;
      if (grid.soilWater[i] < 0.1 && grid.vegetation[i] < 0.05 && grid.soilDepth[i] > 0) {
        grid.soilDepth[i] = Math.max(0, grid.soilDepth[i] - 0.0008 * dtTicks);
      }
    }
  }
}
