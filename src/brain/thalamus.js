// Tálamo: la puerta de entrada de la información a la corteza.
//
// El tálamo no es un repetidor pasivo. Es el filtro que decide qué llega a la
// corteza y con cuánta ganancia. Dos ideas neurocientíficas lo sostienen:
//
//   1. NÚCLEO RETICULAR (TRN): una malla de neuronas GABAérgicas que envuelve
//      el tálamo y que inhibe los relevos de las modalidades NO atendidas. Es
//      el "portero" que impide que toda la información suba a la vez
//      (Crick 1984; Halassa & Acsády 2016).
//   2. DOS MODOS DE DISPARO: en modo TÓNICO la neurona transmite fielmente el
//      estímulo (vigilia atenta). En modo RÁFAGA (burst) la neurona de bajo
//      umbral dispara en salvas y transmite de forma degradada, predominante
//      en somnolencia y sueño ligero (Jahnsen & Llinás 1984).
//
// La atención que modula esta compuerta es doble: abajo-arriba (saliencia del
// estímulo) y arriba-abajo (sesgo de la corteza prefrontal y del afecto).

import { clamp, clamp01 } from '../util/math.js';

export const THALAMIC_CHANNELS = [
  'vision', 'audition', 'olfaction', 'touch', 'proprioception', 'interoception',
];

// La modalidad interoceptiva y la nocicepción entran con prioridad: son las
// que no se pueden ignorar sin morir. Es una ganancia aferente, no una decisión.
const CHANNEL_PRIORITY = {
  vision: 1.0,
  audition: 1.0,
  olfaction: 0.8,
  touch: 0.9,
  proprioception: 0.85,
  interoception: 1.25,
};

export class Thalamus {
  constructor({ rng, channels = THALAMIC_CHANNELS }) {
    this.rng = rng;
    this.channels = channels;
    const n = channels.length;
    this.raw = new Float32Array(n);
    this.salience = new Float32Array(n);
    this.topDown = new Float32Array(n);
    this.trn = new Float32Array(n).fill(0.5);
    this.attention = new Float32Array(n).fill(1 / n);
    this.gain = new Float32Array(n).fill(1);
    this.transmitted = new Float32Array(n);
    this.mode = 'tonic';
    this.burst = 0;
    this.attendedChannel = channels[0];
    this.attended = 0.6;
    this.gateLevel = 0.7;
    this.noise = 0;
  }

  indexOf(name) {
    return this.channels.indexOf(name);
  }

  // Entrada aferente: valores 0..1 por modalidad.
  setInput(values) {
    for (let c = 0; c < this.raw.length; c++) {
      this.raw[c] = clamp01(values?.[c] ?? 0);
    }
  }

  // Saliencia: magnitud del cambio respecto a la línea base de esa modalidad.
  // Un estímulo que se repite sin consecuencia se habitúa (no es atención, es
  // filtrado sensorial).
  computeSalience(noveltyByChannel = null) {
    for (let c = 0; c < this.raw.length; c++) {
      const v = this.raw[c];
      const nov = noveltyByChannel ? (noveltyByChannel[c] ?? 0) : 0;
      const base = 0.18;
      const drive = Math.abs(v - base) / (0.35 + base);
      this.salience[c] = clamp01(drive * 0.65 + nov * 0.5);
    }
    return this.salience;
  }

  // Un paso de cómputo talámico.
  //   arousal  : 0..1 (locura de vigilia; lo aporta el sistema neuromodulador)
  //   topDown  : vector 0..1 de sesgo atencional (corteza prefrontal + afecto)
  //   night/shadow no se usan aquí: la ganancia global es arousal.
  update({ arousal = 0.5, topDown = null, novelty = null, dt = 1 } = {}) {
    const n = this.channels.length;
    this.computeSalience(novelty);

    // 1) Sesgo arriba-abajo.
    for (let c = 0; c < n; c++) {
      this.topDown[c] = clamp01(topDown?.[c] ?? 0);
    }

    // 2) Competencia por la atención: softmax sobre (saliencia + sesgo) con
    //    ganancia de prioridad aferente. La atención es un recurso limitado:
    //    el tálamo no puede abrir todas las puertas a la vez.
    let maxScore = -Infinity;
    const score = new Float32Array(n);
    for (let c = 0; c < n; c++) {
      const prior = CHANNEL_PRIORITY[this.channels[c]] ?? 1;
      score[c] = this.salience[c] * prior * 1.6 + this.topDown[c] * 1.2;
      if (score[c] > maxScore) maxScore = score[c];
    }
    const temp = clamp(0.55 - arousal * 0.35, 0.1, 0.6);
    let sum = 0;
    for (let c = 0; c < n; c++) {
      this.attention[c] = Math.exp((score[c] - maxScore) / temp);
      sum += this.attention[c];
    }
    for (let c = 0; c < n; c++) this.attention[c] /= (sum || 1);

    // 3) Núcleo reticular: inhibe lo no atendido. La inhibición es la que
    //    impide que el ruido de fondo inunde la corteza.
    for (let c = 0; c < n; c++) {
      this.trn[c] = clamp01(1 - this.attention[c] * 1.35);
    }

    // 4) Modo de disparo. Con arousal bajo predomina la ráfaga: se transmite
    //    con menos fidelidad y más ruido, y solo lo muy saliente pasa.
    const burstTarget = clamp01((0.42 - arousal) / 0.42);
    this.burst += (burstTarget - this.burst) * clamp01(dt * 0.25);
    this.mode = this.burst > 0.45 ? 'burst' : 'tonic';

    // 5) Compuerta final por modalidad.
    for (let c = 0; c < n; c++) {
      const open = clamp01(this.attention[c] * n * 0.85 + 0.12 - this.trn[c] * 0.55);
      // En ráfaga: la ganancia sube pero la fidelidad cae (el mensaje se
      // degrada; por eso dormido no se procesa bien el mundo externo).
      const burstGain = 1 + this.burst * 0.5;
      const fidelity = 1 - this.burst * 0.55;
      this.gain[c] = clamp(open * burstGain, 0, 2.5);
      this.transmitted[c] = clamp01(this.raw[c] * this.gain[c] * fidelity);
    }

    // 6) Ruido talámico: en ráfaga el relevo introduce ruido.
    this.noise = this.burst * 0.12;

    // 7) Canal atendido y nivel de compuerta (cuánto pasa en total).
    let bestC = 0;
    for (let c = 1; c < n; c++) if (this.attention[c] > this.attention[bestC]) bestC = c;
    this.attendedChannel = this.channels[bestC];
    this.attended = this.attention[bestC];
    let g = 0;
    for (let c = 0; c < n; c++) g += this.gain[c];
    this.gateLevel = clamp01(g / n);

    return this.transmitted;
  }

  // Fidelidad del relevo: cuánto se parece lo transmitido a lo aferente.
  fidelity() {
    let num = 0, den = 0;
    for (let c = 0; c < this.raw.length; c++) {
      num += Math.min(this.raw[c], this.transmitted[c]);
      den += this.raw[c];
    }
    return den > 1e-6 ? clamp01(num / den) : 1;
  }

  // Valor transmitido de una modalidad concreta.
  relayOf(name) {
    const c = this.indexOf(name);
    return c < 0 ? 0 : this.transmitted[c];
  }

  // Vector de ganancias: es lo que la corteza recibe como "cuánto caso a cada
  // sentido ahora mismo".
  gainVector() {
    return Array.from(this.gain);
  }

  describe() {
    const att = {};
    for (let c = 0; c < this.channels.length; c++) {
      att[this.channels[c]] = Math.round(this.attention[c] * 1000) / 1000;
    }
    return {
      mode: this.mode,
      burst: Math.round(this.burst * 1000) / 1000,
      attendedChannel: this.attendedChannel,
      attended: Math.round(this.attended * 1000) / 1000,
      gateLevel: Math.round(this.gateLevel * 1000) / 1000,
      fidelity: Math.round(this.fidelity() * 1000) / 1000,
      attention: att,
    };
  }

  toJSON() {
    return {
      attention: Array.from(this.attention),
      gain: Array.from(this.gain),
      burst: this.burst,
      mode: this.mode,
    };
  }

  fromJSON(s) {
    if (!s) return;
    if (Array.isArray(s.attention) && s.attention.length === this.attention.length) {
      this.attention.set(s.attention);
    }
    if (typeof s.burst === 'number') this.burst = s.burst;
    if (s.mode) this.mode = s.mode;
  }
}
