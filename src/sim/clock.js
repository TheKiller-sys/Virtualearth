import { WORLD_CONFIG } from '../world/config.js';
import { clamp01 } from '../util/math.js';

// Reloj de simulación independiente del render.
// 1 tick = 1 minuto simulado. El mundo avanza aunque nadie lo observe.

export const SEASONS = ['SPRING', 'SUMMER', 'AUTUMN', 'WINTER'];
export const SEASON_ES = { SPRING: 'Primavera', SUMMER: 'Verano', AUTUMN: 'Otoño', WINTER: 'Invierno' };

export class SimClock {
  constructor(cfg = WORLD_CONFIG) {
    this.cfg = cfg;
    this.tick = 0;
    this.speed = cfg.defaultSpeed ?? 1;
    this.running = true;
  }

  get minutesPerDay() {
    return this.cfg.minutesPerDay;
  }
  get daysPerYear() {
    return this.cfg.daysPerYear;
  }
  get daysPerMonth() {
    return this.cfg.daysPerMonth;
  }
  get monthsPerYear() {
    return this.cfg.monthsPerYear;
  }

  get totalMinutes() {
    return this.tick;
  }
  get day() {
    return Math.floor(this.tick / this.minutesPerDay);
  }
  get minuteOfDay() {
    return this.tick % this.minutesPerDay;
  }
  get hour() {
    return this.minuteOfDay / 60;
  }
  get dayOfYear() {
    return this.day % this.daysPerYear;
  }
  get year() {
    return Math.floor(this.day / this.daysPerYear);
  }
  get month() {
    return Math.floor(this.dayOfYear / this.daysPerMonth);
  }
  get monthName() {
    return `M${String(this.month + 1).padStart(2, '0')}`;
  }
  get seasonIndex() {
    const len = this.daysPerYear / 4;
    return Math.min(3, Math.floor(this.dayOfYear / len));
  }
  get season() {
    return SEASONS[this.seasonIndex];
  }
  get phaseOfDay() {
    // 0 = medianoche, 0.5 = mediodía
    return this.minuteOfDay / this.minutesPerDay;
  }

  // 0..1: cuánto calor estacional hay (0 = invierno profundo, 1 = verano pleno).
  get seasonalWarmth() {
    const t = this.dayOfYear / this.daysPerYear;
    return clamp01(0.5 + 0.5 * Math.cos(2 * Math.PI * (t - 0.375)));
  }

  // Luz solar instantánea 0..1 (0 de noche).
  get sunlight() {
    const h = this.hour;
    if (h < 5 || h > 19) return 0;
    return clamp01(Math.sin(((h - 5) / 14) * Math.PI));
  }

  get isDay() {
    return this.sunlight > 0.05;
  }

  advance(ticks = 1) {
    this.tick += ticks;
    return this.tick;
  }

  setSpeed(speed) {
    if (!this.cfg.speedPresets.includes(speed)) {
      this.speed = Math.max(0, Math.min(4096, Number(speed) || 0));
    } else {
      this.speed = speed;
    }
    return this.speed;
  }

  toJSON() {
    return { tick: this.tick, speed: this.speed, running: this.running };
  }

  static fromJSON(data, cfg = WORLD_CONFIG) {
    const c = new SimClock(cfg);
    c.tick = data.tick ?? 0;
    c.speed = data.speed ?? 1;
    c.running = data.running ?? true;
    return c;
  }

  describe() {
    return {
      tick: this.tick,
      day: this.day,
      year: this.year,
      month: this.month + 1,
      dayOfYear: this.dayOfYear,
      season: this.season,
      seasonEs: SEASON_ES[this.season],
      hour: Number(this.hour.toFixed(2)),
      clock: `${String(Math.floor(this.hour)).padStart(2, '0')}:${String(this.minuteOfDay % 60).padStart(2, '0')}`,
      sunlight: Number(this.sunlight.toFixed(3)),
      speed: this.speed,
      running: this.running,
    };
  }
}
