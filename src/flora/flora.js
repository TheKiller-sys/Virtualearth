import { WORLD_CONFIG, BIOME } from '../world/config.js';
import { PLANT_SPECIES, PLANT_IDS, plantSuitability } from './species.js';
import { clamp, clamp01 } from '../util/math.js';

// Sistema de flora. Cada planta es un individuo con biomasa, edad, salud y estado
// hídrico. Crece, se reproduce, compite por espacio y muere.

let nextPlantId = 1;

export class Plant {
  constructor(speciesId, x, y, opts = {}) {
    this.id = nextPlantId++;
    this.type = 'plant';
    this.species = speciesId;
    this.x = x;
    this.y = y;
    this.biomass = opts.biomass ?? 0.4;
    this.age = opts.age ?? 0;               // ticks
    this.health = opts.health ?? 1;         // 0..1
    this.hydration = opts.hydration ?? 0.7; // 0..1
    this.alive = opts.alive ?? true;
    this.seedCooldown = opts.seedCooldown ?? 0;
    this.generation = opts.generation ?? 0;
  }

  get spec() {
    return PLANT_SPECIES[this.species];
  }

  get maturation() {
    const sp = this.spec;
    return clamp01(this.biomass / (sp.maxBiomass * sp.matureAt));
  }

  get isMature() {
    return this.maturation >= 1;
  }

  // Cuánta materia comestible puede ofrecer y de qué tipo.
  harvestable() {
    const sp = this.spec;
    if (!sp.edible || this.maturation < 0.5) return null;
    if (!sp.edible.fruit) return null;
    return {
      kind: 'fruit',
      amount: sp.edible.fruit * this.biomass * 0.4,
      nutrition: 60 * sp.edible.fruit,
    };
  }

  toJSON() {
    return {
      id: this.id, t: 'p', sp: this.species, x: this.x, y: this.y,
      b: this.biomass, a: this.age, h: this.health,
    };
  }

  static fromJSON(d) {
    const p = new Plant(d.sp, d.x, d.y, { biomass: d.b, age: d.a, health: d.h });
    p.id = d.id;
    if (d.id >= nextPlantId) nextPlantId = d.id + 1;
    return p;
  }
}

export class FloraSystem {
  constructor(grid, rng) {
    this.grid = grid;
    this.rng = rng;
    this.plants = [];
    this.byCell = new Map(); // índice de celda -> plantas
    this.maxPlants = WORLD_CONFIG.maxPlants;
    this.stats = { births: 0, deaths: 0, total: 0 };
  }

  indexCell(i) {
    let arr = this.byCell.get(i);
    if (!arr) {
      arr = [];
      this.byCell.set(i, arr);
    }
    return arr;
  }

  add(plant) {
    if (this.plants.length >= this.maxPlants) return false;
    this.plants.push(plant);
    const i = this.grid.idx(Math.round(plant.x), Math.round(plant.y));
    this.indexCell(i).push(plant);
    return true;
  }

  removeAt(index) {
    const p = this.plants[index];
    const i = this.grid.idx(Math.round(p.x), Math.round(p.y));
    const arr = this.byCell.get(i);
    if (arr) {
      const k = arr.indexOf(p);
      if (k >= 0) arr.splice(k, 1);
    }
    this.plants[index] = this.plants[this.plants.length - 1];
    this.plants.pop();
    this.stats.deaths++;
  }

  plantsAtCell(x, y) {
    return this.byCell.get(this.grid.idx(x, y)) ?? [];
  }

  // Siembra inicial: distribución según bioma, humedad y altitud.
  seedInitial() {
    const { width, height } = this.grid;
    const STEP = 1;
    for (let y = 1; y < height - 1; y += STEP) {
      for (let x = 1; x < width - 1; x += STEP) {
        const i = y * width + x;
        const biome = this.grid.biome[i];
        this.grid.vegetation[i] = 0;

        const density = this.densityForCell(i);
        if (density <= 0) continue;
        if (!this.rng.chance(density)) continue;

        const candidates = [];
        for (const id of PLANT_IDS) {
          const sp = PLANT_SPECIES[id];
          const suit = plantSuitability(sp, {
            biome,
            temperature: this.grid.temperatureBase[i],
            soilWater: this.grid.soilWater[i],
            soilDepth: this.grid.soilDepth[i],
            sunlight: 0.8,
            nutrients: this.grid.nutrients[i] || 0.4,
          });
          if (suit > 0.15) candidates.push({ id, w: suit * (sp.kind === 'tree' ? 0.5 : 1.4) });
        }
        if (!candidates.length) continue;
        const total = candidates.reduce((s, c) => s + c.w, 0);
        let r = this.rng.next() * total;
        let chosen = candidates[0].id;
        for (const c of candidates) {
          r -= c.w;
          if (r <= 0) { chosen = c.id; break; }
        }
        const jx = x + this.rng.range(-0.6, 0.6);
        const jy = y + this.rng.range(-0.6, 0.6);
        const jitter = 0.6 + this.rng.next() * 0.4;
        this.add(new Plant(chosen, clamp(jx, 0, width - 1), clamp(jy, 0, height - 1), {
          biomass: 0.3 + this.rng.next(),
          hydration: clamp01(this.grid.soilWater[i] + 0.2),
          health: 0.8 + this.rng.next() * 0.2,
          age: this.rng.int(0, 2000),
        }));
      }
    }
    this.stats.total = this.plants.length;
  }

  densityForCell(i) {
    const biome = this.grid.biome[i];
    const table = {
      [BIOME.TEMPERATE_FOREST]: 0.5,
      [BIOME.TAIGA]: 0.38,
      [BIOME.JUNGLE]: 0.62,
      [BIOME.GRASSLAND]: 0.42,
      [BIOME.SAVANNA]: 0.3,
      [BIOME.SWAMP]: 0.5,
      [BIOME.TUNDRA]: 0.12,
      [BIOME.MOUNTAIN]: 0.14,
      [BIOME.DESERT]: 0.05,
      [BIOME.BEACH]: 0.08,
    };
    const base = table[biome] ?? 0;
    if (base === 0) return 0;
    const moisture = clamp01(this.grid.soilWater[i] * 0.8 + this.grid.nutrients[i] * 0.2);
    return base * (0.35 + moisture * 0.9) * (this.grid.snow[i] > 20 ? 0.2 : 1);
  }

  // Un paso de simulación de flora.
  step(dtTicks) {
    const grid = this.grid;
    const { width, height } = grid;
    const newborns = [];

    for (let k = this.plants.length - 1; k >= 0; k--) {
      const plant = this.plants[k];
      const sp = plant.spec;
      if (!plant.alive) {
        this.removeAt(k);
        continue;
      }

      const cx = Math.round(plant.x);
      const cy = Math.round(plant.y);
      if (cx < 0 || cy < 0 || cx >= width || cy >= height) {
        plant.alive = false;
        continue;
      }
      const i = cy * width + cx;
      const T = grid.temperature[i];
      const water = grid.soilWater[i];
      plant.age += dtTicks;

      // Estrés térmico
      const tLow = T < sp.tempRange[0];
      const tHigh = T > sp.tempRange[1];
      const thermalStress = tLow ? (sp.tempRange[0] - T) * 0.06 : tHigh ? (T - sp.tempRange[1]) * 0.05 : 0;

      // Estrés hídrico
      const waterDeficit = Math.max(0, sp.waterNeed - water);
      plant.hydration = clamp01(plant.hydration * 0.995 + water * 0.005 + grid.precip[i] * 0.01);

      // Crecimiento: fotosíntesis limitada por luz, agua, temperatura y suelo.
      const sun = grid.cloud[i] > 0.85 ? 0.25 : 1;
      const growth = sp.growthRate * dtTicks *
        clamp01(1 - thermalStress) *
        clamp01(plant.hydration * 1.2) *
        sun *
        clamp01(grid.nutrients[i] * 0.6 + 0.4);

      plant.biomass = Math.min(sp.maxBiomass, plant.biomass + growth * sp.maxBiomass);

      // Salud: castiga estrés térmico, sequía y fuego.
      const damage = (thermalStress * 0.004 + waterDeficit * 0.01 + grid.fire[i] * 0.25) * dtTicks;
      const recovery = (water > sp.waterNeed && !tLow && !tHigh ? 0.002 : 0) * dtTicks;
      plant.health = clamp01(plant.health - damage + recovery);

      // Muerte: vejez, salud ínfima o fuego intenso.
      if (plant.age > sp.lifespanTicks || plant.health < 0.05 || grid.fire[i] > 0.6) {
        plant.alive = false;
        grid.decay[i] = clamp01(grid.decay[i] + plant.biomass * 0.02);
        grid.nutrients[i] = clamp01(grid.nutrients[i] + plant.biomass * 0.004);
        grid.fuel[i] = clamp01(grid.fuel[i] + plant.biomass * 0.01 * sp.fuel);
        continue;
      }

      // Reproducción: solo individuos maduros y sanos, con clima favorable.
      plant.seedCooldown -= dtTicks;
      if (plant.isMature && plant.seedCooldown <= 0 && plant.health > 0.55 && this.plants.length < this.maxPlants) {
        const seasonOk = sp.kind === 'fungus' || grid.temperature[i] > sp.tempRange[0] + 3;
        if (seasonOk && this.rng.chance(sp.seedChance * dtTicks)) {
          const ang = this.rng.next() * Math.PI * 2;
          const r = this.rng.next() * sp.seedRadiu;
          const nx = clamp(plant.x + Math.cos(ang) * r, 0, width - 1);
          const ny = clamp(plant.y + Math.sin(ang) * r, 0, height - 1);
          const ni = Math.round(ny) * width + Math.round(nx);
          const suit = plantSuitability(sp, {
            biome: grid.biome[ni],
            temperature: grid.temperature[ni],
            soilWater: grid.soilWater[ni],
            soilDepth: grid.soilDepth[ni],
            sunlight: sun,
            nutrients: grid.nutrients[ni],
          });
          // Competencia: si la celda está saturada, no germina.
          const crowding = this.indexCell(ni).length;
          if (suit > 0.25 && crowding < 6 && this.rng.chance(suit)) {
            newborns.push(new Plant(plant.species, nx, ny, {
              biomass: 0.15,
              health: 0.9,
              hydration: 0.6,
              generation: plant.generation + 1,
            }));
            plant.seedCooldown = 1440 * 5;
            this.stats.births++;
          }
        }
      }

      // Actualiza cobertura vegetal de la celda (para clima y fauna).
      if ((k & 7) === 0) {
        const arr = this.byCell.get(i) ?? [];
        let cover = 0;
        for (const p of arr) cover += p.biomass / p.spec.maxBiomass;
        grid.vegetation[i] = clamp01(cover / 4);
      }
    }

    for (const p of newborns) this.add(p);
    this.stats.total = this.plants.length;
    return this.stats;
  }

  // Consumo por herbívoros: reduce biomasa y devuelve energía obtenida.
  graze(x, y, amount, rng) {
    const cx = Math.round(x);
    const cy = Math.round(y);
    if (!this.grid.inBounds(cx, cy)) return 0;
    const arr = this.byCell.get(this.grid.idx(cx, cy));
    if (!arr || !arr.length) return 0;
    let taken = 0;
    for (const p of arr) {
      if (taken >= amount) break;
      const edible = p.spec.edible?.leaves ?? p.spec.edible?.body ?? 0;
      if (!edible) continue;
      const avail = p.biomass * 0.25 * edible;
      const take = Math.min(avail, amount - taken);
      p.biomass = Math.max(0.05, p.biomass - take);
      p.health = clamp01(p.health - take * 0.02);
      taken += take;
    }
    return taken;
  }

  countBySpecies() {
    const out = {};
    for (const p of this.plants) out[p.species] = (out[p.species] ?? 0) + 1;
    return out;
  }

  toJSON() {
    return { plants: this.plants.map((p) => p.toJSON()), stats: this.stats };
  }

  loadJSON(data) {
    this.plants = [];
    this.byCell.clear();
    for (const d of data.plants ?? []) {
      const p = Plant.fromJSON(d);
      this.plants.push(p);
      const i = this.grid.idx(Math.round(p.x), Math.round(p.y));
      this.indexCell(i).push(p);
    }
    this.stats = data.stats ?? this.stats;
  }
}
