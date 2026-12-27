// Memoria: hipocampo + neocorteza.
//
// Arquitectura de dos sistemas (McClelland, McNaughton & O'Reilly 1995):
//   · Hipocampo — aprendizaje rápido, episódico, patrón de lugar (place cells,
//     O'Keefe 1971). Permite recordar "dónde pasó qué" con una sola exposición.
//   · Neocorteza — aprendizaje lento, solapado, semántico. Extrae regularidades
//     del mundo y las generaliza.
// La consolidación ocurre durante el sueño por reproducción de episodios
// (replay, Wilson & McNaughton 1994): lo episódico se copia a lo semántico
// y el hipocampo se debilita (olvido dependiente del sueño).

import { clamp, clamp01 } from '../util/math.js';

const PLACE_FIELDS = 96;      // número de neuronas de lugar
const FIELD_WIDTH = 0.14;     // ancho relativo del campo de lugar

export class MemorySystem {
  constructor({ rng }) {
    this.rng = rng;
    this.places = [];
    // 96 campos de lugar repartidos en la rejilla del mundo (0..1 normalizado).
    for (let k = 0; k < PLACE_FIELDS; k++) {
      this.places.push({
        x: this.rng.next(), y: this.rng.next(),
        size: this.rng.range(0.6, 1.4) * FIELD_WIDTH,
      });
    }
    this.placeCode = new Float32Array(PLACE_FIELDS);

    // Memoria episódica: eventos con lugar, tiempo, estado interno y resultado.
    this.episodes = [];
    this.maxEpisodes = 400;

    // Memoria espacial: recursos encontrados. Es el "mapa cognitivo".
    this.resourceMap = new Map();   // clave "x,y" -> {x,y,kind,value,strength,lastTick}

    // Memoria semántica: asociaciones contexto → valor de acción aprendidas.
    this.semantic = new Map();      // clave -> {value, weight, n, tick}

    // Memoria de trabajo (corteza prefrontal): actividad persistente.
    this.working = [];
    this.maxWorking = 6;
    this.workingTick = 0;

    this.consolidations = 0;
    this.replays = 0;
  }

  // Código de lugar del hipocampo: actividad de campos gaussianos.
  encodePlace(wi, hi, nx, ny) {
    const px = wi > 0 ? nx / wi : 0;
    const py = hi > 0 ? ny / hi : 0;
    for (let k = 0; k < PLACE_FIELDS; k++) {
      const p = this.places[k];
      const dx = px - p.x;
      const dy = py - p.y;
      const d2 = dx * dx + dy * dy;
      this.placeCode[k] = Math.exp(-d2 / (2 * p.size * p.size));
    }
    return this.placeCode;
  }

  // Solapamiento de dos códigos de lugar (similitud de contexto espacial).
  static placeSimilarity(a, b) {
    if (!a || !b) return 0;
    let dot = 0, na = 0, nb = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      na += a[i] * a[i];
      nb += b[i] * b[i];
    }
    const den = Math.sqrt(na * nb);
    return den > 1e-6 ? dot / den : 0;
  }

  // Registra un episodio. La valencia decide si se consolida como "aumentar"
  // o "evitar": el hipocampo etiqueta, la amígdala modula.
  recordEpisode({ tick, x, y, kind, valence = 0, strength = 1, data = null }) {
    const ep = {
      tick, x, y, kind, valence: clamp(valence, -1, 1),
      strength: clamp(strength, 0, 2),
      place: this.placeCode.slice(),
      data,
    };
    this.episodes.push(ep);
    if (this.episodes.length > this.maxEpisodes) this.episodes.shift();
    return ep;
  }

  // Recupera episodios parecidos al lugar actual (recuperación dependiente de pistas).
  recallAt(x, y, kind = null, limit = 5) {
    const code = this.placeCode;
    const scored = [];
    for (const ep of this.episodes) {
      if (kind && ep.kind !== kind) continue;
      const sim = MemorySystem.placeSimilarity(code, ep.place);
      if (sim < 0.35) continue;
      scored.push({ ep, score: sim * (1 + Math.abs(ep.valence)) * ep.strength });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map((s) => s.ep);
  }

  // --- Mapa cognitivo de recursos -----------------------------------------

  rememberResource(kind, x, y, { value = 0.6, tick = 0, radius = 3 } = {}) {
    const cx = Math.round(x);
    const cy = Math.round(y);
    const key = `${cx},${cy}`;
    const prev = this.resourceMap.get(key);
    const strength = prev ? clamp01(prev.strength + 0.35) : 1;
    this.resourceMap.set(key, {
      x: cx, y: cy, kind,
      value: prev ? Math.max(prev.value, value) : value,
      strength, lastTick: tick,
    });
    // Difusión: se recuerda aproximadamente, no con precisión milimétrica.
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const k2 = `${cx + dx},${cy + dy}`;
        const p2 = this.resourceMap.get(k2);
        const v = (prev?.value ?? value) * 0.45;
        if (!p2 || p2.value < v) {
          this.resourceMap.set(k2, {
            x: cx + dx, y: cy + dy, kind, value: v,
            strength: strength * 0.5, lastTick: tick,
          });
        }
      }
    }
    void radius;
  }

  // Recupera el recurso más cercano recordado que merezca la pena.
  nearestResource(kind, x, y, { maxDist = 60, tick = 0 } = {}) {
    let best = null;
    let bestScore = Infinity;
    for (const r of this.resourceMap.values()) {
      if (r.kind !== kind) continue;
      const d = Math.hypot(r.x - x, r.y - y);
      if (d > maxDist) continue;
      // El recuerdo se degrada con el tiempo: el mundo cambia.
      const age = Math.max(0, tick - r.lastTick);
      const freshness = clamp01(1 - age / (1440 * 3));
      const score = d * (1 + (1 - r.strength * 0.5)) * (2 - freshness);
      if (score < bestScore) { bestScore = score; best = { ...r, distance: d, freshness }; }
    }
    return best;
  }

  forgetStale(tick, maxAgeTicks = 1440 * 2) {
    for (const [k, r] of this.resourceMap) {
      if (tick - r.lastTick > maxAgeTicks) this.resourceMap.delete(k);
    }
  }

  // --- Memoria semántica ---------------------------------------------------

  // Aprende el valor de una asociación (contexto → resultado).
  learnSemantic(key, value, alpha = 0.15) {
    const cur = this.semantic.get(key);
    if (!cur) {
      this.semantic.set(key, { value: clamp(value, -1, 1), weight: alpha, n: 1 });
      return;
    }
    cur.value = clamp(cur.value + alpha * (clamp(value, -1, 1) - cur.value), -1, 1);
    cur.weight = clamp01(cur.weight + 0.02);
    cur.n++;
  }

  readSemantic(key, fallback = 0) {
    const e = this.semantic.get(key);
    return e ? e.value * clamp01(0.4 + e.weight * 0.9) : fallback;
  }

  // --- Memoria de trabajo (prefrontal) -------------------------------------
  // Mantiene una meta activa durante varios ciclos; se desvanece si no se
  // refresca (actividad persistente dependiente de recurrencia).

  setGoal(goal, ttl = 30) {
    this.working.push({ goal, ttl, created: this.workingTick });
    if (this.working.length > this.maxWorking) this.working.shift();
    this.workingTick++;
    return goal;
  }

  currentGoal() {
    const now = this.workingTick;
    for (let i = this.working.length - 1; i >= 0; i--) {
      const g = this.working[i];
      g.ttl--;
      if (g.ttl <= 0) { this.working.splice(i, 1); continue; }
      return g.goal;
    }
    void now;
    return null;
  }

  clearGoal() {
    this.working.length = 0;
  }

  // --- Consolidación por reproducción (sueño) ------------------------------
  // Muestrea episodios, extrae su regularidad y la graba en la memoria
  // semántica. Los episodios reproducidos se debilitan: el hipocampo olvida.

  consolidate(steps = 24) {
    if (this.episodes.length === 0) return { replayed: 0 };
    let replayed = 0;
    for (let n = 0; n < steps; n++) {
      const ep = this.episodes[Math.floor(this.rng.next() * this.episodes.length)];
      if (!ep) continue;
      // La reproducción se sesga hacia lo emocionalmente relevante.
      const p = Math.pow(Math.abs(ep.valence), 1.2) + 0.25;
      if (!this.rng.chance(clamp01(p))) continue;
      if (ep.data?.semanticKey) {
        this.learnSemantic(ep.data.semanticKey, ep.valence, 0.08);
        replayed++;
      }
      // El olvido dependiente del sueño libera capacidad hipocampal.
      ep.strength *= 0.985;
    }
    // Poda de episodios ya consolidados.
    this.episodes = this.episodes.filter((e) => e.strength > 0.12);
    this.replays += replayed;
    this.consolidations++;
    return { replayed };
  }

  describe() {
    return {
      episodes: this.episodes.length,
      resourceMemories: this.resourceMap.size,
      semanticAssociations: this.semantic.size,
      consolidations: this.consolidations,
      replays: this.replays,
      workingGoal: this.working[this.working.length - 1]?.goal ?? null,
    };
  }

  toJSON() {
    return {
      episodes: this.episodes.slice(-120).map((e) => ({
        tick: e.tick, x: e.x, y: e.y, kind: e.kind,
        valence: e.valence, strength: e.strength, data: e.data,
      })),
      resourceMap: [...this.resourceMap.values()].map((r) => ({
        x: r.x, y: r.y, kind: r.kind, value: r.value,
        strength: r.strength, lastTick: r.lastTick,
      })),
      semantic: [...this.semantic.entries()],
      consolidations: this.consolidations,
      replays: this.replays,
    };
  }

  fromJSON(s) {
    if (!s) return;
    this.episodes = (s.episodes ?? []).map((e) => ({ ...e, place: null }));
    this.resourceMap = new Map((s.resourceMap ?? []).map((r) => [`${r.x},${r.y}`, r]));
    this.semantic = new Map(s.semantic ?? []);
    this.consolidations = s.consolidations ?? 0;
    this.replays = s.replays ?? 0;
  }
}
