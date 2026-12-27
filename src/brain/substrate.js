// Sustrato neuronal de Digital Earth.
//
// Red de neuronas de integración y disparo (leaky integrate-and-fire) con
// plasticidad dependiente del tiempo de disparo (STDP), trazas de elegibilidad
// y regla de tres factores (pre × post × neuromodulador).
//
// Referencias de diseño:
//   · Membrana y umbral: LIF (Hodgkin-Huxley reducido, ecuación de membrana).
//   · Adaptación de frecuencia de disparo: corriente de K+ activada por Ca2+
//     (AHP), que es lo que impide que una neurona se vuelva un oscilador loco.
//   · STDP: Markram et al. 1997; Bi & Poo 1998 (ventana asimétrica ±20 pasos).
//   · Regla de tres factores: la coincidencia pre-post deja una TRAZA DE
//     ELEGIBILIDAD que no cambia el peso por sí sola; el peso cambia cuando
//     llega la señal de refuerzo (Frey & Morris 1997; Frémaux & Gerstner 2016).
//     Esto es exactamente lo que permite que el error de predicción de
//     recompensa enseñe a la red QUÉ conexión era la responsable.
//   · Escalado homeostático: Turrigiano 2008 — la fuerza sináptica converge
//     hacia una tasa de disparo diana, no hacia un peso diana.
//
// Las neuronas no son decorativas: el sustrato aprende asociaciones
// sensoriales→motoras y su lectura motora pesa de verdad en la decisión.

import { clamp, clamp01 } from '../util/math.js';

export const SUBSTRATE = {
  vRest: -70,
  vThresh: -55,
  vReset: -70,
  vFloor: -90,
  vCeil: -45,
  tauM: 20,          // constante de membrana en pasos
  refrac: 2,         // pasos refractarios absolutos
  gain: 46,          // ganancia de la corriente sináptica
  noiseAmp: 1.6,     // ruido de membrana (mV) — disparo estocástico
  wMin: 0.015,
  wMax: 2.2,
  // Amplitudes de la traza de elegibilidad. No son el cambio de peso: la traza
  // se aplica después, multiplicada por la señal de refuerzo.
  aLtp: 1.0,
  aLtd: 0.7,
  tauLtp: 10,        // ventana de potenciación (pasos)
  tauLtd: 12,        // ventana de depresión
  eta: 0.0018,       // tasa de aprendizaje (cuánto peso da una unidad de traza)
  eligDecay: 0.90,   // decaimiento de la traza por paso
  eligibilityCap: 6, // tope de la traza: evita avalanchas de peso
  adapt: 6.5,        // fuerza de la corriente de adaptación (mAHP)
  adaptDecay: 0.22,  // decaimiento de la adaptación por paso
  homeoEvery: 60,    // cada cuántos pasos se normaliza
  targetSum: 10,     // suma de pesos entrantes diana por neurona
  targetRate: 0.07,  // tasa de disparo diana por neurona
};

// Reparto de poblaciones. Los tamaños son modestos a propósito: el cerebro
// simula dos organismos y debe caber en el mismo bucle que el mundo.
export const LAYOUT = [
  { name: 'sensory', count: 48, kind: 'exc' },   // corteza sensorial primaria
  { name: 'assoc', count: 96, kind: 'exc' },     // corteza asociativa multimodal
  { name: 'motor', count: 32, kind: 'exc' },     // corteza motora (8 programas × 4)
  { name: 'language', count: 48, kind: 'exc' },  // área de Broca/Wernicke
  { name: 'affect', count: 16, kind: 'exc' },    // amígdala / ínsula / hipotálamo
  { name: 'inhibitory', count: 24, kind: 'inh' },// interneuronas GABAérgicas locales
];

export const MOTOR_PROGRAMS = [
  'drink', 'eat', 'forage', 'approach', 'flee',
  'rest', 'explore', 'speak',
];

export class SpikingSubstrate {
  constructor({ rng, layout = LAYOUT, motorPrograms = MOTOR_PROGRAMS }) {
    this.rng = rng;
    this.layout = layout;
    this.motorPrograms = motorPrograms;
    this.pop = new Map();

    let offset = 0;
    for (const p of layout) {
      this.pop.set(p.name, { ...p, start: offset });
      offset += p.count;
    }
    this.N = offset;

    this.v = new Float32Array(this.N).fill(SUBSTRATE.vRest);
    this.refracLeft = new Uint8Array(this.N);
    this.lastSpike = new Float32Array(this.N).fill(-1e6);
    this.fired = new Uint8Array(this.N);
    this.prevFired = new Uint8Array(this.N);
    this.rate = new Float32Array(this.N);
    this.external = new Float32Array(this.N);
    this.input = new Float32Array(this.N);
    this.adaptCur = new Float32Array(this.N);
    this.isInhibitory = new Uint8Array(this.N);

    for (const p of layout) {
      if (p.kind === 'inh') {
        for (let k = 0; k < p.count; k++) this.isInhibitory[p.start + k] = 1;
      }
    }

    this.synPre = [];
    this.synPost = [];
    this.synW = [];
    this.synSign = [];
    this.synElig = [];
    this.incoming = Array.from({ length: this.N }, () => []);
    this.outgoing = Array.from({ length: this.N }, () => []);

    this.t = 0;
    this.stepCount = 0;
    this.lastSpikeTimes = [];
    this.totals = { spikes: 0, steps: 0, ltp: 0, ltd: 0, eligibilityEvents: 0 };
  }

  // Conexión aleatoria dispersa entre dos poblaciones.
  connect(fromName, toName, prob = 0.15, wInit = 0.12, { selfExclude = true } = {}) {
    const from = this.pop.get(fromName);
    const to = this.pop.get(toName);
    if (!from || !to) return 0;
    let n = 0;
    for (let a = 0; a < from.count; a++) {
      const pre = from.start + a;
      for (let b = 0; b < to.count; b++) {
        const post = to.start + b;
        if (selfExclude && pre === post) continue;
        if (!this.rng.chance(prob)) continue;
        this._addSynapse(pre, post, wInit * this.rng.range(0.5, 1.3));
        n++;
      }
    }
    return n;
  }

  _addSynapse(pre, post, w) {
    const s = this.synPre.length;
    this.synPre.push(pre);
    this.synPost.push(post);
    this.synW.push(clamp(w, SUBSTRATE.wMin, SUBSTRATE.wMax));
    this.synElig.push(0);
    // El signo lo determina la población presináptica (GABA si es inhibitoria).
    this.synSign.push(this.isInhibitory[pre] ? -1 : 1);
    this.outgoing[pre].push(s);
    this.incoming[post].push(s);
    return s;
  }

  // Inyección externa (sentidos, interocepción): vector de 0..1 por neurona.
  inject(popName, values) {
    const p = this.pop.get(popName);
    if (!p) return;
    const n = Math.min(p.count, values.length);
    for (let k = 0; k < n; k++) this.external[p.start + k] = values[k] * 30;
  }

  injectOne(popName, k, value) {
    const p = this.pop.get(popName);
    if (!p || k < 0 || k >= p.count) return;
    this.external[p.start + k] = value * 30;
  }

  clearExternal() {
    this.external.fill(0);
  }

  // Un paso de integración.
  //
  // `reinforcement` (0..1) es la señal de tres factores: sin ella las trazas
  // de elegibilidad se acumulan pero NO cambian los pesos. Con ella, el peso
  // de las conexiones que participaron en el episodio se actualiza a favor o
  // en contra según `reinforcement` < `baseline` (LTD global).
  step({ dt = 1, reinforcement = 0.5, baseReinforcement = 0.3, learn = true } = {}) {
    const S = SUBSTRATE;
    const N = this.N;
    this.t += dt;
    this.stepCount++;

    // 1) Corriente sináptica desde los disparos del paso anterior.
    this.input.fill(0);
    const pre = this.synPre;
    const post = this.synPost;
    const w = this.synW;
    const sign = this.synSign;
    const prev = this.prevFired;
    for (let s = 0; s < pre.length; s++) {
      if (prev[pre[s]]) this.input[post[s]] += w[s] * sign[s];
    }

    // 2) Integración de membrana y detección de disparo.
    const v = this.v;
    const fired = this.fired;
    fired.fill(0);
    const spikeTimes = [];
    for (let i = 0; i < N; i++) {
      if (this.refracLeft[i] > 0) {
        this.refracLeft[i]--;
        v[i] = S.vRest;
        this.adaptCur[i] *= S.adaptDecay;
        continue;
      }
      const noise = (this.rng.next() - 0.5) * S.noiseAmp;
      // La adaptación (AHP) resta excitabilidad: una neurona que acaba de
      // disparar está transitoriamente "cansada" (adaptación intrínseca).
      const drive = (this.input[i] + this.external[i]) + noise - this.adaptCur[i];
      // Excitabilidad dependiente de la tasa reciente: menos tasa → más
      // excitabilidad. Es el equilibrio homeostático a corto plazo.
      const excitability = 1 + 0.6 * (0.06 - this.rate[i]) * 10;
      v[i] += (dt / S.tauM) * (-(v[i] - S.vRest) + drive * S.gain * clamp(excitability, 0.4, 1.8));
      if (v[i] < S.vFloor) v[i] = S.vFloor;
      if (v[i] > S.vCeil) v[i] = S.vCeil;
      if (v[i] >= S.vThresh) {
        fired[i] = 1;
        v[i] = S.vReset;
        this.refracLeft[i] = S.refrac;
        this.adaptCur[i] = Math.min(30, this.adaptCur[i] + S.adapt);
        spikeTimes.push(i);
        this.totals.spikes++;
      }
    }

    // 3) STDP → traza de elegibilidad (no toca los pesos todavía).
    if (learn) {
      const elig = this.synElig;
      const t = this.t;
      for (const j of spikeTimes) {
        // LTP: la presináptica disparó poco antes que la postsináptica.
        for (const s of this.incoming[j]) {
          const p = pre[s];
          if (p === j) continue;
          const dtp = t - this.lastSpike[p];
          if (dtp > 0 && dtp <= S.tauLtp * 2) {
            // El signo NO entra aquí: potenciar una sinapsis inhibitoria es
            // aumentar su peso (más inhibición), no reducirlo.
            elig[s] = Math.min(S.eligibilityCap, elig[s] + S.aLtp * Math.exp(-dtp / S.tauLtp));
            this.totals.eligibilityEvents++;
          }
        }
        // LTD: la postsináptica había disparado antes que esta presináptica.
        for (const s of this.outgoing[j]) {
          const q = post[s];
          if (q === j) continue;
          const dtq = t - this.lastSpike[q];
          if (dtq > 0 && dtq <= S.tauLtd * 2) {
            elig[s] = Math.max(-S.eligibilityCap, elig[s] - S.aLtd * Math.exp(-dtq / S.tauLtd));
            this.totals.eligibilityEvents++;
          }
        }
      }

      // 3b) Tres factores: la traza se convierte en cambio de peso modulada por
      //     la señal de refuerzo. Con refuerzo < base, la traza resta.
      const signal = (reinforcement - baseReinforcement) * 2.2;
      const eta = S.eta * (0.35 + Math.abs(signal));
      const boost = signal >= 0 ? 1 : -1;
      for (let s = 0; s < elig.length; s++) {
        const e = elig[s];
        if (e > 1e-4) {
          w[s] = clamp(w[s] + eta * Math.abs(e) * boost, S.wMin, S.wMax);
          if (boost > 0) this.totals.ltp++; else this.totals.ltd++;
          elig[s] = e * S.eligDecay;
        } else if (e < -1e-4) {
          w[s] = clamp(w[s] - eta * Math.abs(e) * boost, S.wMin, S.wMax);
          if (boost > 0) this.totals.ltd++; else this.totals.ltp++;
          elig[s] = e * S.eligDecay;
        }
      }
    }

    // 4) Trazas: último disparo y tasa exponencial.
    for (const j of spikeTimes) this.lastSpike[j] = this.t;
    const alpha = 0.08;
    for (let i = 0; i < N; i++) {
      this.rate[i] += alpha * ((fired[i] ? 1 : 0) - this.rate[i]);
    }

    // 5) Escalado homeostático: mantiene la suma de pesos entrantes en rango.
    //    Converge hacia una tasa de disparo diana, no hacia un peso diana
    //    (Turrigiano 2008): si una neurona dispara de más, se le baja la
    //    ganancia global de entrada.
    if (this.stepCount % S.homeoEvery === 0) this._homeostaticScale();

    // 6) Rota los buffers de disparo.
    this.prevFired.set(fired);
    this.totals.steps++;
    this.lastSpikeTimes = spikeTimes;
    return spikeTimes;
  }

  _homeostaticScale() {
    const N = this.N;
    const S = SUBSTRATE;
    const sums = new Float32Array(N);
    for (let s = 0; s < this.synW.length; s++) sums[this.synPost[s]] += this.synW[s];
    for (let i = 0; i < N; i++) {
      if (this.incoming[i].length === 0) continue;
      const sum = sums[i];
      if (sum <= 1e-6) continue;
      // Dos correcciones: suma de pesos (estabilidad) y tasa de disparo
      // (actividad). La tasa manda cuando está muy fuera de rango.
      const sumFactor = S.targetSum / sum;
      const rateFactor = 1 + 0.35 * (S.targetRate - this.rate[i]) / S.targetRate;
      const factor = clamp(1 + 0.5 * (sumFactor * clamp(rateFactor, 0.7, 1.3) - 1), 0.5, 1.5);
      for (const s of this.incoming[i]) {
        this.synW[s] = clamp(this.synW[s] * factor, S.wMin, S.wMax);
      }
    }
  }

  // Escalado sináptico global (poda) — es el sustrato de la hipótesis de
  // homeostasis sináptica del sueño (Tononi & Cirelli 2006): durante el sueño
  // profundo los pesos se renormalizan, conservando lo reforzado.
  downscale(factor = 0.94) {
    let total = 0;
    for (let s = 0; s < this.synW.length; s++) {
      this.synW[s] = clamp(this.synW[s] * factor, SUBSTRATE.wMin, SUBSTRATE.wMax);
      total += this.synW[s];
    }
    // Re-normaliza para no perder señal global (la poda es relativa).
    const target = SUBSTRATE.targetSum;
    const nPost = Math.max(1, this.N);
    const meanPerNeuron = total / nPost;
    if (meanPerNeuron > 1e-6) {
      const renorm = clamp(1 + 0.15 * (target / meanPerNeuron - 1), 0.85, 1.15);
      for (let s = 0; s < this.synW.length; s++) {
        this.synW[s] = clamp(this.synW[s] * renorm, SUBSTRATE.wMin, SUBSTRATE.wMax);
      }
    }
    return factor;
  }

  // Peso medio de las sinapsis que van de una población a otra.
  meanWeight(fromName, toName) {
    const from = this.pop.get(fromName);
    const to = this.pop.get(toName);
    if (!from || !to) return 0;
    let sum = 0, n = 0;
    for (let s = 0; s < this.synW.length; s++) {
      const p = this.synPre[s];
      const q = this.synPost[s];
      if (p >= from.start && p < from.start + from.count && q >= to.start && q < to.start + to.count) {
        sum += this.synW[s]; n++;
      }
    }
    return n ? sum / n : 0;
  }

  // Tasa media de una población.
  rateOf(popName) {
    const p = this.pop.get(popName);
    if (!p) return 0;
    let sum = 0;
    for (let k = 0; k < p.count; k++) sum += this.rate[p.start + k];
    return sum / p.count;
  }

  // Vector de tasas de una población.
  ratesOf(popName) {
    const p = this.pop.get(popName);
    if (!p) return new Float32Array(0);
    return this.rate.subarray(p.start, p.start + p.count).slice();
  }

  // Lectura motora: tasa media de cada programa motor.
  motorReadout() {
    const p = this.pop.get('motor');
    if (!p) return {};
    const out = {};
    const per = Math.max(1, Math.floor(p.count / this.motorPrograms.length));
    for (let a = 0; a < this.motorPrograms.length; a++) {
      let sum = 0;
      for (let k = 0; k < per; k++) sum += this.rate[p.start + a * per + k];
      out[this.motorPrograms[a]] = sum / per;
    }
    return out;
  }

  // Voto del sustrato: lectura motora relativa (z-score sobre los programas).
  // Es lo que permite que el hábito plástico compita de verdad con el objetivo:
  // un programa "ganador" de la población motora empuja su acción afín.
  motorVote() {
    const r = this.motorReadout();
    const names = Object.keys(r);
    if (names.length === 0) return {};
    let mean = 0;
    for (const n of names) mean += r[n];
    mean /= names.length;
    let varSum = 0;
    for (const n of names) varSum += (r[n] - mean) ** 2;
    const sd = Math.sqrt(varSum / names.length) || 1e-6;
    const out = {};
    for (const n of names) out[n] = clamp(Math.tanh((r[n] - mean) / (sd + 1e-6)), -1, 1);
    return out;
  }

  stats() {
    return {
      neurons: this.N,
      synapses: this.synW.length,
      populations: Object.fromEntries([...this.pop.entries()].map(([k, v]) => [k, v.count])),
      spikes: this.totals.spikes,
      steps: this.totals.steps,
      ltp: this.totals.ltp,
      ltd: this.totals.ltd,
      eligibilityEvents: this.totals.eligibilityEvents,
      meanWeight: Math.round(this.meanWeight('assoc', 'motor') * 10000) / 10000,
      rateSensory: Math.round(this.rateOf('sensory') * 10000) / 10000,
      rateAssoc: Math.round(this.rateOf('assoc') * 10000) / 10000,
      rateMotor: Math.round(this.rateOf('motor') * 10000) / 10000,
    };
  }

  toJSON() {
    return {
      w: Array.from(this.synW, (x) => Math.round(x * 10000) / 10000),
      elig: Array.from(this.synElig, (x) => Math.round(x * 1000) / 1000),
      rate: Array.from(this.rate, (x) => Math.round(x * 10000) / 10000),
      totals: this.totals,
    };
  }

  fromJSON(s) {
    if (!s) return;
    if (Array.isArray(s.w) && s.w.length === this.synW.length) {
      for (let i = 0; i < s.w.length; i++) this.synW[i] = s.w[i];
    }
    if (Array.isArray(s.elig) && s.elig.length === this.synElig.length) {
      for (let i = 0; i < s.elig.length; i++) this.synElig[i] = s.elig[i];
    }
    if (Array.isArray(s.rate) && s.rate.length === this.rate.length) {
      for (let i = 0; i < s.rate.length; i++) this.rate[i] = s.rate[i];
    }
    if (s.totals) this.totals = { ...this.totals, ...s.totals };
  }
}
