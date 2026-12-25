import { BIOME } from '../world/config.js';

// Catálogo de fauna. 'class' define el grupo taxonómico.
// diet: herbivore | carnivore | omnivore | insectivore | piscivore | detritivore

export const ANIMAL_SPECIES = {
  DEER: {
    id: 'DEER', name: 'Ciervo', class: 'mammal',
    massKg: 70, speed: 1.6, senseRadius: 16, lifespanTicks: 1440 * 48 * 10,
    tempRange: [-15, 32], biomes: [BIOME.TEMPERATE_FOREST, BIOME.GRASSLAND, BIOME.TAIGA],
    diet: 'herbivore', foods: ['plant'], waterNeedPerDay: 4.5,
    metabolismKjPerDay: 9000, reproductionRate: 0.00002, gestationTicks: 1440 * 14,
    matureAtTicks: 1440 * 48 * 2, fear: 0.8, swims: true, nocturnal: false, meatKj: 90000,
  },
  RABBIT: {
    id: 'RABBIT', name: 'Conejo', class: 'mammal',
    massKg: 2, speed: 1.9, senseRadius: 10, lifespanTicks: 1440 * 48 * 4,
    tempRange: [-20, 32], biomes: [BIOME.GRASSLAND, BIOME.TEMPERATE_FOREST, BIOME.SAVANNA],
    diet: 'herbivore', foods: ['plant'], waterNeedPerDay: 0.3,
    metabolismKjPerDay: 450, reproductionRate: 0.00035, gestationTicks: 1440 * 5,
    matureAtTicks: 1440 * 48 * 0.5, fear: 0.95, swims: false, nocturnal: false, meatKj: 3500,
  },
  WOLF: {
    id: 'WOLF', name: 'Lobo', class: 'mammal',
    massKg: 40, speed: 2.3, senseRadius: 20, lifespanTicks: 1440 * 48 * 9,
    tempRange: [-25, 28], biomes: [BIOME.TAIGA, BIOME.TEMPERATE_FOREST, BIOME.TUNDRA, BIOME.MOUNTAIN],
    diet: 'carnivore', foods: ['DEER', 'RABBIT', 'GOAT'], waterNeedPerDay: 2.5,
    metabolismKjPerDay: 7000, reproductionRate: 0.000015, gestationTicks: 1440 * 12,
    matureAtTicks: 1440 * 48 * 2, fear: 0.1, swims: true, nocturnal: true, meatKj: 60000,
  },
  FOX: {
    id: 'FOX', name: 'Zorro', class: 'mammal',
    massKg: 7, speed: 2.0, senseRadius: 15, lifespanTicks: 1440 * 48 * 7,
    tempRange: [-22, 32], biomes: [BIOME.TAIGA, BIOME.TEMPERATE_FOREST, BIOME.GRASSLAND, BIOME.TUNDRA],
    diet: 'omnivore', foods: ['RABBIT', 'CHICKEN', 'BERRY_BUSH', 'plant'], waterNeedPerDay: 0.9,
    metabolismKjPerDay: 1600, reproductionRate: 0.00008, gestationTicks: 1440 * 8,
    matureAtTicks: 1440 * 48, fear: 0.5, swims: true, nocturnal: true, meatKj: 9000,
  },
  GOAT: {
    id: 'GOAT', name: 'Cabra montesa', class: 'mammal',
    massKg: 45, speed: 1.3, senseRadius: 14, lifespanTicks: 1440 * 48 * 9,
    tempRange: [-18, 34], biomes: [BIOME.MOUNTAIN, BIOME.GRASSLAND, BIOME.TUNDRA],
    diet: 'herbivore', foods: ['plant'], waterNeedPerDay: 3,
    metabolismKjPerDay: 6000, reproductionRate: 0.00003, gestationTicks: 1440 * 13,
    matureAtTicks: 1440 * 48 * 1.5, fear: 0.55, swims: false, nocturnal: false, meatKj: 48000,
  },
  EAGLE: {
    id: 'EAGLE', name: 'Águila', class: 'bird',
    massKg: 4, speed: 3.2, senseRadius: 30, lifespanTicks: 1440 * 48 * 12,
    tempRange: [-20, 40], biomes: [BIOME.MOUNTAIN, BIOME.TAIGA, BIOME.TEMPERATE_FOREST, BIOME.GRASSLAND, BIOME.SAVANNA],
    diet: 'carnivore', foods: ['RABBIT', 'CHICKEN', 'SNAKE'], waterNeedPerDay: 0.4,
    metabolismKjPerDay: 1100, reproductionRate: 0.00002, gestationTicks: 1440 * 16,
    matureAtTicks: 1440 * 48 * 2, fear: 0.05, swims: false, nocturnal: false, flies: true, meatKj: 5000,
  },
  CHICKEN: {
    id: 'CHICKEN', name: 'Ave de suelo', class: 'bird',
    massKg: 1.5, speed: 1.2, senseRadius: 9, lifespanTicks: 1440 * 48 * 3,
    tempRange: [-8, 36], biomes: [BIOME.GRASSLAND, BIOME.TEMPERATE_FOREST, BIOME.SAVANNA, BIOME.BEACH],
    diet: 'omnivore', foods: ['INSECT', 'GRASS', 'seeds'], waterNeedPerDay: 0.2,
    metabolismKjPerDay: 380, reproductionRate: 0.0005, gestationTicks: 1440 * 4,
    matureAtTicks: 1440 * 48 * 0.4, fear: 0.9, swims: false, nocturnal: false, flies: true, meatKj: 2500,
  },
  SNAKE: {
    id: 'SNAKE', name: 'Serpiente', class: 'reptile',
    massKg: 1.2, speed: 1.1, senseRadius: 8, lifespanTicks: 1440 * 48 * 8,
    tempRange: [8, 45], biomes: [BIOME.DESERT, BIOME.SAVANNA, BIOME.JUNGLE, BIOME.GRASSLAND],
    diet: 'carnivore', foods: ['RABBIT', 'INSECT', 'CHICKEN'], waterNeedPerDay: 0.1,
    metabolismKjPerDay: 120, reproductionRate: 0.00006, gestationTicks: 1440 * 10,
    matureAtTicks: 1440 * 48 * 2, fear: 0.2, swims: true, nocturnal: false, ectotherm: true, meatKj: 1200,
  },
  FROG: {
    id: 'FROG', name: 'Rana', class: 'amphibian',
    massKg: 0.08, speed: 0.9, senseRadius: 6, lifespanTicks: 1440 * 48 * 3,
    tempRange: [4, 34], biomes: [BIOME.SWAMP, BIOME.LAKE, BIOME.RIVER, BIOME.JUNGLE],
    diet: 'insectivore', foods: ['INSECT'], waterNeedPerDay: 0.05,
    metabolismKjPerDay: 20, reproductionRate: 0.0009, gestationTicks: 1440 * 3,
    matureAtTicks: 1440 * 48 * 0.3, fear: 0.8, swims: true, nocturnal: true, ectotherm: true, meatKj: 200,
  },
  FISH: {
    id: 'FISH', name: 'Pez', class: 'fish',
    massKg: 0.6, speed: 1.5, senseRadius: 8, lifespanTicks: 1440 * 48 * 4,
    tempRange: [0, 34], biomes: [BIOME.OCEAN, BIOME.DEEP_OCEAN, BIOME.LAKE, BIOME.RIVER],
    diet: 'omnivore', foods: ['KELP', 'INSECT', 'plankton'], waterNeedPerDay: 0,
    metabolismKjPerDay: 90, reproductionRate: 0.0008, gestationTicks: 1440 * 2,
    matureAtTicks: 1440 * 48 * 0.4, fear: 0.7, swims: true, aquatic: true, meatKj: 2600,
  },
  INSECT: {
    id: 'INSECT', name: 'Insecto', class: 'insect',
    massKg: 0.001, speed: 1.0, senseRadius: 5, lifespanTicks: 1440 * 48 * 0.2,
    tempRange: [5, 42], biomes: [BIOME.GRASSLAND, BIOME.JUNGLE, BIOME.TEMPERATE_FOREST, BIOME.SAVANNA, BIOME.SWAMP, BIOME.DESERT],
    diet: 'herbivore', foods: ['nectar', 'plant', 'decay'], waterNeedPerDay: 0.01,
    metabolismKjPerDay: 3, reproductionRate: 0.003, gestationTicks: 1440,
    matureAtTicks: 1440 * 48 * 0.1, fear: 0.6, swims: false, flies: true, pollinator: 0.9, meatKj: 4,
  },
};

export const ANIMAL_IDS = Object.keys(ANIMAL_SPECIES);

export const DIET_KINDS = {
  herbivore: ['plant', 'GRASS', 'BERRY_BUSH', 'fruit'],
  carnivore: ['meat'],
  omnivore: ['plant', 'meat', 'INSECT'],
  insectivore: ['INSECT'],
  piscivore: ['FISH'],
  detritivore: ['decay'],
};

export function animalSuitability(species, { biome, temperature, water }) {
  if (!species.biomes.includes(biome)) return 0;
  if (temperature < species.tempRange[0] || temperature > species.tempRange[1]) return 0;
  if (species.aquatic && !water) return 0;
  if (!species.aquatic && species.class !== 'insect' && water) return 0.1;
  const tMid = (species.tempRange[0] + species.tempRange[1]) / 2;
  const tSpan = (species.tempRange[1] - species.tempRange[0]) / 2;
  return Math.max(0.1, 1 - Math.abs(temperature - tMid) / (tSpan * 1.6));
}
