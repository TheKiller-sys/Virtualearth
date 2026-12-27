// Aprendizaje y creación de habilidades motoras.
//
// El organismo NO nace con un repertorio de acciones compuestas. Nace con
// primitivas motoras (beber, recolectar, construir…) y con la capacidad de
// ENCADENARLAS. Lo que aquí se llama «habilidad» es un programa motor nuevo
// que el cerebro compone, nombra, practica y finalmente automatiza.
//
// FUNDAMENTO
//
// · Fitts & Posner (1967) — tres fases de la adquisición motora:
//     cognitiva  → cada paso exige atención deliberada, se ejecuta mal.
//     asociativa → los errores bajan, la secuencia se encadena.
//     autónoma   → el programa corre sin supervisión atencional.
//   Aquí: `stage` y `proficiency` con esas tres fases.
//
// · Anderson (1982) ACT-R — «compilación de producciones»: dos reglas que se
//   disparan en secuencia se funden en una sola regla. Aquí: `chunk()` funde
//   los pasos en un bloque cuya carga deliberativa baja con la práctica.
//
// · Laird, Newell & Rosenbloom (1987) Soar — el aprendizaje nace del
//   IMPASSE: cuando una meta no puede alcanzarse porque falta una
//   precondición, se abre una SUBMETA para conseguirla y, resuelta, se
//   memoriza la secuencia completa (chunking). Aquí: `noteImpasse()`.
//
// · Korf (1985) — aprendizaje de macro-operadores: la macro se guarda como
//   una acción atómica reutilizable. Aquí: cada habilidad es un macro.
//
// · Epstein (1984/1991) generatividad — la conducta nueva no sale de reglas,
//   sale de RECOMBINAR clases de respuesta ya disponibles; la novedad se
//   retiene si produce consecuencia. Aquí: `babble()`.
//
// · Graybiel (1998) — el estriado marca el inicio y el fin de una secuencia
//   («task bracketing») y la secuencia se dispara como un todo. Aquí: el
//   `run` activo y su recompensa al cerrarse.
//
// · Wolpert, Miall & Kawato (1998) — programas motores modulares: cada
//   habilidad es un módulo con su predicción hacia adelante.
//
// · Economía articulatoria (Lindblom 1990): el nombre de la habilidad sale
//   del repertorio fonológico que el organismo ya usa. Se nombra a sí mismo
//   con las formas que puede articular, no con una etiqueta dada.

import { clamp, clamp01 } from '../util/math.js';

// ── Primitivas motoras ──────────────────────────────────────────────────────
// Lo que el cuerpo es capaz de hacer sin aprendizaje. Cada una pertenece a una
// clase de efecto: over qué impulso actúa y qué deja en el mundo.
export const PRIMITIVES = {
  travel:  { effect: 'place',    program: 'approach' },
  gather:  { effect: 'inventory', program: 'forage' },
  pickup:  { effect: 'inventory', program: 'forage' },
  craft:   { effect: 'item',     program: 'forage' },
  build:   { effect: 'structure', program: 'forage' },
  ignite:  { effect: 'fire',     program: 'forage' },
  drink:   { effect: 'hydrate',  program: 'drink' },
  eat:     { effect: 'feed',     program: 'eat' },
  rest:    { effect: 'recover',  program: 'rest' },
  sleep:   { effect: 'recover',  program: 'rest' },
  deposit: { effect: 'storage',  program: 'forage' },
  interact:{ effect: 'social',   program: 'approach' },
  call:    { effect: 'social',   program: 'speak' },
  attack:  { effect: 'combat',   program: 'approach' },
  wait:    { effect: 'time',     program: 'rest' },
};

// Clase de efecto de cada primitiva → cadena causal: una primitiva puede
// alimentar la precondición de otra cuando su efecto es del tipo que la otra
// necesita. Es lo que permite COMPONER, no solo enumerar.
export const EFFECT_SATISFIES = {
  hydrate: ['hydration'],
  feed: ['nutrition'],
  fire: ['heat'],
  structure: ['space'],
  inventory: ['materials'],
  item: ['materials', 'tool'],
  place: ['reachability'],
  recover: ['energy'],
};

export const STAGES = ['cognitiva', 'asociativa', 'autonoma'];

const MAX_SKILLS = 16;
const SUCCESS_STAGE2 = 3;
const SUCCESS_STAGE3 = 8;

// ── Condiciones ─────────────────────────────────────────────────────────────
// `state` es el resumen que el organismo puede construir de sí mismo y de lo
// que percibe. Las condiciones son datos, no funciones: así la habilidad se
// puede guardar en disco y recuperar sin perder su significado.
export function checkCond(cond, state) {
  if (!cond) return true;
  switch (cond.k) {
    case 'have': return (state.have?.[cond.item] ?? 0) >= (cond.n ?? 1);
    case 'notHave': return (state.have?.[cond.item] ?? 0) < (cond.n ?? 1);
    case 'nearWater': return Number.isFinite(state.waterDistance) && state.waterDistance <= (cond.max ?? 2);
    case 'waterKnown': return !!state.waterKnown;
    case 'nearMineral': return !!state.mineralHere;
    case 'nearMaterial': return !!state.materialNear;
    case 'nearStorage': return !!state.storageNear;
    case 'nearFire': return !!state.campfireNear;
    case 'nearOther': return state.otherDistance !== null && state.otherDistance <= (cond.max ?? 3);
    case 'cold': return (state.cold ?? 0) >= (cond.min ?? 0.3);
    case 'night': return !!state.night;
    case 'hunger': return (state.hunger ?? 0) >= (cond.min ?? 0.2);
    case 'thirst': return (state.thirst ?? 0) >= (cond.min ?? 0.2);
    case 'fatigue': return (state.fatigue ?? 0) >= (cond.min ?? 0.4);
    case 'acquirable': return !!state.acquirable?.[cond.item];
    case 'buildable': return !!state.buildable?.[cond.blueprint];
    case 'craftable': return !!state.craftable?.[cond.item];
    default: return false;
  }
}

// ── Utilidad de una habilidad según su etiqueta ──────────────────────────────
export function tagDrive(tag, d) {
  switch (tag) {
    case 'hydration': return d.thirst ?? 0;
    case 'nutrition': return d.hunger ?? 0;
    case 'warmth': return Math.max(d.cold ?? 0, (d.heat ?? 0) * 0.6);
    case 'shelter': return Math.max(d.cold ?? 0, d.safety ? d.safety * 0.4 : 0);
    case 'tools': return (d.curiosity ?? 0) * 0.6 + 0.1;
    case 'social': return (d.social ?? 0) * 0.8;
    case 'stockpile': return (d.curiosity ?? 0) * 0.35;
    case 'defense': return (d.fear ?? 0) * 0.9;
    default: return 0.1;
  }
}

export class SkillSystem {
  constructor({ rng, tick = 0, language = null } = {}) {
    this.rng = rng;
    this.language = language;
    this.skills = new Map();        // id -> habilidad
    this.order = [];                // ids en orden de creación
    this.nextId = 1;

    // Ejecución en curso (el «programa motor activo»).
    this.run = null;                // { skillId, index, attempts, tick }

    // Impasses: cuántas veces la misma meta quedó bloqueada por lo mismo.
    // Se necesita insistencia para que el cerebro se moleste en componer.
    this.impasseCounts = new Map();

    // Repertorio de primitivas que el cuerpo ya ejecutó con éxito. Es la
    // materia prima de la recombinación: no se puede recombinar lo que nunca
    // se hizo.
    this.repertoire = {};

    // Contadores globales.
    this.created = 0;
    this.completed = 0;
    this.discarded = 0;
    this.stalled = 0;
    this.coined = 0;
    this.interruptions = 0;
    this.aborts = 0;
    this.lastCreated = null;
    this.lastEvent = null;
  }

  // ── Nombres ───────────────────────────────────────────────────────────────
  // El nombre de la habilidad lo produce el aparato fonológico del organismo:
  // es SU palabra, no una etiqueta del programador.
  _coinName() {
    let form = null;
    if (this.language && typeof this.language.randomWord === 'function') {
      form = this.language.randomWord(1, 2);
    }
    if (!form) {
      const cv = ['ka', 'te', 'mo', 'ni', 'sa', 'lu', 're', 'po', 'da', 'vi', 'go', 'fu'];
      const n = this.rng.chance(0.5) ? 1 : 2;
      form = '';
      for (let i = 0; i < n; i++) form += cv[Math.floor(this.rng.next() * cv.length)];
    }
    // Evitar colisión con un nombre ya usado: se le añade una sílaba.
    let name = form;
    let guard = 0;
    while (this._byName(name) && guard++ < 12) {
      const extra = ['ka', 'te', 'mo', 'ni', 'sa', 'lu', 're', 'po'][Math.floor(this.rng.next() * 8)];
      name = name + extra;
    }
    this.coined++;
    return name;
  }

  _byName(name) {
    for (const s of this.skills.values()) if (s.name === name) return s;
    return null;
  }

  get(id) { return this.skills.get(id) ?? null; }

  // ── Registro ──────────────────────────────────────────────────────────────
  // Crea una habilidad nueva. `steps` son pasos simbólicos con `until`.
  register({
    label, steps, tag = 'general', pre = [], origin = 'impasse',
    tick = 0, proficiency = 0.12, target = null,
  } = {}) {
    if (this.skills.size >= MAX_SKILLS) return null;
    // Una misma meta no se aprende dos veces: se refuerza la que ya existe.
    const sameGoal = this.has(label, target);
    if (sameGoal) return sameGoal;
    const existing = this._similar(steps);
    if (existing) return existing;                         // no se duplica
    const id = `sk${this.nextId++}`;
    const skill = {
      id,
      name: this._coinName(),
      label,
      tag,
      origin,
      target,
      steps: steps.map((s) => ({ ...s })),
      pre: pre.map((p) => ({ ...p })),
      proficiency: clamp01(proficiency),
      stage: 'cognitiva',
      successes: 0,
      failures: 0,
      aborts: 0,
      runs: 0,
      createdTick: tick,
      lastTick: tick,
      q: 0,
      n: 0,
      trials: 0,
      barren: 0,
    };
    this.skills.set(id, skill);
    this.order.push(id);
    this.created++;
    this.lastCreated = { id, name: skill.name, label, origin, tick };
    return skill;
  }

  _signature(steps) {
    return steps.map((s) => `${s.op}:${s.what ?? s.item ?? s.blueprint ?? ''}:${s.until?.n ?? ''}`).join('>');
  }

  _similar(steps) {
    const sig = this._signature(steps);
    for (const s of this.skills.values()) if (this._signature(s.steps) === sig) return s;
    return null;
  }

  has(label, target = null) {
    for (const s of this.skills.values()) {
      if (s.label === label && (target === null || s.target === target)) return s;
    }
    return null;
  }

  // ── Condiciones de la habilidad ───────────────────────────────────────────
  satisfied(skill, state) {
    for (const p of skill.pre) {
      if (!checkCond(p, state)) return { ok: false, cond: p };
    }
    return { ok: true };
  }

  // ── Descubrimiento 1: impasse → composición (Soar / Korf) ─────────────────
  // `goal` es la meta bloqueada ('build', 'craft', 'ignite'…), `missing` el
  // mapa de lo que falta, `state` lo que el organismo percibe de sí mismo.
  noteImpasse({ goal, param = null, missing = null, state = {}, tick = 0 } = {}) {
    const key = `${goal}:${param ?? ''}`;
    const n = (this.impasseCounts.get(key) ?? 0) + 1;
    this.impasseCounts.set(key, n);
    // Un impasse aislado no enseña nada: hace falta que se repita.
    if (n < 2) return null;
    if (this.skills.size >= MAX_SKILLS) return null;

    const composed = this._composeFor(goal, param, missing, state, tick);
    if (!composed) return null;
    // No insistir indefinidamente con la misma meta.
    this.impasseCounts.set(key, 0);
    return composed;
  }

  _composeFor(goal, param, missing, state, tick) {
    const acq = (item, qty) => ({
      op: 'acquire',
      what: item,
      until: { k: 'have', item, n: qty },
    });

    if (goal === 'build' && param) {
      const need = missing ?? {};
      const steps = [];
      for (const [item, qty] of Object.entries(need)) {
        steps.push(acq(item, qty));
      }
      if (steps.length === 0) return null;
      steps.push({ op: 'build', blueprint: param });
      return this.register({
        label: `hacerse_${param}`,
        target: param,
        tag: param === 'campfire' ? 'warmth' : 'shelter',
        origin: 'impasse',
        steps,
        pre: Object.keys(need).map((item) => ({ k: 'acquirable', item })),
        tick,
      });
    }

    if (goal === 'craft' && param) {
      const need = missing ?? {};
      const steps = [];
      for (const [item, qty] of Object.entries(need)) steps.push(acq(item, qty));
      if (steps.length === 0) return null;
      steps.push({ op: 'craft', item: param });
      return this.register({
        label: `fabricar_${param}`,
        target: param,
        tag: 'tools',
        origin: 'impasse',
        steps,
        pre: Object.keys(need).map((item) => ({ k: 'acquirable', item })),
        tick,
      });
    }
    return null;
  }

  // ── Descubrimiento 2: encadenamiento por efecto ───────────────────────────
  // Dos primitivas cuya consecuencia alimenta la precondición de la otra.
  // Es la composición más simple y la que produce las habilidades «de una vez».
  chain({ first, second, label, tag, pre = [], until = null, tick = 0, proficiency = 0.1 }) {
    if (!PRIMITIVES[first.op] || !PRIMITIVES[second.op]) return null;
    return this.register({
      label, tag, origin: 'chain', tick, proficiency,
      steps: [until ? { ...first, until } : { ...first }, { ...second }],
      pre,
    });
  }

  // ── Descubrimiento 3: recombinación (generatividad de Epstein) ────────────
  // Toma dos primitivas del repertorio y prueba un orden nuevo. Sin plantilla,
  // sin utilidad esperada: pura exploración motora. Se conserva si produce
  // alivio; si no, se extingue.
  babble(state, tick = 0) {
    if (this.skills.size >= MAX_SKILLS) return null;
    if (!this.rng.chance(0.3)) return null;
    const ops = Object.keys(this.repertoire).filter((o) => this.repertoire[o] > 0);
    if (ops.length < 2) return null;

    const a = ops[Math.floor(this.rng.next() * ops.length)];
    let b = ops[Math.floor(this.rng.next() * ops.length)];
    if (b === a) b = ops[(ops.indexOf(a) + 1) % ops.length];
    if (b === a) return null;

    // El orden no es arbitrario del todo: el efecto de A debe poder alimentar
    // a B, si no la cadena ni se intenta (no se gasta energía en imposibles).
    const eff = PRIMITIVES[a].effect;
    const feeds = EFFECT_SATISFIES[eff] ?? [];
    const plausible = feeds.includes(b) || feeds.includes(PRIMITIVES[b].effect) || this.rng.chance(0.25);
    if (!plausible) return null;

    return this.register({
      label: `probar_${a}_${b}`,
      tag: 'general',
      origin: 'babble',
      proficiency: 0.05,
      tick,
      steps: [{ op: a, exploratory: true }, { op: b, exploratory: true }],
      pre: [],
    });
  }

  // ── Ejecución ─────────────────────────────────────────────────────────────
  begin(skillId, tick = 0, startIndex = 0) {
    const skill = this.get(skillId);
    if (!skill) return null;
    if (this.run && this.run.skillId === skillId) return this.run;
    if (this.run && this.run.skillId !== skillId) this.interrupt();
    const idx = Math.max(0, Math.min(startIndex, skill.steps.length - 1));
    this.run = { skillId, index: idx, attempts: 0, tick, startedAt: tick };
    skill.runs++;
    skill.lastTick = tick;
    return this.run;
  }

  // Aparcar sin penalizar: el paso no es realizable ahora (no se ve el
  // recurso, el cuerpo está lejos). No es un fracaso de la habilidad, así que
  // no cuenta como error ni la extingue.
  park() {
    if (!this.run) return null;
    const skill = this.get(this.run.skillId);
    this.run = null;
    if (skill) skill.lastTick = skill.lastTick;
    this.lastEvent = { kind: 'park', id: skill?.id ?? null };
    return skill?.id ?? null;
  }

  interrupt() {
    if (!this.run) return null;
    const s = this.get(this.run.skillId);
    this.interruptions++;
    if (s) s.aborts++;
    const id = this.run.skillId;
    this.run = null;
    this.lastEvent = { kind: 'interrupt', id };
    return id;
  }

  // Paso actual, saltando los `until` ya cumplidos. Devuelve null si terminó.
  currentStep(state) {
    if (!this.run) return null;
    const skill = this.get(this.run.skillId);
    if (!skill) { this.run = null; return null; }

    let idx = this.run.index;
    const before = idx;
    while (idx < skill.steps.length) {
      const step = skill.steps[idx];
      if (step.until && checkCond(step.until, state)) { idx++; continue; }
      break;
    }
    if (idx !== before) {
      skill.proficiency = clamp01(skill.proficiency + 0.002 * (idx - before));
      this.run.index = idx;
      this.run.attempts = 0;
    }
    if (idx >= skill.steps.length) {
      this._complete(skill);
      this.run = null;
      return null;
    }
    // El paso no avanza por mucho que se repita: el cuerpo no puede cumplir
    // su condición (inventario lleno, recurso agotado). Sin este tope la
    // habilidad repetía el mismo paso para siempre y ahogaba toda otra
    // conducta — el organismo se moría de sed «trabajando».
    if (this.run.attempts >= 12) {
      skill.blockedUntil = (state?.tick ?? this.run.tick) + 320;
      this.stalled++;
      this.lastEvent = { kind: 'stalled', id: skill.id, name: skill.name };
      this.run = null;
      return null;
    }
    return { skill, step: skill.steps[idx], index: idx, last: idx === skill.steps.length - 1 };
  }

  _complete(skill) {
    skill.runs++;
    this.completed++;
    this.lastEvent = { kind: 'complete', id: skill.id, name: skill.name, label: skill.label };
  }

  // Resultado de un paso: el mundo lo aceptó o lo rechazó.
  report({ ok, relief = 0, reason = null, tick = 0 } = {}) {
    if (!this.run) return;
    const skill = this.get(this.run.skillId);
    if (!skill) { this.run = null; return; }
    const step = skill.steps[this.run.index];

    // El repertorio sólo aprende primitivas realmente ejecutadas.
    if (ok && step) {
      this.repertoire[step.op] = (this.repertoire[step.op] ?? 0) + 1;
    }

    if (!ok) {
      skill.failures++;
      skill.proficiency = clamp01(skill.proficiency - 0.04);
      skill.q = skill.q - 0.12;
      skill.n++;
      this.run = null;
      this.aborts++;
      skill.aborts++;
      // Extinción: una habilidad que falla más de lo que puede aspirar a
      // acertar no se sigue intentando.
      if (skill.failures > 2 && skill.failures > skill.successes * 2) this.discard(skill.id, 'failure');
      this.lastEvent = { kind: 'reject', id: skill.id, reason };
      return;
    }

    skill.successes++;
    skill.lastTick = tick;

    // Valor aprendido: alivio del déficit obtenido por ESTA habilidad.
    if (relief > 0) {
      skill.q = skill.q + 0.25 * (relief - skill.q);
      skill.barren = 0;
    } else {
      skill.barren++;
    }
    skill.n++;

    // Práctica → pericia (asintótica: cada éxito cuesta más mejorar).
    skill.proficiency = clamp01(skill.proficiency + 0.07 * (1 - skill.proficiency));

    // Fases de Fitts & Posner.
    if (skill.successes >= SUCCESS_STAGE3 && skill.failures <= 2) skill.stage = 'autonoma';
    else if (skill.successes >= SUCCESS_STAGE2) skill.stage = 'asociativa';

    // Paso sin condición de parada: se avanza (se hizo lo que había que hacer).
    // Con condición: se cuenta el intento, que es lo que evita el bucle.
    if (step && !step.until) this.run.index++;
    else if (step && step.until) this.run.attempts++;

    // Extinción de lo nacido por balbuceo que nunca produjo nada.
    if (skill.origin === 'babble' && skill.barren >= 4) this.discard(skill.id, 'barren');
  }

  discard(id, reason = 'pruned') {
    const skill = this.skills.get(id);
    if (!skill) return false;
    this.skills.delete(id);
    this.order = this.order.filter((x) => x !== id);
    if (this.run && this.run.skillId === id) this.run = null;
    this.discarded++;
    this.lastEvent = { kind: 'discard', id, name: skill.name, reason };
    return true;
  }

  // ── Oferta de candidatos ──────────────────────────────────────────────────
  // Devuelve las habilidades que el cuerpo podría empezar ahora, con su
  // utilidad esperada. La utilidad está descontada por la incertidumbre: lo
  // que aún no se sabe hacer vale menos (Fitts & Posner: fase cognitiva).
  offered(state, drives) {
    const out = [];
    for (const skill of this.skills.values()) {
      // Una habilidad que se quedó atascada descansa antes de volver a competir.
      if (skill.blockedUntil && (state?.tick ?? 0) < skill.blockedUntil) continue;
      if (!this.satisfied(skill, state).ok) continue;
      const unit = tagDrive(skill.tag, drives ?? {});
      const learned = clamp01(skill.q * 2.2);
      const expected = Math.max(unit, learned * 0.8);
      if (expected <= 0.04) continue;
      const uncertainty = 0.45 + 0.55 * skill.proficiency;
      out.push({
        skill,
        utility: expected * uncertainty,
        cost: 0.1 * (1 - 0.75 * skill.proficiency),
        automatic: skill.stage === 'autonoma',
      });
    }
    return out;
  }

  // Cierre de ciclo lento: decae lo que no se usa, poda lo inútil.
  tickDecay(tick = 0) {
    for (const skill of [...this.skills.values()]) {
      if (skill.origin !== 'babble') continue;
      if (tick - skill.lastTick > 900 && skill.successes === 0) this.discard(skill.id, 'stale');
    }
  }

  // ── Persistencia ──────────────────────────────────────────────────────────
  toJSON() {
    return {
      nextId: this.nextId,
      order: [...this.order],
      repertoire: { ...this.repertoire },
      created: this.created,
      completed: this.completed,
      discarded: this.discarded,
      coined: this.coined,
      interruptions: this.interruptions,
      aborts: this.aborts,
      impasseCounts: [...this.impasseCounts.entries()],
      run: this.run ? { ...this.run } : null,
      skills: [...this.skills.values()].map((s) => ({ ...s })),
    };
  }

  fromJSON(data) {
    if (!data) return this;
    this.nextId = data.nextId ?? 1;
    this.order = Array.isArray(data.order) ? [...data.order] : [];
    this.repertoire = { ...(data.repertoire ?? {}) };
    this.created = data.created ?? 0;
    this.completed = data.completed ?? 0;
    this.discarded = data.discarded ?? 0;
    this.coined = data.coined ?? 0;
    this.interruptions = data.interruptions ?? 0;
    this.aborts = data.aborts ?? 0;
    this.impasseCounts = new Map(data.impasseCounts ?? []);
    this.run = data.run ? { ...data.run } : null;
    this.skills = new Map();
    for (const s of data.skills ?? []) this.skills.set(s.id, { ...s });
    return this;
  }

  stats() {
    const list = [...this.skills.values()];
    return {
      total: list.length,
      created: this.created,
      completed: this.completed,
      discarded: this.discarded,
      interruptions: this.interruptions,
      running: this.run ? this.run.skillId : null,
      repertoire: Object.keys(this.repertoire).length,
      byStage: {
        cognitiva: list.filter((s) => s.stage === 'cognitiva').length,
        asociativa: list.filter((s) => s.stage === 'asociativa').length,
        autonoma: list.filter((s) => s.stage === 'autonoma').length,
      },
      byOrigin: {
        impasse: list.filter((s) => s.origin === 'impasse').length,
        chain: list.filter((s) => s.origin === 'chain').length,
        babble: list.filter((s) => s.origin === 'babble').length,
      },
      skills: list.map((s) => ({
        id: s.id,
        name: s.name,
        label: s.label,
        origin: s.origin,
        stage: s.stage,
        proficiency: Number(s.proficiency.toFixed(3)),
        successes: s.successes,
        failures: s.failures,
        q: Number(s.q.toFixed(3)),
        steps: s.steps.map((x) => x.op),
      })),
    };
  }
}
