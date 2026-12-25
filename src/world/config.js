// Configuración global de Digital Earth.
// Todo lo que define la "escala" del planeta vive aquí.

export const WORLD_CONFIG = {
  // Rejilla del mundo. 256x256 celdas = 65536 tiles.
  width: 256,
  height: 256,

  // Semilla por defecto. Cambiarla genera otro planeta.
  seed: 'digital-earth-001',

  // Nivel del mar sobre la elevación normalizada [0..1].
  seaLevel: 0.42,

  // Celdas por metro: 1 tile = 4 m de lado.
  metersPerTile: 4,

  // Reloj de simulación.
  // 1 tick = 1 minuto simulado. 1440 ticks = 1 día.
  ticksPerMinute: 1,
  minutesPerDay: 1440,
  daysPerMonth: 4,
  monthsPerYear: 12,
  daysPerYear: 48,

  // Velocidades de simulación permitidas (ticks simulados por tick real).
  speedPresets: [0, 1, 4, 16, 64, 256, 1024],
  defaultSpeed: 1,

  // Rangos climáticos globales.
  minTemperatureC: -45,
  maxTemperatureC: 55,
  lapseRateCPerKm: 6.5,
  metersPerElevationUnit: 3200,

  // Subsistemas: cada cuántos ticks se ejecutan (staggered updates).
  cadence: {
    climate: 10,
    hydrology: 20,
    erosion: 120,
    geology: 600,
    fire: 5,
    flora: 30,
    fauna: 10,
    human: 1,
    sensorial: 5,
    snapshot: 1440,
  },

  // Límites de población para no explotar la memoria.
  maxPlants: 60000,
  maxAnimals: 12000,
  maxHumans: 80,

  // Gestación humana en ticks simulados (36 días ≈ 9 meses del calendario del mundo).
  humanGestationTicks: 1440 * 36,
};

// Índices de bioma. El orden importa: se usa en el render y en las tablas.
export const BIOME = {
  OCEAN: 0,
  DEEP_OCEAN: 1,
  BEACH: 2,
  LAKE: 3,
  RIVER: 4,
  TUNDRA: 5,
  TAIGA: 6,
  TEMPERATE_FOREST: 7,
  GRASSLAND: 8,
  SAVANNA: 9,
  DESERT: 10,
  JUNGLE: 11,
  MOUNTAIN: 12,
  SNOW_PEAK: 13,
  SWAMP: 14,
  VOLCANIC: 15,
};

export const BIOME_NAME = Object.fromEntries(Object.entries(BIOME).map(([k, v]) => [v, k]));

export const WATER_BIOMES = new Set([BIOME.OCEAN, BIOME.DEEP_OCEAN, BIOME.LAKE, BIOME.RIVER, BIOME.SWAMP]);
