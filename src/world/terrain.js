import { fbm2D, ridged2D, warpedFbm2D, billow2D } from '../util/noise.js';
import { clamp, clamp01, smoothstep } from '../util/math.js';
import { seedFromString } from '../util/rng.js';
import { WORLD_CONFIG, BIOME } from './config.js';
import { classifyBiome } from './biomes.js';
import { WorldGrid } from './grid.js';

// Generación procedural del planeta.
// Capas: continentes (fBm con domain warping) -> cordilleras (ridged) ->
// hidrología -> clima base -> biomas. Todo derivado de la semilla.

export function generateWorld(seedString = WORLD_CONFIG.seed, opts = {}) {
  const width = opts.width ?? WORLD_CONFIG.width;
  const height = opts.height ?? WORLD_CONFIG.height;
  const seed = typeof seedString === 'number' ? seedString >>> 0 : seedFromString(String(seedString));

  const grid = new WorldGrid(width, height);
  const N = grid.size;

  // --- 1. Continentes -------------------------------------------------------
  // Máscara de continente de baja frecuencia: decide dónde hay tierra.
  // El warping evita costas rectas y formas demasiado "ruidosas".
  const continentScale = 0.0075;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const nx = x * continentScale;
      const ny = y * continentScale;

      const continent = warpedFbm2D(nx, ny, seed, 1.4, { octaves: 6 });
      // Máscara radial suave: el mundo es un planeta, no un plano infinito.
      const dx = (x / width - 0.5) * 2;
      const dy = (y / height - 0.5) * 2;
      const radial = 1 - Math.min(1, Math.sqrt(dx * dx + dy * dy) * 1.02);
      const mask = clamp01(radial * 1.25);

      let elev = continent * 0.72 + mask * continent * 0.5;
      // Costa: se rebaja el borde para garantizar océano perimetral.
      elev *= 0.35 + mask * 0.75;

      // Cordilleras donde el continente ya es alto: cresta ridged encadenada.
      const mountainBelt = ridged2D(x * 0.012, y * 0.012, seed + 4242, { octaves: 5 });
      const beltMask = smoothstep(0.5, 0.78, continent) * smoothstep(0.25, 0.6, mask);
      elev += mountainBelt * beltMask * 0.5;

      // Detalle de media frecuencia: colinas y valles pequeños.
      const detail = (fbm2D(x * 0.045, y * 0.045, seed + 991, { octaves: 4 }) - 0.5) * 0.11;
      elev += detail * smoothstep(0.3, 0.7, continent);

      // Volcanes aislados: picos cónicos escasos.
      const volcanoNoise = billow2D(x * 0.02, y * 0.02, seed + 7777, 3);
      if (volcanoNoise > 0.92 && elev > 0.55) elev += 0.16;

      grid.elevation[i] = clamp(elev, 0, 1.4);
    }
  }

  normalizeElevation(grid);
  // El nivel del mar se calibra por percentil para garantizar una proporción
  // habitable estable (~55% tierra), en vez de depender de la forma del ruido.
  const seaLevel = calibrateSeaLevel(grid, opts.landFraction ?? 0.55);
  WORLD_CONFIG.seaLevel = seaLevel;
  grid.seaLevel = seaLevel;

  // --- 2. Clima base -------------------------------------------------------
  // Temperatura por latitud (bandas) menos gradiente altitudinal.
  for (let y = 0; y < height; y++) {
    const lat = 1 - Math.abs(y / height - 0.5) * 2; // 1 = ecuador, 0 = polo
    const latTemp = -18 + lat * 52;
    const wobble = (fbm2D(y * 0.03, 7.3, seed + 303, { octaves: 3 }) - 0.5) * 7;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const altMeters = elevationToMeters(grid.elevation[i]);
      const lapse = (altMeters / 1000) * WORLD_CONFIG.lapseRateCPerKm;
      grid.temperatureBase[i] = latTemp + wobble - lapse;
      grid.temperature[i] = grid.temperatureBase[i];
    }
  }

  // Humedad base: ruido + influencia de latitud (los trópicos son húmedos).
  for (let y = 0; y < height; y++) {
    const lat = 1 - Math.abs(y / height - 0.5) * 2;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const n = warpedFbm2D(x * 0.011, y * 0.011, seed + 5150, 1.1, { octaves: 5 });
      const latBonus = 0.18 * lat;
      grid.airMoisture[i] = clamp01((n * 0.9 + latBonus) * 0.5) * 24; // kg/m²
    }
  }

  // Propiedades del suelo y geología base.
  for (let i = 0; i < N; i++) {
    const e = grid.elevation[i];
    grid.soilDepth[i] = clamp01((e - 0.02) * 2.2) * 3.5; // hasta 3.5 m de suelo
    grid.rockHardness[i] = clamp01(0.25 + e * 1.1);
    grid.vegetation[i] = 0;
    grid.nutrients[i] = 0;
    grid.waterDepth[i] = 0;
  }

  return { grid, seed, seedString: String(seedString) };
}

export function normalizeElevation(grid) {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < grid.size; i++) {
    const e = grid.elevation[i];
    if (e < min) min = e;
    if (e > max) max = e;
  }
  const span = max - min || 1;
  for (let i = 0; i < grid.size; i++) {
    grid.elevation[i] = (grid.elevation[i] - min) / span;
  }
}

// Devuelve el umbral de elevación que deja exactamente `landFraction` de tierra.
export function calibrateSeaLevel(grid, landFraction = 0.55) {
  const samples = [];
  for (let i = 0; i < grid.size; i += 3) samples.push(grid.elevation[i]);
  samples.sort((a, b) => a - b);
  const idx = Math.floor((1 - landFraction) * (samples.length - 1));
  return samples[Math.max(0, Math.min(samples.length - 1, idx))];
}

export function elevationToMeters(e) {
  return Math.max(0, e) * WORLD_CONFIG.metersPerElevationUnit;
}

export function metersToElevation(m) {
  return m / WORLD_CONFIG.metersPerElevationUnit;
}

// Distancia (en tiles) a la costa más cercana, por BFS multiorigen.
export function computeCoastDistance(grid) {
  const { width, height, size } = grid;
  const dist = grid.coastDistance;
  dist.fill(-1);
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;

  for (let i = 0; i < size; i++) {
    if (grid.elevation[i] < WORLD_CONFIG.seaLevel) {
      dist[i] = 0;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const i = queue[head++];
    const d = dist[i];
    const x = i % width;
    const y = (i / width) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const ni = ny * width + nx;
        if (dist[ni] === -1) {
          dist[ni] = d + (dx !== 0 && dy !== 0 ? 1.414 : 1);
          queue[tail++] = ni;
        }
      }
    }
  }
  // Efecto continental: la humedad decae tierra adentro.
  for (let i = 0; i < size; i++) {
    const d = dist[i] === -1 ? 60 : dist[i];
    grid.airMoisture[i] = clamp01(grid.airMoisture[i] / 24) * (1 - smoothstep(6, 70, d) * 0.55) * 24;
  }
  return dist;
}

// Segunda pasada: aplica biomas usando hidrología y clima ya calculados.
export function assignBiomes(grid) {
  const { width, height } = grid;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const fresh = grid.isFreshWater[i] === 1;
      grid.biome[i] = classifyBiome({
        elevation: grid.elevation[i],
        seaLevel: WORLD_CONFIG.seaLevel,
        temperature: grid.temperatureBase[i],
        moisture: clamp01(grid.soilWater[i] * 0.6 + grid.airMoisture[i] / 40),
        isFreshWater: fresh,
        nearCoast: grid.coastDistance[i] <= 3,
      });
      if (grid.volcanic[i] > 0.5 && grid.elevation[i] > WORLD_CONFIG.seaLevel) {
        grid.biome[i] = BIOME.VOLCANIC;
      }
    }
  }
}

// Coloca al inicio los dos organismos humanos en tierra firme y habitable.
export function findHabitatCells(grid, count = 2) {
  const candidates = [];
  const { width, height } = grid;
  for (let y = 8; y < height - 8; y++) {
    for (let x = 8; x < width - 8; x++) {
      const i = y * width + x;
      const b = grid.biome[i];
      if (b === BIOME.OCEAN || b === BIOME.DEEP_OCEAN || b === BIOME.SNOW_PEAK) continue;
      if (grid.elevation[i] < WORLD_CONFIG.seaLevel + 0.02) continue;
      // Un organismo no nace dentro de un lago: el agua dulce enfría, ahoga y
      // no es transitable. Se exige tierra firme.
      if (grid.isFreshWater[i] === 1) continue;
      const score =
        grid.soilDepth[i] * 0.5 +
        (grid.coastDistance[i] < 12 ? 0.4 : 0) +
        (1 - Math.abs(grid.temperatureBase[i] - 20) / 40);
      candidates.push({ i, x, y, score });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const chosen = [];
  for (const c of candidates) {
    if (chosen.length >= count) break;
    // Los dos humanos no deben nacer pegados.
    if (chosen.some((o) => Math.hypot(o.x - c.x, o.y - c.y) < 12)) continue;
    chosen.push(c);
  }
  // Fallback: cualquier celda de tierra.
  for (let i = 0; chosen.length < count && i < grid.size; i++) {
    if (grid.elevation[i] >= WORLD_CONFIG.seaLevel) {
      chosen.push({ i, x: i % width, y: (i / width) | 0, score: 0 });
    }
  }
  return chosen;
}
