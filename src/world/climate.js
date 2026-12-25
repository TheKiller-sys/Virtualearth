import { WORLD_CONFIG } from './config.js';
import { fbm2D } from '../util/noise.js';
import { clamp, clamp01, smoothstep } from '../util/math.js';
import { stepHydrology } from './hydrology.js';

// Clima: temperatura, viento, evaporación, condensación, precipitación, nieve y rayos.
// Cierra el ciclo del agua junto con hydrology.js.

const TETENS_A = 0.6108; // kPa
const TETENS_B = 17.27;
const TETENS_C = 237.3;

export function saturationVaporPressure(T) {
  return TETENS_A * Math.exp((TETENS_B * T) / (T + TETENS_C)); // kPa
}

// Campo de viento: dirección dominante por estación + turbulencia fBm.
export function updateWind(grid, clock, seed) {
  const { width, height } = grid;
  const seasonAngle = (clock.seasonIndex * Math.PI) / 2 + Math.PI * 0.25;
  const baseAngle = seasonAngle + (fbm2D(clock.day * 0.05, 3.1, seed + 88, { octaves: 3 }) - 0.5) * 1.6;
  const strength = 0.35 + 0.65 * clock.seasonalWarmth;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const local = (fbm2D(x * 0.02, y * 0.02, seed + 1111, { octaves: 3 }) - 0.5) * 2.2;
      const a = baseAngle + local * 0.6;
      // Los obstáculos altos frenan el viento.
      const terrainFactor = 1 - smoothstep(0.62, 0.95, grid.elevation[i]) * 0.6;
      const s = strength * terrainFactor * (0.7 + fbm2D(x * 0.05 + clock.tick * 0.001, y * 0.05, seed + 222, { octaves: 2 }) * 0.6);
      grid.windX[i] = Math.cos(a) * s;
      grid.windY[i] = Math.sin(a) * s;
    }
  }
}

// Temperatura instantánea por celda: base + estación (según hemisferio) + día/noche.
export function updateTemperature(grid, clock) {
  const { width, height } = grid;
  const seasonWarmth = clock.seasonalWarmth; // 0..1
  const seasonalOffset = (seasonWarmth - 0.5) * 30; // ±15 °C
  const hour = clock.hour;
  // Mínimo a las ~5h, máximo a las ~15h.
  const diurnalAmp = 6.5 * (0.45 + 0.55 * (1 - grid.size ? 0 : 0));
  const diurnalPhase = -Math.cos((2 * Math.PI * (hour - 5)) / 24);
  const sunlight = clock.sunlight;

  for (let y = 0; y < height; y++) {
    // Hemisferio norte (y < height/2) usa el offset estacional directo; sur invertido.
    const hemisphere = y < height / 2 ? 1 : -1;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const base = grid.temperatureBase[i];
      const altMeters = grid.elevation[i] * WORLD_CONFIG.metersPerElevationUnit;
      const lapse = (altMeters / 1000) * WORLD_CONFIG.lapseRateCPerKm;
      // El agua tiene inercia térmica: se atenúa la oscilación diaria.
      const isWater = grid.elevation[i] < WORLD_CONFIG.seaLevel || grid.isFreshWater[i] === 1;
      const amp = isWater ? diurnalAmp * 0.3 : diurnalAmp;
      let t = base + seasonalOffset * hemisphere - lapse + diurnalPhase * amp;
      // Nubes: reducen el enfriamiento nocturno y el calentamiento diurno.
      const cloud = grid.cloud[i];
      t += cloud * (clock.isDay ? -2.0 : 2.5);
      // Calor del fuego cercano.
      t += grid.fire[i] * 45;
      // Nieve: albedo -> realimentación fría.
      t -= smoothstep(0.5, 6, grid.snow[i]) * 2.5;
      // Sol directo sobre roca desnuda.
      t += sunlight * (1 - cloud) * 1.5 * (1 - (grid.soilWater[i] || 0) * 0.3);
      grid.temperature[i] = clamp(t, WORLD_CONFIG.minTemperatureC, WORLD_CONFIG.maxTemperatureC);
    }
  }
}

// Evaporación desde océanos, lagos y ríos + transpiración de la vegetación.
export function stepEvaporation(grid, clock, dtTicks) {
  const { size } = grid;
  const dtMin = dtTicks;
  const sun = clock.sunlight;
  if (sun <= 0.02) {
    // De noche hay condensación de rocío, no evaporación.
    for (let i = 0; i < size; i++) {
      if (grid.temperature[i] < grid.temperatureBase[i] - 2 && grid.soilWater[i] > 0.15) {
        grid.airMoisture[i] = Math.min(40, grid.airMoisture[i] + 0.0004 * dtMin);
      }
    }
    return;
  }
  for (let i = 0; i < size; i++) {
    const isWater = grid.elevation[i] < WORLD_CONFIG.seaLevel || grid.isFreshWater[i] === 1;
    const T = grid.temperature[i];
    const es = saturationVaporPressure(T);
    const ea = saturationVaporPressure(T - 4) * clamp01(grid.airMoisture[i] / 24);
    const windSpeed = Math.hypot(grid.windX[i], grid.windY[i]);
    const windFac = 0.35 + windSpeed * 1.1;

    let flux = 0;
    if (isWater) {
      flux = (es - ea) * 0.018 * windFac;
    } else if (grid.soilWater[i] > 0.08) {
      // Transpiración: proporcional a biomasa vegetal y agua disponible.
      flux = (es - ea) * 0.006 * windFac * grid.vegetation[i] * grid.soilWater[i];
      if (flux > 0) grid.soilWater[i] = clamp01(grid.soilWater[i] - flux * 0.0006 * dtMin);
    }
    if (flux > 0) {
      grid.airMoisture[i] = clamp(grid.airMoisture[i] + flux * 0.06 * dtMin * sun, 0, 60);
    }
  }
}

// Advección semi-lagrangiana de humedad y nubes por el viento.
export function advectAtmosphere(grid, dtTicks) {
  const { width, height } = grid;
  const dtScale = Math.min(1.5, dtTicks * 0.01);
  const newMoisture = new Float32Array(grid.size);
  const newCloud = new Float32Array(grid.size);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const vx = grid.windX[i] * dtScale;
      const vy = grid.windY[i] * dtScale;
      const srcX = clamp(x - vx, 0, width - 1);
      const srcY = clamp(y - vy, 0, height - 1);
      newMoisture[i] = grid.sample(grid.airMoisture, srcX, srcY);
      newCloud[i] = grid.sample(grid.cloud, srcX, srcY) * 0.985; // disipación lenta
    }
  }
  grid.airMoisture.set(newMoisture);
  grid.cloud.set(newCloud);
}

// Condensación, precipitación, nieve y rayos.
export function stepPrecipitation(grid, clock, dtTicks, rng, onLightning) {
  const { size } = grid;
  const dtMin = dtTicks;

  for (let i = 0; i < size; i++) {
    const T = grid.temperature[i];
    // Capacidad de saturación de la columna: más capacidad con más calor.
    const capacity = 8 + Math.max(0, T) * 0.9 + Math.max(0, T) * 0.12 * Math.max(0, T);
    const m = grid.airMoisture[i];

    if (m > capacity) {
      const excess = m - capacity;
      const cond = excess * 0.09 * dtMin;
      grid.airMoisture[i] -= cond;
      grid.cloud[i] = clamp01(grid.cloud[i] + cond * 0.08);

      if (grid.cloud[i] > 0.55) {
        const drop = cond * 0.55;
        grid.cloud[i] = clamp01(grid.cloud[i] - drop * 0.05);
        if (T <= 0.5) {
          // Nieve
          grid.snow[i] = Math.min(400, grid.snow[i] + drop * 0.12);
          grid.precip[i] += drop * 0.2;
        } else {
          grid.precip[i] += drop * 0.5;
        }
      }
    }

    // Fusión de nieve.
    if (grid.snow[i] > 0 && T > 1.5) {
      const melt = Math.min(grid.snow[i], (T - 1.5) * 0.02 * dtMin);
      grid.snow[i] -= melt;
      grid.precip[i] += melt * 0.1;
    }

    // Escarcha en noches frías.
    if (T < -1 && grid.soilWater[i] > 0.2) {
      grid.snow[i] = Math.min(400, grid.snow[i] + 0.001 * dtMin);
    }
  }

  // Tormentas y rayos: nubes densas + calor + humedad.
  for (let k = 0; k < 60; k++) {
    const i = (rng.next() * size) | 0;
    if (grid.cloud[i] > 0.85 && grid.airMoisture[i] > 18 && grid.temperature[i] > 14) {
      if (rng.chance(0.012)) {
        grid.lightning[i] += 1;
        grid.temperature[i] = Math.min(120, grid.temperature[i] + 30);
        if (onLightning) onLightning(i);
      }
    }
  }
}

// Paso completo de clima. Devuelve estado global para el snapshot.
export function stepClimate(grid, clock, dtTicks, rng, seed, onLightning) {
  updateWind(grid, clock, seed);
  updateTemperature(grid, clock);
  stepEvaporation(grid, clock, dtTicks);
  advectAtmosphere(grid, dtTicks);
  stepPrecipitation(grid, clock, dtTicks, rng, onLightning);
  stepHydrology(grid, dtTicks, rng);

  // Resumen global: presión/temperatura media, útil para la API y los cerebros.
  let sumT = 0;
  let sumC = 0;
  let sumHum = 0;
  for (let i = 0; i < grid.size; i++) {
    sumT += grid.temperature[i];
    sumC += grid.cloud[i];
    sumHum += grid.airMoisture[i];
  }
  const n = grid.size;
  return {
    meanTemperatureC: sumT / n,
    meanCloud: sumC / n,
    meanMoisture: sumHum / n,
    sunlight: clock.sunlight,
  };
}
