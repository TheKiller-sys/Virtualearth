import { createHuman, stepPhysiology, readInteroception, BODY_CONSTANTS } from './physiology.js';
import { stepActionTick, validateCommand, canAct } from './actions.js';
import { instinctCommand } from './instinct.js';
import { perceive } from './sensors.js';
import { clamp, clamp01 } from '../util/math.js';
import { WORLD_CONFIG } from '../world/config.js';
import { shelterEffect } from '../items/building.js';
import { createGenome, crossover, summarizeGenome } from '../genetics/genome.js';

// Sistema de organismos humanos.
// El cuerpo funciona solo; si hay un cerebro externo conectado, sus órdenes
// mandan. Si no lo hay, el cerebro instintivo (autonomy) mantiene al organismo
// vivo: bebe, come, huye, caza, extrae recursos, explora y se reproduce.
// En ambos casos TODA orden pasa por la misma validación física.

export class HumanSystem {
  constructor(world, rng) {
    this.world = world;
    this.rng = rng;
    this.humans = [];
    this.nextId = 1;
    // Gestación humana: ~36 días simulados (≈ 9 meses en el calendario del mundo).
    const cfg = world.config ?? WORLD_CONFIG;
    this.gestationTicks = cfg.humanGestationTicks ?? 1440 * 36;
    this.maxPopulation = cfg.maxHumans ?? 80;
  }

  nextHumanId() {
    const id = `HUMAN_${String(this.nextId).padStart(3, '0')}`;
    this.nextId++;
    return id;
  }

  createHumans(count = 2, habitatCells = []) {
    for (let n = 0; n < count; n++) {
      const cell = habitatCells[n] ?? { x: 128 + n * 3, y: 128 };
      const sex = n === 0 ? 'F' : 'M';
      this.spawnHuman({ x: cell.x, y: cell.y, sex, ageYears: 24 + n });
    }
    return this.humans;
  }

  spawnHuman({ x, y, sex = 'M', ageYears = 24, genome = null, fatherId = null, motherId = null }) {
    const id = this.nextHumanId();
    const g = genome ?? createGenome(this.rng, 'human');
    const h = createHuman({ id, name: id, x, y, sex, ageYears, genome: g });
    h.cognition.brainId = `BRAIN_INSTANCE_${id.replace('HUMAN_', '')}`;
    h.cognition.connected = false;
    h.life.bornTick = this.world.clock.tick;
    h.life.parents = [motherId, fatherId].filter(Boolean);
    this.humans.push(h);
    return h;
  }

  addHuman(human) {
    this.humans.push(human);
    return human;
  }

  get(id) {
    return this.humans.find((h) => h.id === id) ?? null;
  }

  // --- Órdenes de cerebros externos ---------------------------------------

  submitCommand(humanId, cmd, opts = {}) {
    const human = this.get(humanId);
    if (!human) return { ok: false, reason: 'unknown_human' };
    const verdict = validateCommand(human, this.world, cmd, opts);
    if (!verdict.ok) {
      human.cognition.commandsRejected++;
      return verdict;
    }
    if (verdict.action !== undefined) {
      human.action = verdict.action;
      if (verdict.action) {
        human.cognition.commandsAccepted++;
        human.cognition.lastCommandTick = this.world.clock.tick;
      }
    }
    return { ok: true, action: verdict.action?.type ?? null };
  }

  // --- Órdenes internas del instinto (sin cerebro externo) -----------------

  submitInternal(human, cmd) {
    const verdict = validateCommand(human, this.world, cmd, { internal: true });
    if (!verdict.ok) return verdict;
    if (verdict.action !== undefined) human.action = verdict.action;
    return { ok: true, action: verdict.action?.type ?? null };
  }

  setBrainConnected(humanId, connected, brainId = null) {
    const human = this.get(humanId);
    if (!human) return false;
    human.cognition.connected = connected;
    if (brainId) human.cognition.brainId = brainId;
    if (!connected) {
      // Al desconectarse el cerebro, la acción voluntaria en curso se interrumpe;
      // el instinto retomará el control en el siguiente paso.
      if (human.action) human.action = null;
      human.motor.currentSpeedMps = 0;
      human.autonomic.sleepState = 'awake';
    }
    return true;
  }

  // --- Reproducción --------------------------------------------------------

  stepReproduction(human, dtTicks) {
    if (human.sex !== 'F' || !human.life.alive) return;
    const r = human.reproductive;
    if (!r) return;

    // Concepción diferida: la orden 'reproduce' dejó una probabilidad pendiente.
    if (r._conceptionChance > 0) {
      const chance = r._conceptionChance;
      const fatherId = r._pendingFather;
      r._conceptionChance = 0;
      r._pendingFather = null;
      if (!r.gestational && this.rng.chance(chance)) {
        r.gestational = true;
        r.gestationTicks = 0;
        r._fatherId = fatherId;
        this.world.emit({
          type: 'conception', humanId: human.id, fatherId, generation: human.genome?.generation ?? 0,
          x: human.position.x, y: human.position.y, intensity: 0.4,
        });
      }
    }

    if (!r.gestational) return;
    r.gestationTicks += dtTicks;
    if (r.gestationTicks >= this.gestationTicks) {
      this.birth(human);
      r.gestational = false;
      r.gestationTicks = 0;
      r._fatherId = null;
    }
  }

  birth(mother) {
    if (this.humans.length >= this.maxPopulation) return null;
    const father = this.get(mother.reproductive._fatherId);
    const motherGenome = mother.genome ?? createGenome(this.rng, 'human');
    const fatherGenome = father?.genome ?? motherGenome;
    // El hijo hereda el ADN mezclado y mutado de ambos progenitores.
    const childGenome = crossover(motherGenome, fatherGenome, this.rng, {
      mutationRate: 0.35, mutationSigma: 0.055,
    });
    const sex = this.rng.chance(0.5) ? 'F' : 'M';
    // Sesgo hacia el sexo con el que nace, sin forzar.
    const child = this.spawnHuman({
      x: clamp(mother.position.x + this.rng.range(-1.5, 1.5), 0, this.world.grid.width - 1),
      y: clamp(mother.position.y + this.rng.range(-1.5, 1.5), 0, this.world.grid.height - 1),
      sex, ageYears: 0, genome: childGenome, fatherId: father?.id ?? null, motherId: mother.id,
    });
    mother.life.children = (mother.life.children ?? 0) + 1;
    if (father) father.life.children = (father.life.children ?? 0) + 1;
    mother.metabolism.energyReserveKj = Math.max(0, mother.metabolism.energyReserveKj - 4000);
    this.world.dna?.recordBirth(childGenome, 'human');
    this.world.emit({
      type: 'birth', humanId: child.id, motherId: mother.id, fatherId: father?.id ?? null,
      sex, generation: childGenome.generation,
      x: mother.position.x, y: mother.position.y, intensity: 0.7,
    });
    return child;
  }

  // --- Paso del sistema ---------------------------------------------------

  step(dtTicks) {
    const grid = this.world.grid;
    const clock = this.world.clock;
    const report = [];
    const snapshot = this.humans.slice();

    for (const human of snapshot) {
      const px = human.position.x;
      const py = human.position.y;
      const cx = clamp(Math.round(px), 0, grid.width - 1);
      const cy = clamp(Math.round(py), 0, grid.height - 1);
      const i = grid.idx(cx, cy);

      // Un refugio cercano y una hoguera encendida modifican el ambiente real
      // que siente el organismo.
      const shelter = shelterEffect(this.world.structures, px, py);

      const env = {
        insulation: clamp01(0.35 + shelter.insulation),
        temperatureC: grid.temperature[i] + shelter.warmthC,
        humidity: clamp01(grid.airMoisture[i] / 30),
        windSpeed: Math.hypot(grid.windX[i], grid.windY[i]),
        altitudeM: grid.elevation[i] * WORLD_CONFIG.metersPerElevationUnit,
        solarRadiation: clock.sunlight,
        hour: clock.hour,
        precipitation: grid.precip[i],
        fireIntensity: grid.fire[i],
      };

      if (human.life.alive) {
        const externalBrain = human.cognition.connected === true;

        // 1) Acción en curso.
        if (human.action) {
          if (!externalBrain && !human.autonomy.enabled) {
            human.action = null;
          } else {
            const events = stepActionTick(human, this.world, dtTicks);
            for (const ev of events) this.world.emit(ev);
          }
        }

        // 2) Si no hay cerebro externo, el instinto decide.
        if (!human.action && !externalBrain && human.autonomy.enabled) {
          human.autonomy.cooldownTicks -= dtTicks;
          if (human.autonomy.cooldownTicks <= 0) {
            const cmd = instinctCommand(human, this.world);
            if (cmd) this.submitInternal(human, cmd);
            human.autonomy.cooldownTicks = 3;
          }
        }

        // 3) Fisiología: siempre activa, con o sin cerebro.
        stepPhysiology(human, dtTicks, env);

        // 4) Reproducción (gestación) si es hembra.
        this.stepReproduction(human, dtTicks);

        // 5) Consecuencias ambientales del fuego.
        if (grid.fire[i] > 0.3) {
          human.health.injuries.push({ part: 'body', severity: 0.3, bleeding: 0, infected: true, healTicksLeft: 1440 });
        }

        // 6) Actualiza elevación
        human.position.elevationM = Math.round(grid.elevation[i] * WORLD_CONFIG.metersPerElevationUnit);
        human.lastTick = clock.tick;
      }

      if (!human.life.alive && !human._deathReported) {
        human._deathReported = true;
        this.world.dna?.recordDeath();
        this.world.emit({
          type: 'organism_death',
          humanId: human.id,
          cause: human.life.causeOfDeath,
          x: human.position.x,
          y: human.position.y,
          intensity: 0.8,
        });
      }

      report.push(human);
    }

    return report;
  }

  // --- Observación --------------------------------------------------------

  observation(humanId) {
    const human = this.get(humanId);
    if (!human) return null;
    const obs = perceive(human, this.world);
    obs.interoception = readInteroception(human);
    obs.cognition = {
      brainId: human.cognition.brainId,
      connected: human.cognition.connected,
      commandsAccepted: human.cognition.commandsAccepted,
      commandsRejected: human.cognition.commandsRejected,
    };
    obs.capabilities = capabilities(human);
    return obs;
  }

  summary(humanId) {
    const h = this.get(humanId);
    if (!h) return null;
    return {
      id: h.id,
      name: h.name,
      sex: h.sex,
      alive: h.life.alive,
      causeOfDeath: h.life.causeOfDeath,
      ageYears: Math.round(h.life.ageYears * 10) / 10,
      growthStage: h.life.growthStage,
      generation: h.genome?.generation ?? 0,
      genome: summarizeGenome(h.genome),
      pregnant: !!h.reproductive?.gestational,
      position: h.position,
      status: h.health.status,
      brain: h.cognition,
      autonomy: h.autonomy,
      action: h.action ? { type: h.action.type, ticksLeft: Math.round(h.action.ticksLeft) } : null,
      interoception: readInteroception(h),
      inventory: h.inventory.items.map((it) => ({ id: it.id, quantity: it.quantity })),
    };
  }

  toJSON() {
    return this.humans.map((h) => ({ ...h, _deathReported: undefined }));
  }

  loadJSON(list) {
    this.humans = (list ?? []).map((h) => {
      // Normaliza organismos de snapshots antiguos sin genoma/autonomía.
      if (!h.genome) h.genome = createGenome(this.rng, 'human');
      if (!h.autonomy) h.autonomy = { enabled: true, cooldownTicks: 0, intent: null };
      if (!h.reproductive.fertilityMul) h.reproductive.fertilityMul = 1;
      if (h.life.maxAgeYears === undefined) h.life.maxAgeYears = 100;
      h.cognition.connected = false;
      return h;
    });
    this.nextId = 1;
    for (const h of this.humans) {
      const m = /HUMAN_(\d+)/.exec(h.id ?? '');
      if (m) this.nextId = Math.max(this.nextId, Number(m[1]) + 1);
    }
  }
}

// Qué puede hacer físicamente un organismo ahora mismo.
export function capabilities(human) {
  const joints = human.anatomy.skeleton.joints;
  const canWalk = joints.hips > 0.3 && joints.knees > 0.3 && joints.ankles > 0.2;
  const canGrab = joints.shoulders > 0.3 && joints.elbows > 0.3;
  return {
    canWalk,
    canRun: canWalk && human.motor.stamina > 0.35,
    canGrab,
    canCraft: canGrab && human.motor.dexterity > 0.2,
    canBuild: canGrab && human.motor.strength > 0.3,
    canSwim: false,
    canSpeak: human.respiratory.lungCapacity > 0.3,
    canSee: human.sensors.vision.acuity > 0.1 && human.autonomic.consciousness > 0.2,
    canHear: human.sensors.hearing.sensitivity > 0.1,
    maxCarryKg: human.inventory.capacityKg * human.motor.strength,
    maxSpeedMps: human.motor.maxSpeedMps * (0.5 + human.motor.stamina * 0.5),
  };
}
