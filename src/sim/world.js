import { WORLD_CONFIG, BIOME, BIOME_NAME } from '../world/config.js';
import { generateWorld, findHabitatCells } from '../world/terrain.js';
import { computeHydrology } from '../world/hydrology.js';
import { generateGeology, stepErosion, stepSoilFormation, MINERAL } from '../world/geology.js';
import { stepClimate, updateTemperature, updateWind } from '../world/climate.js';
import { stepFire, stepDecomposition, stepHeatTransfer, initFuel, lightningStrike, igniteCell } from '../world/fire.js';
import { SimClock } from './clock.js';
import { FloraSystem } from '../flora/flora.js';
import { FaunaSystem } from '../fauna/fauna.js';
import { HumanSystem } from '../human/human.js';
import { createStructureSystem, stepStructures } from '../items/building.js';
import { RngStream, seedFromString } from '../util/rng.js';
import { clamp, clamp01 } from '../util/math.js';
import { WorldDNA } from '../genetics/world-dna.js';
import { genomeColor } from '../genetics/genome.js';
import { NativeBrainSystem } from '../brain/index.js';

// Digital Earth: el mundo completo. No depende del render ni del servidor.
// Puede ejecutarse headless (node src/server/index.js --headless) y avanzar
// indefinidamente: el reloj, el clima, la ecología y la fisiología no esperan
// a que nadie mire.

export class DigitalEarth {
  constructor(opts = {}) {
    this.seedString = opts.seed ?? WORLD_CONFIG.seed;
    this.config = { ...WORLD_CONFIG, ...(opts.config ?? {}) };
    this.clock = new SimClock(this.config);
    this.rng = new RngStream(seedFromString(String(this.seedString)) ^ 0x9e3779b9);
    this.dna = new WorldDNA({ sampleEvery: this.config.cadence?.snapshot ?? 1440 });
    this.events = [];
    this.auditoryEvents = [];
    this.observers = [];
    this.initialized = false;
    this.stats = {
      ticksSimulated: 0,
      climateSteps: 0,
      hydrologySteps: 0,
      erosionSteps: 0,
      fireEvents: 0,
      lastStepMs: 0,
    };
  }

  // --- Inicialización -----------------------------------------------------

  init() {
    if (this.initialized) return this;

    const { grid } = generateWorld(this.seedString, {
      width: this.config.width,
      height: this.config.height,
    });
    this.grid = grid;
    this.worldSeed = seedFromString(String(this.seedString));

    computeHydrology(grid);
    generateGeology(grid, this.worldSeed);
    initFuel(grid);

    this.flora = new FloraSystem(grid, this.rng);
    this.fauna = new FaunaSystem(grid, this.rng, this);
    this.structures = createStructureSystem();
    this.humans = new HumanSystem(this, this.rng);

    // Dos organismos humanos, biológicamente independientes.
    const habitat = findHabitatCells(grid, 2);
    this.humans.createHumans(2, habitat);

    // El mundo trae su propio cerebro: uno por organismo, embebido en el bucle
    // de simulación. No hay cerebro externo ni servicio al que llamar.
    this.brains = new NativeBrainSystem(this, { rng: this.rng.sub('brains') });
    this.brains.sync();

    this.flora.seedInitial();
    this.fauna.seedInitial();

    // Estado térmico y eólico inicial coherente.
    updateWind(grid, this.clock, this.worldSeed);
    updateTemperature(grid, this.clock);

    this.initialized = true;
    this.emit({ type: 'world_initialized', seed: this.seedString, humans: this.humans.humans.map((h) => h.id) });
    return this;
  }

  // --- Eventos y observadores --------------------------------------------

  emit(event) {
    const ev = { ...event, tick: this.clock.tick };
    this.events.push(ev);
    if (this.events.length > 2000) this.events.splice(0, this.events.length - 2000);

    // Los eventos con intensidad son audibles.
    if (ev.intensity !== undefined && ev.x !== undefined) {
      this.auditoryEvents.push({
        type: ev.type, x: ev.x, y: ev.y, intensity: ev.intensity, tick: this.clock.tick,
      });
      if (this.auditoryEvents.length > 400) this.auditoryEvents.splice(0, this.auditoryEvents.length - 400);
    }
    for (const obs of this.observers) {
      try { obs(ev); } catch { /* el observador no debe romper la simulación */ }
    }
  }

  onEvent(observer) {
    this.observers.push(observer);
    return () => {
      const i = this.observers.indexOf(observer);
      if (i >= 0) this.observers.splice(i, 1);
    };
  }

  igniteAt(cellIndex) {
    const ok = igniteCell(this.grid, cellIndex, 1);
    if (ok) {
      this.stats.fireEvents++;
      this.emit({ type: 'fire_started', x: cellIndex % this.grid.width, y: (cellIndex / this.grid.width) | 0, intensity: 0.8 });
    }
    return ok;
  }

  // --- Simulación ---------------------------------------------------------

  // Avanza n ticks. 1 tick = 1 minuto simulado.
  step(ticks = 1) {
    const t0 = Date.now();
    const c = this.config.cadence;
    const grid = this.grid;

    for (let n = 0; n < ticks; n++) {
      this.clock.advance(1);
      const tick = this.clock.tick;

      // Climático: temperatura, viento, evaporación, lluvia, nieve.
      if (tick % c.climate === 0) {
        const summary = stepClimate(grid, this.clock, c.climate, this.rng, this.worldSeed, (i) => {
          // Rayo: puede prender fuego.
          if (lightningStrike(grid, i, this.rng)) {
            this.stats.fireEvents++;
            this.emit({ type: 'lightning_fire', x: i % grid.width, y: (i / grid.width) | 0, intensity: 1 });
          }
        });
        this.lastClimate = summary;
        this.stats.climateSteps++;
      }

      // Fuego y calor.
      if (tick % c.fire === 0) {
        const res = stepFire(grid, this.clock, c.fire, this.rng, {
          onIgnite: (i) => this.emit({ type: 'fire_spread', x: i % grid.width, y: (i / grid.width) | 0, intensity: 0.5 }),
        });
        stepHeatTransfer(grid, c.fire);
        stepDecomposition(grid, c.fire);
        this.lastFire = res;
      }

      // Erosión y formación de suelo.
      if (tick % c.erosion === 0) {
        stepErosion(grid, c.erosion, this.rng);
        this.stats.erosionSteps++;
      }
      if (tick % c.geology === 0) {
        stepSoilFormation(grid, c.geology, this.rng);
      }

      // Flora.
      if (tick % c.flora === 0) {
        this.flora.step(c.flora);
        // La vegetación alimenta el combustible disponible.
        for (let i = 0; i < grid.size; i += 7) {
          grid.fuel[i] = clamp01(grid.fuel[i] * 0.999 + grid.vegetation[i] * 0.0015);
        }
      }

      // Fauna.
      if (tick % c.fauna === 0) {
        this.fauna.step(c.fauna, this.flora);
      }

      // Estructuras.
      if (tick % 10 === 0) {
        stepStructures(this, 10);
      }

      // Organismos humanos: fisiología cada tick.
      this.humans.step(1);

      // Cerebros nativos: cada organismo decide con su propia arquitectura.
      if (this.brains) this.brains.step(1);

      // ADN del mundo: instantánea evolutiva periódica.
      this.dna.maybeSample(this);

      this.stats.ticksSimulated++;
    }

    this.stats.lastStepMs = Date.now() - t0;
    return this;
  }

  // Avanza el reloj real: `elapsedMs` de tiempo real según la velocidad.
  // offsetMs = 0 => ejecuta exactamente `ticks` ticks (headless).
  tickRealtime(elapsedMs, ticks) {
    if (!this.clock.running) return 0;
    if (ticks !== undefined) {
      if (ticks <= 0) return 0;
      this.step(Math.min(ticks, 512));
      return Math.min(ticks, 512);
    }
    return 0;
  }

  // --- Observación y estado ----------------------------------------------

  describe() {
    return {
      seed: this.seedString,
      clock: this.clock.describe(),
      world: {
        width: this.grid.width,
        height: this.grid.height,
        tiles: this.grid.size,
        metersPerTile: this.config.metersPerTile,
        seaLevel: this.config.seaLevel,
      },
      climate: this.lastClimate ?? null,
      populations: {
        plants: this.flora.stats.total,
        animals: this.fauna.animals.length,
        humans: this.humans.humans.length,
      },
      structures: this.structures.list.length,
      fire: this.lastFire ?? null,
      stats: this.stats,
    };
  }

  // Snapshot ligero para el cliente de render: capas en base64.
  layerSnapshot() {
    const g = this.grid;
    return {
      width: g.width,
      height: g.height,
      biome: Buffer.from(g.biome).toString('base64'),
      elevation: Buffer.from(new Uint8Array(Array.from(g.elevation, (v) => Math.round(clamp01(v) * 255)))).toString('base64'),
      temperature: Buffer.from(new Uint8Array(Array.from(g.temperature, (v) => Math.round(clamp((v + 50) / 110, 0, 1) * 255)))).toString('base64'),
      vegetation: Buffer.from(new Uint8Array(Array.from(g.vegetation, (v) => Math.round(clamp01(v) * 255)))).toString('base64'),
      snow: Buffer.from(new Uint8Array(Array.from(g.snow, (v) => Math.round(clamp01(v / 40) * 255)))).toString('base64'),
      fire: Buffer.from(new Uint8Array(Array.from(g.fire, (v) => Math.round(clamp01(v) * 255)))).toString('base64'),
      cloud: Buffer.from(new Uint8Array(Array.from(g.cloud, (v) => Math.round(clamp01(v) * 255)))).toString('base64'),
      water: Buffer.from(new Uint8Array(Array.from(g.waterDepth, (v) => Math.round(clamp01(v / 6) * 255)))).toString('base64'),
      fresh: Buffer.from(g.isFreshWater).toString('base64'),
      humans: this.humans.humans.map((h) => ({
        id: h.id,
        x: Math.round(h.position.x * 10) / 10,
        y: Math.round(h.position.y * 10) / 10,
        alive: h.life.alive,
        status: h.health.status,
        sex: h.sex,
        ageYears: Math.round(h.life.ageYears * 10) / 10,
        generation: h.genome?.generation ?? 0,
        color: h.genome ? genomeColor(h.genome) : '#8ea4b8',
        brainConnected: h.cognition.connected,
        action: h.action?.type ?? null,
        pregnant: !!h.reproductive?.gestational,
        hurt: h.needs?.pain > 0.3,
      })),
      animals: this.fauna.animals.slice(0, 4000).map((a) => ({
        id: a.id, sp: a.species, x: Math.round(a.x * 10) / 10, y: Math.round(a.y * 10) / 10,
        h: a.health < 0.5 ? 1 : 0,
      })),
      events: this.events.slice(-60).map((e) => ({
        type: e.type, x: e.x, y: e.y, tick: e.tick, intensity: e.intensity ?? 0,
        humanId: e.humanId, species: e.species ?? e.targetSpecies ?? e.attackerSpecies ?? null,
      })),
      dnaStats: {
        births: this.dna.births,
        deaths: this.dna.deaths,
        mutations: this.dna.mutations,
        maxGeneration: this.dna.maxGeneration,
      },
      structures: this.structures.list.map((s) => ({ id: s.id, type: s.type, x: s.x, y: s.y, lit: !!s.lit })),
      clock: this.clock.describe(),
      tick: this.clock.tick,
    };
  }

  // Snapshot ligero para render en tiempo real (sin capas base64).
  liveSnapshot() {
    return {
      tick: this.clock.tick,
      clock: this.clock.describe(),
      humans: this.humans.humans.map((h) => ({
        id: h.id,
        x: Math.round(h.position.x * 10) / 10,
        y: Math.round(h.position.y * 10) / 10,
        alive: h.life.alive,
        status: h.health.status,
        sex: h.sex,
        ageYears: Math.round(h.life.ageYears * 10) / 10,
        generation: h.genome?.generation ?? 0,
        color: h.genome ? genomeColor(h.genome) : '#8ea4b8',
        brainConnected: h.cognition.connected,
        action: h.action?.type ?? null,
        pregnant: !!h.reproductive?.gestational,
        hurt: h.needs?.pain > 0.3,
      })),
      animals: this.fauna.animals.slice(0, 4000).map((a) => ({
        id: a.id, sp: a.species, x: Math.round(a.x * 10) / 10, y: Math.round(a.y * 10) / 10,
        h: a.health < 0.5 ? 1 : 0,
      })),
      structures: this.structures.list.map((s) => ({ id: s.id, type: s.type, x: s.x, y: s.y, lit: !!s.lit })),
      events: this.events.slice(-80).map((e) => ({
        type: e.type, x: e.x, y: e.y, tick: e.tick, intensity: e.intensity ?? 0,
        humanId: e.humanId, species: e.species ?? e.targetSpecies ?? e.attackerSpecies ?? null,
      })),
      populations: {
        plants: this.flora.stats.total,
        animals: this.fauna.animals.length,
        humans: this.humans.humans.filter((h) => h.life.alive).length,
      },
      dna: this.dna.status(this),
    };
  }

  // Estado completo serializable (persistencia).
  toJSON() {
    const g = this.grid;
    const encode = (field, scale = 1) => {
      const out = new Uint8Array(g.size);
      for (let i = 0; i < g.size; i++) out[i] = Math.round(clamp01(field[i] * scale) * 255);
      return Buffer.from(out).toString('base64');
    };

    return {
      version: 1,
      seed: this.seedString,
      seedNumber: this.worldSeed,
      config: { width: g.width, height: g.height },
      clock: this.clock.toJSON(),
      rng: this.rng.toJSON(),
      grid: {
        // Campos críticos: se guardan cuantizados a 8 bits para no explotar el tamaño.
        elevation: encode(g.elevation),
        soilWater: encode(g.soilWater),
        groundWater: encode(g.groundWater),
        temperature: encode(g.temperature, 1),
        temperatureBase: encode(g.temperatureBase),
        airMoisture: encode(g.airMoisture, 1 / 60),
        snow: encode(g.snow, 1 / 40),
        vegetation: encode(g.vegetation),
        fuel: encode(g.fuel),
        fire: encode(g.fire),
        decay: encode(g.decay),
        nutrients: encode(g.nutrients),
        soilDepth: encode(g.soilDepth, 1 / 12),
        sediment: encode(g.sediment, 1 / 2),
        oreGrade: encode(g.oreGrade),
        // Byte exacto
        biome: Buffer.from(g.biome).toString('base64'),
        mineral: Buffer.from(g.mineral).toString('base64'),
        cave: Buffer.from(g.cave).toString('base64'),
        fresh: Buffer.from(g.isFreshWater).toString('base64'),
        flowDir: Buffer.from(new Int32Array(g.flowDir).buffer).toString('base64'),
        riverFlow: encode(g.riverFlow, 1 / 500),
        coastDistance: encode(g.coastDistance, 1 / 100),
        waterDepth: encode(g.waterDepth, 1 / 12),
      },
      flora: this.flora.toJSON(),
      fauna: this.fauna.toJSON(),
      humans: this.humans.toJSON(),
      structures: this.structures.toJSON(),
      dna: this.dna.toJSON(),
      // El cerebro forma parte del mundo: se guarda con sus pesos, lexicón,
      // memoria e identidad. Sin esto, cargar un mundo resucita cerebros vacíos.
      brains: this.brains ? this.brains.toJSON() : null,
      stats: this.stats,
    };
  }

  // Reconstruye el mundo desde un snapshot (no regenera: restaura).
  static fromJSON(data) {
    const world = new DigitalEarth({ seed: data.seed });
    world.initialized = true;
    world.worldSeed = data.seedNumber;
    world.clock = SimClock.fromJSON(data.clock, world.config);
    world.rng = RngStream.fromJSON(data.rng);

    // Reconstruye la rejilla a partir de las capas guardadas.
    const { grid } = generateWorld(data.seed, { width: data.config.width, height: data.config.height });
    world.grid = grid;

    const decode = (b64) => new Uint8Array(Buffer.from(b64, 'base64'));
    const g = grid;
    const gd = data.grid;

    const restore = (field, b64, scale = 1) => {
      const src = decode(b64);
      for (let i = 0; i < g.size; i++) field[i] = (src[i] / 255) / scale;
    };
    restore(g.elevation, gd.elevation);
    restore(g.soilWater, gd.soilWater);
    restore(g.groundWater, gd.groundWater);
    restore(g.temperatureBase, gd.temperatureBase);
    restore(g.temperature, gd.temperature);
    restore(g.airMoisture, gd.airMoisture, 1 / 60);
    restore(g.snow, gd.snow, 1 / 40);
    restore(g.vegetation, gd.vegetation);
    restore(g.fuel, gd.fuel);
    restore(g.fire, gd.fire);
    restore(g.decay, gd.decay);
    restore(g.nutrients, gd.nutrients);
    restore(g.soilDepth, gd.soilDepth, 1 / 12);
    restore(g.sediment, gd.sediment, 1 / 2);
    restore(g.oreGrade, gd.oreGrade);
    restore(g.riverFlow, gd.riverFlow, 1 / 500);
    restore(g.coastDistance, gd.coastDistance, 1 / 100);
    restore(g.waterDepth, gd.waterDepth, 1 / 12);

    g.biome.set(decode(gd.biome));
    g.mineral.set(decode(gd.mineral));
    g.cave.set(decode(gd.cave));
    g.isFreshWater.set(decode(gd.fresh));

    const fd = new Int32Array(Buffer.from(gd.flowDir, 'base64').buffer, 0, g.size);
    g.flowDir.set(fd);

    // Sistemas
    world.flora = new FloraSystem(grid, world.rng);
    world.flora.loadJSON(data.flora ?? {});
    world.fauna = new FaunaSystem(grid, world.rng, world);
    world.fauna.loadJSON(data.fauna ?? {});
    world.structures = createStructureSystem();
    world.structures.loadJSON(data.structures ?? {});
    world.humans = new HumanSystem(world, world.rng);
    world.humans.loadJSON(data.humans ?? []);

    // Cerebros nativos: se restauran con su estado aprendido y se adjuntan a sus
    // organismos. Si el snapshot es anterior a esta versión, se crean nuevos.
    world.brains = new NativeBrainSystem(world, { rng: world.rng.sub('brains'), restore: true });
    const restoredBrains = world.brains.loadJSON(data.brains ?? null);
    world.brains.sync();
    world.stats.brainsRestored = restoredBrains;

    world.dna = new WorldDNA({ sampleEvery: world.config.cadence?.snapshot ?? 1440 });
    world.dna.loadJSON(data.dna ?? null);
    world.stats = data.stats ?? world.stats;

    return world;
  }

  biomeStats() {
    const counts = new Array(16).fill(0);
    for (let i = 0; i < this.grid.size; i++) counts[this.grid.biome[i]]++;
    const out = {};
    for (let b = 0; b < counts.length; b++) {
      if (counts[b] === 0) continue;
      out[BIOME_NAME[b] ?? String(b)] = {
        tiles: counts[b],
        percent: Math.round((counts[b] / this.grid.size) * 10000) / 100,
      };
    }
    return out;
  }
}

export { WORLD_CONFIG, BIOME };
