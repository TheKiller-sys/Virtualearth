import { BIOME } from '../world/config.js';

// Catálogo de especies vegetales.
// Cada especie define sus tolerancias y su estrategia de vida.
// 'kind': tree | shrub | grass | flower | fungus | aquatic

export const PLANT_SPECIES = {
  OAK: {
    id: 'OAK', name: 'Roble', kind: 'tree',
    biomes: [BIOME.TEMPERATE_FOREST, BIOME.GRASSLAND, BIOME.TAIGA],
    tempRange: [-12, 34], waterNeed: 0.35, soilNeed: 0.5,
    maxBiomass: 120, growthRate: 0.0009, lifespanTicks: 1440 * 48 * 6,
    seedRadiu: 7, seedChance: 0.00018, matureAt: 0.55,
    fuel: 1.0, edible: { fruit: 0.35 }, shadeTolerance: 0.75,
  },
  PINE: {
    id: 'PINE', name: 'Pino', kind: 'tree',
    biomes: [BIOME.TAIGA, BIOME.TUNDRA, BIOME.MOUNTAIN, BIOME.TEMPERATE_FOREST],
    tempRange: [-30, 24], waterNeed: 0.22, soilNeed: 0.3,
    maxBiomass: 95, growthRate: 0.0007, lifespanTicks: 1440 * 48 * 8,
    seedRadiu: 6, seedChance: 0.00014, matureAt: 0.6,
    fuel: 1.0, edible: { seeds: 0.08 }, shadeTolerance: 0.5,
  },
  PALM: {
    id: 'PALM', name: 'Palmera', kind: 'tree',
    biomes: [BIOME.JUNGLE, BIOME.BEACH, BIOME.SAVANNA],
    tempRange: [16, 45], waterNeed: 0.4, soilNeed: 0.3,
    maxBiomass: 70, growthRate: 0.0011, lifespanTicks: 1440 * 48 * 4,
    seedRadiu: 5, seedChance: 0.00016, matureAt: 0.5,
    fuel: 0.7, edible: { fruit: 0.5 }, shadeTolerance: 0.3,
  },
  ACACIA: {
    id: 'ACACIA', name: 'Acacia', kind: 'tree',
    biomes: [BIOME.SAVANNA, BIOME.DESERT],
    tempRange: [12, 48], waterNeed: 0.12, soilNeed: 0.2,
    maxBiomass: 60, growthRate: 0.0006, lifespanTicks: 1440 * 48 * 5,
    seedRadiu: 6, seedChance: 0.00012, matureAt: 0.6,
    fuel: 0.9, edible: { leaves: 0.15 }, shadeTolerance: 0.2,
  },
  CACTUS: {
    id: 'CACTUS', name: 'Cactus', kind: 'shrub',
    biomes: [BIOME.DESERT],
    tempRange: [10, 55], waterNeed: 0.03, soilNeed: 0.1,
    maxBiomass: 25, growthRate: 0.0003, lifespanTicks: 1440 * 48 * 10,
    seedRadiu: 4, seedChance: 0.00008, matureAt: 0.5,
    fuel: 0.2, edible: { fruit: 0.25, water: 0.4 }, shadeTolerance: 0.1,
  },
  BERRY_BUSH: {
    id: 'BERRY_BUSH', name: 'Arbusto de bayas', kind: 'shrub',
    biomes: [BIOME.TEMPERATE_FOREST, BIOME.GRASSLAND, BIOME.TAIGA, BIOME.SWAMP],
    tempRange: [-15, 30], waterNeed: 0.45, soilNeed: 0.45,
    maxBiomass: 14, growthRate: 0.0018, lifespanTicks: 1440 * 48 * 2,
    seedRadiu: 4, seedChance: 0.0004, matureAt: 0.4,
    fuel: 0.5, edible: { fruit: 0.7 }, shadeTolerance: 0.6,
  },
  GRASS: {
    id: 'GRASS', name: 'Hierba', kind: 'grass',
    biomes: [BIOME.GRASSLAND, BIOME.SAVANNA, BIOME.TEMPERATE_FOREST, BIOME.TUNDRA],
    tempRange: [-25, 42], waterNeed: 0.3, soilNeed: 0.35,
    maxBiomass: 3, growthRate: 0.004, lifespanTicks: 1440 * 48,
    seedRadiu: 3, seedChance: 0.0012, matureAt: 0.3,
    fuel: 0.25, edible: { leaves: 0.8 }, shadeTolerance: 0.8,
  },
  REED: {
    id: 'REED', name: 'Junco', kind: 'aquatic',
    biomes: [BIOME.RIVER, BIOME.LAKE, BIOME.SWAMP],
    tempRange: [2, 40], waterNeed: 0.9, soilNeed: 0.4,
    maxBiomass: 6, growthRate: 0.0025, lifespanTicks: 1440 * 48,
    seedRadiu: 4, seedChance: 0.0008, matureAt: 0.3,
    fuel: 0.3, edible: { seeds: 0.4 }, shadeTolerance: 0.5,
  },
  LOTUS: {
    id: 'LOTUS', name: 'Loto', kind: 'aquatic',
    biomes: [BIOME.LAKE, BIOME.SWAMP],
    tempRange: [12, 42], waterNeed: 1.0, soilNeed: 0.3,
    maxBiomass: 5, growthRate: 0.0014, lifespanTicks: 1440 * 48 * 2,
    seedRadiu: 3, seedChance: 0.0004, matureAt: 0.4,
    fuel: 0.15, edible: { seeds: 0.6, leaves: 0.3 }, shadeTolerance: 0.4,
  },
  WILDFLOWER: {
    id: 'WILDFLOWER', name: 'Flor silvestre', kind: 'flower',
    biomes: [BIOME.GRASSLAND, BIOME.TEMPERATE_FOREST, BIOME.SAVANNA],
    tempRange: [4, 34], waterNeed: 0.4, soilNeed: 0.4,
    maxBiomass: 1.5, growthRate: 0.003, lifespanTicks: 1440 * 48 * 0.5,
    seedRadiu: 3, seedChance: 0.0013, matureAt: 0.25,
    fuel: 0.1, edible: { nectar: 0.5 }, shadeTolerance: 0.3, pollinatorValue: 0.9,
  },
  MUSHROOM: {
    id: 'MUSHROOM', name: 'Hongo', kind: 'fungus',
    biomes: [BIOME.TEMPERATE_FOREST, BIOME.TAIGA, BIOME.SWAMP, BIOME.JUNGLE],
    tempRange: [0, 32], waterNeed: 0.7, soilNeed: 0.6,
    maxBiomass: 2, growthRate: 0.005, lifespanTicks: 1440 * 48 * 0.3,
    seedRadiu: 2, seedChance: 0.0009, matureAt: 0.2,
    fuel: 0.15, edible: { body: 0.6 }, shadeTolerance: 0.95, decomposer: true,
  },
  MOSS: {
    id: 'MOSS', name: 'Musgo', kind: 'grass',
    biomes: [BIOME.TUNDRA, BIOME.TAIGA, BIOME.SWAMP, BIOME.TEMPERATE_FOREST],
    tempRange: [-25, 26], waterNeed: 0.55, soilNeed: 0.2,
    maxBiomass: 1.2, growthRate: 0.002, lifespanTicks: 1440 * 48,
    seedRadiu: 2, seedChance: 0.0006, matureAt: 0.2,
    fuel: 0.1, edible: {}, shadeTolerance: 0.9,
  },
  KELP: {
    id: 'KELP', name: 'Alga marina', kind: 'aquatic',
    biomes: [BIOME.OCEAN, BIOME.DEEP_OCEAN],
    tempRange: [0, 30], waterNeed: 1.0, soilNeed: 0.0,
    maxBiomass: 8, growthRate: 0.002, lifespanTicks: 1440 * 48,
    seedRadiu: 4, seedChance: 0.0005, matureAt: 0.3,
    fuel: 0.2, edible: { body: 0.7 }, shadeTolerance: 0.7,
  },
};

export const PLANT_IDS = Object.keys(PLANT_SPECIES);

// Especies que un bioma puede sostener según su temperatura.
export function plantsForBiome(biome, temperature) {
  const out = [];
  for (const id of PLANT_IDS) {
    const sp = PLANT_SPECIES[id];
    if (!sp.biomes.includes(biome)) continue;
    if (temperature < sp.tempRange[0] || temperature > sp.tempRange[1]) continue;
    out.push(sp);
  }
  return out;
}

export function plantSuitability(species, { biome, temperature, soilWater, soilDepth, sunlight, nutrients }) {
  if (!species.biomes.includes(biome)) return 0;
  if (temperature < species.tempRange[0] || temperature > species.tempRange[1]) return 0;
  const water = soilWater >= species.waterNeed ? 1 : soilWater / Math.max(0.01, species.waterNeed);
  const soil = soilDepth >= species.soilNeed ? 1 : soilDepth / Math.max(0.01, species.soilNeed);
  const sun = species.kind === 'fungus' ? (1 - sunlight) * 0.5 + 0.5 : 0.4 + sunlight * 0.6;
  const nut = 0.4 + (nutrients ?? 0.4) * 0.6;
  return Math.max(0, Math.min(1, water * soil * sun * nut));
}
