// Cerebelo: modelos internos hacia adelante.
//
// El cerebelo no genera movimiento: lo CORRIGE y PREDICE. Su circuito canónico
// (Marr 1969; Albus 1971; Ito 1984) es:
//
//   fibras musgosas ──► células granulares (código expandido y disperso)
//                            │  fibras paralelas
//                            ▼
//                        células de Purkinje ──► salida (inhibitoria, GABA)
//                            ▲
//                            │ fibra trepadora = SEÑAL DE ERROR
//
// La fibra trepadora es la que enseña: cuando la predicción falla, la fibra
// trepadora descarga y produce depresión de largo plazo (LTD) en las sinapsis
// activas de fibra paralela → Purkinje. Así el cerebelo aprende a predecir el
// resultado motor y sensorial de cada acción.
//
// Lo que aporta a Digital Earth:
//   · Un modelo hacia adelante: "si hago esto en este contexto, el cuerpo
//     dentro de un rato estará así". Eso permite valorar una acción por su
//     CONSECUENCIA PREDICHA y no solo por el alivio inmediato.
//   · Un error de predicción limpio que alimenta la dopamina (RPE).
//   · Aprendizaje rápido: el cerebelo aprende en pocas repeticiones y luego
//     transporta ese valor al estriado. Es el "profesor" del hábito.

import { clamp, clamp01 } from '../util/math.js';

// Sigmoide logística: la función de activación de Purkinje.
const sigmoid = (x) => 1 / (1 + Math.exp(-x));

// Lo que el cerebelo predice. Son deltas de estado al cabo de la acción.
export const CEREBELLAR_OUTPUTS = [
  'dThirst', 'dHunger', 'dFatigue', 'dSafety', 'dEnergy', 'dPain', 'success',
];

export const CEREBELLUM = {
  mossy: 26,        // 18 rasgos sensoriales + 8 programas motores
  granule: 72,      // expansión dispersa del contexto
  purkinje: 7,      // una por magnitud predicha
  granuleSparsity: 0.12,
  granuleThreshold: 0.42,
  lr: 0.09,         // tasa de la regla de Purkinje
  wMax: 2.0,
  wMin: 0.0,
};

export class Cerebellum {
  constructor({ rng, mossy = CEREBELLUM.mossy, granule = CEREBELLUM.granule, purkinje = CEREBELLUM.purkinje }) {
    this.rng = rng;
    this.mossyDim = mossy;
    this.G = granule;
    this.P = purkinje;

    // Capa granular: cada célula muestrea 4 fibras musgosas al azar con peso
    // sináptico fijo. La expansión dispersa es la que hace separable el
    // contexto (el mismo truco del kernel aleatorio).
    this.granuleInputs = [];
    this.granuleWeights = [];
    for (let k = 0; k < this.G; k++) {
      const idx = [];
      const w = [];
      const seen = new Set();
      for (let j = 0; j < 4; j++) {
        let i = Math.floor(this.rng.next() * this.mossyDim);
        let guard = 0;
        while (seen.has(i) && guard++ < 12) i = Math.floor(this.rng.next() * this.mossyDim);
        seen.add(i);
        idx.push(i);
        w.push(this.rng.range(0.3, 1));
      }
      this.granuleInputs.push(idx);
      this.granuleWeights.push(w);
    }

    // Purkinje: pesos sobre las fibras paralelas (células granulares).
    this.pw = [];
    for (let j = 0; j < this.P; j++) {
      const row = new Float32Array(this.G);
      for (let k = 0; k < this.G; k++) row[k] = this.rng.range(0.01, 0.06);
      this.pw.push(row);
    }

    this.granuleCode = new Float32Array(this.G);
    this.purkinjeOut = new Float32Array(this.P);
    this.lastMossy = new Float32Array(this.mossyDim);
    this.predictions = 0;
    this.errors = [];
    this.lastError = 0;
    this.cumulativeError = 0;
    this.runningError = 0;
    this.lastPrediction = null;
  }

  // Convierte el contexto (rasgos + programa motor) en código granular disperso.
  encodeGranule(mossy) {
    const g = this.granuleCode;
    g.fill(0);
    let active = 0;
    for (let k = 0; k < this.G; k++) {
      const idx = this.granuleInputs[k];
      const w = this.granuleWeights[k];
      let s = 0;
      for (let j = 0; j < 4; j++) s += w[j] * (mossy[idx[j]] ?? 0);
      const v = s - CEREBELLUM.granuleThreshold;
      if (v > 0.001) { g[k] = v; active++; }
    }
    // Normaliza para que la magnitud no dependa del número de granulares activas.
    if (active > 0) {
      const scale = Math.min(1, CEREBELLUM.granuleSparsity * this.G / active + 0.35);
      for (let k = 0; k < this.G; k++) if (g[k] > 0) g[k] *= scale;
    }
    return g;
  }

  // Salida de Purkinje: dot product con la fibra paralela activa.
  // La salida real es inhibitoria; aquí se representa como magnitud de freno
  // sobre el programa motor predicho (0 = sin freno, 1 = freno máximo).
  predict(mossy) {
    for (let j = 0; j < this.mossyDim; j++) this.lastMossy[j] = mossy[j] ?? 0;
    const g = this.encodeGranule(mossy);
    for (let p = 0; p < this.P; p++) {
      const row = this.pw[p];
      let s = 0;
      for (let k = 0; k < this.G; k++) {
        const gv = g[k];
        if (gv > 0) s += row[k] * gv;
      }
      // Salida acotada y con ganancia para que el rango útil no quede en 0.
      this.purkinjeOut[p] = clamp01(sigmoid((s - 0.5) * 3.2));
    }
    this.predictions++;
    const out = {};
    for (let p = 0; p < this.P; p++) out[CEREBELLAR_OUTPUTS[p]] = this.purkinjeOut[p];
    this.lastPrediction = out;
    return out;
  }

  // Fibra trepadora: llega el error real (actual − predicho por salida).
  // Regla de Purkinje: Δw = lr · error · granuleActivity · p·(1−p).
  // Con error negativo → LTD (lo clásico); con error positivo → LTP (la
  // desinhibición de la salida, menos frecuente).
  learn(actual) {
    if (!actual) return 0;
    const g = this.granuleCode;
    let totalErr = 0;
    for (let p = 0; p < this.P; p++) {
      const name = CEREBELLAR_OUTPUTS[p];
      const target = clamp01(actual[name] ?? 0);
      const pred = this.purkinjeOut[p];
      const err = target - pred;
      totalErr += err * err;
      const slope = pred * (1 - pred) + 0.05;
      const row = this.pw[p];
      const step = CEREBELLUM.lr * err * slope;
      for (let k = 0; k < this.G; k++) {
        const gv = g[k];
        if (gv > 0) row[k] = clamp(row[k] + step * gv, CEREBELLUM.wMin, CEREBELLUM.wMax);
      }
    }
    const rmse = Math.sqrt(totalErr / this.P);
    this.lastError = rmse;
    this.errors.push(rmse);
    if (this.errors.length > 60) this.errors.shift();
    this.cumulativeError += rmse;
    this.runningError += (rmse - this.runningError) * 0.15;
    return rmse;
  }

  // Cuánto se ha reducido el error: mide aprendizaje real, no actividad.
  learningCurve() {
    if (this.errors.length < 10) return null;
    const first = this.errors.slice(0, 5).reduce((a, b) => a + b, 0) / 5;
    const last = this.errors.slice(-5).reduce((a, b) => a + b, 0) / 5;
    return { early: Math.round(first * 1000) / 1000, recent: Math.round(last * 1000) / 1000, ratio: first > 1e-6 ? Math.round((last / first) * 100) / 100 : null };
  }

  // Utilidad predicha: convierte los deltas predichos en un beneficio escalar.
  // Un delta negativo de sed/hambre/dolor y positivo de seguridad/energía es
  // bueno. Es el "valor de la consecuencia anticipada".
  predictedBenefit() {
    const o = this.lastPrediction;
    if (!o) return 0;
    const gain =
      -o.dThirst * 1.2 - o.dHunger * 1.0 - o.dFatigue * 0.5
      - o.dPain * 1.0 + o.dSafety * 0.7 + o.dEnergy * 0.4 + o.success * 1.1 - 2.4;
    return clamp(gain * 0.55, -1, 1);
  }

  // Incertidumbre: cuán poco fiable es el modelo ahora mismo. Es la varianza
  // reciente del error. Un modelo incierto no debe empujar la decisión.
  uncertainty() {
    if (this.errors.length < 6) return 1;
    const recent = this.errors.slice(-8);
    const mean = recent.reduce((a, b) => a + b, 0) / recent.length;
    return clamp01(0.35 + mean * 1.8);
  }

  describe() {
    return {
      predictions: this.predictions,
      lastError: Math.round(this.lastError * 1000) / 1000,
      runningError: Math.round(this.runningError * 1000) / 1000,
      uncertainty: Math.round(this.uncertainty() * 1000) / 1000,
      learningCurve: this.learningCurve(),
      granuleActive: this.granuleCode.reduce((a, v) => a + (v > 0 ? 1 : 0), 0),
    };
  }

  toJSON() {
    return {
      pw: this.pw.map((r) => Array.from(r, (x) => Math.round(x * 10000) / 10000)),
      predictions: this.predictions,
      runningError: this.runningError,
    };
  }

  fromJSON(s) {
    if (!s) return;
    if (Array.isArray(s.pw) && s.pw.length === this.P) {
      for (let p = 0; p < this.P; p++) {
        const row = s.pw[p];
        if (row && row.length === this.G) {
          for (let k = 0; k < this.G; k++) this.pw[p][k] = row[k];
        }
      }
    }
    if (typeof s.predictions === 'number') this.predictions = s.predictions;
    if (typeof s.runningError === 'number') this.runningError = s.runningError;
  }
}
