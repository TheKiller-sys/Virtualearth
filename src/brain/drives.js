// Sistema homeostático de impulsos (drives).
//
// Un impulso no es una variable de juego: es un déficit fisiológico medido
// contra un punto de ajuste, con histéresis y con aliestesia (el mismo estímulo
// vale distinto según el estado interno — Cabanac 1971).
//
// Base neurocientífica:
//   · Hambre  → núcleo arcuato (AgRP/NPY vs POMC), grelina y leptina.
//   · Sed     → órgano vasculoso de la lámina terminal (OVLT), angiotensina II.
//   · Sueño   → presión homeostática de adenosina + señal circadiana (Proceso S y C).
//   · Frío/calor → hipotálamo preóptico, termorreceptores cutáneos y centrales.
//   · Dolor   → nocicepción; el componente afectivo lo modula la amígdala.
//   · Miedo   → amígdala basolateral → central (respuesta de huida).
//   · Social  → oxitocina y aislamiento social como estado aversivo.
//   · Curiosidad → novedad y reducción de incertidumbre (información como recompensa).

import { clamp, clamp01 } from '../util/math.js';

export const DRIVES = [
  'thirst', 'hunger', 'fatigue', 'pain', 'cold', 'heat',
  'fear', 'social', 'curiosity', 'safety',
];

// Curva de déficit con saturación: un déficit pequeño no urge, uno grande domina.
function urgency(deficit, gain = 1.8) {
  const d = clamp01(deficit);
  return clamp01(Math.pow(d, gain));
}

export class DriveSystem {
  constructor({ persona }) {
    this.persona = persona ?? {};
    this.values = {};
    this.deficit = {};
    this.history = {};
    for (const d of DRIVES) {
      this.values[d] = 0;
      this.deficit[d] = 0;
      this.history[d] = 0;
    }
    // Sensibilidad individual: es temperamento, no decisión.
    this.sensitivity = {
      thirst: 1.0,
      hunger: 1.0,
      fatigue: 1.0,
      pain: 1.0,
      cold: 1.0,
      heat: 1.0,
      fear: 1.0,
      social: 0.75,
      curiosity: 1.0,
      safety: 0.9,
      ...(this.persona.driveSensitivity ?? {}),
    };
  }

  // Calcula impulsos desde la interocepción y el contexto percibido.
  update(intero, context = {}) {
    const i = intero ?? {};
    const setpoint = this.persona.setpoint ?? {};

    // Sed: el cuerpo informa sed (OVLT, ya con osmolaridad y volemia reales).
    // El respaldo es la osmolaridad plasmática en unidades fisiológicas: un
    // organismo euvolemico e isotónico NO siente sed, y la señal no puede
    // saturarse por un déficit que no existe.
    const thirstOsm = clamp01(((i.plasmaOsmolality ?? 285) - 290) / 18);
    const thirstRaw = Math.max(i.thirst ?? 0, thirstOsm);
    // Hambre: la señal principal es la del cuerpo (reserva energética + grelina).
    // La saciedad gástrica es solo un AMORTIGUADOR: con el estómago vacío suma
    // un empujón, no satura el impulso. Antes `1 - satiety*0.9` daba 1 con el
    // estómago vacío (lo normal entre comidas) y la hambre quedaba clavada en 1
    // aunque el organismo tuviera reservas de sobra.
    const gastricPush = clamp01(1 - (i.satiety ?? 1)) * 0.35;
    const hungerRaw = Math.max(i.hunger ?? 0, gastricPush);
    const fatigueRaw = Math.max(i.fatigue ?? 0, (i.sleepiness ?? 0) * 0.9);
    const painRaw = clamp01(i.pain ?? 0);

    // Termorregulación: hay un rango de confort de la piel, no un punto.
    const skin = i.skinTemperatureC ?? 33;
    const coldRaw = clamp01((32 - skin) / 8);
    const heatRaw = clamp01((skin - 35) / 5);

    // Miedo: lo aporta la valoración amigdalar del contexto.
    const fearRaw = clamp01(context.threat ?? 0);

    // Protección: falta de refugio con frío o lluvia.
    const safetyRaw = clamp01(context.exposure ?? 0);

    // Social: el aislamiento prolongado es aversivo.
    const socialRaw = clamp01(context.isolation ?? 0);

    // Curiosidad: novedad del entorno, atenuada por saciedad y miedo.
    const curiosityRaw = clamp01(
      (context.novelty ?? 0) * clamp01(1 - fearRaw * 0.8) * clamp01(1 - fatigueRaw * 0.5),
    );

    const raw = {
      thirst: thirstRaw,
      hunger: hungerRaw,
      fatigue: fatigueRaw,
      pain: painRaw,
      cold: coldRaw,
      heat: heatRaw,
      fear: fearRaw,
      social: socialRaw,
      curiosity: curiosityRaw,
      safety: safetyRaw,
    };

    // El dolor y la sed tienen prioridad homeostática intrínseca (son los que
    // el organismo no puede ignorar sin morir).
    const intrinsic = {
      thirst: 1.25, hunger: 1.15, fatigue: 1.05, pain: 1.1,
      cold: 1.0, heat: 0.9, fear: 1.05, social: 0.7, curiosity: 0.55, safety: 0.85,
    };

    for (const d of DRIVES) {
      const v = urgency(raw[d], d === 'social' || d === 'curiosity' ? 1.35 : 1.8);
      this.deficit[d] = clamp01(raw[d]);
      // Histéresis: el impulso sube más rápido de lo que baja (evita el
      // "parpadeo" de necesidades saciadas a medias).
      const prev = this.values[d];
      const target = clamp01(v * (intrinsic[d] ?? 1) * (this.sensitivity[d] ?? 1));
      const rate = target > prev ? 0.6 : 0.35;
      this.values[d] = clamp01(prev + (target - prev) * rate);
      this.history[d] = this.values[d];
    }

    void setpoint;
    return this.values;
  }

  // Impulso dominante: el que más pesa ahora mismo.
  dominant() {
    let best = null;
    let bestV = -1;
    for (const d of DRIVES) {
      if (this.values[d] > bestV) { bestV = this.values[d]; best = d; }
    }
    return { drive: best, value: bestV };
  }

  // Carga alostática: cuánto lleva el organismo fuera de rango. El estrés
  // crónico no es "tener un impulso alto" sino su acumulación prolongada.
  allostaticLoad() {
    let load = 0;
    for (const d of DRIVES) {
      const v = this.values[d];
      if (v > 0.45) load += (v - 0.45) * 1.6;
    }
    return clamp01(load / 3);
  }

  // Reducción del déficit entre dos instantes → recompensa (relief).
  static reliefBetween(before, after) {
    let sum = 0;
    for (const d of DRIVES) {
      const b = before?.[d] ?? 0;
      const a = after?.[d] ?? 0;
      if (b > a) sum += (b - a) * (1 + b);
    }
    return clamp(sum, 0, 2);
  }

  vector() {
    return DRIVES.map((d) => this.values[d]);
  }

  describe() {
    const out = {};
    for (const d of DRIVES) out[d] = Math.round(this.values[d] * 1000) / 1000;
    return out;
  }
}
