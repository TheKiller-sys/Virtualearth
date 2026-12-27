// Selección de acción: ganglios basales.
//
// Triple sistema (Balleine & Dickinson 1998; Daw, Niv & Dayan 2005; Dolan &
// Dayan 2013):
//   · Estriado dorsomedial  → acción dirigida a meta (modelo explícito del valor).
//   · Estriado dorsolateral → hábito (respuesta estímulo-respuesta, cacheada).
//   · Sustrato plástico     → sesgo del programa motor aprendido por STDP.
//
// VÍAS:
//   · Directa (D1) — facilita la acción elegida (Go).
//   · Indirecta (D2) — suprime las alternativas (NoGo).
//   · Hiperdirecta (pálido → subtalámico → pálido) — freno global cuando la
//     meta y el hábito entran en conflicto. La aporta la corteza prefrontal.
//
// La elección es un "ganador toma todo" con umbral, no un argmax: si ninguna
// acción supera el umbral, no se actúa (inhibición tónica del pálido). Eso es
// la abulia: no es que no haya acciones, es que no se cruza el umbral.

import { clamp, clamp01 } from '../util/math.js';

// Correspondencia entre acción cognitiva y programa motor del sustrato.
// El sustrato no "decide": sesga. Es el hábito (estriado dorsolateral).
export const ACTION_TO_PROGRAM = {
  drink: 'drink',
  eat: 'eat',
  forage: 'forage',
  goto_water: 'approach',
  goto_food: 'approach',
  goto_comfort: 'approach',
  attack: 'approach',
  approach: 'approach',
  goto_other: 'approach',
  flee: 'flee',
  sleep: 'rest',
  rest: 'rest',
  wake: 'rest',
  wait: 'rest',
  explore: 'explore',
  speak: 'speak',
  build: 'forage',
  craft: 'forage',
  gather: 'forage',
  reproduce: 'approach',
};

export class ActionSelectionSystem {
  constructor({ rng, persona }) {
    this.rng = rng;
    this.persona = persona ?? {};
    // Q(contexto, acción) — valor aprendido de la acción dirigida a meta.
    this.values = new Map();   // "contexto|accion" -> {q, n}
    // Hábito estímulo-respuesta.
    this.habits = new Map();   // "contexto|accion" -> {w, n}
    this.trace = new Map();    // elegibilidad (delay de recompensa)
    this.lastChoice = null;
    this.pendingReward = null;
    this.explorationNoise = this.persona.explorationNoise ?? 0.22;
    this.decisions = 0;
    this.threshold = 0.10;
    this.lastArbitration = 0;
    this.lastScores = [];
    // Estadísticas de uso de cada vía: sirven para comprobar que el hábito no
    // es decorativo.
    this.usage = { goal: 0, habit: 0, substrate: 0, inhibited: 0, noop: 0 };
  }

  // Contexto discreto y compacto: la situación tal como la percibe el cerebro.
  static contextKey(parts) {
    return parts.map((p) => (typeof p === 'number' ? Math.round(p * 4) : String(p))).join('|');
  }

  // Sesgo de personalidad por acción (temperamento, no aprendizaje).
  bias(action) {
    const b = this.persona.actionBias ?? {};
    return b[action] ?? 0;
  }

  getQ(ctx, action) {
    return this.values.get(`${ctx}|${action}`)?.q ?? 0;
  }

  getHabit(ctx, action) {
    return this.habits.get(`${ctx}|${action}`)?.w ?? 0;
  }

  // Evalúa todas las alternativas y elige.
  // candidates: [{action, ctx, utility, cost, program}]
  // `utility` es el valor inmediato de la acción (diferencia de impulsos
  // esperada: la tesis del cerebro recompensa-reducción-de-déficit).
  choose(candidates, {
    attention = 0.5,
    patience = 0.5,
    habitWeight = 0.35,
    stress = 0,
    inhibition = 0.5,
    motorVotes = null,
    pfcBias = null,
    pfcInhibition = null,
    cerebellar = null,
  } = {}) {
    if (!candidates || candidates.length === 0) return null;

    const scored = [];
    for (const c of candidates) {
      const q = this.getQ(c.ctx, c.action);
      const program = c.program ?? ACTION_TO_PROGRAM[c.action] ?? null;

      // 1) Hábito cacheado (estriado dorsolateral).
      const cachedHabit = clamp01(this.getHabit(c.ctx, c.action));

      // 2) Sesgo del sustrato plástico (lectura motora relativa, z-score).
      //    Este es el eslabón que antes pesaba ~4% y ahora pesa de verdad.
      const vote = program && motorVotes ? clamp(motorVotes[program] ?? 0, -1, 1) : 0;
      const voteUnit = (vote + 1) / 2;   // 0..1 para mezclar con el hábito

      const habit = clamp01(cachedHabit * 0.55 + voteUnit * 0.45);

      // 3) Componente dirigido a meta. La utilidad inmediata pesa más cuando
      //    hay poca experiencia (incertidumbre); el valor aprendido manda
      //    cuando ya se ha vivido la contingencia.
      const n = this.values.get(`${c.ctx}|${c.action}`)?.n ?? 0;
      const confidence = clamp01(n / 10);
      const goalPart = (c.utility ?? 0) * (1 - confidence * 0.35) + q * confidence * 0.7;

      // 4) Corrección del modelo hacia adelante (cerebelo): si el modelo
      //    predice que esta acción saldrá bien, empuja; si mal, frena. Pesa
      //    menos cuando el modelo es incierto.
      // El modelo hacia adelante es POR CANDIDATA: cada acción tiene su
      // propia predicción. Antes se usaba un único valor global (que además
      // llegaba null), así que el cerebelo no influía en nada.
      const cbPred = c.cerebellar ?? cerebellar;
      let cerebellarPart = 0;
      if (cbPred !== null && cbPred !== undefined) {
        const unc = c.cerebellarUncertainty ?? 0.5;
        cerebellarPart = (cbPred - 0.5) * 0.7 * (1 - unc * 0.7);
      }

      // 5) Sesgo de la meta actual (corteza prefrontal) e inhibición
      //    hiperdirecta sobre lo que va contra la meta.
      const tp = pfcBias ? (pfcBias[c.action] ?? 0) : 0;
      const inh = pfcInhibition ? (pfcInhibition[c.action] ?? 0) : 0;

      // Balanza meta/hábito: bajo estrés agudo manda el hábito; con
      // incertidumbre manda la meta. Es el arbitraje de Dolan & Dayan.
      const habitShare = clamp01(habitWeight * (0.55 + stress * 0.9));
      const goalShare = 1 - habitShare * 0.6;

      const total = goalPart * goalShare
        + habit * habitShare
        + cerebellarPart * 0.35
        + tp
        - inh * 0.9
        + this.bias(c.action)
        - (c.cost ?? 0) * 0.35;

      scored.push({
        c, score: total, q, habit, confidence,
        goalPart, habitShare, vote, cachedHabit, cerebellarPart, tp, inh,
      });
    }

    // Ruido de exploración: la elección es estocástica (softmax con temperatura
    // inversamente proporcional a la atención prestada).
    const temp = clamp(
      (0.6 - attention * 0.4) + this.explorationNoise * 0.6 + (stress * 0.15),
      0.06, 0.9,
    );
    const maxScore = Math.max(...scored.map((s) => s.score));
    let sum = 0;
    for (const s of scored) {
      s.p = Math.exp((s.score - maxScore) / temp);
      sum += s.p;
    }
    for (const s of scored) s.p /= (sum || 1);

    // Inhibición tónica: con serotonina baja, el umbral baja y se actúa antes.
    const thr = this.threshold * (0.4 + inhibition * 1.2);
    const best = scored.reduce((a, b) => (b.score > a.score ? b : a), scored[0]);
    this.lastScores = scored.map((s) => ({ action: s.c.action, score: Math.round(s.score * 1000) / 1000 }));
    this.lastArbitration = best.habitShare;

    if (best.score < thr && candidates.length > 1) {
      // No actuar es una opción legítima (inhibición tónica del pálido).
      const stay = candidates.find((x) => x.action === 'wait') ?? null;
      if (stay) {
        this.usage.noop++;
        return { chosen: stay, scored, noop: true, arbitration: best.habitShare };
      }
    }

    // Muestreo real del softmax.
    let r = this.rng.next();
    let acc = 0;
    let pick = scored[0];
    for (const s of scored) {
      acc += s.p;
      if (r <= acc) { pick = s; break; }
    }

    // ¿Qué vía ganó? Se mide para poder auditar que ninguna sea decorativa.
    if (pick.goalPart >= pick.habit * 0.8) this.usage.goal++;
    else this.usage.habit++;
    if (Math.abs(pick.vote) > 0.5) this.usage.substrate++;

    this.decisions++;
    this.lastChoice = pick.c;
    // Traza de elegibilidad: la recompensa llegará unos pasos después.
    this.trace.set(pick.c.action, { ctx: pick.c.ctx, value: 1, tick: this.decisions });
    return { chosen: pick.c, scored, noop: false, arbitration: pick.habitShare };
  }

  // Recompensa / error de predicción de recompensa (TD).
  // appraise: RPE ya calculado por quien llama si se dispone de él.
  reinforce(action, ctx, reward, { alpha = 0.18, totalReward = null, timeout = 6 } = {}) {
    if (!action || !ctx) return 0;
    const key = `${ctx}|${action}`;
    const cur = this.values.get(key) ?? { q: 0, n: 0 };
    const target = totalReward === null ? cur.q + reward : totalReward;
    const rpe = clamp(target - cur.q, -1.5, 1.5);
    cur.q = clamp(cur.q + alpha * rpe, -1.5, 1.5);
    cur.n++;
    this.values.set(key, cur);

    // Hábito: se refuerza con la repetición, no con la recompensa.
    // (Balleine & Dickinson: el hábito se forma por contigüidad y frecuencia.)
    const h = this.habits.get(key) ?? { w: 0, n: 0 };
    h.w = clamp01(h.w * 0.995 + (reward > 0 ? 0.05 : 0.006));
    h.n++;
    this.habits.set(key, h);
    void timeout;
    return rpe;
  }

  // Decae la traza de elegibilidad cuando una acción no produce recompensa.
  decayTrace() {
    for (const [k, tr] of this.trace) {
      tr.value *= 0.8;
      if (tr.value < 0.05) this.trace.delete(k);
    }
  }

  // Descuento por olvido: los valores no usados se atenúan muy lentamente.
  // Es lo que permite que un cambio en el mundo actualice la conducta.
  decayValues(factor = 0.999) {
    for (const v of this.values.values()) v.q *= factor;
    for (const h of this.habits.values()) h.w *= 0.9995;
  }

  stats() {
    return {
      decisions: this.decisions,
      valueEntries: this.values.size,
      habitEntries: this.habits.size,
      lastChoice: this.lastChoice?.action ?? null,
      arbitration: Math.round(this.lastArbitration * 1000) / 1000,
      usage: { ...this.usage },
      topScores: this.lastScores.slice(0, 4),
    };
  }

  toJSON() {
    return {
      values: [...this.values.entries()],
      habits: [...this.habits.entries()],
      usage: this.usage,
      explorationNoise: this.explorationNoise,
    };
  }

  fromJSON(s) {
    if (!s) return;
    if (Array.isArray(s.values)) this.values = new Map(s.values);
    if (Array.isArray(s.habits)) this.habits = new Map(s.habits);
    if (s.usage) this.usage = { ...this.usage, ...s.usage };
    if (typeof s.explorationNoise === 'number') this.explorationNoise = s.explorationNoise;
  }
}
