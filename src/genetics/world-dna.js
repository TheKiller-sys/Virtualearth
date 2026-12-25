// "ADN del mundo": registro global del pool genético de todos los organismos.
// No decide por ellos: mide la diversidad, cuenta generaciones, detecta linajes
// y detecta consanguinidad para que la reproducción la tenga en cuenta.

import { GENE_SETS, geneticDistance, averageGene } from './genome.js';
import { clamp01 } from '../util/math.js';

export class WorldDNA {
  constructor(opts = {}) {
    this.births = 0;
    this.deaths = 0;
    this.mutations = 0;
    this.maxGeneration = 0;
    this.history = []; // [{ tick, humans, animals, diversity, meanGeneration }]
    this.lastSampleTick = -Infinity;
    this.sampleEvery = opts.sampleEvery ?? 1440;
  }

  recordBirth(genome, kind) {
    if (!genome) return;
    this.births++;
    this.mutations += genome.lastMutationCount ?? 0;
    if ((genome.generation ?? 0) > this.maxGeneration) this.maxGeneration = genome.generation;
  }

  recordDeath() {
    this.deaths++;
  }

  // Índice de diversidad genética: media de distancias por pares (muestreo).
  // 0 = población clonal, ~0.3+ = población muy diversa.
  diversity(genomes, maxSample = 60) {
    const n = genomes.length;
    if (n < 2) return 0;
    const step = Math.max(1, Math.floor(n / maxSample));
    const sample = [];
    for (let i = 0; i < n && sample.length < maxSample; i += step) sample.push(genomes[i]);
    let sum = 0;
    let pairs = 0;
    for (let i = 0; i < sample.length; i++) {
      for (let j = i + 1; j < sample.length; j++) {
        sum += geneticDistance(sample[i], sample[j]);
        pairs++;
      }
    }
    return pairs ? sum / pairs : 0;
  }

  // Media del genoma de una población (para ver cómo evoluciona con el tiempo).
  meanGenome(genomes, kind = 'human') {
    const base = GENE_SETS[kind] ?? GENE_SETS.human;
    const out = {};
    for (const key of Object.keys(base)) out[key] = Math.round(averageGene(genomes, key) * 1000) / 1000;
    return out;
  }

  // Compatibilidad reproductiva: penaliza la consanguinidad (genomas demasiado
  // parecidos) y favorece una distancia genética moderada.
  compatibility(genomeA, genomeB) {
    if (!genomeA || !genomeB) return 0.5;
    const d = geneticDistance(genomeA, genomeB);
    // Muy parecidos (<0.04) => endogamia fuerte; diversidad media es buena.
    if (d < 0.04) return clamp01(0.35 + d * 8);
    if (d > 0.32) return 1; // muy distintos: sin penalización
    return 1;
  }

  // Instantánea periódica para registrar la evolución del pool.
  maybeSample(world) {
    const tick = world.clock.tick;
    if (tick - this.lastSampleTick < this.sampleEvery) return null;
    this.lastSampleTick = tick;
    const humanGenomes = world.humans.humans.filter((h) => h.life.alive && h.genome).map((h) => h.genome);
    const animalGenomes = world.fauna.animals.filter((a) => a.alive && a.genome).map((a) => a.genome);
    const sample = {
      tick,
      humans: humanGenomes.length,
      animals: animalGenomes.length,
      humanDiversity: Math.round(this.diversity(humanGenomes) * 1000) / 1000,
      animalDiversity: Math.round(this.diversity(animalGenomes) * 1000) / 1000,
      maxGeneration: this.maxGeneration,
      births: this.births,
      deaths: this.deaths,
      mutations: this.mutations,
    };
    this.history.push(sample);
    if (this.history.length > 240) this.history.shift();
    return sample;
  }

  status(world) {
    const humanGenomes = world.humans.humans.filter((h) => h.genome).map((h) => h.genome);
    const animalGenomes = world.fauna.animals.filter((a) => a.genome).map((a) => a.genome);
    return {
      births: this.births,
      deaths: this.deaths,
      mutations: this.mutations,
      maxGeneration: this.maxGeneration,
      humanDiversity: Math.round(this.diversity(humanGenomes) * 1000) / 1000,
      animalDiversity: Math.round(this.diversity(animalGenomes) * 1000) / 1000,
      meanHumanGenome: this.meanGenome(humanGenomes, 'human'),
      meanAnimalGenome: this.meanGenome(animalGenomes, 'animal'),
      history: this.history.slice(-48),
    };
  }

  toJSON() {
    return {
      births: this.births,
      deaths: this.deaths,
      mutations: this.mutations,
      maxGeneration: this.maxGeneration,
      history: this.history.slice(-240),
      lastSampleTick: this.lastSampleTick,
    };
  }

  loadJSON(data) {
    if (!data) return;
    this.births = data.births ?? 0;
    this.deaths = data.deaths ?? 0;
    this.mutations = data.mutations ?? 0;
    this.maxGeneration = data.maxGeneration ?? 0;
    this.history = data.history ?? [];
    this.lastSampleTick = data.lastSampleTick ?? -Infinity;
  }
}
