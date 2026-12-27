// Cerebro nativo de Digital Earth.
//
// El mundo trae su propia arquitectura cognitiva embebida: un cerebro por
// organismo que corre dentro del bucle de simulación. Todo neurociencia, nada
// de LLM.
//
// ARQUITECTURA
//
//   sentidos (visión, audición, olfato, tacto, propiocepción, interocepción)
//        │
//        ▼
//   TÁLAMO ── compuerta atencional (núcleo reticular, modo tónico/ráfaga)
//        │
//        ├──► AMÍGDALA / ÍNSULA ── valoración afectiva (vía baja, rápida)
//        │
//        ▼
//   CORTEZA SENSORIAL ──► ASOCIATIVA ──► MOTORA / LENGUAJE
//        ▲                                   │
//        │            SUSTRATO (STDP 3 factores)
//        │                                   ▼
//   NEUROMODULADORES ◄── RPE ◄── GANGLIOS BASALES (meta vs hábito vs sustrato)
//   (DA 5-HT NE ACh cortisol…)           ▲            ▲
//        │                               │            │
//        │          CEREBELO (modelo hacia adelante)  │
//        │                               │            │
//        │        CORTEZA PREFRONTAL (meta, MT, control)
//        │
//        ├──► SUEÑO (VLPO↔orexina, NREM/REM, replay, poda sináptica)
//        │
//        └──► COGNICIÓN SOCIAL (teoría de la mente, atención conjunta, empatía)
//
// El cuerpo NO decide nada por su cuenta: si el cerebro calla, el organismo
// sigue respirando y digiriendo, pero no se mueve.

import { SpikingSubstrate, MOTOR_PROGRAMS, LAYOUT } from './substrate.js';
import { NeuromodulatorySystem } from './neuromodulators.js';
import { DriveSystem, DRIVES } from './drives.js';
import { AppraisalSystem } from './appraisal.js';
import { MemorySystem } from './memory.js';
import { ActionSelectionSystem } from './action-selection.js';
import { LanguageSystem, SEMANTIC_FEATURES, NF } from './language.js';
import { Thalamus, THALAMIC_CHANNELS } from './thalamus.js';
import { Cerebellum, CEREBELLAR_OUTPUTS } from './cerebellum.js';
import { Prefrontal } from './prefrontal.js';
import { SleepSystem } from './sleep.js';
import { SocialCognition } from './social.js';
import { IdentitySystem } from './identity.js';
import { SkillSystem, checkCond, tagDrive } from './skills.js';
import { clamp, clamp01 } from '../util/math.js';
import { WORLD_CONFIG } from '../world/config.js';
import { ITEMS } from '../items/items.js';
import { RECIPES } from '../items/crafting.js';
import { BLUEPRINTS } from '../items/building.js';
import { MINERAL_BIT } from '../human/actions.js';

// Longitud del vector de rasgos que entra al sustrato sensorial.
const FEATURE_VECTOR_LEN = 18;

export const BRAIN_CONFIG = {
  decisionEvery: 3,      // minutos simulados entre decisiones
  substrateSteps: 4,     // pasos de red por decisión
  speakEvery: 24,        // decisiones entre emisiones lingüísticas espontáneas
  hearRange: 26,         // tiles a los que llega una vocalización
  consolidateEvery: 240, // cada cuántos ticks se consolida (sueño)
  sleepMinutes: 480,     // duración de un episodio de sueño decidido
};

// --- Perfil individual ------------------------------------------------------
// La identidad NO está en el cuerpo: emerge de los puntos de ajuste
// neuromoduladores y de la sensibilidad de los impulsos. Dos organismos con
// el mismo cuerpo se comportan distinto porque su química difiere.

export const PERSONALITIES = {
  HUMAN_001: {
    sex: 'F',
    name: 'Mara',
    archetype: 'cautelosa y metódica',
    // Perfil serotonérgico-alto: más inhibición conductual, más paciencia.
    neuromodulators: {
      dopamine: 0.30, serotonin: 0.62, noradrenaline: 0.30, acetylcholine: 0.52,
      cortisol: 0.22, oxytocin: 0.55, endorphin: 0.30,
      dopamineSensitivity: 1.0, serotoninSensitivity: 1.15,
      noradrenalineSensitivity: 0.95, acetylcholineSensitivity: 1.15,
      oxytocinSensitivity: 1.25, cortisolSensitivity: 0.9,
    },
    driveSensitivity: { thirst: 1.12, safety: 1.15, social: 0.95, curiosity: 0.72, cold: 1.05 },
    actionBias: { drink: 0.10, explore: -0.08, sleep: 0.04, speak: 0.06, build: 0.04 },
    habitWeight: 0.42,
    explorationNoise: 0.18,
    sleepOnset: 0.52,   // umbral de presión de sueño (más baja: se acuesta antes)
  },
  HUMAN_002: {
    sex: 'M',
    name: 'Iker',
    archetype: 'impulsivo y curioso',
    // Perfil dopaminérgico-alto: más exploración, menos inhibición.
    neuromodulators: {
      dopamine: 0.58, serotonin: 0.28, noradrenaline: 0.48, acetylcholine: 0.38,
      cortisol: 0.18, oxytocin: 0.34, endorphin: 0.40,
      dopamineSensitivity: 1.25, serotoninSensitivity: 0.8,
      noradrenalineSensitivity: 1.2, acetylcholineSensitivity: 0.9,
      oxytocinSensitivity: 0.8, cortisolSensitivity: 1.0,
    },
    driveSensitivity: { thirst: 0.95, hunger: 1.12, curiosity: 1.35, social: 0.62, safety: 0.85 },
    actionBias: { explore: 0.16, approach: 0.08, attack: 0.10, speak: 0.02, build: 0.02 },
    habitWeight: 0.22,
    explorationNoise: 0.34,
    sleepOnset: 0.62,
  },
};

// --- Cerebro de un organismo -------------------------------------------------

export class NativeBrain {
  constructor({ humanId, human, world, rng, persona, tick = 0 }) {
    this.humanId = humanId;
    this.world = world;
    this.rng = rng;
    this.persona = persona ?? {};
    this.brainId = `DE_BRAIN_${String(humanId).replace('HUMAN_', '')}`;

    // --- Sustrato neuronal ------------------------------------------------
    this.substrate = new SpikingSubstrate({ rng: this.rng.sub('substrate') });
    // Conectividad calibrada para que unas pocas aferencias convergentes
    // lleven a una neurona postsináptica al umbral (coincidencia, no suma).
    this.substrate.connect('sensory', 'assoc', 0.24, 0.30);
    this.substrate.connect('sensory', 'motor', 0.13, 0.20);
    this.substrate.connect('assoc', 'assoc', 0.10, 0.22);
    this.substrate.connect('assoc', 'motor', 0.20, 0.30);
    this.substrate.connect('affect', 'assoc', 0.26, 0.32);
    this.substrate.connect('affect', 'motor', 0.14, 0.22);
    this.substrate.connect('assoc', 'language', 0.16, 0.28);
    this.substrate.connect('sensory', 'language', 0.12, 0.22);
    this.substrate.connect('assoc', 'inhibitory', 0.18, 0.20);
    this.substrate.connect('inhibitory', 'assoc', 0.22, 0.26);
    this.substrate.connect('inhibitory', 'motor', 0.24, 0.26);

    // --- Sistemas ---------------------------------------------------------
    this.modulators = new NeuromodulatorySystem({
      rng: this.rng.sub('mod'),
      baseline: this.persona.neuromodulators ?? {},
    });
    this.drives = new DriveSystem({ persona: this.persona });
    this.appraisal = new AppraisalSystem({ rng: this.rng.sub('appraisal') });
    this.memory = new MemorySystem({ rng: this.rng.sub('memory') });
    this.actions = new ActionSelectionSystem({ rng: this.rng.sub('action'), persona: this.persona });
    this.language = new LanguageSystem({ rng: this.rng.sub('language'), persona: this.persona, tick });

    // Sistemas añadidos: los que convierten esto en un cerebro completo.
    this.thalamus = new Thalamus({ rng: this.rng.sub('thalamus') });
    this.cerebellum = new Cerebellum({ rng: this.rng.sub('cerebellum') });
    this.prefrontal = new Prefrontal({ rng: this.rng.sub('prefrontal') });
    this.sleepSys = new SleepSystem({ rng: this.rng.sub('sleep'), tick });
    this.social = new SocialCognition({ rng: this.rng.sub('social'), selfId: humanId });
    // Identidad: el yo que emerge de la propia historia. No viene asignado.
    this.identity = new IdentitySystem({
      rng: this.rng.sub('identity'), persona: this.persona, selfId: humanId, tick,
    });
    // Habilidades: programas motores que el cerebro COMPONE, nombra, practica
    // y automatiza. Su nombre sale del aparato fonológico del organismo.
    this.skills = new SkillSystem({ rng: this.rng.sub('skills'), tick, language: this.language });
    this.lastSkillOffered = null;

    this.tick = tick;
    this.lastDecisionTick = -Infinity;
    this.lastSpeakTick = -Infinity;
    this.decisionCount = 0;
    this.pending = null;
    this.lastObservation = null;
    this.lastChosen = null;
    this.lastUtterance = null;
    this.heardLog = [];
    this.decisions = 0;
    this.rejectedCommands = 0;
    this.consolidations = 0;
    this.sleepDecisions = 0;

    // Estado interno del modelo predictivo.
    this.lastSensoryKey = null;
    this.novelty = 0;
    this.isolationTicks = 0;
    this.exploreTarget = null;
    this.exploreAge = 0;
    this.energyBaseline = null;
    this._sensoryProj = null;
    this._rpe = 0;
    this._lastRelief = 0;
    this._built = new Set();

    void human;
    void world;
  }

  // --- Utilidades -----------------------------------------------------------

  driveSnapshot() {
    return { ...this.drives.values };
  }

  // Contexto discreto: la situación tal como la ve el cerebro, no el mundo.
  contextKey(parts) {
    return parts.map((p) => (typeof p === 'number' ? Math.round(p * 4) : String(p))).join('|');
  }

  // --- Percepción ----------------------------------------------------------

  perceive() {
    const observation = this.world.humans.observation(this.humanId);
    if (!observation) return null;
    this.lastObservation = observation;

    const human = this.world.humans.get(this.humanId);
    if (!human) return null;

    const vision = observation.sensors?.vision ?? {};
    const entities = (vision.entities ?? []).map((e) => {
      // Enriquecer con datos biológicos reales (masa, dieta) que el ojo no da
      // directamente pero que el cerebro infiere del aspecto del animal.
      if (e.kind === 'animal') {
        const a = this.world.fauna?.animals.find((x) => x.id === e.id);
        if (a) {
          return { ...e, massKg: a.spec?.massKg ?? 5, diet: a.spec?.diet ?? 'herbivore', energy: a.energy };
        }
      }
      if (e.kind === 'human') {
        const other = this.world.humans.get(e.id);
        if (other) return { ...e, sex: other.sex, age: other.life?.ageYears ?? 0 };
      }
      return e;
    });
    const enriched = {
      ...observation,
      sensors: {
        ...observation.sensors,
        vision: { ...vision, entities },
      },
    };
    return enriched;
  }

  // Novedad: cuánto ha cambiado el contenido sensorial respecto a la última vez.
  computeNovelty(obs) {
    const cells = obs.sensors?.vision?.cells ?? [];
    const entities = obs.sensors?.vision?.entities ?? [];
    const key = [
      cells.length,
      entities.length,
      entities.map((e) => `${e.kind}:${Math.round(e.distance ?? 0)}`).sort().join(','),
    ].join('#');
    let novelty = 0;
    if (this.lastSensoryKey !== null && key !== this.lastSensoryKey) novelty = 0.6;
    else if (this.lastSensoryKey === null) novelty = 0.9;
    this.lastSensoryKey = key;
    this.novelty = clamp01(novelty);
    return this.novelty;
  }

  // --- Estado corporal → rasgos semánticos (anclaje del lenguaje) ----------

  semanticFeatures(obs, ctx) {
    const i = obs.interoception ?? {};
    const f = {};
    f.hambre = clamp01(i.hunger ?? 0);
    f.sed = clamp01(i.thirst ?? 0);
    f.fatiga = clamp01(i.fatigue ?? 0);
    f.dolor = clamp01(i.pain ?? 0);
    f.miedo = clamp01(this.appraisal.fear);
    f.sueño = clamp01((i.sleepiness ?? 0) * 0.8 + (i.fatigue ?? 0) * 0.4);
    f.comida_aqui = ctx.foodHere ? 0.9 : 0;
    f.agua_aqui = ctx.waterHere ? 0.95 : 0;
    f.comida_alli = ctx.foodAlli ? 0.8 : 0;
    f.agua_alli = ctx.waterAlli ? 0.85 : 0;
    f.peligro = clamp01(ctx.threat);
    f.noche = ctx.night ? 0.85 : 0;
    f.frio = clamp01((32 - (i.skinTemperatureC ?? 33)) / 8);
    f.calor = clamp01(((i.skinTemperatureC ?? 33) - 35) / 5);
    f.otro_cerca = ctx.otherDistance !== null && ctx.otherDistance < 12 ? 0.9 : 0;
    f.solo = ctx.otherDistance === null || ctx.otherDistance > 20 ? 0.8 : 0;
    return f;
  }

  // --- Acción ---------------------------------------------------------------

  // Genera las alternativas que el organismo puede sopesar ahora.
  // No es un árbol de comportamiento: es un conjunto de acciones con una
  // utilidad esperada (reducción de déficit) y un coste (esfuerzo, riesgo).
  // ── Habilidades motoras ───────────────────────────────────────────────────
  // Estado comprobable del organismo: es la entrada de las precondiciones de
  // una habilidad. Una habilidad no sabe cuándo aplicarse si el cerebro no
  // puede comprobar contra el cuerpo y el entorno lo que ella exige.

  // Qué acción ve el sistema de identidad: una habilidad propia cuenta por su
  // clase (construir, abrigarse…), no como «skill:sk4». Así el autoconcepto
  // se escribe con lo que el organismo hace, incluidas sus habilidades.
  _identityAction(chosen) {
    if (chosen?.skillId) {
      // La autopercepción cuenta lo que el cuerpo HACE, no la etiqueta de la
      // habilidad: el paso ejecutado (recolectar, construir…) es el que deja
      // huella en el autoconcepto. Si el paso no tiene clase de rasgo (viajar),
      // se usa la clase de la habilidad.
      const t = chosen.cmd?.type;
      const primitive = {
        gather: 'gather', build: 'build', craft: 'craft', drink: 'drink',
        eat: 'eat', eatItem: 'eat', rest: 'rest', sleep: 'sleep', use: 'use',
        interact: 'interact', attack: 'attack', wait: 'wait', pickup: 'pickup',
      }[t];
      if (primitive) return primitive;
      const s = this.skills.get(chosen.skillId);
      return `skill_${s?.tag ?? 'general'}`;
    }
    return chosen?.action ?? null;
  }

  _skillState(obs, ctx, human) {
    const have = this._materials(human);
    const d = this.drives.values;
    const tick = this.world.clock.tick;
    const px = human.position.x;
    const py = human.position.y;

    // Se graba en el mapa cognitivo lo que se ve, para poder volver después.
    // Con el mineral REAL: una veta de arcilla no es una veta de piedra.
    if (ctx.mineralHere) {
      const kind = ctx.mineralHere.mineral ?? 'stone';
      this.memory.rememberResource(kind, ctx.mineralHere.x, ctx.mineralHere.y, { value: 0.6, tick });
    }
    if (ctx.materialTarget) {
      this.memory.rememberResource('wood', ctx.materialTarget.x, ctx.materialTarget.y, { value: 0.5, tick });
    }

    const woodHere = !!ctx.materialTarget || !!ctx.foodHere;
    const woodKnown = woodHere || !!this.memory.nearestResource('wood', px, py, { maxDist: 70, tick });

    // Qué materia prima se puede conseguir: lo que está a la vista o lo que se
    // recuerda haber visto. Cada mineral por su nombre.
    const acquirable = { wood: woodKnown, plant: woodKnown, fiber: woodKnown };
    for (const m of ['stone', 'coal', 'iron', 'copper', 'gold', 'clay', 'salt', 'sulfur', 'crystal']) {
      acquirable[m] = ctx.mineralHere?.mineral === m
        || !!this.memory.nearestResource(m, px, py, { maxDist: 70, tick });
    }

    // Construible/fabricable = lo que ya hay en el inventario o lo que se puede
    // ir a buscar. Es el juicio de posibilidad, no un permiso.
    const hasOrAcq = (mat) => (have[mat] ?? 0) > 0 || !!acquirable[mat];
    const buildable = {};
    for (const [name, bp] of Object.entries(BLUEPRINTS)) {
      buildable[name] = Object.keys(bp.inputs ?? {}).every(hasOrAcq);
    }
    const craftable = {};
    for (const [name, r] of Object.entries(RECIPES)) {
      const inp = r.input ?? r.materials ?? r.inputs ?? {};
      craftable[name] = Object.keys(inp).every(hasOrAcq);
    }

    return {
      tick,
      have,
      acquirable,
      buildable,
      craftable,
      waterDistance: ctx.waterDistance,
      waterKnown: !!ctx.waterTarget,
      mineralHere: !!ctx.mineralHere,
      materialNear: woodHere,
      storageNear: ctx.structureNear?.type === 'storage',
      campfireNear: ctx.structureNear?.type === 'campfire',
      otherDistance: ctx.otherDistance,
      cold: d.cold ?? 0,
      night: !!ctx.night,
      hunger: d.hunger ?? 0,
      thirst: d.thirst ?? 0,
      fatigue: d.fatigue ?? 0,
    };
  }

  // Celda libre junto al cuerpo donde levantar algo. El mundo rechaza agua y
  // ocupado, así que el programa motor escoge el sitio antes de pedirlo.
  _buildCell(human) {
    const grid = this.world.grid;
    const px = Math.round(human.position.x);
    const py = Math.round(human.position.y);
    for (let r = 1; r <= 2; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const x = px + dx;
          const y = py + dy;
          if (!grid.inBounds(x, y)) continue;
          const i = grid.idx(x, y);
          if (grid.elevation[i] < WORLD_CONFIG.seaLevel || grid.isFreshWater[i] === 1) continue;
          if (this.world.structures?.list?.some((s) => Math.round(s.x) === x && Math.round(s.y) === y)) continue;
          return { x, y };
        }
      }
    }
    return null;
  }

  // Traduce un paso simbólico de la habilidad en una orden para el cuerpo.
  // Devuelve null si el cuerpo no puede realizarlo ahora mismo.
  _resolveSkillStep(step, state, ctx, human) {
    const px = human.position.x;
    const py = human.position.y;
    const tick = this.world.clock.tick;
    const minutes = (tx, ty) => clamp(Math.round(Math.hypot(tx - px, ty - py) * 1.2), 3, 90);

    switch (step.op) {
      case 'acquire': {
        const item = step.what;
        const isMineral = ['stone', 'iron', 'coal', 'clay', 'copper', 'gold', 'salt', 'sulfur', 'crystal'].includes(item);
        if (isMineral) {
          // Sólo vale la veta que contiene ESE mineral.
          const here = ctx.mineralHere && (ctx.mineralHere.mineral ?? item) === item ? ctx.mineralHere : null;
          if (here) {
            if (here.distance <= 2) {
              return { cmd: { type: 'gather', x: here.x, y: here.y }, program: 'forage' };
            }
            return {
              cmd: { type: 'travel', x: here.x, y: here.y, minutes: minutes(here.x, here.y) },
              program: 'approach',
            };
          }
          const r = this.memory.nearestResource(item, px, py, { maxDist: 70, tick });
          if (r) return { cmd: { type: 'travel', x: r.x, y: r.y, minutes: minutes(r.x, r.y) }, program: 'approach' };
          return null;
        }
        // Madera, fibra o planta: se tala o se arranca.
        const t = ctx.materialTarget
          ?? (ctx.foodHere ? { x: ctx.foodHere.x, y: ctx.foodHere.y } : null);
        if (t) {
          const dist = Math.hypot(t.x - px, t.y - py);
          if (dist <= 2.2) return { cmd: { type: 'gather', x: Math.round(t.x), y: Math.round(t.y) }, program: 'forage' };
          return { cmd: { type: 'travel', x: Math.round(t.x), y: Math.round(t.y), minutes: minutes(t.x, t.y) }, program: 'approach' };
        }
        const r = this.memory.nearestResource('wood', px, py, { maxDist: 70, tick });
        if (r) return { cmd: { type: 'travel', x: r.x, y: r.y, minutes: minutes(r.x, r.y) }, program: 'approach' };
        return null;
      }

      case 'drink':
        return ctx.waterDistance <= 2 ? { cmd: { type: 'drink' }, program: 'drink' } : null;

      case 'eat':
        if (ctx.inventoryFood) return { cmd: { type: 'eatItem', item: ctx.inventoryFood }, program: 'eat' };
        if (ctx.foodHere) return { cmd: { type: 'gather', x: Math.round(ctx.foodHere.x), y: Math.round(ctx.foodHere.y) }, program: 'forage' };
        return null;

      case 'build': {
        const cell = this._buildCell(human);
        if (!cell) return null;
        return {
          cmd: { type: 'build', blueprint: step.blueprint, x: cell.x, y: cell.y },
          program: 'forage',
        };
      }

      case 'craft':
        return { cmd: { type: 'craft', recipe: step.item }, program: 'forage' };

      case 'ignite': {
        const s = ctx.structureNear;
        if (!s || s.type !== 'campfire') return null;
        return { cmd: { type: 'use', target: s.id }, program: 'forage' };
      }

      case 'deposit':
        return { cmd: { type: 'drop', item: step.item }, program: 'forage' };

      case 'goto': {
        if (step.what === 'water') {
          const dest = ctx.waterShore ?? ctx.waterTarget;
          if (!dest) return null;
          return { cmd: { type: 'travel', x: dest.x, y: dest.y, minutes: minutes(dest.x, dest.y) }, program: 'approach' };
        }
        if (step.what === 'other' && ctx.otherPos) {
          return { cmd: { type: 'travel', x: ctx.otherPos.x, y: ctx.otherPos.y, minutes: minutes(ctx.otherPos.x, ctx.otherPos.y) }, program: 'approach' };
        }
        if (step.what === 'comfort' && ctx.warmTarget) {
          return { cmd: { type: 'travel', x: ctx.warmTarget.x, y: ctx.warmTarget.y, minutes: minutes(ctx.warmTarget.x, ctx.warmTarget.y) }, program: 'approach' };
        }
        return null;
      }

      case 'interact':
        return (ctx.otherId && ctx.otherDistance !== null && ctx.otherDistance <= 2.5)
          ? { cmd: { type: 'interact', target: ctx.otherId }, program: 'approach' }
          : null;

      case 'attack':
        return ctx.prey ? { cmd: { type: 'attack', target: ctx.prey.id }, program: 'approach' } : null;

      case 'rest': return { cmd: { type: 'rest', minutes: 20 }, program: 'rest' };
      case 'sleep': return { cmd: { type: 'sleep', minutes: 480 }, program: 'rest' };
      case 'wait': return { cmd: { type: 'wait', minutes: 10 }, program: 'rest' };
      default: return null;
    }
  }

  // Candidatos que ofrecen las habilidades aprendidas. Se llama desde
  // `candidates()`: una habilidad compite con las primitivas en igualdad, con
  // su utilidad descontada por la pericia que se tiene en ella.
  _skillCandidates(obs, ctx, human) {
    const tick = this.world.clock.tick;
    const state = this._skillState(obs, ctx, human);
    this._skillStateCache = state;
    const d = this.drives.values;
    const out = [];

    // Una necesidad crítica manda sobre cualquier programa en marcha: la
    // habilidad espera. Sin esto el organismo se deshidrataba «trabajando».
    const critical = (d.thirst ?? 0) > 0.72 || (d.hunger ?? 0) > 0.72
      || (d.pain ?? 0) > 0.5 || (d.fatigue ?? 0) > 0.7;
    if (critical) {
      // Con una necesidad crítica el programa motor espera y no se ofrecen
      // habilidades: primero se sobrevive. Sin esto la habilidad volvía a
      // ofrecerse en el mismo ciclo y el organismo no dormía ni bebía nunca.
      if (this.skills.run) this.skills.park(tick);
      this.skills.tickDecay(tick);
      return out;
    }

    // 1) Programa motor en marcha: se propone su siguiente paso. Mientras la
    //    secuencia está abierta no se ofrecen alternativas (Graybiel: el
    //    estriado mantiene la tarea «entre corchetes» hasta cerrarla).
    if (this.skills.run) {
      const cur = this.skills.currentStep(state);
      if (!cur) {
        // terminó: ya se cumplió el último `until`
      } else {
        const skill = cur.skill;
        const r = this._resolveSkillStep(cur.step, state, ctx, human);
        if (r) {
          const conf = 0.45 + 0.55 * skill.proficiency;
          // Compromiso con el programa en marcha: una secuencia abierta vale
          // más que empezar otra cosa, o nunca se cerraría ninguna. Es el
          // «task bracketing» del estriado (Graybiel): la tarea abierta pesa.
          const commitment = 0.1 + 0.1 * skill.proficiency;
          out.push({
            action: `skill:${skill.id}`,
            skillId: skill.id,
            skillIndex: cur.index,
            cmd: r.cmd,
            program: r.program,
            utility: Math.max(0.2, tagDrive(skill.tag, d) * conf + 0.12) + commitment,
            cost: 0.08 * (1 - 0.7 * skill.proficiency),
            ctx: this.contextKey(['skill', skill.id, cur.index]),
          });
          return out;
        }
        // El paso no es realizable ahora mismo: la habilidad se aparca. No es
        // un fallo de la habilidad, es que el mundo no ofrece lo que pide.
        this.skills.park();
      }
    }

    // 2) Habilidades disponibles: las que cumplen sus precondiciones.
    for (const o of this.skills.offered(state, d)) {
      const skill = o.skill;
      let idx = 0;
      let step = null;
      for (; idx < skill.steps.length; idx++) {
        const s = skill.steps[idx];
        if (s.until && checkCond(s.until, state)) continue;
        step = s;
        break;
      }
      if (!step) continue;
      const r = this._resolveSkillStep(step, state, ctx, human);
      if (!r) continue;
      // Intentar algo que aún no se domina es en sí reforzante (novedad).
      const novelty = skill.stage === 'cognitiva' ? 0.05 + (d.curiosity ?? 0) * 0.1 : 0;
      out.push({
        action: `skill:${skill.id}`,
        skillId: skill.id,
        skillIndex: idx,
        cmd: r.cmd,
        program: r.program,
        utility: o.utility + novelty,
        cost: o.cost,
        ctx: this.contextKey(['skill', skill.id, idx]),
      });
    }

    // 3) Impasse por carencia: hay una meta con urgencia y falta su
    //    precondición. Es la señal que hace nacer una habilidad nueva.
    const cold = Math.max(d.cold ?? 0, ctx.exposure * 0.8);
    if (cold > 0.32 && !ctx.structureNear) {
      for (const bpName of ['campfire', 'shelter']) {
        const bp = BLUEPRINTS[bpName];
        if (!bp) continue;
        const missing = {};
        for (const [mat, qty] of Object.entries(bp.inputs ?? {})) {
          const falta = qty - (state.have[mat] ?? 0);
          if (falta > 0) missing[mat] = Math.ceil(falta);
        }
        if (Object.keys(missing).length) {
          this.skills.noteImpasse({ goal: 'build', param: bpName, missing, state, tick });
        }
      }
    }

    // 4) Recombinación motora: sin urgencia, probar una secuencia nueva.
    const urgency = Math.max(d.thirst ?? 0, d.hunger ?? 0, cold);
    if (urgency < 0.42 && this.skills.skills.size < 12 && tick % 24 === 0) {
      this.skills.babble(state, tick);
    }

    this.skills.tickDecay(tick);
    return out;
  }

  candidates(obs, ctx, mods) {
    const d = this.drives.values;
    const human = this.world.humans.get(this.humanId);
    const out = [];
    const push = (c) => { if (c) out.push(c); };

    const px = human.position.x;
    const py = human.position.y;
    const tickNow = this.world.clock.tick;

    // --- Si está dormido: la única acción posible es despertar.
    if (human.autonomic?.sleepState !== 'awake') {
      if (this.sleepSys.pressure < 0.3 || ctx.threat > 0.45) {
        push({
          action: 'wake',
          cmd: { type: 'wake' },
          utility: 0.9 + ctx.threat,
          cost: 0.02,
          ctx: this.contextKey(['wake', Math.round(ctx.threat * 2)]),
        });
      } else {
        push({ action: 'wait', cmd: { type: 'wait', minutes: 60 }, utility: 0.4, cost: 0, ctx: this.contextKey(['sleeping']) });
      }
      return out;
    }

    // 1) Beber. El cuerpo solo puede beber si el agua está a menos de 2 tiles
    //    (Digital Earth valida la distancia: no se bebe a distancia).
    if (ctx.waterDistance <= 2) {
      push({
        action: 'drink',
        cmd: { type: 'drink' },
        utility: d.thirst * 1.25 + 0.05,
        cost: 0.02,
        ctx: this.contextKey(['water', ctx.night ? 'n' : 'd', Math.round(d.thirst * 2)]),
      });
    }

    // 2) Ir al agua (memoria o vista). Se viaja a la ORILLA: el agua no se
    //    puede pisar, así que el objetivo es la tierra contigua.
    if (ctx.waterDistance > 2 && ctx.waterTarget) {
      const dest = ctx.waterShore ?? ctx.waterTarget;
      const travelMin = clamp(Math.round(Math.hypot(dest.x - px, dest.y - py) * 1.2), 3, 60);
      push({
        action: 'goto_water',
        cmd: { type: 'travel', x: dest.x, y: dest.y, minutes: travelMin },
        utility: d.thirst * 0.95 - 0.05,
        cost: 0.08,
        ctx: this.contextKey(['water_far', ctx.night ? 'n' : 'd', Math.round(d.thirst * 2)]),
        meta: { target: ctx.waterTarget },
      });
    }

    // 3) Comer lo que llevo.
    if (ctx.inventoryFood && d.hunger > 0.2) {
      push({
        action: 'eat',
        cmd: { type: 'eatItem', item: ctx.inventoryFood },
        utility: d.hunger * 1.0,
        cost: 0.03,
        ctx: this.contextKey(['eat_inv', Math.round(d.hunger * 2)]),
      });
    }

    // 4) Recolectar comida cercana. El mundo resuelve el objetivo por celda
    //    (cmd.x/cmd.y) y exige ≤2.5 tiles: no vale pasar sólo un id.
    if (ctx.foodHere && d.hunger > 0.15) {
      push({
        action: 'forage',
        cmd: { type: 'gather', x: Math.round(ctx.foodHere.x), y: Math.round(ctx.foodHere.y), kind: 'plant' },
        utility: d.hunger * 0.9 + (d.curiosity ?? 0) * 0.1,
        cost: 0.05,
        ctx: this.contextKey(['forage', ctx.night ? 'n' : 'd']),
      });
    }

    // 5) Ir a comida conocida.
    if (!ctx.foodHere && ctx.foodTarget && d.hunger > 0.25) {
      const travelMin = clamp(Math.round(Math.hypot(ctx.foodTarget.x - px, ctx.foodTarget.y - py) * 1.2), 3, 60);
      push({
        action: 'goto_food',
        cmd: { type: 'travel', x: ctx.foodTarget.x, y: ctx.foodTarget.y, minutes: travelMin },
        utility: d.hunger * 0.85 - 0.05,
        cost: 0.08,
        ctx: this.contextKey(['food_far', Math.round(d.hunger * 2)]),
      });
    }

    // 6) Cazar si el hambre aprieta y hay presa ASEQUIBLE. El ataque sólo
    //    llega a 3.5 tiles: ofrecerlo a 8 producía rechazos por distancia.
    if (ctx.prey && d.hunger > 0.35 && (ctx.prey.distance ?? 99) <= 3.2) {
      push({
        action: 'attack',
        cmd: { type: 'attack', target: ctx.prey.id },
        utility: d.hunger * 0.8 + 0.1,
        cost: 0.15,
        ctx: this.contextKey(['hunt', ctx.prey.species ?? 'x']),
      });
    }

    // 7) Huir si hay amenaza.
    if (ctx.threat > 0.25 && ctx.threatSource) {
      const away = ctx.threatBearing + Math.PI;
      const dist = 14;
      const tx = clamp(px + Math.cos(away) * dist, 1, this.world.grid.width - 2);
      const ty = clamp(py + Math.sin(away) * dist, 1, this.world.grid.height - 2);
      push({
        action: 'flee',
        cmd: { type: 'travel', x: tx, y: ty, minutes: 6 },
        utility: ctx.threat * 1.3,
        cost: 0.2,
        ctx: this.contextKey(['flee', Math.round(ctx.threat * 2)]),
      });
    }

    // 7b) Escapar del agua. Nadie nada: el agua enfría, ahoga y mata.
    if (ctx.inWater) {
      const warm = ctx.warmTarget;
      if (warm) {
        push({
          action: 'leave_water',
          cmd: { type: 'travel', x: warm.x, y: warm.y, minutes: 5 },
          utility: 1.4,
          cost: 0.05,
          ctx: this.contextKey(['water_out']),
        });
      }
    }

    // 7c) Regulación térmica: buscar confort si hace frío o calor.
    //    Histéresis: si ya se está sobre la celda más cálida, o si se acaba de
    //    viajar hacia ella, no se vuelve a pedir. Sin esto el organismo
    //    oscilaba entre dos celdas contiguas cada decisión y no hacía nada más
    //    (ni construir, ni beber): el «frío 1.0» eterno.
    const thermal = Math.max(d.cold ?? 0, (d.heat ?? 0) * 0.9);
    const warm = ctx.warmTarget;
    const comfortDist = warm ? Math.hypot(warm.x - px, warm.y - py) : Infinity;
    const comfortRecent = this._lastComfortTrip
      && (tickNow - this._lastComfortTrip.tick) < 36
      && Math.hypot(warm.x - this._lastComfortTrip.x, warm.y - this._lastComfortTrip.y) < 2;
    if (thermal > 0.3 && warm && comfortDist > 1.2 && !comfortRecent) {
      this._lastComfortTrip = { x: warm.x, y: warm.y, tick: tickNow };
      push({
        action: 'goto_comfort',
        cmd: { type: 'travel', x: warm.x, y: warm.y, minutes: clamp(Math.round(comfortDist * 1.2), 3, 45) },
        utility: thermal * 1.05,
        cost: 0.07,
        ctx: this.contextKey(['thermal', Math.round(thermal * 2)]),
        meta: { target: warm },
      });
    }

    // 7d) Dormir: la presión de sueño alta abre el VLPO. Dormir es una acción
    //     más, con su utilidad; el cuerpo decide cuándo.
    const sleepUtility = clamp01(
      this.sleepSys.pressure * 1.5 - 0.62
      + (d.fatigue ?? 0) * 0.5
      + (d.sueño ?? 0) * 0.4
      - ctx.threat * 1.2
      - Math.max(d.cold ?? 0, d.heat ?? 0) * 0.35,  // el frío dificulta dormir, no lo impide
    );
    // La deuda de sueño manda sobre el malestar térmico: con privación aguda
    // el proceso S impone el sueño (si no, en un mundo frío nunca se duerme y
    // el organismo pierde toda consolidación y toda identidad).
    if (sleepUtility > 0.12 || (d.fatigue ?? 0) > 0.75) {
      push({
        action: 'sleep',
        cmd: { type: 'sleep', minutes: BRAIN_CONFIG.sleepMinutes },
        utility: sleepUtility,
        cost: 0.05,
        ctx: this.contextKey(['sleep', Math.round(this.sleepSys.pressure * 2)]),
      });
    }

    // 7e) Refugio: si hace frío o lluvia y no hay estructura, construir una
    //     hoguera o un refugio con lo que se lleva encima.
    const blueprint = this._blueprintCandidate(human, ctx, d);
    if (blueprint) push(blueprint);

    // 7f) Fabricar: convertir materia prima en herramienta.
    const craftCand = this._craftCandidate(human, d);
    if (craftCand) push(craftCand);

    // 7g) Recolectar material (madera, piedra) si hace falta para construir.
    if (ctx.materialTarget && (d.curiosity ?? 0) > 0.1) {
      const m = ctx.materialTarget;
      push({
        action: 'gather',
        cmd: { type: 'gather', x: Math.round(m.x), y: Math.round(m.y), kind: m.kind },
        utility: 0.35 + (d.curiosity ?? 0) * 0.25,
        cost: 0.06,
        ctx: this.contextKey(['gather', m.kind]),
      });
    }

    // 7h) Extraer mineral de la celda: es el "pickup" del cuerpo. Sólo tiene
    //     sentido si el mineral está al alcance (≤2 tiles de suelo).
    if (ctx.mineralHere && (d.curiosity ?? 0) > 0.08) {
      push({
        action: 'pickup',
        cmd: { type: 'pickup', x: Math.round(ctx.mineralHere.x), y: Math.round(ctx.mineralHere.y) },
        utility: 0.3 + (d.curiosity ?? 0) * 0.3,
        cost: 0.08,
        ctx: this.contextKey(['pickup']),
      });
    }

    // 7i) Usar una estructura: encender la hoguera cuando hay frío o de noche.
    if (ctx.structureNear && ctx.structureNear.type === 'campfire' && !ctx.structureNear.lit) {
      const cold = Math.max(d.cold ?? 0, d.fear ?? 0);
      push({
        action: 'use',
        cmd: { type: 'use', target: ctx.structureNear.id },
        utility: 0.35 + cold * 0.9 + (ctx.night ? 0.2 : 0),
        cost: 0.05,
        ctx: this.contextKey(['use', 'campfire']),
      });
    }

    // 7j) Interactuar con el otro: tocarlo, mirarlo de cerca. Es la conducta
    //     social más simple y no requiere lenguaje.
    if (ctx.otherId && ctx.otherDistance !== null && ctx.otherDistance <= 2.4 && (d.social ?? 0) > 0.15) {
      push({
        action: 'interact',
        cmd: { type: 'interact', target: ctx.otherId },
        utility: (d.social ?? 0) * 0.7 + 0.05,
        cost: 0.04,
        ctx: this.contextKey(['interact']),
      });
    }

    // 7k) Reproducirse: dos organismos de sexo distinto, cerca, adultos y con
    //     salud suficiente. El mundo decide si la concepción prospera; el
    //     cerebro sólo propone el acercamiento.
    if (
      ctx.otherId && ctx.otherAlive && ctx.otherSex && ctx.otherSex !== human.sex
      && ctx.otherDistance !== null && ctx.otherDistance <= 3
      && (human.health?.bodyCondition ?? 1) > 0.4
      && (d.social ?? 0) > 0.25
      && (human.life?.ageYears ?? 0) >= 16
    ) {
      push({
        action: 'reproduce',
        cmd: { type: 'reproduce', target: ctx.otherId },
        utility: (d.social ?? 0) * 0.8 + 0.1,
        cost: 0.12,
        ctx: this.contextKey(['reproduce']),
      });
    }

    // 8) Descansar (fatiga sin sueño).
    if ((d.fatigue ?? 0) > 0.45) {
      push({
        action: 'rest',
        cmd: { type: 'rest', minutes: 20 },
        utility: (d.fatigue ?? 0) * 0.8,
        cost: 0.03,
        ctx: this.contextKey(['rest', Math.round(d.fatigue * 2)]),
      });
    }

    // 9) Acercarse al otro organismo: la soledad es aversiva. Se viaja a la
    //    posición PERCIBIDA o RECORDADA del otro, no a su posición real: si no
    //    se le ve, el cerebro sólo tiene su último avistamiento.
    const othersAlive = this.world.humans.humans.filter((h) => h.id !== this.humanId && h.life.alive).length;
    if (othersAlive > 0 && ctx.otherDistance !== null && ctx.otherDistance > 6 && (d.social ?? 0) > 0.2) {
      const dest = ctx.otherPos;
      if (dest) {
        const travelMin = clamp(Math.round(Math.hypot(dest.x - px, dest.y - py) * 1.2), 4, 90);
        push({
          action: 'approach',
          cmd: { type: 'travel', x: dest.x, y: dest.y, minutes: travelMin },
          utility: (d.social ?? 0) * 0.85,
          cost: 0.06,
          ctx: this.contextKey(['approach', Math.round(d.social * 2)]),
        });
      }
    }

    // 9b) Búsqueda: hay otro organismo vivo pero nunca se le vio (no hay
    //     recuerdo espacial). El cerebro no se queda quieto: rastrea el
    //     terreno. Es la conducta de búsqueda del congénere, y sin ella dos
    //     organismos pueden pasar días sin encontrarse ni hablarse.
    if (othersAlive > 0 && ctx.otherDistance === null && (d.social ?? 0) > 0.22) {
      if (!this.searchTarget || (tickNow - (this.searchAt ?? -999)) > 180) {
        const ang = this.rng.range(0, Math.PI * 2);
        const r = this.rng.range(24, 60);
        this.searchTarget = {
          x: clamp(px + Math.cos(ang) * r, 1, this.world.grid.width - 2),
          y: clamp(py + Math.sin(ang) * r, 1, this.world.grid.height - 2),
        };
        this.searchAt = tickNow;
      }
      push({
        action: 'search',
        cmd: { type: 'travel', x: this.searchTarget.x, y: this.searchTarget.y, minutes: 25 },
        utility: (d.social ?? 0) * 0.65 + 0.05,
        cost: 0.09,
        ctx: this.contextKey(['search']),
      });
    }

    // 9c) Llamada de contacto. Si el otro no se ve ni se recuerda, el organismo
    //     vocaliza. Es la única forma de que dos cuerpos separados se reúnan y
    //     de que el lenguaje tenga ocasión de practicarse: habla quien ha
    //     perdido al otro, y el que oye tiene un rumbo al que ir.
    if (othersAlive > 0 && (ctx.otherDistance === null || ctx.otherDistance > 12)
        && (d.social ?? 0) > 0.25) {
      push({
        action: 'call',
        cmd: { type: 'wait', minutes: 1 },
        utility: (d.social ?? 0) * 0.75 + 0.02,
        cost: 0.03,
        ctx: this.contextKey(['call']),
      });
    }

    // 9d) Ir hacia la voz oída. La audición tiene rumbo: sirve para encontrar
    //     al que llama, no sólo para oírlo.
    if (ctx.voice && ctx.voice.distance > 3) {
      const vx = clamp(Math.round(ctx.voice.x), 1, this.world.grid.width - 2);
      const vy = clamp(Math.round(ctx.voice.y), 1, this.world.grid.height - 2);
      push({
        action: 'goto_voice',
        cmd: { type: 'travel', x: vx, y: vy, minutes: clamp(Math.round(ctx.voice.distance * 1.2), 3, 60) },
        utility: (d.social ?? 0) * 0.9 + (d.curiosity ?? 0) * 0.2 - 0.02,
        cost: 0.07,
        ctx: this.contextKey(['goto_voice']),
      });
    }

    // 10) Explorar. La curiosidad es una recompensa por información.
    if ((d.curiosity ?? 0) > 0.12 || out.length === 0) {
      if (!this.exploreTarget || this.exploreAge > 45) {
        const ang = this.rng.range(0, Math.PI * 2);
        const r = this.rng.range(10, 34);
        this.exploreTarget = {
          x: clamp(px + Math.cos(ang) * r, 1, this.world.grid.width - 2),
          y: clamp(py + Math.sin(ang) * r, 1, this.world.grid.height - 2),
        };
        this.exploreAge = 0;
      }
      push({
        action: 'explore',
        cmd: { type: 'travel', x: this.exploreTarget.x, y: this.exploreTarget.y, minutes: 10 },
        utility: (d.curiosity ?? 0) * 0.7 + 0.05,
        cost: 0.05,
        ctx: this.contextKey(['explore', mods ? 1 : 0]),
      });
    }

    // 11) No hacer nada: siempre disponible, es la inhibición tónica.
    push({
      action: 'wait',
      cmd: { type: 'wait', minutes: 3 },
      utility: 0.02,
      cost: 0,
      ctx: this.contextKey(['wait']),
    });

    return out;
  }

  // --- Candidatos de construcción y fabricación -----------------------------

  // Cuenta cuántas unidades de cada material lleva el organismo.
  _materials(human) {
    const count = {};
    for (const it of human.inventory?.items ?? []) {
      count[it.id] = (count[it.id] ?? 0) + (it.quantity ?? it.count ?? 1);
    }
    return count;
  }

  // ¿Puedo construir algo útil ahora? Solo si el cuerpo tiene los materiales.
  // El cerebro no "sabe" de planos por arte de magia: los planes son parte de
  // su conocimiento declarativo (memoria semántica) y se comprueban contra el
  // inventario real.
  _blueprintCandidate(human, ctx, d) {
    const have = this._materials(human);
    const px = human.position.x;
    const py = human.position.y;
    const coldExposure = Math.max(d.cold ?? 0, ctx.exposure * 0.8);
    const wantsShelter = coldExposure > 0.35 || ctx.night;

    const candidates = [];
    for (const [name, bp] of Object.entries(BLUEPRINTS)) {
      // Los planos declaran sus materiales en `inputs` (wood, stone, fiber…).
      const cost = bp.inputs ?? bp.materials ?? bp.cost ?? {};
      let ok = true;
      for (const [mat, qty] of Object.entries(cost)) {
        if ((have[mat] ?? 0) < qty) { ok = false; break; }
      }
      if (!ok) continue;
      // La hoguera interesa de noche o con frío; el refugio si hay frío.
      let utility = 0;
      if (name === 'campfire') utility = wantsShelter ? 0.55 + coldExposure * 0.5 : 0.1;
      else if (name === 'shelter' || name === 'house') utility = coldExposure * 0.9 + 0.15;
      else utility = 0.12;
      candidates.push({ name, bp, utility });
    }
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.utility - a.utility);
    const best = candidates[0];
    if (best.utility < 0.14) return null;
    return {
      action: 'build',
      cmd: { type: 'build', blueprint: best.name, x: Math.round(px + 1), y: Math.round(py + 1) },
      utility: best.utility,
      cost: 0.12,
      ctx: this.contextKey(['build', best.name, wantsShelter ? 1 : 0]),
    };
  }

  // ¿Puedo fabricar una herramienta útil? La utilidad depende de para qué
  // sirve: un hacha vale si hay que recolectar madera, una lanza si hay presa.
  _craftCandidate(human, d) {
    const have = this._materials(human);
    let best = null;
    for (const [name, recipe] of Object.entries(RECIPES)) {
      const input = recipe.input ?? recipe.materials ?? recipe.inputs ?? {};
      let ok = true;
      for (const [mat, qty] of Object.entries(input)) {
        if ((have[mat] ?? 0) < qty) { ok = false; break; }
      }
      if (!ok) continue;
      const outId = recipe.output ?? name;
      const outDef = ITEMS[outId];
      const isFood = (outDef?.nutritionKj ?? 0) > 0;
      // ¿Ya lo tengo? No se fabrica dos veces lo mismo (salvo la comida, que
      // se consume: ahí lo que importa es si queda algo).
      if ((have[outId] ?? have[name] ?? 0) > 0) continue;
      let utility = 0.16;
      // Fabricar comida sólo vale si hay hambre: es el valor de uso, no una
      // regla fija.
      if (isFood) utility = 0.18 + (d.hunger ?? 0) * 1.0;
      else if (/axe|pick|knife|spear|tools?/i.test(name)) utility = 0.3 + (d.curiosity ?? 0) * 0.2;
      if (recipe.tool) utility += 0.1;
      if (!best || utility > best.utility) best = { name, recipe, utility };
    }
    if (!best) return null;
    return {
      action: 'craft',
      cmd: { type: 'craft', recipe: best.name },
      utility: best.utility,
      cost: 0.08,
      ctx: this.contextKey(['craft', best.name]),
    };
  }

  // Construye el contexto percibido que alimenta a los candidatos.
  buildContext(obs, human) {
    const grid = this.world.grid;
    const px = human.position.x;
    const py = human.position.y;
    const cx = clamp(Math.round(px), 0, grid.width - 1);
    const cy = clamp(Math.round(py), 0, grid.height - 1);
    const ci = grid.idx(cx, cy);

    const vision = obs.sensors?.vision ?? {};
    const cells = vision.tiles ?? vision.cells ?? [];
    const entities = vision.entities ?? [];
    const touch = obs.sensors?.touch ?? {};

    const inWater = touch.ground === 'water' || grid.isFreshWater[ci] === 1 || grid.elevation[ci] < WORLD_CONFIG.seaLevel;
    const waterHere = touch.ground === 'water';
    const night = (this.world.clock.sunlight ?? 1) < 0.25;

    // --- Agua: primero lo que veo, luego lo que recuerdo.
    let waterTarget = null;
    let waterDistance = Infinity;
    let best = Infinity;
    for (const c of cells) {
      if (!c.water) continue;
      const d = Math.hypot(c.x - px, c.y - py);
      if (d < waterDistance) waterDistance = d;
      if (d < best && d > 0.5) { best = d; waterTarget = { x: c.x, y: c.y }; }
    }
    if (waterDistance === Infinity) {
      const R = 12;
      for (let dy = -R; dy <= R && waterDistance === Infinity; dy++) {
        for (let dx = -R; dx <= R; dx++) {
          const tx = Math.round(px) + dx;
          const ty = Math.round(py) + dy;
          if (!grid.inBounds(tx, ty)) continue;
          const i = grid.idx(tx, ty);
          if (grid.elevation[i] < WORLD_CONFIG.seaLevel || grid.isFreshWater[i] === 1) {
            const d = Math.hypot(dx, dy);
            if (d < waterDistance) { waterDistance = d; waterTarget = { x: tx, y: ty }; }
          }
        }
      }
    }
    // Si no lo ve, tira del mapa cognitivo (hipocampo).
    if (!waterTarget) {
      const remembered = this.memory.nearestResource('water', px, py, { maxDist: 80, tick: this.world.clock.tick });
      if (remembered) {
        waterTarget = { x: remembered.x, y: remembered.y };
        waterDistance = Math.hypot(remembered.x - px, remembered.y - py);
      }
    }

    // --- Orilla. El cuerpo NO puede pisar agua (la validación de movimiento lo
    //     bloquea), así que "ir al agua" significa ir a la tierra contigua. Sin
    //     esto el organismo viajaba a la celda de agua, se quedaba bloqueado a
    //     3 tiles y nunca entraba en el radio de bebida: sed clavada en 1.
    let waterShore = null;
    if (waterTarget) {
      let bestShore = Infinity;
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          const x = Math.round(waterTarget.x) + dx;
          const y = Math.round(waterTarget.y) + dy;
          if (!grid.inBounds(x, y)) continue;
          const i = grid.idx(x, y);
          if (grid.elevation[i] < WORLD_CONFIG.seaLevel || grid.isFreshWater[i] === 1) continue;
          const d = Math.hypot(x - px, y - py);
          if (d < bestShore) { bestShore = d; waterShore = { x, y }; }
        }
      }
    }

    // --- Comida: entidades comestibles y plantas cercanas.
    // Las entidades de la visión NO traen x/y: traen distancia, rumbo y un
    // vector relativo. Leer `e.x` daba undefined y toda orden derivada salía
    // con coordenadas NaN (el mundo la rechazaba por «físicamente imposible»).
    const entPos = (e) => ({
      x: px + (e.relative?.dx ?? 0),
      y: py + (e.relative?.dy ?? 0),
    });

    let foodHere = null;
    for (const e of entities) {
      if (e.kind === 'plant') { foodHere = { ...e, ...entPos(e) }; break; }
      if (e.kind === 'animal' && e.distance < 6) { foodHere = { ...e, ...entPos(e) }; break; }
    }
    let foodTarget = null;
    if (!foodHere) {
      const r = this.memory.nearestResource('food', px, py, { maxDist: 60, tick: this.world.clock.tick });
      if (r) foodTarget = { x: r.x, y: r.y };
    }

    // --- Presa: animal herbívoro pequeño y cercano.
    let prey = null;
    for (const e of entities) {
      if (e.kind !== 'animal') continue;
      if (e.distance > 8) continue;
      if (e.diet === 'carnivore') continue;
      if ((e.massKg ?? 5) > 45) continue;
      if (!prey || e.distance < (prey.distance ?? 99)) prey = e;
    }

    // --- Amenaza: el animal carnívoro grande más cercano.
    let threat = 0;
    let threatSource = null;
    let threatBearing = 0;
    for (const e of entities) {
      if (e.kind !== 'animal') continue;
      const prox = clamp01(1 - (e.distance ?? 99) / 14);
      const carn = e.diet === 'carnivore' || e.diet === 'omnivore' ? 1 : 0.3;
      const v = prox * carn * clamp01((e.massKg ?? 5) / 45);
      if (v > threat) {
        threat = v;
        threatSource = e;
        threatBearing = Math.atan2(e.y - py, e.x - px);
      }
    }

    let otherDistance = null;
    let otherId = null;
    let otherPos = null;
    for (const e of entities) {
      if (e.kind !== 'human') continue;
      otherDistance = e.distance ?? null;
      otherId = e.id ?? null;
      if (otherId) {
        const o = this.world.humans.get(otherId);
        if (o) otherPos = { x: o.position.x, y: o.position.y };
      }
      break;
    }
    // Se recuerda dónde se le vio: sin esto, cuando el otro sale del campo
    // visual el cerebro no sabe hacia dónde buscar y los dos organismos
    // deambulan sin encontrarse nunca.
    if (otherId && otherPos) {
      this.lastOtherSeen = { id: otherId, x: otherPos.x, y: otherPos.y, tick: this.world.clock.tick };
    }
    if (otherDistance === null) {
      const others = this.world.humans.humans.filter((h) => h.id !== this.humanId && h.life.alive);
      if (others.length === 0) {
        otherDistance = 999;
      } else if (this.lastOtherSeen) {
        // Se tira de la memoria: el otro existe y se recuerda dónde estaba.
        otherId = this.lastOtherSeen.id;
        otherPos = { x: this.lastOtherSeen.x, y: this.lastOtherSeen.y };
        otherDistance = Math.hypot(otherPos.x - px, otherPos.y - py);
      }
    }

    // --- Comida en inventario.
    let inventoryFood = null;
    let bestKj = 0;
    for (const item of human.inventory?.items ?? []) {
      const def = ITEMS[item.id];
      if (!def) continue;
      const kj = def.nutritionKj ?? 0;
      if (kj > bestKj) { bestKj = kj; inventoryFood = item.id; }
    }

    // --- Material recolectable cercano (madera, piedra).
    // No existen entidades de tipo «resource»: la madera y la fibra salen de
    // las plantas. Antes este bucle nunca encontraba nada porque filtraba por
    // un tipo que la visión no emite.
    let materialTarget = null;
    for (const e of entities) {
      if (e.kind !== 'plant' && e.kind !== 'resource') continue;
      if (e.distance > 6) continue;
      if (!materialTarget || e.distance < materialTarget.distance) {
        materialTarget = {
          id: e.id,
          ...entPos(e),
          distance: e.distance,
          kind: e.resourceKind ?? e.species ?? 'wood',
        };
      }
    }

    // --- Mineral bajo los pies o al lado: es el "pickup" real del cuerpo.
    //     La extracción no se hace a distancia: la celda tiene que estar ahí.
    let mineralHere = null;
    {
      const R = 2;
      let bestD = Infinity;
      for (let dy = -R; dy <= R; dy++) {
        for (let dx = -R; dx <= R; dx++) {
          const x = Math.round(px) + dx;
          const y = Math.round(py) + dy;
          if (!grid.inBounds(x, y)) continue;
          const i = grid.idx(x, y);
          if (!grid.mineral[i]) continue;
          const d = Math.hypot(dx, dy);
          if (d < bestD) { bestD = d; mineralHere = { x, y, distance: d, mask: grid.mineral[i] }; }
        }
      }
    }
    // Qué mineral es. Sin esto el cerebro mandaba «recoger piedra» a una veta
    // de arcilla: el mundo entrega el primer mineral del yacimiento y la
    // piedra nunca llegaba, así que la habilidad se quedaba en bucle.
    if (mineralHere) {
      for (const [k, bit] of Object.entries(MINERAL_BIT)) {
        if (mineralHere.mask & bit) { mineralHere.mineral = k.toLowerCase(); break; }
      }
    }

    // --- Estructuras cercanas: hoguera (usar), almacén (interactuar).
    let structureNear = null;
    for (const s of this.world.structures?.list ?? []) {
      const d = Math.hypot(s.x - px, s.y - py);
      if (d > 2.4) continue;
      if (!structureNear || d < structureNear.distance) {
        structureNear = { id: s.id, type: s.type, x: s.x, y: s.y, distance: d, lit: !!s.lit };
      }
    }

    // --- Voz oída: la vocalización ajena llega con rumbo y distancia (corteza
    //     auditiva). Sirve para dos cosas: buscar al que llama y aprender la
    //     forma. Sin esto el habla no tenía consecuencia espacial ninguna.
    let voice = null;
    for (const h of obs.sensors?.hearing ?? []) {
      if (h.type !== 'communicate' && h.type !== 'communication') continue;
      if (!voice || h.distance < voice.distance) voice = h;
    }
    if (voice && Number.isFinite(voice.bearing)) {
      const rad = (voice.bearing * Math.PI) / 180;
      voice = {
        distance: voice.distance,
        bearing: voice.bearing,
        loudness: voice.loudness ?? 0.5,
        x: px + Math.cos(rad) * voice.distance,
        y: py + Math.sin(rad) * voice.distance,
      };
    }

    // --- El otro organismo: quién es y si es pareja posible.
    let otherSex = null;
    let otherAlive = false;
    if (otherId) {
      const o = this.world.humans.get(otherId);
      if (o) { otherSex = o.sex ?? null; otherAlive = !!o.life?.alive; }
    }

    return {
      waterHere,
      inWater,
      waterDistance,
      waterTarget,
      waterShore,
      foodHere,
      foodTarget,
      prey,
      threat,
      threatSource,
      threatBearing,
      otherDistance,
      otherId,
      otherPos,
      otherSex,
      otherAlive,
      night,
      inventoryFood,
      foodAlli: !!foodTarget,
      waterAlli: !!waterTarget,
      warmTarget: this.findComfortCell(human),
      materialTarget,
      mineralHere,
      structureNear,
      voice,
      exposure: clamp01(Math.max(0, (d_coldOf(this.drives) - 0.3) * 1.4)),
    };
  }

  // Búsqueda de confort térmico: la celda transitable cuya temperatura se
  // acerque más a la zona de confort de la piel (~26 °C), no la más caliente.
  // Termorrecepción + memoria espacial de trabajo, no una tabla de conducta.
  findComfortCell(human) {
    const grid = this.world.grid;
    const px = Math.round(human.position.x);
    const py = Math.round(human.position.y);
    const COMFORT_C = 26;
    let best = null;
    let bestScore = -Infinity;
    const R = 12;
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        const x = px + dx;
        const y = py + dy;
        if (!grid.inBounds(x, y)) continue;
        const i = grid.idx(x, y);
        // Solo tierra transitable: el agua enfría y ahoga.
        if (grid.elevation[i] < WORLD_CONFIG.seaLevel || grid.isFreshWater[i] === 1) continue;
        const d = Math.hypot(dx, dy);
        if (d < 0.5) continue;
        const temp = grid.temperature[i];
        const score = -Math.abs(temp - COMFORT_C) - d * 0.25;
        if (score > bestScore) { bestScore = score; best = { x, y, temperatureC: temp, distance: d }; }
      }
    }
    return best;
  }

  // --- Ciclo cognitivo ------------------------------------------------------

  // Ajusta el estado antes de decidir (llamado por el sistema justo antes de
  // decide()). Sincroniza el sueño con el estado del cuerpo.
  settle(tick) {
    this.tick = tick;
    const human = this.world.humans.get(this.humanId);
    if (!human) return;
    const asleep = human.autonomic?.sleepState !== 'awake';
    // Un peligro real despierta (la orexina gana al VLPO).
    if (asleep) {
      const threat = this.appraisal.fear;
      if (threat > 0.6) {
        human.autonomic.sleepState = 'awake';
        this.sleepSys.sleeping = false;
        this.sleepSys.state = 'awake';
      }
    }
  }

  // Decide y emite una orden al cuerpo. Devuelve el resultado.
  decide() {
    const human = this.world.humans.get(this.humanId);
    if (!human || !human.life.alive) return null;

    const obs = this.perceive();
    if (!obs) return null;
    const tick = this.world.clock.tick;
    this.tick = tick;
    this.decisionCount++;

    const asleep = human.autonomic?.sleepState !== 'awake';
    const dtSince = clamp(tick - (this.lastDecisionTick === -Infinity ? tick : this.lastDecisionTick), 1, 30);

    // 1) Valoración afectiva del entorno (vía rápida amigdalar).
    const threatInfo = this.appraisal.appraiseThreat(obs);

    // 2) Contexto percibido.
    const ctx = this.buildContext(obs, human);
    ctx.threat = Math.max(threatInfo.threat, this.appraisal.fear);

    // 3) Impulsos homeostáticos.
    const noveltyLevel = this.computeNovelty(obs);
    const isolation = ctx.otherDistance === null || ctx.otherDistance > 20 ? 0.6 : 0;
    this.drives.update(obs.interoception, {
      threat: ctx.threat,
      isolation,
      novelty: noveltyLevel,
      exposure: ctx.exposure,
    });

    // 4) Neuromodulación: el estado químico modula todo lo demás.
    const load = this.drives.allostaticLoad();
    this.modulators.setStress(load);
    if (noveltyLevel > 0.5) this.modulators.novelty(noveltyLevel * 0.6);
    if (threatInfo.threat > 0.3) this.modulators.threat(threatInfo.threat);
    const pain = obs.interoception?.pain ?? 0;
    if (pain > 0.25) this.modulators.pain(pain);
    if (ctx.otherDistance !== null && ctx.otherDistance < 6) this.modulators.affiliation(0.2);
    const wake = !asleep;
    this.modulators.tick(dtSince, {
      hour: this.world.clock.hour,
      darkness: 1 - (this.world.clock.sunlight ?? 1),
      wake,
      exertion: clamp01(human.motor?.currentSpeedMps ?? 0),
    });

    // 5) Sueño: interruptor biestable y arquitectura.
    this.sleepSys.update({
      dt: dtSince,
      hour: this.world.clock.hour,
      sleepiness: obs.interoception?.sleepiness ?? 0,
      stress: load,
      threat: ctx.threat,
    });

    // 6) Recompensa del ciclo anterior → RPE → dopamina + sustrato + cerebelo.
    this._closeExperience(tick, obs, ctx);

    // 6b) Si está dormido NO se emiten órdenes: el cuerpo duerme la acción en
    //     curso y despertará cuando el episodio termine. El cerebro solo
    //     mantiene su estado interno y consolida. Antes intentaba despertar
    //     cada 3 minutos y el mundo lo rechazaba por "acción en curso".
    if (asleep) {
      this.decisions++;
      return { sleeping: true, state: this.sleepSys.state };
    }

    // 7) Tálamo: compuerta atencional. Decide qué entra a la corteza y con
    //    cuánta ganancia. Modo ráfaga cuando la vigilia es baja o se duerme.
    const arousal = clamp01(
      this.modulators.arousal() * (asleep ? 0.35 : 1) + (1 - this.sleepSys.pressure) * 0.2,
    );
    this._routeThalamus(obs, ctx, arousal);

    // 8) Sustrato: inyectar el estado sensorial (ya filtrado por el tálamo) y
    //    dejar correr la red. La señal de refuerzo viene del RPE del ciclo
    //    anterior: es el tercer factor del STDP.
    this._injectSensory(obs, ctx);
    const reinforcement = clamp01(0.3 + this._rpe * 0.5);
    const gate = this.modulators.plasticityGate() * this.sleepSys.plasticityBoost();
    for (let s = 0; s < BRAIN_CONFIG.substrateSteps; s++) {
      this.substrate.step({ dt: 1, reinforcement, learn: !asleep || this.sleepSys.state !== 'rem' });
    }
    const motorVotes = this.substrate.motorVote();

    // 9) Corteza prefrontal: meta, memoria de trabajo, control inhibitorio.
    this._runPrefrontal(obs, ctx, human, tick);

    // 10) Alternativas.
    const cands = this.candidates(obs, ctx, this.modulators);
    // 10b) Habilidades aprendidas: compiten con las primitivas en igualdad.
    cands.push(...this._skillCandidates(obs, ctx, human));

    // 11) Cerebelo: modelo hacia adelante para cada alternativa.
    const features = this._featureVector(obs, ctx);
    for (const c of cands) {
      const mossy = this._mossyFor(features, c.action);
      const pred = this.cerebellum.predict(mossy);
      c.cerebellar = this.cerebellum.predictedBenefit();
      c.cerebellarUncertainty = this.cerebellum.uncertainty();
      c.mossy = mossy;
      void pred;
    }

    // 12) Selección: ganglios basales (meta vs hábito vs sustrato).
    const attention = this.modulators.attentionGain();
    const patience = this.modulators.patience();
    const stress = clamp01(this.modulators.level('cortisol'));
    const inhibition = patience;

    const pfcBias = {};
    const pfcInhibition = {};
    for (const c of cands) {
      // Meta (prefrontal) + autoverificación (identidad): lo que encaja con el
      // yo se prefiere, lo que lo contradice se frena.
      pfcBias[c.action] = this.prefrontal.goalBias(c.action, this.ACTION_DRIVES)
        + this.identity.biasFor(c.action);
      const inh = this.prefrontal.inhibitionFor(c.action, this.ACTION_DRIVES);
      if (inh > 0) pfcInhibition[c.action] = inh;
    }

    const choice = this.actions.choose(cands, {
      attention,
      patience,
      habitWeight: this.persona.habitWeight ?? 0.3,
      stress,
      inhibition,
      motorVotes,
      pfcBias,
      pfcInhibition,
      cerebellar: null,
    });
    if (!choice) return null;
    this.lastChosen = choice.chosen.action;

    // 13) Lenguaje: codificar el estado corporal y, a veces, hablar.
    const feats = this.semanticFeatures(obs, ctx);
    this.language.setFeatures(feats);
    let callResult = null;
    if (choice.chosen.action === 'call') {
      callResult = this._maybeSpeak(tick, ctx, { force: true });
    } else {
      this._maybeSpeak(tick, ctx);
    }

    // 13b) La llamada de contacto no es una orden motora: es una vocalización.
    //      Si el mundo no acepta la emisión, se registra el fallo y la sinapsis
    //      que la propuso se debilita.
    if (choice.chosen.action === 'call') {
      const ok = !!callResult;
      this.actions.reinforce('call', choice.chosen.ctx, ok ? 0.12 : -0.08);
      this._rememberOutcome(choice.chosen, ctx, tick, ok);
      return { action: 'call', ok, said: callResult?.text ?? null };
    }

    // 14) Si hay una acción en curso, no se interrumpe el cuerpo.
    if (human.action) {
      this._rememberOutcome(choice.chosen, ctx, tick, true);
      return { skipped: 'busy', action: human.action.type };
    }

    // 15) Emitir la orden: Digital Earth la valida y calcula las consecuencias.
    const verdict = this.world.humans.submitCommand(this.humanId, choice.chosen.cmd);
    if (!verdict.ok) {
      this.rejectedCommands++;
      this.actions.reinforce(choice.chosen.action, choice.chosen.ctx, -0.15);
      this.memory.learnSemantic(`fail:${choice.chosen.action}`, -0.2, 0.1);
      this.prefrontal.registerOutcome(choice.chosen.action, false);
      if (choice.chosen.skillId) {
        this.skills.report({ ok: false, reason: verdict.reason ?? null, tick });
      }
      this._rememberOutcome(choice.chosen, ctx, tick, false);
      // Agencia: un rechazo del mundo es la experiencia de no tener control.
      // Es el dato que alimenta la autoeficacia y la autoestima.
      this.identity.observe({
        tick,
        drives: this.drives.values,
        physiology: obs.interoception ?? null,
        action: this._identityAction(choice.chosen),
        outcome: { ok: false, reason: verdict.reason },
        social: this.social,
        affect: { valence: this.appraisal.valence, arousal: this.appraisal.arousal },
        language: this.language,
      });
      return { action: choice.chosen.action, ok: false, reason: verdict.reason };
    }

    this.prefrontal.registerOutcome(choice.chosen.action, true);
    if (choice.chosen.action === 'sleep') this.sleepDecisions++;

    // Programa motor: si lo elegido es una habilidad, queda abierta y sus
    // pasos se irán pidiendo uno detrás de otro hasta cerrarla.
    if (choice.chosen.skillId) {
      this.skills.begin(choice.chosen.skillId, tick, choice.chosen.skillIndex ?? 0);
    } else if (this.skills.run) {
      // Se eligió otra cosa estando a medias: el programa queda en pausa. No
      // se pierde el progreso — los pasos avanzan por condición cumplida, no
      // por contador — así que al retomarlo sigue donde estaba.
      this.skills.interruptions++;
    }

    // 16) Consecuencia prevista: guardar el estado de impulsos para calcular
    //     luego el error de predicción de recompensa.
    this._rememberOutcome(choice.chosen, ctx, tick, true);

    // 17) Memoria episódica: qué hice, dónde y cómo me sentía.
    const valence = this.appraisal.valence;
    this.memory.encodePlace(this.world.grid.width, this.world.grid.height, human.position.x, human.position.y);
    this.memory.recordEpisode({
      tick,
      x: human.position.x,
      y: human.position.y,
      kind: choice.chosen.action,
      valence,
      strength: 0.6 + (choice.chosen.utility ?? 0) * 0.4,
      data: { semanticKey: `${choice.chosen.action}:${ctx.night ? 'night' : 'day'}` },
    });
    if (ctx.waterTarget) this.memory.rememberResource('water', ctx.waterTarget.x, ctx.waterTarget.y, { value: 0.7, tick });
    if (ctx.foodTarget) this.memory.rememberResource('food', ctx.foodTarget.x, ctx.foodTarget.y, { value: 0.6, tick });

    // 18) Afecto nuclear: valencia y arousal integrados (ínsula + amígdala).
    this.appraisal.updateAffect(
      this.drives.values,
      this.modulators.arousal(),
      0,
    );

    // 19) Identidad: el yo se actualiza con lo que acaba de pasar. Proto-yo
    //     (interocepción), agencia (¿la orden produjo algo?), autopercepción
    //     (qué hice → quién soy), autoestima (¿me tienen en cuenta?), posibles
    //     yos y discrepancia. Es el último eslabón porque necesita el resultado.
    this.identity.observe({
      tick,
      drives: this.drives.values,
      physiology: obs.interoception ?? null,
      action: this._identityAction(choice.chosen),
      outcome: { ok: true },
      social: this.social,
      affect: { valence: this.appraisal.valence, arousal: this.appraisal.arousal },
      language: this.language,
    });

    this.decisions++;
    return { action: choice.chosen.action, ok: true, cmd: choice.chosen.cmd };
  }

  // Mapa acción → impulsos que sirve. Es la interfaz entre la conducta y las
  // necesidades: el control top-down de la meta necesita saber qué sirve a qué.
  get ACTION_DRIVES() {
    if (this._actionDrives) return this._actionDrives;
    this._actionDrives = {
      drink: ['thirst'],
      goto_water: ['thirst'],
      eat: ['hunger'],
      forage: ['hunger', 'curiosity'],
      goto_food: ['hunger'],
      gather: ['curiosity', 'safety'],
      pickup: ['curiosity', 'safety'],
      use: ['cold', 'safety'],
      interact: ['social'],
      reproduce: ['social'],
      attack: ['hunger', 'fear'],
      flee: ['fear', 'safety'],
      leave_water: ['safety'],
      goto_comfort: ['cold', 'heat'],
      rest: ['fatigue'],
      sleep: ['fatigue'],
      wake: ['safety'],
      explore: ['curiosity'],
      approach: ['social'],
      speak: ['social'],
      call: ['social'],
      goto_voice: ['social', 'curiosity'],
      build: ['safety', 'cold'],
      craft: ['safety', 'curiosity'],
      wait: [],
    };
    return this._actionDrives;
  }

  // Cierra el ciclo anterior: calcula recompensa, RPE, entrena al cerebelo y
  // refuerza la sinapsis que participó.
  _closeExperience(tick, obs, ctx) {
    const prev = this.pending;
    if (!prev) { this._rpe = 0; return 0; }
    const before = prev.drivesBefore;
    const after = this.driveSnapshot();

    // Recompensa = alivio del déficit (la tesis recompensa-reducción-de-déficit).
    const relief = DriveSystem.reliefBetween(before, after);
    this._lastRelief = relief;

    // Error de predicción de recompensa: lo obtenido MENOS lo esperado.
    // La expectativa es la media móvil del alivio reciente, no el propio alivio:
    // `reliefBetween` nunca es negativo, así que usarlo como "esperado" dejaba
    // el RPE siempre positivo y la dopamina fásica clavada en 1 (dejaba de
    // codificar nada). Con la media móvil el RPE se centra y vuelve a informar.
    const expected = this._expectedRelief ?? 0;
    const rpe = clamp((relief - expected) * 2, -1, 1);
    this._expectedRelief = expected + (relief - expected) * 0.2;
    this._rpe = rpe;
    this.modulators.rewardPredictionError(rpe);

    // Ganglios basales: Q-value del contexto-acción.
    this.actions.reinforce(prev.action, prev.ctx, relief, { totalReward: null });

    // Habilidad: el alivio obtenido por el paso es lo que la refuerza (práctica
    // → pericia) o la extingue si no produjo nada.
    if (prev.skillId) this.skills.report({ ok: true, relief, tick });

    // Amígdala: la amenaza percibida se revalúa con lo que pasó.
    if (prev.threatKey) {
      this.appraisal.reinforce(prev.threatKey, relief > 0 ? 0.1 : 0.6);
    }

    // Cerebelo: fibra trepadora con el resultado real.
    if (prev.mossy) {
      this.cerebellum.predict(prev.mossy);
      const actual = this._outcomeVector(before, after, relief, prev.ok);
      this.cerebellum.learn(actual);
    }

    // Lenguaje: si la acción produjo algo útil, la palabra emitida se refuerza.
    if (prev.utterance && relief > 0.05) this.language.reinforceWord(prev.utterance, 0.1);

    // Memoria semántica: valor de esta acción en este contexto.
    this.memory.learnSemantic(`${prev.action}:${ctx.night ? 'n' : 'd'}`, relief, 0.12);

    void tick;
    return rpe;
  }

  // Vector de resultado para el cerebelo: cada componente en 0..1 con 0.5 =
  // neutro. Es lo que la fibra trepadora lleva al circuito de Purkinje.
  _outcomeVector(before, after, relief, ok) {
    const v = {};
    v.dThirst = clamp01(0.5 + ((before.thirst ?? 0) - (after.thirst ?? 0)));
    v.dHunger = clamp01(0.5 + ((before.hunger ?? 0) - (after.hunger ?? 0)));
    v.dFatigue = clamp01(0.5 + ((before.fatigue ?? 0) - (after.fatigue ?? 0)));
    v.dSafety = clamp01(0.5 + ((after.safety ?? 0) - (before.safety ?? 0)));
    v.dEnergy = clamp01(0.5 + relief * 0.6);
    v.dPain = clamp01(0.5 + ((before.pain ?? 0) - (after.pain ?? 0)));
    v.success = clamp01(0.5 + relief * 0.5 + (ok ? 0.15 : -0.2));
    return v;
  }

  _rememberOutcome(chosen, ctx, tick, ok) {
    const human = this.world.humans.get(this.humanId);
    this.pending = {
      action: chosen.action,
      skillId: chosen.skillId ?? null,
      ctx: chosen.ctx,
      drivesBefore: this.driveSnapshot(),
      predictedRelief: clamp(chosen.cerebellar ?? 0, 0, 1) * 0.5,
      threatKey: ctx.threat > 0.3 ? 'hazard:' + (ctx.threatSource?.species ?? 'generic') : null,
      mossy: chosen.mossy ?? null,
      utterance: this.lastUtterance?.text ?? null,
      tick,
      chosen,
      ok,
      position: human ? { x: human.position.x, y: human.position.y } : null,
    };
  }

  // Compuerta talámica: calcula la salida filtrada de cada modalidad.
  _routeThalamus(obs, ctx, arousal) {
    const ch = THALAMIC_CHANNELS.map(() => 0);
    const vision = obs.sensors?.vision ?? {};
    const ent = vision.entities ?? [];
    const cells = vision.tiles ?? vision.cells ?? [];
    ch[0] = clamp01(ent.length / 6 + cells.length / 200);
    ch[1] = clamp01((obs.sensors?.audition?.sounds ?? []).reduce((a, s) => a + (s.loudness ?? s.intensity ?? 0), 0));
    ch[2] = clamp01(obs.sensors?.olfaction?.intensity ?? obs.sensors?.olfaction?.smell ?? 0.1);
    ch[3] = clamp01(obs.sensors?.touch?.pressure ?? (ctx.inWater ? 0.8 : 0.2));
    ch[4] = clamp01(humanVelocity(this));
    ch[5] = clamp01(
      (obs.interoception?.thirst ?? 0) * 0.5 + (obs.interoception?.hunger ?? 0) * 0.4
      + (obs.interoception?.pain ?? 0),
    );

    // Sesgo arriba-abajo: la meta actual y la amenaza deciden qué canal sube.
    const topDown = new Array(THALAMIC_CHANNELS.length).fill(0);
    const goal = this.prefrontal.goal?.drive;
    if (goal === 'thirst') topDown[5] = 0.8;
    if (goal === 'hunger') topDown[5] = 0.7;
    if (goal === 'safety' || goal === 'fear') { topDown[0] = 0.7; topDown[1] = 0.5; }
    if (goal === 'social') { topDown[0] = 0.5; topDown[1] = 0.6; }
    if (goal === 'curiosity') { topDown[0] = 0.6; topDown[2] = 0.5; }
    if (ctx.threat > 0.3) { topDown[0] = Math.max(topDown[0], 0.8); topDown[1] = Math.max(topDown[1], 0.6); }
    if (this.memory.currentGoal()) topDown[0] = Math.max(topDown[0], 0.3);

    this.thalamus.setInput(ch);
    this.thalamus.update({ arousal, topDown, novelty: null, dt: 1 });
    this._thalamicOut = this.thalamus.transmitted;
  }

  // Inyecta la percepción en la población sensorial como vector de rasgos.
  _injectSensory(obs, ctx) {
    const i = obs.interoception ?? {};
    const v = new Float32Array(48);
    v[0] = clamp01(i.thirst ?? 0);
    v[1] = clamp01(i.hunger ?? 0);
    v[2] = clamp01(i.fatigue ?? 0);
    v[3] = clamp01(i.pain ?? 0);
    v[4] = clamp01(i.sleepiness ?? 0);
    v[5] = clamp01((i.skinTemperatureC ?? 33) / 40);
    v[6] = clamp01((i.oxygenSaturation ?? 98) / 100);
    v[7] = clamp01((i.heartRateBpm ?? 70) / 160);
    v[8] = clamp01(this.appraisal.fear);
    v[9] = ctx.waterHere ? 1 : 0;
    v[10] = ctx.foodHere ? 1 : 0;
    v[11] = ctx.waterTarget ? 1 : 0;
    v[12] = ctx.foodTarget ? 1 : 0;
    v[13] = ctx.prey ? 1 : 0;
    v[14] = ctx.night ? 1 : 0;
    v[15] = ctx.otherDistance !== null && ctx.otherDistance < 12 ? 1 : 0;
    v[16] = clamp01(ctx.threat);
    v[17] = clamp01(this.appraisal.valence * 0.5 + 0.5);

    // El tálamo modula la ganancia de cada modalidad: lo no atendido llega
    // atenuado. Sin esta compuerta todo el ruido del mundo entraba a la vez.
    const thal = this._thalamicOut ?? null;
    if (thal) {
      const gVis = clamp(thal[0] ?? 1, 0, 1.5);
      const gAud = clamp(thal[1] ?? 1, 0, 1.5);
      const gOlf = clamp(thal[2] ?? 1, 0, 1.5);
      const gTouch = clamp(thal[3] ?? 1, 0, 1.5);
      const gProp = clamp(thal[4] ?? 1, 0, 1.5);
      const gInt = clamp(thal[5] ?? 1, 0, 1.5);
      v[8] *= gAud;
      v[9] *= gTouch;
      v[10] *= gVis;
      v[11] *= gVis;
      v[12] *= gVis;
      v[13] *= gVis;
      v[14] *= gVis;
      v[15] *= gVis;
      v[16] *= Math.max(gVis, gAud);
      v[17] *= gOlf;
      v[0] *= gInt; v[1] *= gInt; v[2] *= gInt; v[3] *= gInt;
      v[4] *= gInt; v[5] *= gProp; v[6] *= gInt; v[7] *= gInt;
    }

    // Codificación distribuida: cada neurona sensorial combina varios rasgos
    // con pesos fijos (matriz de proyección). No hay una neurona por concepto:
    // una población de 48 neuronas codifica 18 rasgos de forma solapada.
    const sensoryPop = this.substrate.pop.get('sensory');
    if (!sensoryPop) return;
    const n = sensoryPop.count;

    if (!this._sensoryProj) {
      const pr = this.rng.sub('sensory-proj');
      const P = new Float32Array(FEATURE_VECTOR_LEN * 48);
      for (let i = 0; i < P.length; i++) P[i] = pr.range(0.1, 1);
      this._sensoryProj = P;
    }
    const P = this._sensoryProj;
    const values = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      let s = 0.07; // actividad espontánea de fondo, subumbral
      for (let j = 0; j < FEATURE_VECTOR_LEN; j++) {
        if (v[j] > 0) s += v[j] * P[j * 48 + k] * 0.34;
      }
      values[k] = clamp01(s);
    }
    this.substrate.inject('sensory', values);

    // El afecto también modula la población afectiva.
    const affectPop = this.substrate.pop.get('affect');
    if (affectPop) {
      const aValues = new Float32Array(affectPop.count);
      const fear = clamp01(this.appraisal.fear);
      const val = clamp01(this.appraisal.valence * 0.5 + 0.5);
      for (let k = 0; k < affectPop.count; k++) {
        aValues[k] = clamp01(0.1 + (k % 2 === 0 ? fear : val) * 0.9);
      }
      this.substrate.inject('affect', aValues);

      const langPop = this.substrate.pop.get('language');
      if (langPop) {
        const lValues = new Float32Array(langPop.count);
        for (let k = 0; k < langPop.count; k++) {
          lValues[k] = clamp01(v[k % FEATURE_VECTOR_LEN] ?? 0);
        }
        this.substrate.inject('language', lValues);
      }
    }
  }

  // Vector de rasgos 0..1 que alimenta al cerebelo como fibra musgosa.
  _featureVector(obs, ctx) {
    const i = obs.interoception ?? {};
    const f = new Float32Array(FEATURE_VECTOR_LEN);
    f[0] = clamp01(i.thirst ?? 0);
    f[1] = clamp01(i.hunger ?? 0);
    f[2] = clamp01(i.fatigue ?? 0);
    f[3] = clamp01(i.pain ?? 0);
    f[4] = clamp01(this.appraisal.fear);
    f[5] = clamp01(i.sleepiness ?? 0);
    f[6] = ctx.foodHere ? 1 : 0;
    f[7] = ctx.waterHere ? 1 : 0;
    f[8] = ctx.foodAlli ? 1 : 0;
    f[9] = ctx.waterAlli ? 1 : 0;
    f[10] = clamp01(ctx.threat);
    f[11] = ctx.night ? 1 : 0;
    f[12] = clamp01((32 - (i.skinTemperatureC ?? 33)) / 8);
    f[13] = clamp01(((i.skinTemperatureC ?? 33) - 35) / 5);
    f[14] = ctx.otherDistance !== null && ctx.otherDistance < 12 ? 1 : 0;
    f[15] = ctx.otherDistance === null || ctx.otherDistance > 20 ? 1 : 0;
    f[16] = ctx.inWater ? 1 : 0;
    f[17] = clamp01((i.hydration ?? 1) < 0.4 ? 1 : 0.2);
    return f;
  }

  // Vector musgoso para una acción concreta: rasgos + codificación one-hot del
  // programa motor. Es el contexto que el cerebelo aprende a asociar con el
  // resultado.
  _mossyFor(features, action) {
    const m = new Float32Array(26);
    m.set(features.subarray(0, 18));
    const idx = MOTOR_PROGRAMS.indexOf(this._programOf(action));
    if (idx >= 0) m[18 + idx] = 1;
    return m;
  }

  _programOf(action) {
    const map = {
      drink: 'drink', eat: 'eat', forage: 'forage', gather: 'forage',
      goto_water: 'approach', goto_food: 'approach', goto_comfort: 'approach',
      attack: 'approach', approach: 'approach', flee: 'flee',
      sleep: 'rest', rest: 'rest', wake: 'rest', wait: 'rest',
      explore: 'explore', speak: 'speak', call: 'speak', goto_voice: 'approach',
      build: 'forage', craft: 'forage',
      pickup: 'forage', use: 'approach', interact: 'approach', reproduce: 'approach',
    };
    return map[action] ?? 'approach';
  }

  // Corteza prefrontal: mantiene la meta, refresca la memoria de trabajo y
  // decide el freno.
  _runPrefrontal(obs, ctx, human, tick) {
    const stress = clamp01(this.modulators.level('cortisol'));
    this.prefrontal.decay(stress, tick);

    // Meta: el impulso dominante, con histéresis.
    const dom = this.drives.dominant();
    if (dom && dom.drive) {
      this.prefrontal.setGoal(dom.drive, dom.value, tick);
    }
    this.prefrontal.refreshGoal(this.drives.values);

    // Memoria de trabajo: lo que importa ahora.
    if (ctx.waterTarget) this.prefrontal.maintain({ key: 'water', value: 1, salience: 0.5 + this.drives.values.thirst * 0.5, tick });
    if (ctx.foodTarget || ctx.foodHere) this.prefrontal.maintain({ key: 'food', value: 1, salience: 0.4 + this.drives.values.hunger * 0.5, tick });
    if (ctx.prey) this.prefrontal.maintain({ key: 'prey', value: ctx.prey.id, salience: 0.6, tick });
    if (ctx.otherId) this.prefrontal.maintain({ key: 'other', value: ctx.otherId, salience: 0.45, tick });
    if (ctx.threatSource) this.prefrontal.maintain({ key: 'threat', value: ctx.threatSource.id, salience: 0.8, tick });
    if (ctx.warmTarget) this.prefrontal.maintain({ key: 'comfort', value: 1, salience: 0.35, tick });

    // Memoria prospectiva: si el cuerpo dijo "cuando tenga hambre, comer".
    const cues = [];
    if (ctx.waterHere) cues.push('water_here');
    if (ctx.foodHere) cues.push('food_here');
    if (ctx.night) cues.push('night');
    if (ctx.threat > 0.4) cues.push('danger');
    this.prefrontal.checkProspective(cues);
    this.prefrontal.prospectivesDecay();

    // Actualiza el objetivo persistente de la memoria espacial.
    if (this.prefrontal.goal) {
      this.memory.setGoal({ kind: this.prefrontal.goal.drive, tick }, 30);
    }

    void obs;
    void human;
  }

  // --- Habla ----------------------------------------------------------------

  // Emite una vocalización si toca y el estado lo justifica.
  _maybeSpeak(tick, ctx, opts = {}) {
    const force = opts.force === true;
    const since = tick - this.lastSpeakTick;
    if (!force && since < BRAIN_CONFIG.speakEvery * BRAIN_CONFIG.decisionEvery) return null;
    // No se habla dormido, ni con dolor agudo, ni en medio de una huida.
    const human = this.world.humans.get(this.humanId);
    if (human?.autonomic?.sleepState !== 'awake') return null;
    if ((this.drives.values.pain ?? 0) > 0.6) return null;
    if (ctx.threat > 0.5) return null;
    // El cuerpo está ocupado: hablar es una acción motora más y el mundo la
    // rechazaría por «acción en curso».
    if (human?.action) return null;

    const social = this.drives.values.social ?? 0;
    const curiosity = this.drives.values.curiosity ?? 0;
    const chance = 0.25 + social * 0.5 + curiosity * 0.2 + (this.persona.actionBias?.speak ?? 0);
    if (!force && this.rng.next() > chance) return null;

    const out = this.language.produce(tick);
    if (!out) return null;

    const message = out.text ?? out.form ?? null;
    if (!message) return null;

    const cmd = { type: 'communicate', message, channel: 'local' };
    const verdict = this.world.humans.submitCommand(this.humanId, cmd, { replace: true });
    if (!verdict.ok) return null;

    this.lastSpeakTick = tick;
    this.lastUtterance = {
      tick, text: message, matched: !!out.matched, composed: !!out.composed,
      invented: !!out.invented, babble: !!out.babble, stage: this.language.stage,
    };
    return this.lastUtterance;
  }

  // Oye una forma ajena: la procesa el sistema de lenguaje.
  hearForm(message, { speakerId = null, distance = 0, tick = 0 } = {}) {
    const res = this.language.hear(message, { tick, speakerId });
    this.social.hearUtterance({ speakerId, text: message, tick });
    this.heardLog.push({
      tick, speakerId, form: res.words?.[0]?.form ?? message,
      understood: !!res.understood, distance: Math.round(distance * 10) / 10,
    });
    if (this.heardLog.length > 40) this.heardLog.shift();

    // Aprendizaje social: el que habla importa.
    if (speakerId) {
      const other = this.world.humans.get(speakerId);
      if (other) {
        this.social.observe({
          id: speakerId, distance, action: other.action?.type ?? null,
          tick, sex: other.sex,
        });
      }
    }
    // Refuerzo pragmático: si la palabra ajena coincide con lo que necesito,
    // me está hablando de algo que me sirve.
    if (res.understood) {
      const word = res.words?.[0]?.form;
      if (word) this.language.reinforceWord(word, 0.12);
      this.modulators.affiliation(0.08);
    }

    // Si el otro habla de agua/comida y yo la necesito, la palabra puede
    // cambiar mi curso de acción: se guarda como intención prospectiva.
    if (res.understood && res.words?.length) {
      const w = res.words[0];
      const entry = this.language.lexicon.get(w.form);
      if (entry) {
        const dom = this.language.dominantOf(entry.sem);
        if (dom === 'agua_alli') this.prefrontal.setProspective('thirst', 'goto_water', { strength: 0.5, born: tick });
        if (dom === 'comida_alli') this.prefrontal.setProspective('hunger', 'goto_food', { strength: 0.5, born: tick });
        if (dom === 'peligro') this.prefrontal.setProspective('danger', 'flee', { strength: 0.5, born: tick });
      }
    }
    return res;
  }

  // --- Consolidación (sueño) ------------------------------------------------

  // Replay hipocampal → neocorteza + poda sináptica + reprocesamiento REM.
  consolidate() {
    if (!this.sleepSys.canConsolidate() && !this.sleepSys.isREM()) {
      return { skipped: true, state: this.sleepSys.state };
    }
    const before = this.memory.consolidations;

    if (this.sleepSys.canConsolidate()) {
      // NREM profundo: reproducción de episodios (Wilson & McNaughton).
      this.memory.consolidate(24);
      // Poda sináptica global (Tononi & Cirelli).
      const f = this.sleepSys.downscaleFactor();
      if (f) this.substrate.downscale(f);
    }

    if (this.sleepSys.isREM()) {
      // REM: reprocesamiento emocional. Los episodios muy cargados se atenúan.
      let attenuated = 0;
      for (const ep of this.memory.episodes) {
        if (Math.abs(ep.valence) > 0.5) {
          ep.valence *= 0.92;
          attenuated++;
        }
      }
      this._remAttenuated = attenuated;
    }

    // Identidad: la narrativa se escribe en el tiempo muerto (red por defecto).
    // Es donde los rasgos dispersos se convierten en autoconcepto y donde la
    // historia se reordena en capítulos.
    this.identity.consolidate(this.world.clock.tick);

    this.consolidations++;
    return {
      state: this.sleepSys.state,
      consolidated: this.memory.consolidations - before,
      downscaled: this.sleepSys.state === 'nrem_deep',
    };
  }

  // --- Describe ------------------------------------------------------------

  describe() {
    return {
      brainId: this.brainId,
      name: this.persona.name ?? this.humanId,
      sex: this.persona.sex ?? '?',
      archetype: this.persona.archetype ?? '',
      decisions: this.decisions,
      decisionCount: this.decisionCount,
      rejectedCommands: this.rejectedCommands,
      lastChosen: this.lastChosen,
      drives: this.drives.describe(),
      dominantDrive: this.drives.dominant(),
      allostaticLoad: Math.round(this.drives.allostaticLoad() * 1000) / 1000,
      modulators: this.modulators.describe(),
      affect: this.appraisal.describe(),
      memory: this.memory.describe(),
      actionSelection: this.actions.stats(),
      language: this.language.describe(),
      substrate: this.substrate.stats(),
      thalamus: this.thalamus.describe(),
      cerebellum: this.cerebellum.describe(),
      prefrontal: this.prefrontal.describe(),
      sleep: this.sleepSys.describe(),
      social: this.social.describe(),
      identity: this.identity.describe(),
      skills: this.skills.stats(),
      rpe: Math.round(this._rpe * 1000) / 1000,
      lastRelief: Math.round(this._lastRelief * 1000) / 1000,
      consolidations: this.consolidations,
      heard: this.heardLog.slice(-5),
      lastUtterance: this.lastUtterance,
    };
  }

  toJSON() {
    const finite = (v, d = null) => (Number.isFinite(v) ? v : d);
    return {
      humanId: this.humanId,
      phase: this.phase ?? 0,
      substrate: this.substrate.toJSON(),
      modulators: this.modulators.toJSON(),
      appraisal: this.appraisal.toJSON(),
      memory: this.memory.toJSON(),
      actions: this.actions.toJSON(),
      language: this.language.toJSON(),
      thalamus: this.thalamus.toJSON(),
      cerebellum: this.cerebellum.toJSON(),
      prefrontal: this.prefrontal.toJSON(),
      sleep: this.sleepSys.toJSON(),
      social: this.social.toJSON(),
      identity: this.identity.toJSON(),
      skills: this.skills.toJSON(),
      timestamp: {
        tick: this.tick,
        lastDecisionTick: finite(this.lastDecisionTick),
        lastSpeakTick: finite(this.lastSpeakTick),
        lastUtterance: this.lastUtterance ?? null,
        decisions: this.decisions,
        rpe: this._rpe,
        lastRelief: this._lastRelief,
        heard: this.heardLog.slice(-10),
        exploreTarget: this.exploreTarget ?? null,
        lastOtherSeen: this.lastOtherSeen ?? null,
      },
      decisionCount: this.decisionCount,
      consolidations: this.consolidations,
      rejectedCommands: this.rejectedCommands,
    };
  }

  fromJSON(s) {
    if (!s) return;
    this.substrate.fromJSON(s.substrate);
    this.modulators.fromJSON(s.modulators);
    this.appraisal.fromJSON(s.appraisal);
    this.memory.fromJSON(s.memory);
    this.actions.fromJSON(s.actions);
    this.language.fromJSON(s.language);
    this.thalamus.fromJSON(s.thalamus);
    this.cerebellum.fromJSON(s.cerebellum);
    this.prefrontal.fromJSON(s.prefrontal);
    this.sleepSys.fromJSON(s.sleep);
    this.social.fromJSON(s.social);
    this.identity.fromJSON(s.identity);
    this.skills.fromJSON(s.skills);
    this.decisionCount = s.decisionCount ?? 0;
    this.consolidations = s.consolidations ?? 0;
    this.rejectedCommands = s.rejectedCommands ?? 0;
    if (s.phase !== undefined) this.phase = s.phase;
    const t = s.timestamp ?? {};
    this.tick = t.tick ?? this.tick;
    this.lastDecisionTick = Number.isFinite(t.lastDecisionTick) ? t.lastDecisionTick : -Infinity;
    this.lastSpeakTick = Number.isFinite(t.lastSpeakTick) ? t.lastSpeakTick : -Infinity;
    this.lastUtterance = t.lastUtterance ?? null;
    this.decisions = t.decisions ?? 0;
    this._rpe = t.rpe ?? 0;
    this._lastRelief = t.lastRelief ?? 0;
    this.heardLog = t.heard ?? [];
    this.exploreTarget = t.exploreTarget ?? null;
    this.lastOtherSeen = t.lastOtherSeen ?? null;
  }
}

// Helper de módulo: velocidad del organismo normalizada.
function humanVelocity(brain) {
  const human = brain.world?.humans?.get?.(brain.humanId);
  return clamp01((human?.motor?.currentSpeedMps ?? 0) / 4);
}

// Helper de módulo: impulso de frío actual.
function d_coldOf(drives) {
  return drives?.values?.cold ?? 0;
}

// --- Sistema de cerebros del mundo ------------------------------------------

export class NativeBrainSystem {
  constructor(world, { rng, restore = false } = {}) {
    this.world = world;
    this.rng = rng;
    this.brains = new Map();   // humanId -> NativeBrain
    this.lastConsolidationTick = 0;
    this.utteranceLog = [];
    this.restore = restore;
    // Organismos a los que se les cortó el cerebro: `sync()` no debe volver a
    // adjuntárselo. Cortar el cerebro es una acción explícita de la API.
    this.detached = new Set();
    // El mundo emite `communication` en cada tick que dura la acción (3 ticks).
    // Sin este filtro la misma palabra se propagaba tres veces y se contaba
    // tres veces en el aprendizaje estadístico del oyente.
    this._spokenSeen = new Map();   // speakerId -> { message, tick }

    // Escucha las vocalizaciones del mundo: el sonido va al que lo oye.
    world.onEvent((ev) => {
      if (ev.type !== 'communicate' && ev.type !== 'communication') return;
      this._propagateSpeech(ev);
    });
  }

  get(humanId) {
    return this.brains.get(humanId) ?? null;
  }

  // Separa el cerebro nativo del organismo: el cuerpo conserva su estado y
  // sigue respirando, pero ya no recibe órdenes (es la regla del proyecto).
  detach(humanId) {
    this.detached.add(humanId);
    // El cerebro se conserva dormido, no se tira: si se vuelve a adjuntar, el
    // organismo recupera su historia (pesos, lexicón, identidad). Borrarlo
    // obligaba a `attach()` a crear un cerebro recién nacido y amnésico.
    const prev = this.brains.get(humanId);
    if (prev) {
      this.dormant = this.dormant ?? new Map();
      this.dormant.set(humanId, prev);
    }
    this.brains.delete(humanId);
    this.world.humans.setBrainConnected(humanId, false);
    // Regla del proyecto: sin cerebro el organismo CONSERVA su estado y sigue
    // funcionando fisiológicamente, pero NO toma decisiones autónomas. Si no se
    // apaga aquí, el instinto (autonomy) toma el relevo y mueve el cuerpo, que
    // es exactamente lo que el proyecto prohíbe.
    const human = this.world.humans.get(humanId);
    if (human) {
      human.autonomy.enabled = false;
      human.action = null;
      if (human.motor) human.motor.currentSpeedMps = 0;
    }
    return true;
  }

  // Vuelve a adjuntar el cerebro nativo a un organismo (p. ej. tras un corte).
  attach(humanId) {
    if (!this.detached.has(humanId)) return false;
    this.detached.delete(humanId);
    // Si el cerebro estaba conservado, se reanuda tal cual estaba.
    const kept = this.dormant?.get(humanId);
    if (kept) {
      this.dormant.delete(humanId);
      this.brains.set(humanId, kept);
      this.world.humans.setBrainConnected(humanId, true, kept.brainId);
      const human = this.world.humans.get(humanId);
      if (human) human.autonomy.enabled = true;
      return true;
    }
    this.sync();
    return true;
  }

  // Crea un cerebro para cada organismo que aún no tenga uno.
  sync() {
    for (const human of this.world.humans.humans) {
      if (this.brains.has(human.id)) continue;
      if (this.detached.has(human.id)) continue;
      if (!human.life.alive) continue;
      const persona = PERSONALITIES[human.id] ?? this._personaFor(human);
      const brain = new NativeBrain({
        humanId: human.id,
        human,
        world: this.world,
        rng: this.rng.sub(`brain:${human.id}`),
        persona,
        tick: this.world.clock.tick,
      });
      // Escalonamiento: no todos los cerebros deciden el mismo tick. El coste
      // por tick deja de crecer con el número de organismos.
      brain.phase = this._phaseFor(human);
      this.brains.set(human.id, brain);
      // El cerebro ES la conciencia del organismo: se marca como conectado para
      // que las órdenes pasen la validación física igual que las de un cerebro
      // externo. El cuerpo sigue siendo el que decide qué es físicamente posible.
      this.world.humans.setBrainConnected(human.id, true, brain.brainId);
      this.world.emit({
        type: 'brain_attached',
        humanId: human.id,
        brainId: brain.brainId,
        x: human.position.x,
        y: human.position.y,
        intensity: 0.5,
      });
    }
  }

  // Fase de decisión por organismo: en qué tick del ciclo decide.
  _phaseFor(human) {
    const list = this.world.humans?.humans ?? [];
    const idx = Math.max(0, list.indexOf(human));
    const span = BRAIN_CONFIG.decisionEvery;
    return span > 0 ? idx % span : 0;
  }

  _personaFor(human) {
    // Los hijos heredan un temperamento mezclado de los progenitores.
    const base = PERSONALITIES.HUMAN_002;
    return {
      ...base,
      name: human.id,
      sex: human.sex,
      archetype: 'heredado',
      neuromodulators: { ...base.neuromodulators },
      driveSensitivity: { ...base.driveSensitivity },
      actionBias: { ...base.actionBias },
    };
  }

  // Propaga una vocalización a los organismos que la oyen.
  _propagateSpeech(ev) {
    // El evento 'communication' del mundo trae el hablante en `from`.
    const speakerId = ev.humanId ?? ev.speaker ?? ev.from ?? null;
    const message = ev.message ?? ev.text ?? null;
    if (!message) return;
    const speaker = speakerId ? this.world.humans.get(speakerId) : null;
    const sx = ev.x ?? speaker?.position?.x ?? 0;
    const sy = ev.y ?? speaker?.position?.y ?? 0;
    const tick = this.world.clock.tick;

    // Una emisión, un evento: el mundo repite el mismo mensaje mientras la
    // acción dura. Se filtra por hablante y ventana corta.
    const prev = this._spokenSeen.get(speakerId);
    if (prev && prev.message === message && tick - prev.tick <= 6) return;
    this._spokenSeen.set(speakerId, { message, tick });

    for (const [id, brain] of this.brains) {
      if (id === speakerId) continue;
      const human = this.world.humans.get(id);
      if (!human || !human.life.alive) continue;
      const d = Math.hypot(human.position.x - sx, human.position.y - sy);
      if (d > BRAIN_CONFIG.hearRange) continue;
      const res = brain.hearForm(message, { speakerId, distance: d, tick });
      this.utteranceLog.push({
        tick, from: speakerId, to: id, message, distance: Math.round(d * 10) / 10,
        understood: !!res?.understood,
      });
      if (this.utteranceLog.length > 200) this.utteranceLog.shift();
    }
  }

  // Un paso del sistema: se llama cada tick del mundo.
  step(dtTicks = 1) {
    this.sync();
    const tick = this.world.clock.tick;
    for (const brain of this.brains.values()) {
      const human = this.world.humans.get(brain.humanId);
      if (!human || !human.life.alive) continue;

      // Ciclo de decisión: cada N minutos simulados, con fase escalonada por
      // organismo para que el coste no se acumule en el mismo tick.
      const phase = brain.phase ?? 0;
      const due = tick - brain.lastDecisionTick >= BRAIN_CONFIG.decisionEvery
        && ((tick - phase) % BRAIN_CONFIG.decisionEvery === 0);
      if (due) {
        brain.settle(tick);
        try {
          brain.decide();
        } catch (err) {
          // Un cerebro que falla no debe tumbar el mundo: el cuerpo sigue vivo
          // y fisiológicamente activo, simplemente sin decidir.
          human.cognition.brainError = String(err?.message ?? err);
        }
        brain.lastDecisionTick = tick;
      }

      // Consolidación (replay hipocampal) solo cuando el sueño lo permite.
      // El contador es POR CEREBRO: con un contador global, si el tick de la
      // ventana caía con el organismo despierto la ventana se perdía entera y
      // el yo (autoconcepto, narrativa, madurez) no llegaba a escribirse nunca.
      const asleep = human.autonomic?.sleepState !== 'awake';
      if (asleep && tick - (brain.lastConsolidationTick ?? -Infinity) >= BRAIN_CONFIG.consolidateEvery) {
        // La ventana sólo se consume si de verdad se consolidó: en NREM ligero
        // `consolidate()` devuelve {skipped:true} y marcarla como usada dejaba
        // al cerebro sin consolidar nunca (autoconcepto y narrativa vacíos).
        const res = brain.consolidate();
        if (res && !res.skipped) brain.lastConsolidationTick = tick;
      }
      void dtTicks;
    }
    if (tick - this.lastConsolidationTick >= BRAIN_CONFIG.consolidateEvery) {
      this.lastConsolidationTick = tick;
    }
  }

  // Estado agregado para /api/health y el render.
  health() {
    const out = {};
    for (const [id, brain] of this.brains) {
      const d = brain.describe();
      out[id] = {
        brainId: d.brainId,
        name: d.name,
        sex: d.sex,
        decisions: d.decisions,
        dominantDrive: d.dominantDrive,
        allostaticLoad: d.allostaticLoad,
        affect: d.affect,
        lastChosen: d.lastChosen,
        lexicon: d.language.lexiconSize,
        language: {
          stage: d.language.stage,
          lexiconSize: d.language.lexiconSize,
          invented: d.language.invented,
          comprehensionAccuracy: d.language.comprehensionAccuracy,
          constructions: d.language.constructions,
          composed: d.language.composed,
        },
        sleep: d.sleep,
        rpe: d.rpe,
        consolidations: d.consolidations,
      };
    }
    // Vocabulario compartido entre cerebros: medida de convergencia real.
    const ids = [...this.brains.keys()];
    out._sharedVocabulary = [];
    if (ids.length >= 2) {
      const a = this.brains.get(ids[0]);
      const b = this.brains.get(ids[1]);
      out._sharedVocabulary = a.language.sharedWith(b.language.lexicon).slice(0, 8);
    }
    return out;
  }

  // --- Persistencia ---------------------------------------------------------
  // El cerebro se guarda CON su mundo: pesos sinápticos, neuromoduladores,
  // lexicón, episodios, mapa de recursos e identidad. Si no se persiste, cada
  // carga resucita cerebros recién nacidos y un mundo persistente no aprende.

  toJSON() {
    const brains = {};
    for (const [id, brain] of this.brains) brains[id] = brain.toJSON();
    return {
      version: 1,
      brains,
      detached: [...this.detached],
      lastConsolidationTick: this.lastConsolidationTick,
    };
  }

  loadJSON(data) {
    if (!data) return 0;
    this.lastConsolidationTick = data.lastConsolidationTick ?? 0;
    for (const id of data.detached ?? []) this.detached.add(id);
    let restored = 0;
    for (const [id, s] of Object.entries(data.brains ?? {})) {
      const human = this.world.humans.get(id);
      if (!human) continue;
      const persona = PERSONALITIES[id] ?? this._personaFor(human);
      const brain = new NativeBrain({
        humanId: id,
        human,
        world: this.world,
        rng: this.rng.sub(`brain:${id}`),
        persona,
        tick: this.world.clock.tick,
      });
      brain.phase = this._phaseFor(human);
      brain.fromJSON(s);
      this.brains.set(id, brain);
      this.world.humans.setBrainConnected(id, true, brain.brainId);
      restored++;
    }
    return restored;
  }
}
