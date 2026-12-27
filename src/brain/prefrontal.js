// Corteza prefrontal: memoria de trabajo, meta y control ejecutivo.
//
// Es la parte del cerebro que mantiene algo "en mente" después de que el
// estímulo desaparece. La actividad persistente de una red recurrente es el
// mecanismo (Fuster 1971; Goldman-Rakic 1995): una neurona prefrontal sigue
// disparando durante la demora porque se sostiene a sí misma.
//
// Funciones que implementa, cada una con su correlato:
//   · MEMORIA DE TRABAJO — huecos con actividad sostenida que decae si no se
//     refrescan. La capacidad es limitada (4 ± 1; Cowan 2001) y cae con el
//     estrés (Arnsten 1998).
//   · META — el objetivo actual se mantiene con histéresis: no cambia hasta
//     que se cumple o se abandona. Sin esto el organismo oscila entre dos
//     impulsos casi iguales y no termina ninguno.
//   · CONTROL INHIBITORIO — supresión de la respuesta prepotente (el hábito)
//     cuando va contra la meta (vía hiperdirecta, subthalamic nucleus).
//   · CAMBIO DE SET — si la misma acción falla repetidamente, se abandona la
//     estrategia: se sube la exploración y se rompe el hábito (set-shifting,
//     Wisconsin Card Sorting).
//   · MEMORIA PROSPECTIVA — una intención pendiente ("cuando X, hacer Y") que
//     se reactiva al aparecer la pista.

import { clamp, clamp01 } from '../util/math.js';

export const PFC = {
  capacity: 6,
  decayPerStep: 0.82,
  minActivation: 0.14,
  goalRelease: 0.55,      // fracción del impulso que hay que bajar para soltar la meta
  goalMaxAge: 12,         // decisiones antes de abandonar la meta
  failurePatch: 2,        // fallos seguidos para cambiar de set
};

export class Prefrontal {
  constructor({ rng, capacity = PFC.capacity }) {
    this.rng = rng;
    this.capacity = capacity;
    this.slots = [];              // { key, value, activation, tick }
    this.goal = null;             // { drive, value, since, age, strength }
    this.lastDrive = null;
    this.lastAction = null;
    this.failures = new Map();    // accion -> fallos consecutivos
    this.setShifts = 0;
    this.goalSwitches = 0;
    this.inhibitionEvents = 0;
    this.conflictLevel = 0;
    this.prospective = [];        // { cue, action, strength, born }
    this.lastProspective = null;
    this.workingLoad = 0;
  }

  // --- Memoria de trabajo ---------------------------------------------------

  // Refresca o inserta un contenido. La activación se sostiene con gasto: si no
  // se repite, decae (es lo que distingue una memoria de trabajo de una base
  // de datos).
  maintain({ key, value = 1, salience = 0.5, tick = 0 }) {
    if (!key) return null;
    const existing = this.slots.find((s) => s.key === key);
    if (existing) {
      existing.activation = clamp01(existing.activation + 0.35 * clamp01(salience) + 0.1);
      existing.value = value;
      existing.tick = tick;
      return existing;
    }
    if (this.slots.length >= this.capacity) {
      // Desaloja el de menor activación (no el más antiguo: el decaimiento ya
      // ordena por relevancia).
      let weakest = 0;
      for (let i = 1; i < this.slots.length; i++) {
        if (this.slots[i].activation < this.slots[weakest].activation) weakest = i;
      }
      if (this.slots[weakest].activation > salience) return null;
      this.slots.splice(weakest, 1);
    }
    const slot = { key, value, activation: clamp01(0.35 + salience * 0.65), tick };
    this.slots.push(slot);
    return slot;
  }

  // Un paso de decaimiento: lo que no se refresca, se pierde.
  decay(stress = 0, tick = 0) {
    // El estrés reduce la capacidad efectiva (la noradrenalina alta a deja a la
    // corteza prefrontal funcionando con menos recursos: Arnsten 1998).
    const effectiveCap = Math.max(2, Math.round(this.capacity - stress * 2));
    for (const s of this.slots) {
      s.activation *= (PFC.decayPerStep - stress * 0.12);
    }
    this.slots = this.slots.filter((s) => s.activation >= PFC.minActivation);
    while (this.slots.length > effectiveCap) {
      let weakest = 0;
      for (let i = 1; i < this.slots.length; i++) {
        if (this.slots[i].activation < this.slots[weakest].activation) weakest = i;
      }
      this.slots.splice(weakest, 1);
    }
    this.workingLoad = this.slots.length / this.capacity;
    return this.slots;
  }

  recall(key) {
    return this.slots.find((s) => s.key === key) ?? null;
  }

  // Contenido más activo: es "en qué está pensando" el organismo ahora mismo.
  top() {
    let best = null;
    for (const s of this.slots) if (!best || s.activation > best.activation) best = s;
    return best;
  }

  // --- Meta ----------------------------------------------------------------

  // Actualiza la meta con histéresis. Devuelve true si cambió.
  setGoal(drive, value, tick = 0) {
    if (!drive) return false;
    const prev = this.goal;
    if (prev && prev.drive === drive) {
      prev.value = value;
      prev.age++;
      // La meta se fortalece si el impulso persiste: compromiso.
      prev.strength = clamp01(prev.strength + 0.06);
      return false;
    }
    if (prev) {
      // Solo se cambia si el nuevo impulso es claramente mayor, o si la meta
      // vieja ya se cumplió o caducó. Sin este margen, dos impulsos parejos
      // hacen oscilar la conducta (dithering).
      const satisfied = value < PFC.goalRelease * prev.value || prev.value < 0.12;
      const aged = prev.age > PFC.goalMaxAge;
      if (!satisfied && !aged && value < prev.value * 1.22) {
        prev.age++;
        return false;
      }
      this.goalSwitches++;
    }
    this.goal = { drive, value, since: tick, age: 0, strength: prev ? 0.35 : 0.5 };
    return true;
  }

  refreshGoal(driveValues) {
    if (!this.goal) return;
    const v = driveValues?.[this.goal.drive] ?? 0;
    this.goal.value = v;
    if (v < 0.1) {
      // Meta cumplida.
      this.goal.strength = clamp01(this.goal.strength - 0.5);
      if (this.goal.strength <= 0.05) this.goal = null;
    }
  }

  // Sesgo de la meta sobre los candidatos: la acción que sirve a la meta
  // recibe un empujón. Es control top-down, no una regla fija.
  goalBias(action, driveOfAction) {
    if (!this.goal) return 0;
    const dir = driveOfAction?.[action];
    if (!dir) return 0;
    const serves = dir.includes(this.goal.drive) ? 1 : 0;
    if (!serves) return 0;
    return 0.22 * (this.goal.strength + 0.2) * clamp01(this.goal.value * 1.4);
  }

  // --- Control inhibitorio --------------------------------------------------

  // La vía hiperdirecta (pálido → núcleo subtalámico → pálido) frena una
  // acción concreta. Aquí: cuánto se frena una acción por ir contra la meta.
  inhibitionFor(action, driveOfAction) {
    if (!this.goal) return 0;
    const dir = driveOfAction?.[action];
    if (!dir) return 0;
    const serves = dir.includes(this.goal.drive) ? 1 : 0;
    const urgent = this.goal.value > 0.55;
    if (serves || !urgent) return 0;
    // Si la meta está muy alta y la acción no la sirve, se frena.
    const amount = clamp01((this.goal.value - 0.55) * 1.4) * (0.5 + this.goal.strength * 0.5);
    if (amount > 0.25) this.inhibitionEvents++;
    return amount;
  }

  // --- Cambio de set --------------------------------------------------------

  // Registra el resultado de una acción. Si la misma acción falla repetidamente,
  // se abandona la estrategia (set-shifting) y se sube la exploración.
  registerOutcome(action, ok) {
    if (!action) return 0;
    if (ok) {
      this.failures.set(action, 0);
      this.lastAction = action;
      return 0;
    }
    const n = (this.failures.get(action) ?? 0) + 1;
    this.failures.set(action, n);
    if (n >= PFC.failurePatch) {
      this.failures.set(action, 0);
      this.setShifts++;
      // Soltar la meta actual acelera el cambio de estrategia.
      if (this.goal) this.goal.strength = clamp01(this.goal.strength - 0.35);
      return 1;
    }
    return 0;
  }

  explorationBonus() {
    let n = 0;
    for (const v of this.failures.values()) n += v;
    return clamp01(n * 0.12);
  }

  // --- Conflicto ------------------------------------------------------------

  // Índice de conflicto: cuán reñidas están las dos mejores opciones. Cuando
  // hay conflicto alto, la corteza prefrontal alarga la deliberación y sube
  // la atención al detalle.
  updateConflict(scores) {
    if (!scores || scores.length < 2) { this.conflictLevel = 0; return 0; }
    const sorted = [...scores].sort((a, b) => b - a);
    const gap = Math.abs(sorted[0] - sorted[1]);
    this.conflictLevel = clamp01(1 - gap * 2.2);
    return this.conflictLevel;
  }

  // --- Memoria prospectiva --------------------------------------------------

  // Deja una intención pendiente: "cuando aparezca `cue`, hacer `action`".
  setProspective(cue, action, { strength = 0.6, born = 0 } = {}) {
    if (!cue || !action) return;
    const existing = this.prospective.find((p) => p.cue === cue);
    if (existing) {
      existing.action = action;
      existing.strength = clamp01(existing.strength + 0.25);
      return;
    }
    this.prospective.push({ cue, action, strength, born });
    if (this.prospective.length > 8) this.prospective.shift();
  }

  // Comprueba si alguna intención se dispara con el contexto actual.
  checkProspective(cues = []) {
    let fired = null;
    for (const p of this.prospective) {
      if (cues.includes(p.cue)) {
        fired = p;
        p.strength = clamp01(p.strength + 0.15);
        break;
      }
    }
    this.lastProspective = fired;
    return fired;
  }

  prospectivesDecay() {
    for (const p of this.prospective) p.strength *= 0.995;
    this.prospective = this.prospective.filter((p) => p.strength > 0.1);
  }

  describe() {
    return {
      workingMemory: this.slots.map((s) => ({ key: s.key, activation: Math.round(s.activation * 100) / 100 })),
      workingLoad: Math.round(this.workingLoad * 100) / 100,
      goal: this.goal ? { drive: this.goal.drive, value: Math.round(this.goal.value * 100) / 100, strength: Math.round(this.goal.strength * 100) / 100, age: this.goal.age } : null,
      conflict: Math.round(this.conflictLevel * 100) / 100,
      inhibitionEvents: this.inhibitionEvents,
      setShifts: this.setShifts,
      goalSwitches: this.goalSwitches,
      explorationBonus: Math.round(this.explorationBonus() * 100) / 100,
      prospective: this.prospective.length,
      prospectiveTriggered: this.lastProspective ? this.lastProspective.action : null,
    };
  }

  toJSON() {
    return {
      goal: this.goal,
      slots: this.slots,
      failures: [...this.failures.entries()],
      setShifts: this.setShifts,
      goalSwitches: this.goalSwitches,
      prospective: this.prospective,
      inhibitionEvents: this.inhibitionEvents,
    };
  }

  fromJSON(s) {
    if (!s) return;
    this.goal = s.goal ?? null;
    this.slots = Array.isArray(s.slots) ? s.slots : [];
    this.failures = new Map(s.failures ?? []);
    this.setShifts = s.setShifts ?? 0;
    this.goalSwitches = s.goalSwitches ?? 0;
    this.prospective = Array.isArray(s.prospective) ? s.prospective : [];
    this.inhibitionEvents = s.inhibitionEvents ?? 0;
  }
}
