import { WORLD_CONFIG, BIOME } from '../world/config.js';
import { ANIMAL_SPECIES, ANIMAL_IDS, animalSuitability } from './species.js';
import { clamp, clamp01, dist2 } from '../util/math.js';
import { expressAnimal, createGenome, crossover, encodeGenome, decodeGenome } from '../genetics/genome.js';

// Fauna: individuos con metabolismo, necesidades, depredación y reproducción.
// El comportamiento es instintivo (hambre, sed, miedo, celo), no cognitivo.
// Cada individuo lleva un genoma (ADN) que se expresa en su fenotipo y se
// hereda con mutación.

let nextAnimalId = 1;

export class Animal {
  constructor(speciesId, x, y, opts = {}) {
    this.type = 'animal';
    this.id = opts.id ?? nextAnimalId++;
    if (this.id >= nextAnimalId) nextAnimalId = this.id + 1;
    this.species = speciesId;
    this.x = x;
    this.y = y;
    this.age = opts.age ?? 0;
    this.energy = opts.energy ?? 0.7;      // reserva energética 0..1
    this.hydration = opts.hydration ?? 0.8;
    this.health = opts.health ?? 1;
    this.stamina = opts.stamina ?? 1;
    this.sex = opts.sex ?? (Math.random() < 0.5 ? 'F' : 'M');
    this.alive = opts.alive ?? true;
    this.gestation = opts.gestation ?? 0;
    this.fear = 0;
    this.alertTime = 0;
    this.targetX = x;
    this.targetY = y;
    this.vx = 0;
    this.vy = 0;
    this.grazing = 0;
    this.idleTicks = 0;
    this.temperature = 20;
    this.genome = opts.genome ?? null;
    this._spec = null;
  }

  get spec() {
    if (!this._spec) {
      const base = ANIMAL_SPECIES[this.species];
      this._spec = this.genome ? { ...base, ...expressAnimal(this.genome, base) } : base;
    }
    return this._spec;
  }
  get isAdult() {
    return this.age >= this.spec.matureAtTicks;
  }
  get isDead() {
    return !this.alive || this.health <= 0 || this.energy <= 0 || this.hydration <= 0;
  }

  toJSON() {
    return {
      id: this.id, sp: this.species, x: this.x, y: this.y,
      a: Math.round(this.age), e: Math.round(this.energy * 1000) / 1000,
      h: Math.round(this.hydration * 1000) / 1000, hl: Math.round(this.health * 1000) / 1000,
      sx: this.sex, al: this.alive, g: Math.round(this.gestation),
      dna: this.genome ? encodeGenome(this.genome) : null,
    };
  }

  static fromJSON(d) {
    const a = new Animal(d.sp, d.x, d.y, {
      id: d.id, age: d.a, energy: d.e, hydration: d.h, health: d.hl,
      sex: d.sx, alive: d.al, gestation: d.g, genome: decodeGenome(d.dna),
    });
    if (!d.al) a.alive = false;
    return a;
  }
}

export class FaunaSystem {
  constructor(grid, rng, world = null) {
    this.grid = grid;
    this.rng = rng;
    this.world = world;
    this.animals = [];
    this.maxAnimals = WORLD_CONFIG.maxAnimals;
    this.stats = { births: 0, deaths: 0, kills: 0, humanAttacks: 0 };
    this._nearIndex = new Map(); // índice espacial por celda de 16 tiles
    this._nearCell = 16;
  }

  add(animal) {
    if (this.animals.length >= this.maxAnimals) return false;
    this.animals.push(animal);
    return true;
  }

  // Reconstruye el índice espacial (para el instinto humano y la depredación).
  rebuildNearIndex() {
    const idx = new Map();
    const C = this._nearCell;
    for (const a of this.animals) {
      if (!a.alive) continue;
      const key = ((a.x / C) | 0) * 100000 + ((a.y / C) | 0);
      let arr = idx.get(key);
      if (!arr) { arr = []; idx.set(key, arr); }
      arr.push(a);
    }
    this._nearIndex = idx;
  }

  // Animales dentro de `radius` tiles de (x,y).
  nearby(x, y, radius) {
    const C = this._nearCell;
    const cx0 = Math.floor((x - radius) / C);
    const cx1 = Math.floor((x + radius) / C);
    const cy0 = Math.floor((y - radius) / C);
    const cy1 = Math.floor((y + radius) / C);
    const out = [];
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const arr = this._nearIndex.get(cx * 100000 + cy);
        if (!arr) continue;
        for (const a of arr) {
          if (!a.alive) continue;
          if (Math.hypot(a.x - x, a.y - y) <= radius) out.push(a);
        }
      }
    }
    return out;
  }

  // Crea un animal con genoma (o lo hereda). Registra el nacimiento en el ADN del mundo.
  spawn(speciesId, x, y, opts = {}) {
    const baseSpec = ANIMAL_SPECIES[speciesId];
    const genome = opts.genome ?? createGenome(this.rng, 'animal', {
      genes: baseSpec ? undefined : undefined,
    });
    const a = new Animal(speciesId, x, y, { ...opts, genome });
    this.add(a);
    if (opts.inherited && this.world?.dna) this.world.dna.recordBirth(genome, 'animal');
    return a;
  }

  // Población inicial: reparte especies según bioma y recursos.
  seedInitial() {
    const { width, height } = this.grid;
    const STEP = 6;
    for (let y = 2; y < height - 2; y += STEP) {
      for (let x = 2; x < width - 2; x += STEP) {
        const i = y * width + x;
        const biome = this.grid.biome[i];
        const temp = this.grid.temperatureBase[i];
        const water = this.grid.elevation[i] < WORLD_CONFIG.seaLevel || this.grid.isFreshWater[i] === 1;
        if (!water && this.grid.elevation[i] < WORLD_CONFIG.seaLevel) continue;

        for (const spId of ANIMAL_IDS) {
          const sp = ANIMAL_SPECIES[spId];
          const suit = animalSuitability(sp, { biome, temperature: temp, water });
          if (suit <= 0.2) continue;
          // Densidad ajustada al tamaño del animal: los grandes son escasos.
          const density = clamp(0.06 / Math.max(1, Math.log10(sp.massKg * 100 + 10)), 0.001, 0.3) * suit;
          if (this.rng.chance(density)) {
            const nx = clamp(x + this.rng.range(-3, 3), 0, width - 1);
            const ny = clamp(y + this.rng.range(-3, 3), 0, height - 1);
            const ni = Math.round(ny) * width + Math.round(nx);
            const stillWater = this.grid.elevation[ni] < WORLD_CONFIG.seaLevel || this.grid.isFreshWater[ni] === 1;
            if (!sp.aquatic && stillWater && sp.class !== 'insect') continue;
            this.add(new Animal(spId, nx, ny, {
              age: this.rng.int(0, sp.matureAtTicks * 2),
              energy: 0.6 + this.rng.next() * 0.4,
              hydration: 0.6 + this.rng.next() * 0.4,
              sex: this.rng.chance(0.5) ? 'F' : 'M',
              genome: createGenome(this.rng, 'animal'),
            }));
          }
        }
      }
    }
    return this.animals.length;
  }

  // Paso de fauna. dt en ticks (1 tick = 1 minuto simulado).
  step(dtTicks, flora) {
    const grid = this.grid;
    const { width, height } = grid;
    const deaths = [];
    this.rebuildNearIndex();

    for (let k = this.animals.length - 1; k >= 0; k--) {
      const a = this.animals[k];
      const sp = a.spec;

      if (!a.alive || a.health <= 0.01 || a.energy <= 0.001 || a.hydration <= 0.001) {
        a.alive = false;
        deaths.push(a);
        const cx = clamp(Math.round(a.x), 0, width - 1);
        const cy = clamp(Math.round(a.y), 0, height - 1);
        const i = cy * width + cx;
        grid.decay[i] = clamp01(grid.decay[i] + (sp.massKg * 0.02));
        this.stats.deaths++;
        this.animals.splice(k, 1);
        continue;
      }

      a.age += dtTicks;
      const cx = clamp(Math.round(a.x), 0, width - 1);
      const cy = clamp(Math.round(a.y), 0, height - 1);
      const i = cy * width + cx;
      a.temperature = grid.temperature[i];

      // --- Metabolismo ---
      const dayFraction = dtTicks / sp.waterNeedPerDay === 0 ? 1 : dtTicks / (60 * 24);
      const activity = 1 + Math.hypot(a.vx, a.vy) * 1.5;
      const rate = (sp.metabolismKjPerDay / 1440) * dtTicks * activity;
      const energyDelta = rate / (sp.massKg * 30000 + 500);
      a.energy = clamp01(a.energy - energyDelta);

      // Ectotermos: la temperatura ambiental regula su metabolismo.
      if (sp.ectotherm) {
        const cold = clamp01((a.temperature - sp.tempRange[0]) / 10);
        a.energy = clamp01(a.energy - energyDelta * (1 - cold) * 0.6);
        if (a.temperature < sp.tempRange[0]) a.health -= 0.002 * dtTicks * ((sp.tempRange[0] - a.temperature) / 10);
      } else {
        // Homeotermos: gasto extra por frío.
        const coldStress = clamp01((5 - a.temperature) / 25);
        a.health -= coldStress * 0.0008 * dtTicks;
      }

      // --- Hidratación ---
      const waterLossPerTick = sp.waterNeedPerDay / 1440;
      a.hydration = clamp01(a.hydration - waterLossPerTick * dtTicks * activity * 0.5);
      if (a.temperature > 28) a.hydration = clamp01(a.hydration - 0.0006 * dtTicks * (a.temperature - 28) / 10);

      // --- Hambre: decide el instinto dominante ---
      const hunger = 1 - a.energy;
      const thirst = 1 - a.hydration;
      let moved = 0;

      if (thirst > 0.55) {
        // Buscar agua: instinto de sed.
        moved = this.moveTowardWater(a, dtTicks);
      } else if (hunger > 0.5) {
        if (sp.diet === 'carnivore' || sp.diet === 'omnivore' || sp.diet === 'insectivore') {
          moved = this.hunt(a, dtTicks);
        } else {
          moved = this.forage(a, dtTicks, flora);
        }
      } else if (a.gestation > 0) {
        // Cuidado de la camada: permanece cerca.
        moved = this.wander(a, dtTicks, 3);
      } else {
        moved = this.wander(a, dtTicks, 8);
      }

      // --- Depredación sobre el individuo ---
      // (se resuelve en hunt() del depredador; aquí solo estrés térmico/miedo)

      // --- Reproducción ---
      if (a.isAdult && a.energy > 0.55 && a.hydration > 0.4 && a.health > 0.6 && this.animals.length < this.maxAnimals) {
        if (a.sex === 'F') {
          if (a.gestation > 0) {
            a.gestation += dtTicks;
            if (a.gestation >= sp.gestationTicks) {
              a.gestation = 0;
              a.energy = clamp01(a.energy - 0.25);
              const litter = sp.massKg > 10 ? 1 : this.rng.int(1, 4);
              const motherGenome = a.genome ?? createGenome(this.rng, 'animal');
              const fatherGenome = a._fatherGenome ?? motherGenome;
              for (let n = 0; n < litter; n++) {
                // El cachorro hereda ADN de ambos progenitores con mutación.
                const childGenome = crossover(motherGenome, fatherGenome, this.rng, {
                  mutationRate: 0.3, mutationSigma: 0.06,
                });
                const child = new Animal(a.species, clamp(a.x + this.rng.range(-1, 1), 0, width - 1), clamp(a.y + this.rng.range(-1, 1), 0, height - 1), {
                  age: 0, energy: 0.7, hydration: 0.8, health: 0.9, sex: this.rng.chance(0.5) ? 'F' : 'M',
                  genome: childGenome,
                });
                this.add(child);
                this.world?.dna?.recordBirth(childGenome, 'animal');
                this.stats.births++;
              }
              a._fatherGenome = null;
            }
          } else if (this.rng.chance(Math.min(0.5, sp.reproductionRate * dtTicks * (1 + (a.genome?.genes?.fertility ?? 0.5))))) {
            // Hay que encontrar pareja viva cerca.
            const mate = this.findMate(a);
            if (mate) {
              a.gestation = 1;
              a._fatherGenome = mate.genome ?? null;
              mate.energy = clamp01(mate.energy - 0.1);
            }
          }
        }
      }

      // --- Salud ---
      if (hunger > 0.85) a.health -= 0.004 * dtTicks;
      if (thirst > 0.85) a.health -= 0.006 * dtTicks;
      if (a.age > sp.lifespanTicks) a.health -= 0.002 * dtTicks;
      // Heridas de combate
      if (a.fear > 0.9) a.health -= 0.0005 * dtTicks;
      a.health = clamp01(a.health);

      // Estrés térmico fuera de rango -> muerte.
      if (a.temperature < sp.tempRange[0] - 15 || a.temperature > sp.tempRange[1] + 15) {
        a.health -= 0.01 * dtTicks;
      }
    }

    return { stats: this.stats, deaths: deaths.length };
  }

  // --- Instintos ---

  moveTowardWater(a, dtTicks) {
    const grid = this.grid;
    // Busca agua en el vecindario ampliado; si no la encuentra, se desplaza al azar.
    let best = null;
    let bestD = Infinity;
    const R = Math.min(24, a.spec.senseRadius + 4);
    for (let dy = -R; dy <= R; dy += 2) {
      for (let dx = -R; dx <= R; dx += 2) {
        const nx = Math.round(a.x) + dx;
        const ny = Math.round(a.y) + dy;
        if (!grid.inBounds(nx, ny)) continue;
        const ni = ny * grid.width + nx;
        if (grid.elevation[ni] >= WORLD_CONFIG.seaLevel && grid.isFreshWater[ni] !== 1) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = { x: nx, y: ny }; }
      }
    }
    if (!best) return this.wander(a, dtTicks, 10);
    const reached = this.moveToward(a, best.x, best.y, dtTicks);
    if (reached) a.hydration = clamp01(a.hydration + 0.05 * dtTicks);
    return 1;
  }

  forage(a, dtTicks, flora) {
    const grid = this.grid;
    const cx = clamp(Math.round(a.x), 0, grid.width - 1);
    const cy = clamp(Math.round(a.y), 0, grid.height - 1);
    const i = cy * grid.width + cx;

    // ¿Hay vegetación aquí? -> come.
    if (grid.vegetation[i] > 0.15 && flora) {
      const taken = flora.graze(a.x, a.y, (a.spec.massKg * 0.02 + 0.05) * dtTicks * 0.2, this.rng);
      if (taken > 0) {
        a.energy = clamp01(a.energy + (taken * 40) / (a.spec.massKg * 30000 + 500));
        a.grazing = 10;
        grid.fuel[i] = Math.max(0, grid.fuel[i] - taken * 0.01);
        return 0;
      }
    }

    // Buscar la celda con más vegetación cerca.
    let best = null;
    let bestV = grid.vegetation[i];
    const R = Math.min(14, a.spec.senseRadius);
    for (let k = 0; k < 12; k++) {
      const nx = clamp(cx + this.rng.int(-R, R), 0, grid.width - 1);
      const ny = clamp(cy + this.rng.int(-R, R), 0, grid.height - 1);
      const ni = ny * grid.width + nx;
      const v = grid.vegetation[ni];
      if (v > bestV) { bestV = v; best = { x: nx, y: ny }; }
    }
    if (best) return this.moveToward(a, best.x, best.y, dtTicks) ? 1 : 1;
    return this.wander(a, dtTicks, 8);
  }

  hunt(a, dtTicks) {
    const sp = a.spec;
    let prey = null;
    let bestD = Infinity;
    const R = sp.senseRadius;
    let preyIsHuman = false;

    for (const other of this.animals) {
      if (other === a) continue;
      if (!other.alive) continue;
      if (other.species === a.species) continue;
      const match = sp.foods.includes(other.species) ||
        (sp.diet === 'insectivore' && other.spec.class === 'insect') ||
        (sp.diet === 'omnivore' && other.spec.class === 'insect') ||
        (sp.diet === 'piscivore' && other.species === 'FISH');
      if (!match) continue;
      // Un depredador no ataca a algo mucho más grande.
      if (other.spec.massKg > sp.massKg * 4) continue;
      const d = dist2(a.x, a.y, other.x, other.y);
      if (d < R && d < bestD) { bestD = d; prey = other; preyIsHuman = false; }
    }

    // Depredación sobre humanos: los carnívoros/omnívoros hambrientos y
    // agresivos también consideran a los humanos como presa.
    if (!prey && this.world?.humans?.humans) {
      const aggression = a.genome?.genes?.aggression ?? 0.4;
      if (sp.diet === 'carnivore' || sp.diet === 'omnivore' || sp.massKg > 15) {
        const hunger = 1 - a.energy;
        if (hunger > 0.35 && aggression > 0.35) {
          for (const h of this.world.humans.humans) {
            if (!h.life.alive) continue;
            const hx = h.position.x;
            const hy = h.position.y;
            const d = dist2(a.x, a.y, hx, hy);
            if (d < R && d < bestD) {
              bestD = d;
              prey = { human: true, id: h.id, x: hx, y: hy, human: h, health: h.health.bodyCondition, spec: { massKg: h.anatomy.massKg, meatKj: 90000 }, isDead: () => !h.life.alive };
              preyIsHuman = true;
            }
          }
        }
      }
    }

    if (!prey) {
      // Sin presas: carroñea materia en descomposición o busca.
      const cx = clamp(Math.round(a.x), 0, this.grid.width - 1);
      const cy = clamp(Math.round(a.y), 0, this.grid.height - 1);
      const i = cy * this.grid.width + cx;
      if (this.grid.decay[i] > 0.3) {
        const eaten = Math.min(this.grid.decay[i], 0.01 * dtTicks);
        this.grid.decay[i] -= eaten;
        a.energy = clamp01(a.energy + 0.01 * dtTicks);
        return 0;
      }
      return this.wander(a, dtTicks, 12);
    }

    if (bestD < 1.2) {
      // Contacto: resolución de la depredación.
      const ch = clamp01((sp.massKg / (sp.massKg + prey.spec.massKg * 1.4)) + 0.25);
      if (this.rng.chance(ch * 0.06 * dtTicks)) {
        if (preyIsHuman) {
          // El animal hiere al humano.
          const h = prey.human;
          const dmg = (sp.massKg / (h.anatomy.massKg + 10)) * 0.18 + 0.03;
          h.health.injuries.push({ part: 'body', severity: dmg, bleeding: dmg * 0.5, infected: true, healTicksLeft: 1440 * 2 });
          h.needs.pain = clamp01(h.needs.pain + dmg);
          h.health.bodyCondition = clamp01(h.health.bodyCondition - dmg * 0.6);
          if (h.health.bodyCondition <= 0.02 && h.life.alive) {
            h.life.alive = false;
            h.life.causeOfDeath = 'predation';
          }
          this.stats.humanAttacks++;
          this.world.emit({
            type: 'attack', attackerId: a.id, attackerSpecies: a.species, targetId: h.id,
            x: prey.x, y: prey.y, intensity: 0.9,
          });
        } else {
          prey.health -= 0.15 + this.rng.next() * 0.25;
          prey.fear = 1;
          a.fear = 0.4;
          if (prey.health <= 0) {
            a.energy = clamp01(a.energy + (prey.spec.meatKj / (sp.massKg * 30000 + 500)) * 0.8);
            this.stats.kills++;
          }
        }
      }
      return 0;
    }
    return this.moveToward(a, prey.x, prey.y, dtTicks) ? 1 : 1;
  }

  wander(a, dtTicks, radius) {
    a.idleTicks -= dtTicks;
    if (a.idleTicks <= 0 || (Math.abs(a.targetX - a.x) < 0.4 && Math.abs(a.targetY - a.y) < 0.4)) {
      a.targetX = clamp(a.x + this.rng.range(-radius, radius), 0, this.grid.width - 1);
      a.targetY = clamp(a.y + this.rng.range(-radius, radius), 0, this.grid.height - 1);
      a.idleTicks = this.rng.int(5, 60);
    }
    return this.moveToward(a, a.targetX, a.targetY, dtTicks) ? 1 : 1;
  }

  // Movimiento con colisión básica y coste de energía.
  moveToward(a, tx, ty, dtTicks) {
    const grid = this.grid;
    const sp = a.spec;
    const dx = tx - a.x;
    const dy = ty - a.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.05) { a.vx = 0; a.vy = 0; return true; }

    // Velocidad en tiles por minuto simulado.
    const speed = sp.speed * (a.energy > 0.3 ? 1 : 0.5) * (a.temperature > 32 ? 0.7 : 1);
    const stepLen = Math.min(d, speed * (dtTicks / 60) * 4);
    const nx = a.x + (dx / d) * stepLen;
    const ny = a.y + (dy / d) * stepLen;

    const cx = clamp(Math.round(nx), 0, grid.width - 1);
    const cy = clamp(Math.round(ny), 0, grid.height - 1);
    const ni = cy * grid.width + cx;
    const isWater = grid.elevation[ni] < WORLD_CONFIG.seaLevel || grid.isFreshWater[ni] === 1;

    if (sp.aquatic && !isWater) return true;           // no puede salir del agua
    if (isWater && !sp.aquatic && !sp.swims && sp.class !== 'insect') return true; // rodea el agua

    a.vx = nx - a.x;
    a.vy = ny - a.y;
    a.x = nx;
    a.y = ny;
    // Coste energético del desplazamiento
    a.energy = clamp01(a.energy - (Math.abs(a.vx) + Math.abs(a.vy)) * 0.0004 * (sp.massKg < 5 ? 1.5 : 1));
    return false;
  }

  findMate(a) {
    const R = a.spec.senseRadius * 2;
    for (const other of this.animals) {
      if (other === a || !other.alive) continue;
      if (other.species !== a.species) continue;
      if (other.sex === a.sex) continue;
      if (!other.isAdult) continue;
      if (dist2(a.x, a.y, other.x, other.y) < R) return other;
    }
    return null;
  }

  countBySpecies() {
    const out = {};
    for (const a of this.animals) out[a.species] = (out[a.species] ?? 0) + 1;
    return out;
  }

  toJSON() {
    return { animals: this.animals.map((a) => a.toJSON()), stats: this.stats };
  }

  loadJSON(data) {
    this.animals = (data.animals ?? []).map((d) => Animal.fromJSON(d));
    this.stats = data.stats ?? this.stats;
  }
}
