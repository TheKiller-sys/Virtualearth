import { WORLD_CONFIG, BIOME } from './config.js';
import { clamp, clamp01, smoothstep } from '../util/math.js';
import { computeCoastDistance, assignBiomes } from './terrain.js';

// Hidrología: drenaje D8, ríos, lagos, acuíferos, escorrentía e infiltración.
// El ciclo del agua se completa en climate.js (evaporación/condensación/lluvia).

// Dirección de drenaje por descenso más pronunciado.
export function computeFlowDirections(grid) {
  const { width, height, size, elevation } = grid;
  const dir = grid.flowDir;
  dir.fill(-1);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (elevation[i] < WORLD_CONFIG.seaLevel) continue; // el mar no drena
      let bestSlope = 0;
      let best = -1;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const ni = ny * width + nx;
          const len = dx !== 0 && dy !== 0 ? 1.414 : 1;
          const slope = (elevation[i] - elevation[ni]) / len;
          if (slope > bestSlope) {
            bestSlope = slope;
            best = ni;
          }
        }
      }
      dir[i] = best;
    }
  }
  return dir;
}

// Acumulación de flujo: procesa celdas de mayor a menor elevación.
export function computeFlowAccumulation(grid) {
  const { size, elevation, flowDir } = grid;
  const order = new Int32Array(size);
  for (let i = 0; i < size; i++) order[i] = i;
  // Orden ascendente de elevación -> recorremos al revés.
  const sorted = Array.from(order).sort((a, b) => elevation[a] - elevation[b]);

  const acc = grid.riverFlow;
  acc.fill(1); // cada celda aporta 1 unidad (lluvia local)

  // Zonas de captación: más lluvia efectiva en laderas húmedas.
  for (let i = 0; i < size; i++) {
    acc[i] = 0.5 + grid.soilWater[i] * 1.5;
  }

  for (let k = sorted.length - 1; k >= 0; k--) {
    const i = sorted[k];
    const n = flowDir[i];
    if (n >= 0 && elevation[i] >= WORLD_CONFIG.seaLevel) {
      acc[n] += acc[i];
    }
  }
  return acc;
}

// Detecta cuencas endorreicas (sumideros) y las convierte en lagos.
export function detectLakes(grid) {
  const { size, elevation, flowDir } = grid;
  let lakes = 0;
  for (let i = 0; i < size; i++) {
    if (elevation[i] < WORLD_CONFIG.seaLevel) continue;
    if (flowDir[i] === -1 && grid.riverFlow[i] > 12) {
      grid.isFreshWater[i] = 1;
      grid.waterDepth[i] = Math.min(12, 0.5 + grid.riverFlow[i] * 0.01);
      lakes++;
      // El lago desborda por su punto más bajo.
      const neigh = grid.neighborIndices(i);
      let lowest = -1;
      let lowE = elevation[i];
      for (const n of neigh) {
        if (elevation[n] < lowE) {
          lowE = elevation[n];
          lowest = n;
        }
      }
      if (lowest >= 0) flowDir[i] = lowest;
    }
  }
  return lakes;
}

// Marca ríos donde la acumulación supera el umbral y propaga frescura aguas abajo.
export function carveRivers(grid) {
  const { size, elevation } = grid;
  const threshold = 55;
  let riverCells = 0;
  for (let i = 0; i < size; i++) {
    if (elevation[i] < WORLD_CONFIG.seaLevel) continue;
    if (grid.isFreshWater[i] === 1) continue;
    if (grid.riverFlow[i] >= threshold) {
      grid.isFreshWater[i] = 1;
      // Ancho y caudal en función de la acumulación.
      grid.waterDepth[i] = clamp(0.4 + grid.riverFlow[i] / 400, 0.4, 6);
      riverCells++;
    }
  }
  return riverCells;
}

// Humedad del suelo inicial: cerca del agua y de los ríos hay más.
export function initializeSoilWater(grid) {
  const { size } = grid;
  for (let i = 0; i < size; i++) {
    const e = grid.elevation[i];
    if (e < WORLD_CONFIG.seaLevel) {
      grid.soilWater[i] = 1;
      grid.groundWater[i] = 1;
      continue;
    }
    const wet = grid.isFreshWater[i] === 1 ? 1 : 0;
    const coastWet = 1 - smoothstep(0, 14, grid.coastDistance[i]);
    const base = (grid.airMoisture[i] / 24) * 0.75;
    grid.soilWater[i] = clamp01(wet * 0.9 + coastWet * 0.35 + base * 0.5);
    grid.groundWater[i] = clamp01(coastWet * 0.6 + base * 0.4 + wet * 0.4);
  }
}

// Pasada completa de generación hidrológica.
export function computeHydrology(grid) {
  computeCoastDistance(grid);
  initializeSoilWater(grid);
  computeFlowDirections(grid);
  computeFlowAccumulation(grid);
  const lakes = detectLakes(grid);
  const rivers = carveRivers(grid);
  // Los ríos y lagos alteran la humedad local.
  for (let i = 0; i < grid.size; i++) {
    if (grid.isFreshWater[i]) {
      grid.soilWater[i] = clamp01(grid.soilWater[i] + 0.35);
      grid.groundWater[i] = clamp01(grid.groundWater[i] + 0.45);
    }
  }
  assignBiomes(grid);
  return { lakes, rivers };
}

// --- Simulación hidrológica continua -------------------------------------

// Infiltración + escorrentía + percolación. Se llama desde el subsistema de clima
// con el dt en ticks.
export function stepHydrology(grid, dtTicks, rng) {
  const { width, height, size } = grid;
  const dtMin = dtTicks; // 1 tick = 1 minuto simulado
  // Coeficientes por material.
  const INFILTRATION = 0.0045;
  const RUNOFF = 0.02;
  const PERCOLATION = 0.0006;
  const BASE_FLOW = 0.0009;
  const FLOW_SPEED = 0.35;

  // 1. Reparto de la precipitación.
  for (let i = 0; i < size; i++) {
    const p = grid.precip[i];
    if (p <= 0) continue;
    const depth = grid.soilDepth[i];
    const capacity = clamp01(depth / 3);
    const infil = p * INFILTRATION * dtMin * (0.4 + capacity * 1.6);
    const runoff = p * RUNOFF * dtMin * (1.2 - capacity);
    grid.soilWater[i] = clamp01(grid.soilWater[i] + infil * 0.05);
    // El agua que no infiltra ni escurre se contabiliza como escorrentía superficial.
    grid.sediment[i] += runoff * 0.01;
    grid.precip[i] = 0;
  }

  // 2. Percolación a acuífero y recarga capilar.
  for (let i = 0; i < size; i++) {
    const sw = grid.soilWater[i];
    if (sw > 0.55) {
      const perc = (sw - 0.55) * PERCOLATION * dtMin;
      grid.soilWater[i] -= perc * 0.15;
      grid.groundWater[i] = clamp01(grid.groundWater[i] + perc * 0.1);
    }
  }

  // 3. Transporte por escorrentía hacia el vecino de menor elevación.
  const delta = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const sw = grid.soilWater[i];
    const excess = sw - 0.72;
    if (excess <= 0) continue;
    const target = grid.flowDir[i];
    if (target < 0) continue;
    const move = excess * FLOW_SPEED * Math.min(1, dtMin / 10);
    delta[i] -= move;
    delta[target] += move * 0.94; // 6% se retiene como sedimento/humedad
  }
  for (let i = 0; i < size; i++) {
    if (delta[i] !== 0) grid.soilWater[i] = clamp01(grid.soilWater[i] + delta[i]);
  }

  // 4. Caudal base de acuíferos hacia ríos y manantiales.
  for (let i = 0; i < size; i++) {
    const gw = grid.groundWater[i];
    if (gw > 0.25) {
      const flow = (gw - 0.25) * BASE_FLOW * dtMin;
      grid.groundWater[i] -= flow * 0.2;
      const target = grid.flowDir[i];
      if (target >= 0) grid.soilWater[target] = clamp01(grid.soilWater[target] + flow * 0.5);
    }
  }

  // 5. Dinámica de ríos: crecen con la lluvia, se secan en sequía.
  for (let i = 0; i < size; i++) {
    if (!grid.isFreshWater[i]) continue;
    const fed = grid.soilWater[i] * 0.02 + grid.groundWater[i] * 0.01;
    const evap = Math.max(0, grid.temperature[i]) * 0.00004 * dtMin;
    grid.waterDepth[i] = Math.max(0.05, grid.waterDepth[i] + fed * dtMin * 0.4 - evap);
  }

  // 6. Escorrentía de ribera: el río humedece las celdas adyacentes.
  if (rng) {
    for (let k = 0; k < 400; k++) {
      const i = (rng.next() * size) | 0;
      if (!grid.isFreshWater[i]) continue;
      const x = i % width;
      const y = (i / width) | 0;
      const dx = rng.int(-1, 1);
      const dy = rng.int(-1, 1);
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const ni = ny * width + nx;
      grid.soilWater[ni] = clamp01(grid.soilWater[ni] + 0.06);
    }
  }
}

// ¿Es navegable/transitable esta celda? Se usa para fauna acuática y natación.
export function isWaterTile(grid, i) {
  return grid.elevation[i] < WORLD_CONFIG.seaLevel || grid.isFreshWater[i] === 1;
}
