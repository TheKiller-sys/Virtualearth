// Sistema de ADN de Digital Earth.
// Cada organismo (humano o animal) lleva un genoma: un conjunto de genes
// normalizados en [0..1] que se heredan, se mezclan y mutan.
//
// El genoma NO es decorativo: se "expresa" en el fenotipo (tamaño, velocidad,
// fertilidad, agresividad, tolerancia térmica...) y por tanto interviene en
// la supervivencia y en la reproducción. La selección natural hace el resto.

import { clamp01 } from '../util/math.js';

// --- Definición de genes ---------------------------------------------------
// Valor por defecto 0.5 = neutro. Cada gen se expresa como multiplicador o
// como umbral en el fenotipo.

export const HUMAN_GENES = {
  size: 0.5,          // tamaño corporal
  strength: 0.5,      // fuerza muscular
  speed: 0.5,         // velocidad de locomoción
  stamina: 0.5,       // resistencia
  efficiency: 0.5,    // eficiencia metabólica (menos gasto)
  fertility: 0.5,     // fertilidad
  longevity: 0.5,     // longevidad
  immunity: 0.5,      // resistencia a infecciones
  aggression: 0.45,   // tendencia a atacar
  curiosity: 0.6,     // tendencia a explorar
  sociability: 0.55,  // tendencia a buscar congéneres / pareja
  senses: 0.5,        // agudeza sensorial
  coldTolerance: 0.5, // tolerancia al frío
  heatTolerance: 0.5, // tolerancia al calor
  waterRetention: 0.5,// eficiencia hídrica
};

export const ANIMAL_GENES = {
  size: 0.5,
  speed: 0.5,
  senses: 0.5,
  fertility: 0.5,
  aggression: 0.4,
  fear: 0.5,
  efficiency: 0.5,
  coldTolerance: 0.5,
  heatTolerance: 0.5,
  longevity: 0.5,
};

export const GENE_SETS = { human: HUMAN_GENES, animal: ANIMAL_GENES };

// --- Utilidades numéricas --------------------------------------------------

// Gaussiana aproximada (Box-Muller) usando el RNG determinista del mundo.
function gaussian(rng) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng.next();
  while (v === 0) v = rng.next();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// --- Creación --------------------------------------------------------------

export function createGenome(rng, kind = 'human', opts = {}) {
  const base = GENE_SETS[kind] ?? HUMAN_GENES;
  const genes = {};
  const spread = opts.spread ?? 0.18;
  for (const [key, def] of Object.entries(base)) {
    const v = opts.genes?.[key];
    genes[key] = v !== undefined ? clamp01(v) : clamp01(def + gaussian(rng) * spread);
  }
  return {
    kind,
    generation: opts.generation ?? 0,
    mutations: 0,
    genes,
    // Linaje: ids de progenitores (para trazabilidad del "ADN del mundo").
    parents: opts.parents ?? null,
    founder: opts.founder ?? null,
  };
}

// --- Herencia --------------------------------------------------------------

// Cruce: cada gen se toma de uno de los dos progenitores (herencia discreta
// con recombinación) y luego se aplica mutación.
export function crossover(genomeA, genomeB, rng, opts = {}) {
  const base = GENE_SETS[genomeA.kind] ?? HUMAN_GENES;
  const mutationRate = opts.mutationRate ?? 0.35;   // prob. de mutar cada gen
  const mutationSigma = opts.mutationSigma ?? 0.055; // magnitud de la mutación
  const genes = {};
  let mutations = 0;

  for (const key of Object.keys(base)) {
    const a = genomeA.genes[key] ?? base[key];
    const b = genomeB.genes[key] ?? base[key];
    // Recombinación: 50/50 de cada progenitor, con pequeña mezcla continua.
    let v = rng.chance(0.5) ? a : b;
    v = v * 0.85 + ((a + b) / 2) * 0.15;
    if (rng.chance(mutationRate)) {
      v += gaussian(rng) * mutationSigma;
      mutations++;
    }
    genes[key] = clamp01(v);
  }

  return {
    kind: genomeA.kind,
    generation: Math.max(genomeA.generation ?? 0, genomeB.generation ?? 0) + 1,
    mutations: (genomeA.mutations ?? 0) + (genomeB.mutations ?? 0) + mutations,
    genes,
    parents: [genomeA.founder ?? null, genomeB.founder ?? null].filter(Boolean),
    founder: null,
    lastMutationCount: mutations,
  };
}

export function mutate(genome, rng, opts = {}) {
  const base = GENE_SETS[genome.kind] ?? HUMAN_GENES;
  const rate = opts.mutationRate ?? 0.4;
  const sigma = opts.mutationSigma ?? 0.05;
  let mutations = 0;
  for (const key of Object.keys(base)) {
    if (rng.chance(rate)) {
      genome.genes[key] = clamp01((genome.genes[key] ?? base[key]) + gaussian(rng) * sigma);
      mutations++;
    }
  }
  genome.mutations = (genome.mutations ?? 0) + mutations;
  return mutations;
}

// Distancia genética normalizada [0..1] entre dos genomas del mismo tipo.
export function geneticDistance(a, b) {
  const base = GENE_SETS[a.kind] ?? HUMAN_GENES;
  let sum = 0;
  let n = 0;
  for (const key of Object.keys(base)) {
    const va = a.genes[key] ?? base[key];
    const vb = b.genes[key] ?? base[key];
    sum += Math.abs(va - vb);
    n++;
  }
  return n ? sum / n : 0;
}

// Media de un gen en un conjunto de genomas.
export function averageGene(genomes, key) {
  let s = 0;
  let n = 0;
  for (const g of genomes) {
    if (g?.genes?.[key] === undefined) continue;
    s += g.genes[key];
    n++;
  }
  return n ? s / n : 0;
}

// --- Expresión fenotípica --------------------------------------------------

// Convierte el genoma humano en multiplicadores aplicables a la fisiología.
export function expressHuman(genome) {
  const g = genome?.genes ?? {};
  const at = (k, d) => (g[k] !== undefined ? g[k] : d);
  return {
    massMul: 0.78 + at('size', 0.5) * 0.44,          // 0.78 .. 1.22
    heightMul: 0.92 + at('size', 0.5) * 0.16,
    strengthMul: 0.68 + at('strength', 0.5) * 0.72,  // 0.68 .. 1.40
    speedMul: 0.80 + at('speed', 0.5) * 0.48,        // 0.80 .. 1.28
    staminaMul: 0.75 + at('stamina', 0.5) * 0.5,
    metabolicMul: 1.18 - at('efficiency', 0.5) * 0.36, // eficiente = gasta menos
    fertilityMul: 0.55 + at('fertility', 0.5) * 1.0,  // 0.55 .. 1.55
    immunityMul: 0.62 + at('immunity', 0.5) * 0.76,
    lifespanYears: 62 + at('longevity', 0.5) * 46,    // 62 .. 108
    senseMul: 0.82 + at('senses', 0.5) * 0.4,
    coldTolerance: at('coldTolerance', 0.5),
    heatTolerance: at('heatTolerance', 0.5),
    waterRetentionMul: 0.72 + at('waterRetention', 0.5) * 0.56,
    aggression: at('aggression', 0.45),
    curiosity: at('curiosity', 0.6),
    sociability: at('sociability', 0.55),
  };
}

// Convierte el genoma animal en un objeto de rasgos que sobreescribe a la
// especie base (masa, velocidad, sentidos, fertilidad, miedo, etc.).
export function expressAnimal(genome, spec) {
  const g = genome?.genes ?? {};
  const at = (k, d) => (g[k] !== undefined ? g[k] : d);
  const sizeMul = 0.75 + at('size', 0.5) * 0.5;
  const speedMul = 0.8 + at('speed', 0.5) * 0.5;
  const senseMul = 0.8 + at('senses', 0.5) * 0.4;
  const fertMul = 0.6 + at('fertility', 0.5) * 0.8;
  const cold = at('coldTolerance', 0.5);
  const heat = at('heatTolerance', 0.5);
  const tempRange = [
    spec.tempRange[0] - (cold - 0.5) * 16,
    spec.tempRange[1] + (heat - 0.5) * 16,
  ];
  return {
    massKg: spec.massKg * sizeMul,
    speed: spec.speed * speedMul,
    senseRadius: spec.senseRadius * senseMul,
    reproductionRate: spec.reproductionRate * fertMul,
    fear: clamp01(spec.fear * (0.7 + at('fear', 0.5) * 0.6)),
    aggression: at('aggression', 0.4),
    metabolismKjPerDay: spec.metabolismKjPerDay * (1.12 - at('efficiency', 0.5) * 0.24) * sizeMul,
    meatKj: spec.meatKj * sizeMul,
    lifespanTicks: spec.lifespanTicks * (0.8 + at('longevity', 0.5) * 0.4),
    tempRange,
  };
}

// --- Presentación ----------------------------------------------------------

// Color estable derivado del genoma (para distinguir linajes en el render).
export function genomeColor(genome) {
  const g = genome?.genes ?? {};
  const h = Math.round((g.size ?? 0.5) * 60 + (g.strength ?? 0.5) * 120 + (g.speed ?? 0.5) * 180);
  const s = 55 + Math.round((g.aggression ?? 0.4) * 30);
  const l = 45 + Math.round((g.fertility ?? 0.5) * 25);
  return `hsl(${h % 360} ${s}% ${l}%)`;
}

export function summarizeGenome(genome) {
  if (!genome) return null;
  const g = genome.genes ?? {};
  return {
    generation: genome.generation ?? 0,
    mutations: genome.mutations ?? 0,
    genes: Object.fromEntries(Object.entries(g).map(([k, v]) => [k, Math.round(v * 100) / 100])),
    color: genomeColor(genome),
  };
}

export function encodeGenome(genome) {
  if (!genome) return null;
  const genes = {};
  for (const [k, v] of Object.entries(genome.genes ?? {})) genes[k] = Math.round(clamp01(v) * 255);
  return {
    k: genome.kind === 'animal' ? 'a' : 'h',
    g: genome.generation ?? 0,
    m: genome.mutations ?? 0,
    genes,
    p: genome.parents ?? null,
  };
}

export function decodeGenome(data) {
  if (!data) return null;
  const kind = data.k === 'a' ? 'animal' : 'human';
  const genes = {};
  const base = GENE_SETS[kind];
  for (const [k, v] of Object.entries(data.genes ?? {})) genes[k] = clamp01(v / 255);
  for (const [k, def] of Object.entries(base)) {
    if (genes[k] === undefined) genes[k] = def;
  }
  return { kind, generation: data.g ?? 0, mutations: data.m ?? 0, genes, parents: data.p ?? null, founder: null };
}
