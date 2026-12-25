import { WORLD_CONFIG } from './config.js';
import { clamp01 } from '../util/math.js';

// Fuego: ignición, propagación avivada por viento, consumo de combustible,
// transferencia de calor y descomposición de la materia orgánica.

export function ignitionTemperature(grid, i) {
  // El combustible húmedo necesita más energía para prender.
  const wet = grid.soilWater[i];
  const fuelMoisture = clamp01(wet * 0.9 + grid.snow[i] * 0.1);
  return 120 + fuelMoisture * 260; // °C equivalentes del modelo térmico
}

export function igniteCell(grid, i, strength = 1) {
  if (grid.fire[i] > 0.05) return false;
  if (grid.fuel[i] < 0.05 && grid.vegetation[i] < 0.1) return false;
  const threshold = ignitionTemperature(grid, i);
  if (grid.temperature[i] < threshold && strength < 0.8) return false;
  grid.fire[i] = clamp01(0.25 * strength + 0.15);
  return true;
}

// Un rayo cae en la celda i: ignición directa con probabilidad dependiente de humedad.
export function lightningStrike(grid, i, rng) {
  const dry = 1 - clamp01(grid.soilWater[i]);
  if (rng.chance(0.15 + dry * 0.55)) {
    return igniteCell(grid, i, 1.0 + dry);
  }
  return false;
}

// Paso de combustión.
export function stepFire(grid, clock, dtTicks, rng, hooks = {}) {
  const { size } = grid;
  const spreading = new Float32Array(size);
  let burning = 0;

  for (let i = 0; i < size; i++) {
    const intensity = grid.fire[i];
    if (intensity <= 0.01) continue;
    burning++;

    // Consumo de combustible y liberación de calor.
    const fuelAvail = grid.fuel[i] + grid.vegetation[i] * 0.8;
    const consumption = Math.min(fuelAvail, intensity * 0.02 * dtTicks);
    grid.fuel[i] = Math.max(0, grid.fuel[i] - consumption);
    grid.vegetation[i] = Math.max(0, grid.vegetation[i] - consumption * 0.7);
    grid.temperature[i] = Math.min(150, grid.temperature[i] + consumption * 380);

    // La humedad del suelo se evapora.
    if (grid.soilWater[i] > 0) {
      grid.soilWater[i] = Math.max(0, grid.soilWater[i] - consumption * 0.5);
      grid.airMoisture[i] += consumption * 0.3;
    }

    // Ceniza y materia orgánica quemada.
    grid.ash[i] = clamp01(grid.ash[i] + consumption * 0.25);
    grid.decay[i] = clamp01(grid.decay[i] + consumption * 0.05);
    grid.burnScar[i] = clamp01(grid.burnScar[i] + consumption * 0.4);

    // Propagación a vecinos: favorecida por el viento y la falta de agua.
    const windSpeed = Math.hypot(grid.windX[i], grid.windY[i]);
    const windDir = Math.atan2(grid.windY[i], grid.windX[i]);
    const neigh = grid.neighborIndices(i);
    const x = i % grid.width;
    const y = (i / grid.width) | 0;
    for (const n of neigh) {
      const neighborFuel = grid.fuel[n] + grid.vegetation[n] * 0.8;
      if (neighborFuel < 0.06) continue;
      const nx = n % grid.width;
      const ny = (n / grid.width) | 0;
      const dirToNeighbor = Math.atan2(ny - y, nx - x);
      const alignment = Math.cos(dirToNeighbor - windDir);
      const windBoost = 1 + Math.max(0, alignment) * windSpeed * 1.8;
      const moistureBlock = 1 - clamp01(grid.soilWater[n] * 0.9 + grid.snow[n] * 0.05);
      const chance = 0.055 * intensity * windBoost * moistureBlock * dtTicks;
      spreading[n] += chance;
    }

    // Extinción: sin combustible o con lluvia fuerte.
    const drowning = grid.precip[i] > 0 ? 0.02 : 0;
    grid.fire[i] = clamp01(intensity - (0.012 + drowning) * dtTicks - (fuelAvail < 0.1 ? 0.04 * dtTicks : 0));
    if (grid.fire[i] < 0.02) grid.fire[i] = 0;
  }

  // Aplica la propagación acumulada.
  for (let i = 0; i < size; i++) {
    const chance = spreading[i];
    if (chance <= 0.001) continue;
    if (chance >= 1 || rng.chance(chance)) {
      igniteCell(grid, i, 1);
      if (hooks.onIgnite) hooks.onIgnite(i);
    }
  }

  return { burning };
}

// Descomposición: la materia muerta vuelve al suelo como nutrientes.
export function stepDecomposition(grid, dtTicks) {
  const { size } = grid;
  for (let i = 0; i < size; i++) {
    const d = grid.decay[i];
    if (d <= 0.001) continue;
    // Más rápida en calor y humedad.
    const tempFactor = clamp01((grid.temperature[i] - 2) / 35) * 0.9 + 0.1;
    const moistFactor = clamp01(0.3 + grid.soilWater[i] * 0.7);
    const rate = 0.004 * dtTicks * tempFactor * moistFactor;
    const decayed = Math.min(d, rate);
    grid.decay[i] -= decayed;
    grid.nutrients[i] = clamp01(grid.nutrients[i] + decayed * 0.85);
    grid.soilDepth[i] = Math.min(12, grid.soilDepth[i] + decayed * 0.06);
    grid.airMoisture[i] += decayed * 0.5; // CO2/vapor del compostaje
  }
}

// Transferencia de calor entre celdas adyacentes (conducción + convección).
export function stepHeatTransfer(grid, dtTicks) {
  const { width, height } = grid;
  const k = 0.004 * Math.min(dtTicks, 20);
  const delta = new Float32Array(grid.size);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const t = grid.temperature[i];
      const e = grid.temperature[i + 1];
      const w = grid.temperature[i - 1];
      const n = grid.temperature[i - width];
      const s = grid.temperature[i + width];
      const avg = (e + w + n + s) / 4;
      delta[i] = (avg - t) * k;
    }
  }
  for (let i = 0; i < grid.size; i++) {
    if (delta[i] !== 0) grid.temperature[i] += delta[i];
  }
}

export function initFuel(grid) {
  for (let i = 0; i < grid.size; i++) {
    grid.fuel[i] = clamp01(grid.vegetation[i] * 0.8 + grid.soilDepth[i] * 0.05);
  }
}
