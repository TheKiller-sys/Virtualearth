// Sistema neuromodulador. No es un adorno: cada modulador cambia el modo de
// cómputo de la red (ganancia, umbral, tasa de aprendizaje, paciencia).
//
// Base neurocientífica de cada uno:
//   · Dopamina (DA) — error de predicción de recompensa, señal fásica bifásica
//     (Schultz, Dayan & Montague 1997). Tónica = vigor/motivación.
//   · Serotonina (5-HT) — inhibición conductual, tolerancia a la demora,
//     regulación del ánimo (Soubrié 1986; Miyazaki 2018).
//   · Noradrenalina (NE) — locus coeruleus, ganancia de atención y arousal ante
//     novedad/incertidumbre (Aston-Jones & Cohen 2005).
//   · Acetilcolina (ACh) — núcleo basal de Meynert, compuerta de codificación y
//     de plasticidad (Hasselmo 1999).
//   · Cortisol — eje HPA, dinámica lenta con retroalimentación; inhibe la
//     plasticidad hipocampal y moviliza energía (Sapolsky 1996).
//   · Oxitocina — vínculo social, reduce la ganancia amigdalar al miedo.
//   · β-endorfina — analgesia endógena ante dolor y esfuerzo físico.
//   · Melatonina — señal circadiana del núcleo supraquiasmático.
//   · Orexina/hipocretina — vigilia; inhibida por la presión de sueño.
//   · Adenosina — somnógeno acumulado durante la vigilia.

import { clamp, clamp01 } from '../util/math.js';

export const MODULATORS = [
  'dopamine', 'serotonin', 'noradrenaline', 'acetylcholine',
  'cortisol', 'oxytocin', 'endorphin', 'melatonin', 'orexin', 'adenosine',
];

// Constantes de tiempo (en pasos de cerebro) y acoplamientos cruzados.
const TUNING = {
  dopamine:     { rise: 0.55, decay: 0.06 },  // fásico rápido
  serotonin:    { rise: 0.03, decay: 0.004 }, // lento
  noradrenaline:{ rise: 0.60, decay: 0.09 },  // fásico muy rápido
  acetylcholine:{ rise: 0.40, decay: 0.07 },
  cortisol:     { rise: 0.012, decay: 0.002 },// muy lento (minutos-horas)
  oxytocin:     { rise: 0.05, decay: 0.008 },
  endorphin:    { rise: 0.08, decay: 0.012 },
  melatonin:    { rise: 0.05, decay: 0.02 },
  orexin:       { rise: 0.06, decay: 0.02 },
  adenosine:    { rise: 0.01, decay: 0.006 },
};

export class NeuromodulatorySystem {
  constructor({ rng, baseline = {} }) {
    this.rng = rng;
    // Nivel tónico (0..1) y componente fásica (0..1) por modulador.
    this.tonic = {};
    this.phasic = {};
    this.baseline = {};
    this.receptors = { sensitivity: {} };
    for (const m of MODULATORS) {
      const b = clamp01(baseline[m] ?? 0.35);
      this.baseline[m] = b;
      this.tonic[m] = b;
      this.phasic[m] = 0;
      this.receptors.sensitivity[m] = clamp(baseline[`${m}Sensitivity`] ?? 1, 0.2, 3);
    }
    this.history = { dopaminePhasic: 0, predictionErrors: [], stressPeaks: 0 };
    this._stressPhase = 0;
  }

  // Nivel funcional = tónico + fásico (saturado a 1).
  level(name) {
    return clamp01((this.tonic[name] ?? 0) + (this.phasic[name] ?? 0));
  }

  // Salva fásica: se suma y decae de forma exponencial.
  burst(name, amount = 0.3) {
    if (!(name in this.phasic)) return;
    const s = this.receptors.sensitivity[name] ?? 1;
    this.phasic[name] = clamp01(this.phasic[name] + amount * s);
  }

  // Depresión fásica (p. ej. DA ante un resultado peor de lo esperado).
  dip(name, amount = 0.3) {
    if (!(name in this.phasic)) return;
    const s = this.receptors.sensitivity[name] ?? 1;
    this.phasic[name] = clamp01(this.phasic[name] - amount * s);
  }

  // Error de predicción de recompensa: señal bifásica, como la de Schultz.
  rewardPredictionError(rpe) {
    const r = clamp(Number(rpe) || 0, -1, 2);
    this.history.dopaminePhasic = r;
    if (r > 0) {
      this.burst('dopamine', 0.12 + r * 0.30);
      this.phasic.serotonin = clamp01(this.phasic.serotonin + r * 0.05);
    } else if (r < 0) {
      this.dip('dopamine', 0.10 + Math.abs(r) * 0.30);
    }
    // RPE positivo también es relevante para el aprendizaje: la acetilcolina
    // marca la contingencia, la noradrenalina la saliencia del evento.
    if (Math.abs(r) > 0.25) {
      this.burst('acetylcholine', 0.10 + Math.abs(r) * 0.12);
      this.burst('noradrenaline', 0.06 + Math.abs(r) * 0.10);
    }
    this.history.predictionErrors.push({ tick: null, r });
    if (this.history.predictionErrors.length > 64) this.history.predictionErrors.shift();
    return r;
  }

  // Entrada sensorial no esperada: novedad → NE, ACh.
  novelty(amount) {
    const a = clamp01(amount);
    if (a <= 0) return;
    this.burst('noradrenaline', a * 0.35);
    this.burst('acetylcholine', a * 0.22);
  }

  // Amenaza / miedo.
  threat(amount) {
    const a = clamp01(amount);
    if (a <= 0) return;
    this.burst('noradrenaline', a * 0.5);
    this.dip('dopamine', a * 0.15);
  }

  // Dolor físico: analgesia por endorfina, arousal por NE, depresión de DA.
  pain(amount) {
    const a = clamp01(amount);
    if (a <= 0) return;
    this.burst('endorphin', a * 0.45);
    this.burst('noradrenaline', a * 0.25);
    this.dip('dopamine', a * 0.10);
    this.tonic.cortisol = clamp01(this.tonic.cortisol + a * 0.02);
  }

  // Contacto social afiliativo: oxitocina y serotonina.
  affiliation(amount) {
    const a = clamp01(amount);
    if (a <= 0) return;
    this.burst('oxytocin', a * 0.35);
    this.burst('serotonin', a * 0.12);
  }

  // Satisfacción de una necesidad: la recompensa es la reducción del déficit.
  relief(amount) {
    const a = clamp01(amount);
    if (a <= 0) return;
    this.burst('dopamine', a * 0.25);
    this.burst('serotonin', a * 0.10);
    this.burst('endorphin', a * 0.05);
  }

  // El cortisol sube con la carga alostática acumulada.
  setStress(stressLoad) {
    const target = clamp01(stressLoad);
    this._stressTarget = target;
  }

  tick(dt = 1, { hour = 12, darkness = 0, wake = true, exertion = 0 } = {}) {
    // 1) Decaimiento de las fásicas.
    for (const m of MODULATORS) {
      const t = TUNING[m];
      const ph = this.phasic[m];
      if (ph > 0) {
        this.phasic[m] = ph * Math.max(0, 1 - t.decay * dt);
        if (this.phasic[m] < 0.0005) this.phasic[m] = 0;
      }
    }

    // 2) Empuje hacia el valor tónico diana.
    const stress = this._stressTarget ?? 0;
    const targets = {
      // La dopamina tónica sube con la novedad y baja con el estrés crónico.
      dopamine: clamp01(this.baseline.dopamine + (this.baseline.ageBias ?? 0) - stress * 0.22 + exertion * 0.05),
      serotonin: clamp01(this.baseline.serotonin + (1 - stress) * 0.12),
      noradrenaline: clamp01(this.baseline.noradrenaline + stress * 0.35 + darkness * 0.08),
      acetylcholine: clamp01(this.baseline.acetylcholine + darkness * 0.10),
      cortisol: clamp01(0.15 + stress * 0.75),
      oxytocin: clamp01(this.baseline.oxytocin),
      endorphin: clamp01(this.baseline.endorphin + exertion * 0.25),
      melatonin: 0, // se fija por el reloj circadiano abajo
      orexin: wake ? 0.75 : 0.2,
      adenosine: this.adenosine,
    };

    // 3) Melatonina circadiana: sube de noche, cae con la luz.
    const night = clamp01(darkness);
    targets.melatonin = clamp01(0.08 + night * 0.82);

    // 4) Adenosina: se acumula despierto y se limpia durmiendo (depuración glinfática).
    if (wake) {
      this.adenosine = clamp01((this.adenosine ?? this.baseline.adenosine ?? 0.1) + 0.004 * dt);
    } else {
      this.adenosine = clamp01((this.adenosine ?? 0.1) - 0.02 * dt);
    }
    targets.adenosine = this.adenosine;

    for (const m of MODULATORS) {
      const tgt = targets[m];
      const cur = this.tonic[m];
      const rate = tgt > cur ? TUNING[m].rise : TUNING[m].decay;
      this.tonic[m] = clamp01(cur + (tgt - cur) * Math.min(1, rate * dt));
    }

    // 5) Acoplamientos cruzados reales:
    //    · cortisol alto deprime la dopamina tónica y la serotonina.
    //    · la oxitocina amortigua la noradrenalina fásica.
    if (this.tonic.cortisol > 0.6) {
      this.tonic.dopamine = clamp01(this.tonic.dopamine - 0.004 * dt * (this.tonic.cortisol - 0.6) * 2);
      this.tonic.serotonin = clamp01(this.tonic.serotonin - 0.003 * dt * (this.tonic.cortisol - 0.6) * 2);
    }
    if (this.tonic.oxytocin > 0.55) {
      this.phasic.noradrenaline *= Math.max(0, 1 - 0.06 * dt * (this.tonic.oxytocin - 0.55) * 4);
    }
    //    · la melatonina / adenosina altas reducen la orexina (somnolencia).
    const sleepy = clamp01(this.tonic.melatonin * 0.6 + this.adenosine * 0.6);
    this.tonic.orexin = clamp01(this.tonic.orexin * (1 - 0.25 * sleepy * dt));
  }

  // Compuerta de plasticidad: cuánto puede cambiar una sinapsis ahora.
  // ACh abre la ventana de codificación; el cortisol la cierra parcialmente;
  // la DA fásica marca qué evento es relevante.
  plasticityGate() {
    const ach = this.level('acetylcholine');
    const da = this.level('dopamine');
    const cortisol = this.level('cortisol');
    const ne = this.level('noradrenaline');
    return clamp01((0.18 + ach * 0.75) * (0.35 + (da + ne) * 0.55) * (1 - cortisol * 0.45));
  }

  // Ganancia de atención (modula el umbral motor y la exploración).
  attentionGain() {
    return clamp01(0.3 + this.level('noradrenaline') * 0.5 + this.level('acetylcholine') * 0.4);
  }

  // Impulsividad: poca serotonina → decisiones rápidas e impacientes.
  patience() {
    return clamp01(0.15 + this.level('serotonin') * 0.9 - this.level('noradrenaline') * 0.25);
  }

  // Nivel de arousal (activación general): NE + cortisol + dolor.
  arousal() {
    return clamp01(this.level('noradrenaline') * 0.55 + this.level('cortisol') * 0.3 + this.level('dopamine') * 0.2);
  }

  describe() {
    const out = {};
    for (const m of MODULATORS) {
      out[m] = {
        tonic: Math.round(this.tonic[m] * 1000) / 1000,
        phasic: Math.round(this.phasic[m] * 1000) / 1000,
        level: Math.round(this.level(m) * 1000) / 1000,
        baseline: Math.round(this.baseline[m] * 1000) / 1000,
      };
    }
    return out;
  }

  toJSON() {
    return {
      tonic: { ...this.tonic },
      phasic: { ...this.phasic },
      adenosine: this.adenosine ?? 0,
    };
  }

  fromJSON(s) {
    if (!s) return;
    if (s.tonic) for (const m of MODULATORS) this.tonic[m] = clamp01(s.tonic[m] ?? this.tonic[m]);
    if (s.phasic) for (const m of MODULATORS) this.phasic[m] = clamp01(s.phasic[m] ?? 0);
    if (typeof s.adenosine === 'number') this.adenosine = clamp01(s.adenosine);
  }
}
