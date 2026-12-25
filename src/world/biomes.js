import { BIOME } from './config.js';

// Tabla de biomas: qué condiciones los producen y qué permiten.
// 'walkable' y 'plantDensity' los consumen fauna, flora y acciones humanas.

export const BIOME_TABLE = {
  [BIOME.OCEAN]: {
    name: 'OCEAN', label: 'Océano',
    walkable: false, swimmable: true, plantDensity: 0.02, animalDensity: 0.15,
    color: [26, 78, 130], fertility: 0.3, treeCover: 0.0,
  },
  [BIOME.DEEP_OCEAN]: {
    name: 'DEEP_OCEAN', label: 'Océano profundo',
    walkable: false, swimmable: true, plantDensity: 0.0, animalDensity: 0.1,
    color: [12, 42, 82], fertility: 0.1, treeCover: 0.0,
  },
  [BIOME.BEACH]: {
    name: 'BEACH', label: 'Playa',
    walkable: true, swimmable: true, plantDensity: 0.12, animalDensity: 0.2,
    color: [214, 199, 148], fertility: 0.25, treeCover: 0.02,
  },
  [BIOME.LAKE]: {
    name: 'LAKE', label: 'Lago',
    walkable: false, swimmable: true, plantDensity: 0.1, animalDensity: 0.35,
    color: [58, 122, 168], fertility: 0.6, treeCover: 0.0,
  },
  [BIOME.RIVER]: {
    name: 'RIVER', label: 'Río',
    walkable: false, swimmable: true, plantDensity: 0.15, animalDensity: 0.4,
    color: [72, 142, 186], fertility: 0.75, treeCover: 0.0,
  },
  [BIOME.TUNDRA]: {
    name: 'TUNDRA', label: 'Tundra',
    walkable: true, swimmable: false, plantDensity: 0.2, animalDensity: 0.25,
    color: [138, 149, 133], fertility: 0.2, treeCover: 0.05,
  },
  [BIOME.TAIGA]: {
    name: 'TAIGA', label: 'Taiga',
    walkable: true, swimmable: false, plantDensity: 0.55, animalDensity: 0.45,
    color: [46, 89, 63], fertility: 0.45, treeCover: 0.6,
  },
  [BIOME.TEMPERATE_FOREST]: {
    name: 'TEMPERATE_FOREST', label: 'Bosque templado',
    walkable: true, swimmable: false, plantDensity: 0.8, animalDensity: 0.55,
    color: [56, 112, 54], fertility: 0.75, treeCover: 0.75,
  },
  [BIOME.GRASSLAND]: {
    name: 'GRASSLAND', label: 'Pradera',
    walkable: true, swimmable: false, plantDensity: 0.7, animalDensity: 0.5,
    color: [118, 156, 78], fertility: 0.7, treeCover: 0.05,
  },
  [BIOME.SAVANNA]: {
    name: 'SAVANNA', label: 'Sabana',
    walkable: true, swimmable: false, plantDensity: 0.45, animalDensity: 0.5,
    color: [176, 152, 82], fertility: 0.45, treeCover: 0.15,
  },
  [BIOME.DESERT]: {
    name: 'DESERT', label: 'Desierto',
    walkable: true, swimmable: false, plantDensity: 0.06, animalDensity: 0.12,
    color: [212, 186, 122], fertility: 0.08, treeCover: 0.0,
  },
  [BIOME.JUNGLE]: {
    name: 'JUNGLE', label: 'Selva',
    walkable: true, swimmable: false, plantDensity: 0.95, animalDensity: 0.7,
    color: [30, 106, 44], fertility: 0.95, treeCover: 0.9,
  },
  [BIOME.MOUNTAIN]: {
    name: 'MOUNTAIN', label: 'Montaña',
    walkable: true, swimmable: false, plantDensity: 0.2, animalDensity: 0.2,
    color: [116, 110, 104], fertility: 0.15, treeCover: 0.1,
  },
  [BIOME.SNOW_PEAK]: {
    name: 'SNOW_PEAK', label: 'Cumbre nevada',
    walkable: true, swimmable: false, plantDensity: 0.0, animalDensity: 0.03,
    color: [226, 232, 236], fertility: 0.02, treeCover: 0.0,
  },
  [BIOME.SWAMP]: {
    name: 'SWAMP', label: 'Pantano',
    walkable: true, swimmable: true, plantDensity: 0.7, animalDensity: 0.6,
    color: [74, 92, 62], fertility: 0.85, treeCover: 0.4,
  },
  [BIOME.VOLCANIC]: {
    name: 'VOLCANIC', label: 'Volcánico',
    walkable: true, swimmable: false, plantDensity: 0.03, animalDensity: 0.06,
    color: [72, 58, 56], fertility: 0.3, treeCover: 0.0,
  },
};

export function biomeOfIndex(index) {
  return BIOME_TABLE[index] ?? BIOME_TABLE[BIOME.OCEAN];
}

// Clasificación por triángulo: temperatura, humedad, elevación.
export function classifyBiome({ elevation, seaLevel, temperature, moisture, isFreshWater, nearCoast }) {
  if (elevation < seaLevel) {
    if (isFreshWater) return BIOME.LAKE;
    return elevation < seaLevel - 0.22 ? BIOME.DEEP_OCEAN : BIOME.OCEAN;
  }
  if (isFreshWater) return BIOME.RIVER;

  const above = elevation - seaLevel;
  if (above < 0.015 && nearCoast) return BIOME.BEACH;

  if (above > 0.36) return temperature < 2 ? BIOME.SNOW_PEAK : BIOME.MOUNTAIN;
  if (above > 0.27) return temperature < -6 ? BIOME.SNOW_PEAK : BIOME.MOUNTAIN;

  if (temperature < -6) return BIOME.TUNDRA;
  if (temperature < 6) return moisture > 0.42 ? BIOME.TAIGA : BIOME.TUNDRA;
  if (temperature < 21) {
    if (moisture > 0.62) return BIOME.TEMPERATE_FOREST;
    if (moisture > 0.32) return BIOME.GRASSLAND;
    return BIOME.SAVANNA;
  }
  if (moisture > 0.68) return BIOME.JUNGLE;
  if (moisture > 0.4) return BIOME.SAVANNA;
  if (moisture > 0.22) return BIOME.GRASSLAND;
  return BIOME.DESERT;
}
