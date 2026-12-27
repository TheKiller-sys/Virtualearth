// Sueño y vigilia: interruptor biestable, arquitectura y consolidación.
//
// El sueño no es "apagar": es otro modo de cómputo con su propia física.
//
//   1. DOBLE PROCESO (Borbély 1982): presión homeostática (adenosina, proceso S)
//      + señal circadiana (núcleo supraquiasmático, proceso C). Se duerme
//      cuando la primera es alta y la segunda lo permite.
//   2. INTERRUPTOR BIESTABLE (Saper 2005): el VLPO (GABAérgico, inductor del
//      sueño) y los núcleos monoaminérgicos/orexina (inductores de vigilia) se
//      inhiben mutuamente. La inhibición mutua es lo que hace que el estado sea
//      discreto: o se está despierto o dormido, no a medias. La orexina
//      estabiliza el estado despierto (por eso su falta da narcolepsia).
//   3. ARQUITECTURA ULTRADIANA: el sueño cicla cada ~90 min entre NREM ligero,
//      NREM profundo y REM.
//        · NREM profundo: ondas lentas (oscilación up/down), y REPLAY del
//          hipocampo → consolidación a neocorteza (Wilson & McNaughton 1994).
//          Es donde se transfiere lo episódico a lo semántico.
//        · NREM ligero: husos (spindles, 12-15 Hz) sobre las ondas lentas.
//          Acoplan el hipocampo con la corteza; facilitan la plasticidad.
//        · REM: acetilcolina alta, monoaminas bajas. Reprocesamiento emocional
//          y asociativo, sin acceso al mundo externo. Es el sustrato del sueño.
//   4. HOMEOSTASIS SINÁPTICA (Tononi & Cirelli 2006): la potenciación neta de
//      la vigilia se renormaliza durante el NREM profundo. Sin esta poda la
//      red saturaría.

import { clamp, clamp01 } from '../util/math.js';

export const SLEEP = {
  pressurePerMinute: 1 / 960,   // 16 h de vigilia para llegar a 1
  recoveryPerMinute: 1 / 300,   // 5 h de sueño para descargar
  wakeThreshold: 0.55,          // presión a partir de la cual se abre el VLPO
  wakeRelease: 0.18,            // por debajo de esto se vuelve a despertar
  cycleMinutes: 90,             // ciclo ultradiano
  nightWindow: { start: 21, end: 6 },
};

export class SleepSystem {
  constructor({ rng, tick = 0 }) {
    this.rng = rng;
    this.pressure = 0.35;          // proceso S
    this.circadian = 0;            // proceso C (0 = día, 1 = noche)
    this.vlpo = 0;                 // actividad del VLPO (inductor del sueño)
    this.orexin = 0.6;             // estabilidad del estado despierto
    this.state = 'awake';          // awake | nrem_light | nrem_deep | rem
    this.sleeping = false;
    this.bedMinutes = 0;           // minutos acumulados en este episodio de sueño
    this.cycleStart = 0;
    this.stateMinutes = 0;
    this.spindle = 0;              // 0..1 intensidad del huso
    this.slowWave = 0;             // 0..1 fase de onda lenta
    this.remEpisodes = 0;
    this.sleepEpisodes = 0;
    this.awakenings = 0;
    this.lastSwitchTick = tick;
    this.sleepPhase = [];
  }

  // Señal circadiana: ventana nocturna con transición suave.
  static circadianAt(hour) {
    const h = ((hour % 24) + 24) % 24;
    // Coseno centrado a las 03:00 (nadir), máximo a las 15:00.
    const phase = Math.cos(((h - 3) / 24) * 2 * Math.PI);
    return clamp01(0.5 - phase * 0.5);
  }

  // Un paso (dt en minutos simulados).
  //   sleepiness: 0..1 necesidad fisiológica de sueño (la aporta el cuerpo)
  //   stress     : cortisol / carga alostática
  //   threat     : amenaza percibida — la orexina sube y no se duerme
  update({ dt = 1, hour = 12, sleepiness = 0, stress = 0, threat = 0 }) {
    this.circadian = SleepSystem.circadianAt(hour);

    // --- Proceso S: la presión sube despierto, baja durmiendo.
    if (this.sleeping) {
      this.pressure = clamp01(this.pressure - dt * SLEEP.recoveryPerMinute * (1.2 + this.circadian * 0.6));
    } else {
      this.pressure = clamp01(this.pressure + dt * SLEEP.pressurePerMinute * (1 + stress * 0.4));
    }
    // La somnolencia corporal empuja la presión (adenosina y sueño son lo
    // mismo visto desde dos niveles), pero NO la sobrescribe.
    // Antes era una EMA con decaimiento 0.92 POR MINUTO: borraba el proceso S
    // antes de que pudiera acumularse (presión 0.08 tras 15 h despierto, y el
    // organismo no dormía nunca → tampoco consolidaba).
    this.pressure = clamp01(this.pressure + clamp01(sleepiness) * 0.0009 * dt + 0.0002 * dt);

    // --- Orexina: estabiliza la vigilia. Sube con amenaza, baja con la presión.
    const orexinTarget = clamp01(0.85 - this.pressure * 0.55 - this.circadian * 0.25 + clamp01(threat) * 0.9);
    this.orexin += (orexinTarget - this.orexin) * clamp01(dt * 0.08);

    // --- Interruptor biestable VLPO ↔ monoaminérgicos.
    // La inhibición mutua se resuelve por un sigmoide con pendiente alta:
    // pequeñas diferencias producen saltos de estado (es el punto).
    const drive = this.pressure * 1.5 + this.circadian * 0.75 - this.orexin * 0.7 - clamp01(threat) * 1.4;
    const target = 1 / (1 + Math.exp(-(drive - 0.95) * 4.2));
    this.vlpo += (target - this.vlpo) * clamp01(dt * 0.35);

    // --- Transición de estado con umbrales distintos (histéresis).
    if (!this.sleeping && this.vlpo > SLEEP.wakeThreshold) {
      this.sleeping = true;
      this.sleepEpisodes++;
      this.bedMinutes = 0;
      this.cycleStart = 0;
      this.state = 'nrem_light';
      this.stateMinutes = 0;
      this.sleepPhi = 0;
      this.lastSwitchTick = this.tick ?? 0;
    } else if (this.sleeping && (this.vlpo < SLEEP.wakeRelease || threat > 0.6)) {
      // Un peligro real despierta: la orexina gana al VLPO.
      this.sleeping = false;
      this.state = 'awake';
      this.bedMinutes = 0;
      this.stateMinutes = 0;
      this.spindle = 0;
      this.slowWave = 0;
      this.awakenings++;
    }

    if (this.sleeping) {
      this.bedMinutes += dt;
      this.stateMinutes += dt;

      // --- Arquitectura ultradiana: 90 min por ciclo.
      const phaseInCycle = (this.bedMinutes % SLEEP.cycleMinutes);
      // 0-20 ligero · 20-50 profundo · 50-70 ligero · 70-90 REM
      let next;
      if (phaseInCycle < 20) next = 'nrem_light';
      else if (phaseInCycle < 50) next = 'nrem_deep';
      else if (phaseInCycle < 70) next = 'nrem_light';
      else next = 'rem';

      if (next !== this.state) {
        if (next === 'rem') this.remEpisodes++;
        this.state = next;
        this.stateMinutes = 0;
      }

      // --- Ondas lentas: oscilación up/down en NREM profundo.
      // La densidad de ondas lentas depende de la presión (sueño más profundo
      // cuando más falta hace; Borbély lo midió así).
      if (this.state === 'nrem_deep') {
        const freq = 0.9; // Hz ~0.5-1 en el modelo, dt en minutos -> escalado
        this.sleepPhi = (this.sleepPhi ?? 0) + dt * freq * 0.08;
        this.slowWave = clamp01(0.5 + 0.5 * Math.sin(this.sleepPhi * 2 * Math.PI)) * clamp01(0.4 + this.pressure);
        this.spindle = 0;
      } else if (this.state === 'nrem_light') {
        // Husos: salvas breves, probabilísticas, sobre el final del ciclo.
        const p = 0.06 * dt;
        if (this.rng.chance(p)) this.spindle = clamp01(this.spindle + 0.8);
        this.spindle *= 0.86;
        this.slowWave *= 0.8;
      } else if (this.state === 'rem') {
        this.spindle = 0;
        this.slowWave = 0;
      }
    } else {
      this.slowWave *= 0.7;
      this.spindle *= 0.7;
    }

    return this.state;
  }

  // La consolidación hipocampal ocurre en NREM profundo: solo entonces hay
  // replay. Es una condición necesaria, no un adorno.
  canConsolidate() {
    return this.sleeping && this.state === 'nrem_deep';
  }

  // Factor de poda sináptica (homeostasis sináptica): se aplica en NREM
  // profundo, más intenso cuanto más tiempo dormido.
  downscaleFactor() {
    if (!this.sleeping || this.state !== 'nrem_deep') return null;
    return 0.955;
  }

  // Fase REM: reprocesamiento emocional. Afecta a la memoria episódica:
  // se reevalúa la carga afectiva de los episodios recientes.
  isREM() {
    return this.sleeping && this.state === 'rem';
  }

  // Facilita la plasticidad: los husos acoplan hipocampo y corteza.
  plasticityBoost() {
    if (!this.sleeping) return 1;
    if (this.state === 'nrem_light') return 1 + this.spindle * 0.5;
    if (this.state === 'nrem_deep') return 1.1;
    if (this.state === 'rem') return 0.85;
    return 1;
  }

  // Se profundiza el sueño si el entorno es seguro; si no, se duerme ligero.
  describe() {
    return {
      state: this.state,
      sleeping: this.sleeping,
      pressure: Math.round(this.pressure * 1000) / 1000,
      circadian: Math.round(this.circadian * 1000) / 1000,
      vlpo: Math.round(this.vlpo * 1000) / 1000,
      orexin: Math.round(this.orexin * 1000) / 1000,
      spindle: Math.round(this.spindle * 1000) / 1000,
      slowWave: Math.round(this.slowWave * 1000) / 1000,
      sleepEpisodes: this.sleepEpisodes,
      remEpisodes: this.remEpisodes,
      awakenings: this.awakenings,
    };
  }

  toJSON() {
    return {
      pressure: this.pressure, vlpo: this.vlpo, orexin: this.orexin,
      state: this.state, sleeping: this.sleeping, bedMinutes: this.bedMinutes,
      sleepEpisodes: this.sleepEpisodes, remEpisodes: this.remEpisodes,
      awakenings: this.awakenings,
    };
  }

  fromJSON(s) {
    if (!s) return;
    this.pressure = s.pressure ?? this.pressure;
    this.vlpo = s.vlpo ?? this.vlpo;
    this.orexin = s.orexin ?? this.orexin;
    this.state = s.state ?? this.state;
    this.sleeping = !!s.sleeping;
    this.bedMinutes = s.bedMinutes ?? 0;
    this.sleepEpisodes = s.sleepEpisodes ?? 0;
    this.remEpisodes = s.remEpisodes ?? 0;
    this.awakenings = s.awakenings ?? 0;
  }
}
