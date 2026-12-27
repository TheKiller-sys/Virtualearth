// Valoración afectiva: amígdala, ínsula y corteza orbitofrontal.
//
// El afecto nuclear se representa en dos ejes (Russell 1980):
//   · valencia (agrado-desagrado)
//   · arousal (activación)
// La amígdala hace una valoración rápida y gruesa de la amenaza antes de que
// la corteza termine de procesarla (LeDoux, "vía baja"). El condicionamiento
// del miedo sigue la regla de Rescorla-Wagner: ΔV = α·β·(λ − ΣV).

import { clamp, clamp01 } from '../util/math.js';

export class AppraisalSystem {
  constructor({ rng }) {
    this.rng = rng;
    this.valence = 0;
    this.arousal = 0;
    // Valores de amenaza aprendidos por estímulo (condicionamiento).
    this.threatValues = new Map();  // clave de estímulo -> valor 0..1
    this.safetyValues = new Map();
    this.extinction = 0;
    this.lastThreat = 0;
    this.fear = 0;
    this.peakFear = 0;
  }

  // Estímulo → clave categórica. La amígdala no ve objetos, ve clases de
  // estímulo con relevancia biológica.
  static stimulusKey(kind, species) {
    return `${kind}:${species ?? 'generic'}`;
  }

  // Vía baja: valoración rápida del contexto sensorial.
  // Devuelve amenaza 0..1 y el estímulo que la explica.
  appraiseThreat(obs) {
    const threats = [];
    const entities = obs?.sensors?.vision?.entities ?? [];
    const heard = obs?.sensors?.audition?.sounds ?? [];

    for (const e of entities) {
      const key = AppraisalSystem.stimulusKey(e.kind, e.species);
      const dist = e.distance ?? 99;
      const proximity = clamp01(1 - dist / 12);
      if (proximity <= 0) continue;

      // Valor innato (no aprendido): un depredador grande y cercano asusta
      // sin necesidad de experiencia previa (LeDoux: vía talámica directa).
      let innate = 0;
      if (e.kind === 'animal') {
        const size = clamp01((e.massKg ?? 5) / 60);
        const carnivore = e.diet === 'carnivore' || e.diet === 'omnivore' ? 1 : 0.35;
        innate = clamp01(proximity * (0.35 + size * 0.65) * carnivore);
      }
      const learned = this.threatValues.get(key) ?? 0;
      const value = clamp01(Math.max(innate, learned * proximity * 1.15));
      if (value > 0.05) threats.push({ key, value, dist, species: e.species, kind: e.kind });
    }

    for (const s of heard) {
      // Un rugido o un gruñido es un estímulo incondicionado aversivo.
      // hearEvents() devuelve {type, distance, bearing, loudness}.
      const kind = s.kind ?? s.type;
      const loud = s.loudness ?? s.intensity ?? 0;
      if ((kind === 'animal' || kind === 'predation') && loud > 0.4) {
        const key = AppraisalSystem.stimulusKey('sound', s.species ?? kind);
        const learned = this.threatValues.get(key) ?? 0;
        const value = clamp01(loud * 0.6 + learned * 0.5);
        if (value > 0.05) threats.push({ key, value, dist: s.distance ?? 8, species: s.species, kind: 'sound' });
      }
    }

    // Contexto: fuego cercano, noche sin refugio, salud comprometida.
    const fire = obs?.sensors?.vision?.fire ?? 0;
    if (fire > 0.2) threats.push({ key: 'hazard:fire', value: clamp01(fire), dist: 3, kind: 'hazard' });

    threats.sort((a, b) => b.value - a.value);
    const top = threats[0] ?? null;
    const threat = top ? top.value : 0;

    // Habituación: la exposición repetida sin consecuencia extingue el miedo.
    if (threat > 0.2 && top) {
      const k = top.key;
      const cur = this.threatValues.get(k) ?? 0;
      this.threatValues.set(k, clamp01(cur + 0.02 * (threat - cur)));
      this.extinction = 0;
      if (threat > this.peakFear) this.peakFear = threat;
    } else if (this.threatValues.size > 0) {
      // Extinción: nueva huella de seguridad inhibe la respuesta antigua
      // (no la borra — el miedo puede recuperarse espontáneamente).
      this.extinction = clamp01(this.extinction + 0.01);
      if (this.extinction > 1) {
        for (const [k, v] of this.threatValues) {
          this.threatValues.set(k, v * 0.985);
          if (v * 0.985 < 0.01) this.threatValues.delete(k);
        }
        this.extinction = 0;
      }
    }

    // El miedo es una variable de estado con inercia: sube rápido, baja lento.
    const target = threat;
    const rate = target > this.fear ? 0.55 : 0.12;
    this.fear = clamp01(this.fear + (target - this.fear) * rate);
    this.lastThreat = threat;
    return { threat, key: top?.key ?? null, source: top };
  }

  // Refuerzo del condicionamiento: (λ − ΣV) con α = tasa de aprendizaje.
  reinforce(key, outcome, alpha = 0.25) {
    if (!key) return;
    const cur = this.threatValues.get(key) ?? 0;
    const dv = alpha * (clamp01(outcome) - cur);
    this.threatValues.set(key, clamp01(cur + dv));
    return dv;
  }

  // Afecto nuclear integrado a partir de los impulsos y la activación.
  updateAffect(drives, arousalLevel, relief = 0) {
    let valence = 0;
    for (const k of ['thirst', 'hunger', 'fatigue', 'pain', 'cold', 'heat', 'fear', 'safety']) {
      valence -= (drives?.[k] ?? 0) * 0.5;
    }
    valence += (drives?.curiosity ?? 0) * 0.15;
    valence += (drives?.social ?? 0) * 0.1;
    valence += relief * 1.2;
    // El afecto también tiene inercia (mood como filtro paso-bajo de la emoción).
    this.valence = clamp(this.valence + (clamp(valence, -1, 1) - this.valence) * 0.35, -1, 1);
    this.arousal = clamp01(this.arousal + (clamp01(arousalLevel) - this.arousal) * 0.4);
    return { valence: this.valence, arousal: this.arousal };
  }

  // Etiqueta cualitativa del estado afectivo (útil para el registro y para
  // que el cerebro pueda verbalizar su propio estado interno).
  affectLabel() {
    const v = this.valence;
    const a = this.arousal;
    if (v < -0.35 && a > 0.55) return 'miedo';
    if (v < -0.35 && a <= 0.55) return 'abatimiento';
    if (v > 0.35 && a > 0.55) return 'entusiasmo';
    if (v > 0.35) return 'calma';
    if (a > 0.6) return 'alerta';
    return 'neutro';
  }

  describe() {
    return {
      valence: Math.round(this.valence * 1000) / 1000,
      arousal: Math.round(this.arousal * 1000) / 1000,
      fear: Math.round(this.fear * 1000) / 1000,
      label: this.affectLabel(),
      conditionedStimuli: this.threatValues.size,
    };
  }

  toJSON() {
    return {
      valence: this.valence,
      arousal: this.arousal,
      fear: this.fear,
      peakFear: this.peakFear,
      threatValues: [...this.threatValues.entries()],
    };
  }

  fromJSON(s) {
    if (!s) return;
    this.valence = s.valence ?? 0;
    this.arousal = s.arousal ?? 0;
    this.fear = s.fear ?? 0;
    this.peakFear = s.peakFear ?? 0;
    if (Array.isArray(s.threatValues)) this.threatValues = new Map(s.threatValues);
  }
}
