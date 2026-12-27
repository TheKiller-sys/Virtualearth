// Lenguaje emergente. Sin LLM, sin corpus, sin tablas de gramática escritas.
//
// Modelo de doble ruta (Hickok & Poeppel 2007), que es el consenso actual en
// neurolingüística: el habla se procesa por dos vías separadas y paralelas.
//
//   VÍA DORSAL (área de Broca ↔ área de Wernicke, fascículo arqueado)
//       sonido → programa motor. Sirve para REPETIR e IMITAR. No entiende:
//       solo mapea forma fonológica a forma motora.
//
//   VÍA VENTRAL (giro temporal superior → temporal media → lóbulo temporal
//       anterior)
//       sonido → significado. Sirve para COMPRENDER. No sabe repetir.
//
// La imitación (dorsal) es el puente para compartir FORMAS; la comprensión
// (ventral) es el puente para compartir SIGNIFICADOS. Sin las dos, dos cerebros
// pueden hablar y no entenderse, o entenderse sin poder responderse.
//
// NIVELES DEL SISTEMA
//
//   1. FONOLOGÍA ARTICULATORIA. El inventario de fonemas son rasgos
//      articulatorios (lugar, modo, sonoridad; altura y posterioridad en las
//      vocales), según el modelo de MacNeilage (1998): el marco mandibular
//      abierto-cerrado produce la sílaba CV y de ahí salen todas las palabras.
//      Los errores al imitar son errores de UN rasgo: /p/→/b/ (sonoridad),
//      /t/→/k/ (lugar). Es la parafasia fonológica real, no ruido arbitrario.
//
//   2. BUCLE FONOLÓGICO (Baddeley & Hitch 1974). Un almacén con capacidad
//      limitada y decaimiento temporal que se refresca repitiendo en voz baja
//      (repaso subvocal). Sin este buffer una forma nueva no sobrevive lo
//      suficiente para ser segmentada y anclada. Es memoria de trabajo verbal.
//
//   3. SEGMENTACIÓN ESTADÍSTICA (Saffran, Aslin & Newport 1996). Las fronteras
//      entre palabras se detectan donde la probabilidad transicional cae. Los
//      bebés de 8 meses ya lo hacen; no hace falta diccionario previo.
//
//   4. RECONOCIMIENTO POR COHORTE (Marslen-Wilson 1987). Al oír una forma se
//      activan en paralelo todos los candidatos fonológicamente parecidos y la
//      frecuencia desempata. Reconocer no es igualar: es competir.
//
//   5. ANCLAJE SEMÁNTICO. El significado de una palabra es un vector de rasgos
//      corporales medibles (hambre, sed, frío, peligro, agua_allí...). No son
//      conceptos etiquetados: son estados del cuerpo.
//
//   6. ATENCIÓN CONJUNTA (Tomasello 1999). Si el otro me habla mientras los dos
//      miramos lo mismo, la palabra ancla al REFERENTE compartido, no a mi
//      estado interno. Es lo que convierte una palabra en nombre de algo.
//
//   7. EXCLUSIVIDAD MUTUA (Markman 1990) y MAPEO RÁPIDO (Carey & Bartlett 1978).
//      Un niño asume que dos palabras no significan lo mismo: si ya tengo una
//      para eso, la nueva significa otra cosa. Y basta una exposición para
//      formar una hipótesis. Aquí la segunda palabra se ancla al RESIDUO
//      (lo que la conocida no explica).
//
//   8. APRENDIZAJE TRANSITIVO ENTRE SITUACIONES (Yu & Smith 2007). El
//      significado no sale de una coincidencia suelta: cada exposición suma
//      evidencia y lo que es estable en TODAS las situaciones es el significado.
//      Se guarda la intersección, no la última ocurrencia.
//
//   9. CONSTRUCCIONES Y ESQUEMAS (Goldberg 1995; Tomasello 2003). Al principio
//      la gramática son pares sueltos de formas ("pina doke"). Cuando un hueco
//      del par lo ocupan varias formas distintas (variedad ≥ 2), ese hueco se
//      convierte en SLOT PRODUCTIVO: aparece un esquema "X doke" que permite
//      emitir y entender una combinación nunca oída. Es analogía, no regla.
//
//  10. CATEGORÍAS SINTÁCTICAS EMERGENTES (Clark 1993). Las palabras que sólo
//      aparecen en la primera posición forman una clase (operador); las que sólo
//      aparecen en la segunda forman otra (argumento). Nadie etiqueta "nombre"
//      o "verbo": la clase sale de la distribución.
//
//  11. COMPRENSIÓN COMPOSICIONAL. Al oír dos formas, el significado es la suma
//      saturada de las partes; si una es desconocida, se INFIERE por el residuo
//      (significado del par menos la parte conocida). Así se aprende una palabra
//      nueva dentro de un enunciado que ya se entiende a medias.
//
//  12. PRAGMÁTICA. Cada emisión tiene un acto de habla (Bates 1976): proto-
//      imperativo (pedir), proto-declarativo (informar/compartir), respuesta
//      (contestar turno). Y existe turn-taking: si me acaban de hablar, la
//      probabilidad de responder sube.
//
//  13. REFUERZO PRAGMÁTICO. La palabra que consigue un efecto útil se
//      fortalece. El lenguaje sobrevive porque sirve, no porque se parezca.
//
// ETAPAS DEL DESARROLLO (se avanzan por logro, no por reloj):
//   balbuceo → canónico (reduplicado) → una palabra → dos palabras → combinatorio
//
// NO hay modelo de lenguaje, ni estadística de corpus externo, ni vectorización
// de texto. Sólo cuerpo, oído, imitación, buffer de memoria y probabilidad.

import { clamp, clamp01 } from '../util/math.js';

// Rasgos corporales que forman el espacio semántico. Son medibles en el
// organismo; no son conceptos abstractos.
export const SEMANTIC_FEATURES = [
  'hambre', 'sed', 'fatiga', 'dolor', 'miedo', 'sueño',
  'comida_aqui', 'agua_aqui', 'comida_alli', 'agua_alli',
  'peligro', 'noche', 'frio', 'calor', 'otro_cerca', 'solo',
];

export const NF = SEMANTIC_FEATURES.length;

export const PHONOLOGY = {
  consonants: 'ptkmnslrbdg'.split(''),
  vowels: 'aeiou'.split(''),
  maxSyllablesPerWord: 3,
  // Capacidad del bucle fonológico en sílabas (Baddeley: ~7±2 ítems).
  loopCapacity: 7,
  // Decaimiento del buffer por minuto simulado: sin repaso se vacía en ~30 min.
  loopDecayPerMin: 0.06,
};

export const STAGES = ['babble', 'canonical', 'one_word', 'two_word', 'combinatorial'];

// Rasgos articulatorios. Son la razón de que los errores al imitar tengan
// sentido: se confunde lo que comparte rasgos, no lo que está cerca en el
// alfabeto.
export const PHONEMES = {
  p: { place: 'bilabial', manner: 'stop', voiced: 0 },
  b: { place: 'bilabial', manner: 'stop', voiced: 1 },
  t: { place: 'alveolar', manner: 'stop', voiced: 0 },
  d: { place: 'alveolar', manner: 'stop', voiced: 1 },
  k: { place: 'velar', manner: 'stop', voiced: 0 },
  g: { place: 'velar', manner: 'stop', voiced: 1 },
  m: { place: 'bilabial', manner: 'nasal', voiced: 1 },
  n: { place: 'alveolar', manner: 'nasal', voiced: 1 },
  s: { place: 'alveolar', manner: 'fricative', voiced: 0 },
  l: { place: 'alveolar', manner: 'liquid', voiced: 1 },
  r: { place: 'alveolar', manner: 'liquid', voiced: 1 },
  a: { place: 'open', manner: 'vowel', voiced: 1, height: 0, back: 0 },
  e: { place: 'mid', manner: 'vowel', voiced: 1, height: 1, back: 0 },
  i: { place: 'front', manner: 'vowel', voiced: 1, height: 2, back: 0 },
  o: { place: 'mid', manner: 'vowel', voiced: 1, height: 1, back: 1 },
  u: { place: 'back', manner: 'vowel', voiced: 1, height: 2, back: 1 },
};

const CONSONANT_SET = new Set(PHONOLOGY.consonants);

function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < NF; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const den = Math.sqrt(na * nb);
  return den > 1e-6 ? dot / den : 0;
}

function addVec(a, b, w = 1) {
  const out = new Float32Array(NF);
  for (let i = 0; i < NF; i++) out[i] = clamp01(a[i] + b[i] * w);
  return out;
}

// Distancia entre dos fonemas: 0 = iguales, 1 = un rasgo distinto, 2 = dos.
function phonemeDistance(a, b) {
  if (a === b) return 0;
  const fa = PHONEMES[a];
  const fb = PHONEMES[b];
  if (!fa || !fb) return 2;
  if (fa.manner === 'vowel' || fb.manner === 'vowel') {
    if (fa.manner !== fb.manner) return 2;   // vocal vs consonante: lejos
    let d = 0;
    if (fa.height !== fb.height) d++;
    if (fa.back !== fb.back) d++;
    return d;
  }
  let d = 0;
  if (fa.place !== fb.place) d++;
  if (fa.manner !== fb.manner) d++;
  if (fa.voiced !== fb.voiced) d++;
  return d;
}

// Distancia de edición sobre fonemas, normalizada. Es la medida de parecido
// fonológico que usa el reconocimiento por cohorte.
export function phonDistance(a, b) {
  const s = (a ?? '').toLowerCase();
  const t = (b ?? '').toLowerCase();
  if (!s.length && !t.length) return 0;
  if (!s.length || !t.length) return 1;
  const dp = [];
  for (let i = 0; i <= s.length; i++) dp.push(new Array(t.length + 1).fill(0));
  for (let i = 0; i <= s.length; i++) dp[i][0] = i;
  for (let j = 0; j <= t.length; j++) dp[0][j] = j;
  for (let i = 1; i <= s.length; i++) {
    for (let j = 1; j <= t.length; j++) {
      const cost = phonemeDistance(s[i - 1], t[j - 1]);
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
    }
  }
  return dp[s.length][t.length] / Math.max(s.length, t.length);
}

export function phonSimilarity(a, b) {
  return clamp01(1 - phonDistance(a, b));
}

// Divide una cadena en sílabas CV (consonante + vocal). La estructura silábica
// es auto-segmentable: cada vocal cierra una sílaba.
export function parseSyllables(text) {
  const out = [];
  if (typeof text !== 'string') return out;
  const s = text.toLowerCase().replace(/[^a-z]/g, '');
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    const v = s[i + 1];
    if (CONSONANT_SET.has(c) && v && 'aeiou'.includes(v)) {
      out.push(c + v);
      i += 2;
    } else {
      i += 1;
    }
  }
  return out;
}

export class LanguageSystem {
  constructor({ rng, persona, tick = 0 }) {
    this.rng = rng;
    this.persona = persona ?? {};
    this.bornTick = tick;

    // Vector semántico actual (estado del cuerpo ahora mismo).
    this.current = new Float32Array(NF);
    this.salience = 0;
    this.previous = new Float32Array(NF);

    // Referente en atención conjunta: si está puesto, la palabra que oigo
    // ancla a esto y no a mi estado interno.
    this.referent = null;
    this.referentLabel = null;
    this.jointAnchors = 0;

    // Lexicón: forma → entrada.
    this.lexicon = new Map();

    // Aprendizaje estadístico de fronteras entre sílabas.
    this.syllableCount = new Map();
    this.transition = new Map();
    this.backward = new Map();

    // Bucle fonológico (memoria de trabajo verbal).
    this.loop = [];              // [{syllable, ttl}]
    this.rehearsals = 0;
    this.loopOverflows = 0;

    // Repertorio articulatorio propio: qué fonemas uso y cuánto. Es el "acento"
    // que se refuerza con el uso (economía articulatoria).
    this.articulatory = new Map();
    for (const c of PHONOLOGY.consonants) this.articulatory.set(c, 0.2);
    for (const v of PHONOLOGY.vowels) this.articulatory.set(v, 0.2);

    // Construcciones (gramática emergente): pares ordenados de formas.
    // { a, b, count, strength, aFill: Map, bFill: Map }
    this.constructions = new Map();

    // Estadística de posición → categorías sintácticas emergentes.
    this.position = new Map();   // form -> { first: n, second: n }

    // Balbuceo y desarrollo.
    this.stage = 'babble';
    this.stageHistory = [{ stage: 'babble', tick, utterances: 0 }];
    this.babbles = 0;
    this.canonicalBabbles = 0;
    this.utterances = 0;
    this.heardUtterances = 0;
    this.invented = 0;
    this.imitations = 0;
    this.imitationSuccess = 0;
    this.comprehensionHits = 0;
    this.comprehensionTries = 0;
    this.composed = 0;
    this.repairs = 0;
    this.turns = 0;
    this.lastWord = null;
    this.lastHeard = null;
    this.lastUtterance = null;

    // Pragmática: turno y reparación.
    this.lastSpeakerTick = -Infinity;
    this.lastSpeakerId = null;
    this.pendingReply = 0;
    this.lastEmission = null;
    this.emissionRepaired = false;
  }

  // --- Etapas del desarrollo ------------------------------------------------

  // El avance de etapa depende de logros medibles, no del tiempo.
  updateStage(tick = 0) {
    const lex = this.lexicon.size;
    const strong = this.meanStrength();
    const imitAcc = this.imitations ? this.imitationSuccess / this.imitations : 0;
    const cons = this.constructions.size;
    const schemas = this.schemas().length;

    let stage = 'babble';
    if (lex >= 1 || this.canonicalBabbles >= 3) stage = 'canonical';
    if (lex >= 4 && strong >= 0.22) stage = 'one_word';
    if (lex >= 8 && cons >= 3 && imitAcc >= 0.3) stage = 'two_word';
    if (lex >= 14 && (cons >= 8 || schemas >= 2) && this.composed >= 4) stage = 'combinatorial';

    // No se retrocede de etapa: el desarrollo es acumulativo.
    const cur = STAGES.indexOf(this.stage);
    const next = STAGES.indexOf(stage);
    if (next > cur) {
      this.stage = stage;
      this.stageHistory.push({ stage, tick, utterances: this.utterances, lexicon: lex });
    }
    return this.stage;
  }

  get stageIndex() {
    return STAGES.indexOf(this.stage);
  }

  // --- Estado semántico ----------------------------------------------------

  setFeatures(map) {
    this.previous.set(this.current);
    let max = 0;
    for (let i = 0; i < NF; i++) {
      const v = clamp01(map[SEMANTIC_FEATURES[i]] ?? 0);
      this.current[i] = v;
      if (v > max) max = v;
    }
    this.salience = max;
    return this.current;
  }

  // El referente compartido (atención conjunta) es lo que ancla los NOMBRES.
  setReferent(features, label = null) {
    if (!features) { this.referent = null; this.referentLabel = null; return null; }
    const v = new Float32Array(NF);
    for (let i = 0; i < NF; i++) v[i] = clamp01(features[SEMANTIC_FEATURES[i]] ?? 0);
    this.referent = v;
    this.referentLabel = label;
    return v;
  }

  dominantFeature() {
    let bi = 0, bv = -1;
    for (let i = 0; i < NF; i++) {
      if (this.current[i] > bv) { bv = this.current[i]; bi = i; }
    }
    return { feature: SEMANTIC_FEATURES[bi], value: bv };
  }

  dominantOf(sem) {
    let bi = 0, bv = -1;
    for (let i = 0; i < NF; i++) {
      if (sem[i] > bv) { bv = sem[i]; bi = i; }
    }
    return SEMANTIC_FEATURES[bi];
  }

  // --- Fonología ------------------------------------------------------------

  // Elige un fonema sesgado por el repertorio propio (economía articulatoria).
  _pickPhoneme(list) {
    let sum = 0;
    for (const p of list) sum += (this.articulatory.get(p) ?? 0.2) + 0.05;
    let r = this.rng.next() * sum;
    for (const p of list) {
      r -= (this.articulatory.get(p) ?? 0.2) + 0.05;
      if (r <= 0) return p;
    }
    return list[list.length - 1];
  }

  randomSyllable() {
    const c = this._pickPhoneme(PHONOLOGY.consonants);
    const v = this._pickPhoneme(PHONOLOGY.vowels);
    this._touchPhoneme(c);
    this._touchPhoneme(v);
    return c + v;
  }

  _touchPhoneme(p) {
    this.articulatory.set(p, (this.articulatory.get(p) ?? 0.2) + 0.05);
    // Normaliza para que el repertorio no crezca sin control.
    let sum = 0;
    for (const v of this.articulatory.values()) sum += v;
    if (sum > 40) {
      for (const [k, v] of this.articulatory) this.articulatory.set(k, v * 0.92);
    }
  }

  randomWord(minSyl = 1, maxSyl = PHONOLOGY.maxSyllablesPerWord) {
    const n = minSyl + Math.floor(this.rng.next() * (maxSyl - minSyl + 1));
    let w = '';
    for (let i = 0; i < n; i++) w += this.randomSyllable();
    return w;
  }

  // Balbuceo reduplicado (canónico): el marco mandibular repite la misma
  // sílaba. Es la etapa que Oller documentó en todos los niños oyentes.
  canonicalBabble() {
    const s = this.randomSyllable();
    const w = s + s;
    this.babbles++;
    this.canonicalBabbles++;
    this.utterances++;
    this.lastWord = { form: w, matched: false, babble: true, canonical: true, similarity: 0 };
    return w;
  }

  // Balbuceo: producción sin significado. Fija el repertorio articulatorio y,
  // de paso, le enseña al cerebro a oírse a sí mismo.
  babble() {
    const w = this.randomWord(1, 2);
    this.babbles++;
    this.utterances++;
    this.lastWord = { form: w, matched: false, babble: true, similarity: 0 };
    return w;
  }

  // Error de articulación: al reproducir una forma, un fonema puede salir con
  // un rasgo cambiado. La probabilidad baja cuando la forma está bien anclada
  // (el programa motor se ha consolidado con el uso).
  distort(form, { rate = 0.18 } = {}) {
    if (rate <= 0 || this.rng.next() > rate) return form;
    const syl = parseSyllables(form);
    if (syl.length === 0) return form;
    const i = Math.floor(this.rng.next() * syl.length);
    const s = syl[i];
    let c = s[0];
    let v = s[1];
    if (this.rng.chance(0.6)) {
      const alts = PHONOLOGY.consonants.filter((p) => p !== c && phonemeDistance(c, p) === 1);
      if (alts.length) c = alts[Math.floor(this.rng.next() * alts.length)];
    } else {
      const alts = PHONOLOGY.vowels.filter((p) => p !== v && phonemeDistance(v, p) <= 1);
      if (alts.length) v = alts[Math.floor(this.rng.next() * alts.length)];
    }
    syl[i] = c + v;
    return syl.join('');
  }

  // --- Bucle fonológico -----------------------------------------------------

  // Empuja sílabas al buffer. Si se llena, las más viejas caen (capacidad
  // limitada: es la razón de que una palabra larga y nueva se pierda).
  loadLoop(syllables) {
    for (const s of syllables) {
      this.loop.push({ syllable: s, ttl: 1 });
    }
    while (this.loop.length > PHONOLOGY.loopCapacity) {
      this.loop.shift();
      this.loopOverflows++;
    }
    return this.loop.length;
  }

  // Repaso subvocal: refresca el buffer. Cuesta atención, pero mantiene viva
  // la forma nueva el tiempo suficiente para anclarla.
  rehearse() {
    if (this.loop.length === 0) return 0;
    for (const it of this.loop) it.ttl = 1;
    this.rehearsals++;
    return this.loop.length;
  }

  decayLoop(minutes = 1) {
    if (this.loop.length === 0) return;
    const d = PHONOLOGY.loopDecayPerMin * minutes;
    for (const it of this.loop) it.ttl -= d;
    this.loop = this.loop.filter((it) => it.ttl > 0);
  }

  loopSyllables() {
    return this.loop.map((it) => it.syllable);
  }

  // --- Reconocimiento -------------------------------------------------------

  // Cohorte: todos los candidatos fonológicamente parecidos a la forma oída.
  // No es igualdad de cadenas: es competición entre lo que ya conozco.
  cohort(form, minSim = 0.55) {
    const out = [];
    for (const e of this.lexicon.values()) {
      const sim = phonSimilarity(e.form, form);
      if (sim >= minSim) out.push({ entry: e, sim });
    }
    out.sort((a, b) => (b.sim * 0.7 + b.entry.strength * 0.3) - (a.sim * 0.7 + a.entry.strength * 0.3));
    return out;
  }

  // Busca la palabra cuyo significado se parece más al estado corporal actual.
  //
  // No basta el coseno: dos estados con la MISMA forma pero distinto rasgo
  // dominante (hambre=1 frente a agua_alli=1) dan coseno alto si el vector es
  // casi binario. Se usa afinidad ponderada (Jaccard sobre rasgos activos),
  // que castiga los rasgos presentes en el cuerpo y ausentes en la palabra.
  // Sin esto, una sola palabra recién inventada absorbía todos los estados y el
  // lexicón se quedaba en 1 término para siempre.
  bestMatch(threshold = 0.45, vec = null) {
    const v = vec ?? this.current;
    let best = null;
    let bestScore = -1;
    for (const e of this.lexicon.values()) {
      if (e.strength < 0.05) continue;
      const aff = this.affinity(e.sem, v);
      const score = aff * (0.6 + e.strength * 0.5);
      if (score > bestScore) { bestScore = score; best = { entry: e, sim: aff, score }; }
    }
    if (best && best.sim >= threshold) return best;
    return null;
  }

  // Afinidad ponderada entre dos vectores de rasgos: parecido global (coseno)
  // multiplicado por el acuerdo en los rasgos que están activos ahora.
  affinity(a, b) {
    let num = 0, den = 0;
    for (let i = 0; i < NF; i++) {
      const ai = a[i] ?? 0;
      const bi = b[i] ?? 0;
      num += Math.min(ai, bi);
      den += Math.max(ai, bi);
    }
    if (den < 1e-6) return 0;
    const jaccard = num / den;
    const cos = cosine(a, b);
    return clamp01(jaccard * 0.65 + cos * 0.35);
  }

  // --- Gramática emergente --------------------------------------------------

  // Un hueco de la construcción es productivo si lo han ocupado ≥2 formas
  // distintas: entonces es un SLOT (esquema), no un par congelado.
  static _fillVariety(map) {
    return map.size;
  }

  _countConstruction(a, b, tick = 0) {
    if (!a || !b || a === b) return;
    const key = `${a}>${b}`;
    const c = this.constructions.get(key) ?? {
      a, b, count: 0, strength: 0, aFill: new Map(), bFill: new Map(), born: tick,
    };
    c.count++;
    c.strength = clamp01(c.strength + 0.12);
    c.aFill.set(a, (c.aFill.get(a) ?? 0) + 1);
    c.bFill.set(b, (c.bFill.get(b) ?? 0) + 1);
    this.constructions.set(key, c);
  }

  // Esquemas productivos: construcciones con al menos un hueco variado.
  schemas() {
    const out = [];
    for (const c of this.constructions.values()) {
      if (c.count < 2) continue;
      const aVar = c.aFill.size;
      const bVar = c.bFill.size;
      if (aVar >= 2 || bVar >= 2) out.push({ key: `${c.a}>${c.b}`, c, aVar, bVar });
    }
    out.sort((x, y) => (y.aVar + y.bVar) - (x.aVar + x.bVar));
    return out;
  }

  // Categoría sintáctica emergente: ¿en qué posición aparece esta forma?
  categoryOf(form) {
    const p = this.position.get(form);
    if (!p) return 'unknown';
    if (p.first > p.second * 1.6) return 'operator';
    if (p.second > p.first * 1.6) return 'argument';
    return 'both';
  }

  // Elige la segunda forma de un enunciado: la que coocurre con la primera y
  // cuyo significado aporta algo distinto (el "modificador").
  bestCompanion(firstForm, selfVec) {
    let best = null;
    for (const c of this.constructions.values()) {
      if (c.count < 2) continue;
      let otherForm = null;
      if (c.a === firstForm) otherForm = c.b;
      else if (c.b === firstForm) otherForm = c.a;
      if (!otherForm) continue;
      const e = this.lexicon.get(otherForm);
      if (!e || e.strength < 0.1) continue;
      const sim = cosine(e.sem, selfVec);
      const score = c.strength * 0.6 + (1 - Math.abs(sim - 0.35)) * 0.6 + e.strength * 0.4;
      if (!best || score > best.score) best = { entry: e, score, construction: c };
    }
    return best;
  }

  // Rellena un slot productivo con la forma que mejor encaja ahora mismo.
  // Es analogía: "doke" ya apareció con varias formas delante, así que puedo
  // poner otra que signifique lo que siento ahora.
  _fillSlot(schema, vec) {
    const c = schema.c;
    // Si el hueco variable es el segundo, la parte fija es `a`.
    const slotIsSecond = schema.bVar >= 2 && schema.aVar < 2;
    const fixed = slotIsSecond ? c.a : c.b;
    const fixedEntry = this.lexicon.get(fixed);
    if (!fixedEntry) return null;

    // Significado que falta por expresar: lo que el estado tiene y el fijo no.
    const residual = new Float32Array(NF);
    for (let i = 0; i < NF; i++) residual[i] = clamp01(vec[i] - fixedEntry.sem[i] * 0.8);

    let best = null;
    for (const e of this.lexicon.values()) {
      if (e.form === fixed || e.strength < 0.12) continue;
      const sim = cosine(e.sem, residual);
      const cat = this.categoryOf(e.form);
      const catBonus = slotIsSecond
        ? (cat === 'argument' ? 0.25 : 0)
        : (cat === 'operator' ? 0.25 : 0);
      const score = sim + catBonus + e.strength * 0.2;
      if (!best || score > best.score) best = { entry: e, score };
    }
    if (!best || best.score < 0.25) return null;
    return slotIsSecond
      ? [fixed, best.entry]
      : [best.entry, fixed];
  }

  // Compone un enunciado de dos palabras. Semántica composicional: el
  // significado del par es la suma (con saturación), que es lo que permite
  // entender una combinación nunca oída antes.
  compose(tick = 0) {
    const match = this.bestMatch(0.5);
    if (!match) return null;

    // 1) Si hay un esquema productivo donde encaja la palabra principal,
    //    úsalo: es gramática generativa, no repetición.
    for (const sch of this.schemas()) {
      const c = sch.c;
      if (c.a !== match.entry.form && c.b !== match.entry.form) continue;
      const filled = this._fillSlot(sch, this.current);
      if (!filled) continue;
      const [first, second] = filled;
      const meaning = addVec(first.sem, second.sem, 0.85);
      this.utterances++;
      this.composed++;
      this._countConstruction(first.form, second.form, tick);
      this._bumpPosition(first.form, 0);
      this._bumpPosition(second.form, 1);
      const forms = [first.form, second.form];
      this.lastUtterance = { text: forms.join(' '), forms, meaning, composed: true, productive: true };
      this.lastWord = { form: first.form, matched: true, similarity: match.sim, composed: true };
      this.lastEmission = { form: forms.join(' '), composed: true, productive: true, tick };
      return { text: forms.join(' '), form: first.form, forms, matched: true, composed: true, productive: true, similarity: match.sim };
    }

    // 2) Si no hay esquema, un par ya visto.
    const first = match.entry;
    const second = this.bestCompanion(first.form, this.current);
    if (!second) return null;
    const meaning = addVec(first.sem, second.sem, 0.85);
    this.utterances++;
    this.composed++;
    const forms = [first.form, second.form];
    this._countConstruction(first.form, second.form, tick);
    this._bumpPosition(first.form, 0);
    this._bumpPosition(second.form, 1);
    this.lastUtterance = { text: forms.join(' '), forms, meaning, composed: true };
    this.lastWord = { form: first.form, matched: true, similarity: match.sim, composed: true };
    return { text: forms.join(' '), form: first.form, forms, matched: true, composed: true, similarity: match.sim };
  }

  // Yuxtaposición: dos palabras que nombran dos rasgos activos del estado, sin
  // construcción que las una todavía. Es el paso previo a la sintaxis: el par
  // se registra como coocurrencia y, al repetirse, se convierte en construcción
  // y después en esquema con slot (Tomasello: de "isla verbal" a esquema).
  juxtapose(tick = 0) {
    const a = this.bestMatch(0.45);
    if (!a) return null;
    // La segunda palabra nombra el rasgo siguiente del estado: se busca la que
    // mejor cubra lo que la primera deja sin decir.
    const residual = new Float32Array(NF);
    for (let i = 0; i < NF; i++) residual[i] = clamp01(this.current[i] - a.entry.sem[i] * 0.7);

    let second = null;
    let bestScore = 0;
    for (const e of this.lexicon.values()) {
      if (e.form === a.entry.form || e.strength < 0.08) continue;
      const aff = this.affinity(e.sem, residual);
      if (aff > bestScore) { bestScore = aff; second = e; }
    }
    if (!second || bestScore < 0.15) return null;

    this.utterances++;
    this.composed++;
    this._countConstruction(a.entry.form, second.form, tick);
    this._bumpPosition(a.entry.form, 0);
    this._bumpPosition(second.form, 1);
    const forms = [a.entry.form, second.form];
    const meaning = addVec(a.entry.sem, second.sem, 0.85);
    this.lastUtterance = { text: forms.join(' '), forms, meaning, composed: true, juxtaposed: true };
    this.lastWord = { form: a.entry.form, matched: true, similarity: a.sim, composed: true };
    this.lastEmission = { form: forms.join(' '), composed: true, juxtaposed: true, tick };
    return {
      text: forms.join(' '), form: a.entry.form, forms, matched: true,
      composed: true, juxtaposed: true, similarity: a.sim,
    };
  }

  _bumpPosition(form, pos) {
    const p = this.position.get(form) ?? { first: 0, second: 0 };
    if (pos === 0) p.first++; else p.second++;
    this.position.set(form, p);
  }

  // --- Producción -----------------------------------------------------------

  // Produce una palabra: si existe una que signifique lo que el cuerpo siente,
  // la dice; si no, la inventa y la ancla a su estado actual.
  produce(tick = 0) {
    this.updateStage(tick);

    // Turno: si me acaban de hablar, contesto (y la respuesta tiende a ser
    // más corta y más anclada al estado). La ventana es de tiempo simulado, no
    // de emisiones: con el contador solo, dos organismos que se oyen a menudo
    // quedaban siempre "respondiendo" y nunca combinaban palabras.
    const recentVoice = (tick - this.lastSpeakerTick) < 40;
    const answering = this.pendingReply > 0 && recentVoice;
    if (answering) {
      this.pendingReply--;
      this.turns++;
    } else if (!recentVoice) {
      this.pendingReply = 0;
    }

    // En etapa combinatoria, parte de las emisiones son de dos palabras.
    if (!answering && this.stageIndex >= STAGES.indexOf('two_word') && this.rng.chance(0.45)) {
      const composed = this.compose(tick);
      if (composed) return composed;
    }

    // En `one_word` ya se yuxtaponen dos palabras de vez en cuando: es la
    // combinación indiferenciada que precede a la sintaxis (Bloom; Tomasello).
    // Sin este paso las construcciones nunca se contaban (sólo se registraban
    // al OÍR un par) y el desarrollo quedaba congelado en una palabra.
    if (!answering && this.stageIndex >= STAGES.indexOf('one_word') && this.lexicon.size >= 2 && this.rng.chance(0.3)) {
      const juxta = this.juxtapose(tick);
      if (juxta) return juxta;
    }

    this.utterances++;
    // Solo hay balbuceo si no hay nada que decir (estado interno plano). Si la
    // etapa bloqueara la producción de palabras, el lexicón nunca crecería y el
    // cerebro quedaría preso en `babble` para siempre: la etapa se avanza por
    // logros, y esos logros exigen poder nombrar lo que se siente.
    if (this.salience < 0.35) {
      const w = this.stageIndex <= 1 ? this.canonicalBabble() : this.babble();
      this.lastEmission = { form: w, tick, babble: true };
      return { text: w, form: w, matched: false, babble: true, similarity: 0 };
    }

    const match = this.bestMatch(0.55);
    if (match) {
      const e = match.entry;
      e.produced++;
      e.lastTick = tick;
      e.strength = clamp01(e.strength + 0.04);
      this._hebbian(e, 0.06);
      // La palabra que se usa mucho se articula mejor: menos error motor.
      e.articulation = clamp01((e.articulation ?? 0) + 0.05);
      const said = this.distort(e.form, { rate: 0.22 * (1 - e.articulation) });
      this.lastWord = { form: e.form, matched: true, similarity: match.sim, babble: false };
      this.lastUtterance = { text: e.form, forms: [e.form], meaning: e.sem, composed: false };
      this.lastEmission = { form: said, canonical: e.form, tick };
      return { text: said, form: said, canonical: e.form, matched: true, similarity: match.sim, babble: false };
    }

    // Inventar: el organismo acuña una forma nueva para su estado actual.
    let form = this.randomWord(1, 2);
    let guard = 0;
    while (this.lexicon.has(form) && guard++ < 8) form = this.randomWord(1, 2);
    const e = this._createEntry(form, tick, { sem: this.current, strength: 0.55 });
    e.produced = 1;
    e.invented = true;
    this.invented++;
    this.lastWord = { form, matched: false, invented: true, similarity: 0, babble: false };
    this.lastUtterance = { text: form, forms: [form], meaning: e.sem, composed: false };
    this.lastEmission = { form, invented: true, tick };
    return { text: form, form, matched: false, invented: true, similarity: 0, babble: false };
  }

  _createEntry(form, tick, { sem = null, strength = 0.3 } = {}) {
    const syllables = parseSyllables(form);
    const entry = {
      form,
      syllables,
      sem: sem ? Float32Array.from(sem) : new Float32Array(NF),
      // Evidencia acumulada entre situaciones (Yu & Smith): intersección.
      evidence: new Float32Array(NF),
      exposures: 0,
      strength,
      produced: 0,
      heard: 0,
      born: tick,
      lastTick: tick,
      articulation: 0,
    };
    this.lexicon.set(form, entry);
    return entry;
  }

  // Hebbian: forma y estado se refuerzan mutuamente en las dimensiones activas.
  _hebbian(entry, eta = 0.12) {
    for (let i = 0; i < NF; i++) {
      const c = this.current[i];
      if (c > 0.25) entry.sem[i] = clamp01(entry.sem[i] + eta * (c - entry.sem[i]));
    }
  }

  // Refuerzo de una construcción: coocurrencia repetida de dos formas.
  reinforceConstruction(a, b, tick = 0) {
    this._countConstruction(a, b, tick);
  }

  // --- Audición -------------------------------------------------------------

  // Oye un enunciado: segmenta, reconoce por cohorte, comprende por la ruta
  // ventral y repite por la dorsal.
  hear(text, { tick = 0, speakerId = null } = {}) {
    if (!text || typeof text !== 'string') {
      return { syllables: [], words: [], form: null, understood: false, similarity: 0, chunks: 0 };
    }
    this.heardUtterances++;
    this.lastSpeakerTick = tick;
    this.lastSpeakerId = speakerId;
    // Turno: me han hablado → sube la probabilidad de contestar.
    this.pendingReply = 2;

    const syllables = parseSyllables(text);
    if (syllables.length === 0) {
      return { syllables: [], words: [], form: null, understood: false, similarity: 0, chunks: 0 };
    }

    // 1) El buffer fonológico recibe la secuencia; el repaso la mantiene viva.
    this.loadLoop(syllables);
    this.rehearse();

    // 2) Estadística de transiciones (hacia delante y hacia atrás).
    for (const s of syllables) {
      this.syllableCount.set(s, (this.syllableCount.get(s) ?? 0) + 1);
    }
    for (let i = 1; i < syllables.length; i++) {
      const key = `${syllables[i - 1]}>${syllables[i]}`;
      this.transition.set(key, (this.transition.get(key) ?? 0) + 1);
      const bkey = `${syllables[i]}<${syllables[i - 1]}`;
      this.backward.set(bkey, (this.backward.get(bkey) ?? 0) + 1);
    }

    // 3) Segmentación. Si la forma ENTERA ya está en el lexicón, no hay nada
    //    que segmentar: el reconocimiento es directo (palabra conocida).
    const whole = syllables.join('');
    let chunks;
    if (this.lexicon.has(whole)) chunks = [syllables];
    else chunks = this.segment(syllables);

    // 4) Por cada trozo: reconocer (cohorte) y comprender (ventral).
    let understood = false;
    let bestSim = 0;
    let mainForm = null;
    const words = [];
    for (const chunk of chunks) {
      const form = chunk.join('');
      const res = this.bindHeard(form, tick, speakerId);
      words.push(res);
      if (res.understood) understood = true;
      if (res.similarity > bestSim) bestSim = res.similarity;
      if (!mainForm || res.similarity > 0.001) mainForm = form;
    }

    // 5) Comprensión composicional: si son dos trozos y uno es desconocido,
    //    se infiere por el residuo del significado del par.
    if (chunks.length === 2) {
      const [w1, w2] = words;
      const e1 = this.lexicon.get(w1.form);
      const e2 = this.lexicon.get(w2.form);
      if (e1 && e2) {
        const pair = addVec(e1.sem, e2.sem, 0.85);
        this.lastHeard = { text, meaning: pair, composed: true };
      } else if (e1 || e2) {
        const known = e1 ?? e2;
        const unknownForm = e1 ? w2.form : w1.form;
        const unknown = this.lexicon.get(unknownForm);
        if (unknown && this.salience > 0.3) {
          const residual = new Float32Array(NF);
          for (let i = 0; i < NF; i++) residual[i] = clamp01(this.current[i] - known.sem[i] * 0.7);
          this._accumulateEvidence(unknown, residual);
        }
      }
      // Se registra la coocurrencia en ambos sentidos.
      if (w1.form && w2.form) {
        this._countConstruction(w1.form, w2.form, tick);
        this._bumpPosition(w1.form, 0);
        this._bumpPosition(w2.form, 1);
      }
    }

    // 6) Ruta dorsal: repetir. La imitación reproduce la forma con error motor.
    const echo = this.distort(whole, { rate: 0.16 });
    this.imitations++;
    const exact = echo === whole;
    const near = phonSimilarity(echo, whole) >= 0.8;
    if (near) this.imitationSuccess++;

    this.lastHeard = {
      ...(this.lastHeard ?? {}),
      text, tick, speakerId, understood, similarity: bestSim, echo, exact, near,
    };

    return {
      syllables, words, form: mainForm, understood, similarity: bestSim,
      chunks: chunks.length, echo, exact,
    };
  }

  // Segmenta una secuencia de sílabas: donde la probabilidad transicional cae
  // por debajo de la media, hay frontera de palabra (Saffran & Aslin).
  segment(syllables) {
    if (syllables.length <= 1) return syllables.length ? [syllables] : [];
    const tps = [];
    for (let i = 1; i < syllables.length; i++) {
      const a = syllables[i - 1];
      const b = syllables[i];
      const ab = this.transition.get(`${a}>${b}`) ?? 0;
      const ca = this.syllableCount.get(a) ?? 1;
      const fwd = ab / (ca || 1);
      // Probabilidad hacia atrás: si la secuencia es una unidad, también es
      // alta en ambos sentidos. Se usa la geométrica de las dos.
      const bb = this.backward.get(`${b}<${a}`) ?? 0;
      const cb = this.syllableCount.get(b) ?? 1;
      const bwd = bb / (cb || 1);
      tps.push(Math.sqrt(Math.max(0, fwd * bwd)));
    }
    let mean = 0;
    for (const t of tps) mean += t;
    mean /= (tps.length || 1);

    const chunks = [];
    let cur = [syllables[0]];
    for (let i = 1; i < syllables.length; i++) {
      const tp = tps[i - 1];
      const boundary = tp < mean * 0.6 && cur.length >= 1;
      if (boundary) {
        chunks.push(cur);
        cur = [syllables[i]];
      } else {
        cur.push(syllables[i]);
      }
    }
    chunks.push(cur);
    return chunks.filter((c) => c.length > 0);
  }

  // Suma evidencia entre situaciones: lo que es alto en TODAS las exposiciones
  // es el significado. Es aprendizaje transitivo (Yu & Smith 2007), no una
  // media que se contamina con el ruido de una sola vez.
  _accumulateEvidence(entry, vec) {
    entry.exposures++;
    for (let i = 0; i < NF; i++) {
      const v = vec[i];
      if (entry.exposures === 1) entry.evidence[i] = v;
      else entry.evidence[i] = clamp01(Math.min(entry.evidence[i], v) * 0.7 + entry.evidence[i] * 0.3);
    }
    // El significado converge a la evidencia estable.
    const w = clamp01(0.2 + entry.exposures * 0.1);
    for (let i = 0; i < NF; i++) {
      entry.sem[i] = clamp01(entry.sem[i] * (1 - w) + entry.evidence[i] * w);
    }
  }

  // Oye una forma y la ancla: si ya la conoce, la refuerza; si no, la asocia al
  // estado corporal actual (si hay estado saliente) o la guarda débil.
  bindHeard(form, tick = 0, speakerId = null) {
    if (!form) return { form: null, understood: false, similarity: 0 };

    // Reconocimiento por cohorte: ¿se parece a algo que ya conozco?
    let entry = this.lexicon.get(form);
    let recognized = false;
    if (!entry) {
      const co = this.cohort(form, 0.62);
      if (co.length > 0) {
        entry = co[0].entry;
        recognized = true;      // se oyó una variante de una palabra conocida
      }
    }

    if (!entry) {
      // Palabra nueva. ¿A qué ancla?
      //   a) al referente compartido si hay atención conjunta,
      //   b) al estado propio si es saliente,
      //   c) a nada (se guarda débil, sin significado).
      let anchor = null;
      let anchoredTo = 'none';
      if (this.referent && this.salience > 0.15) {
        anchor = this.referent;
        anchoredTo = 'joint';
        this.jointAnchors++;
      } else if (this.salience > 0.3) {
        anchor = this.current;
        anchoredTo = 'self';
      }
      // Exclusividad mutua: si ya tengo una palabra fuerte para esto, la nueva
      // no puede significar lo mismo. Se ancla al residuo.
      let sem = anchor ?? new Float32Array(NF);
      if (anchor) {
        const known = this.bestMatch(0.72, anchor);
        if (known && known.entry.form !== form) {
          const residual = new Float32Array(NF);
          for (let i = 0; i < NF; i++) residual[i] = clamp01(anchor[i] - known.entry.sem[i] * 0.85);
          sem = residual;
          anchoredTo = `${anchoredTo}:residual`;
        }
      }
      entry = this._createEntry(form, tick, { sem, strength: anchor ? 0.32 : 0.16 });
      entry.anchor = anchoredTo;
    } else if (recognized) {
      // Se oyó una variante: refuerza la forma canónica y anota la variante.
      entry.lastHeardForm = form;
    }

    entry.heard++;
    entry.lastTick = tick;
    entry.strength = clamp01(entry.strength + 0.05);
    this.comprehensionTries++;

    // Evidencia transitiva: si hay estado/referente, se suma.
    if (this.salience > 0.2) {
      this._accumulateEvidence(entry, this.referent ?? this.current);
    }

    const sim = cosine(entry.sem, this.current);
    const understood = sim >= 0.4;
    if (understood) {
      this.comprehensionHits++;
      this._hebbian(entry, 0.1);
    }
    entry.lastSpeaker = speakerId;
    return { form: entry.form, heardForm: form, understood, similarity: sim, strength: entry.strength, recognized };
  }

  // Refuerzo pragmático: la palabra que produjo un resultado útil se fortalece.
  reinforceWord(form, amount = 0.2) {
    const e = this.lexicon.get(form);
    if (!e) return;
    e.strength = clamp01(e.strength + clamp(amount, -0.3, 0.3));
  }

  // Reparación: si lo que dije no tuvo efecto, lo repito distinto (más fuerte,
  // o con otra palabra). Es la "negociación" del habla infantil.
  repair(tick = 0) {
    const last = this.lastEmission;
    if (!last) return null;
    this.repairs++;
    this.emissionRepaired = true;
    const e = this.lexicon.get(last.canonical ?? last.form);
    if (e) e.strength = clamp01(e.strength - 0.05);   // la forma que falló pesa menos
    const match = this.bestMatch(0.45, this.current);
    if (match && match.entry.form !== (last.canonical ?? last.form)) {
      const alt = match.entry;
      alt.produced++;
      this.lastEmission = { form: alt.form, repaired: true, tick };
      return { text: alt.form, form: alt.form, matched: true, similarity: match.sim, repaired: true };
    }
    return null;
  }

  // Vocabulario compartido con otro cerebro (mide convergencia real).
  sharedWith(otherLexicon) {
    if (!otherLexicon) return [];
    const shared = [];
    for (const [form, e] of this.lexicon) {
      const o = otherLexicon.get(form);
      if (!o) continue;
      const sim = cosine(e.sem, o.sem);
      if (sim > 0.35) shared.push({ form, similarity: sim });
    }
    shared.sort((a, b) => b.similarity - a.similarity);
    return shared;
  }

  vocabulary() {
    return [...this.lexicon.values()]
      .filter((e) => e.strength > 0.1)
      .sort((a, b) => b.strength - a.strength)
      .slice(0, 24)
      .map((e) => ({
        form: e.form,
        means: this.dominantOf(e.sem),
        strength: Math.round(e.strength * 100) / 100,
        produced: e.produced,
        heard: e.heard,
        exposures: e.exposures,
        anchor: e.anchor ?? 'self',
      }));
  }

  meanStrength() {
    let sum = 0, n = 0;
    for (const e of this.lexicon.values()) { sum += e.strength; n++; }
    return n ? sum / n : 0;
  }

  describe() {
    const imitAcc = this.imitations ? this.imitationSuccess / this.imitations : 0;
    const compAcc = this.comprehensionTries ? this.comprehensionHits / this.comprehensionTries : 0;
    const sch = this.schemas();
    let productive = 0;
    for (const s of sch) productive += s.c.count;
    return {
      stage: this.stage,
      stageIndex: this.stageIndex,
      lexiconSize: this.lexicon.size,
      invented: this.invented,
      utterances: this.utterances,
      composed: this.composed,
      productiveEmissions: productive,
      heardUtterances: this.heardUtterances,
      babbles: this.babbles,
      canonicalBabbles: this.canonicalBabbles,
      imitations: this.imitations,
      imitationAccuracy: Math.round(imitAcc * 1000) / 1000,
      comprehensionAccuracy: Math.round(compAcc * 1000) / 1000,
      constructions: this.constructions.size,
      schemas: sch.length,
      repairs: this.repairs,
      turns: this.turns,
      jointAnchors: this.jointAnchors,
      loop: { size: this.loop.length, rehearsals: this.rehearsals, overflows: this.loopOverflows },
      meanBindingStrength: Math.round(this.meanStrength() * 1000) / 1000,
      salience: Math.round(this.salience * 1000) / 1000,
      dominant: this.dominantFeature(),
      lastUtterance: this.lastUtterance?.text ?? null,
      vocabulary: this.vocabulary(),
      stageHistory: this.stageHistory,
    };
  }

  toJSON() {
    return {
      lexicon: [...this.lexicon.values()].map((e) => ({
        form: e.form, sem: Array.from(e.sem), strength: e.strength,
        produced: e.produced, heard: e.heard, born: e.born, lastTick: e.lastTick,
        evidence: Array.from(e.evidence ?? []), exposures: e.exposures ?? 0,
        articulation: e.articulation ?? 0, anchor: e.anchor ?? 'self',
      })),
      syllableCount: [...this.syllableCount.entries()],
      transition: [...this.transition.entries()],
      backward: [...this.backward.entries()],
      constructions: [...this.constructions.entries()].map(([k, c]) => [k, {
        a: c.a, b: c.b, count: c.count, strength: c.strength,
        aFill: [...(c.aFill ?? new Map()).entries()],
        bFill: [...(c.bFill ?? new Map()).entries()],
      }]),
      position: [...this.position.entries()],
      invented: this.invented,
      utterances: this.utterances,
      composed: this.composed,
      heardUtterances: this.heardUtterances,
      babbles: this.babbles,
      canonicalBabbles: this.canonicalBabbles,
      imitations: this.imitations,
      imitationSuccess: this.imitationSuccess,
      comprehensionHits: this.comprehensionHits,
      comprehensionTries: this.comprehensionTries,
      jointAnchors: this.jointAnchors,
      repairs: this.repairs,
      stage: this.stage,
      stageHistory: this.stageHistory,
    };
  }

  fromJSON(s) {
    if (!s) return;
    this.lexicon = new Map((s.lexicon ?? []).map((e) => [
      e.form,
      {
        form: e.form,
        syllables: parseSyllables(e.form),
        sem: Float32Array.from(e.sem ?? []),
        evidence: Float32Array.from(e.evidence ?? e.sem ?? []),
        exposures: e.exposures ?? 0,
        strength: e.strength ?? 0.3,
        produced: e.produced ?? 0,
        heard: e.heard ?? 0,
        born: e.born ?? 0,
        lastTick: e.lastTick ?? 0,
        articulation: e.articulation ?? 0,
        anchor: e.anchor ?? 'self',
      },
    ]));
    this.syllableCount = new Map(s.syllableCount ?? []);
    this.transition = new Map(s.transition ?? []);
    this.backward = new Map(s.backward ?? []);
    this.constructions = new Map((s.constructions ?? []).map(([k, c]) => [k, {
      ...c,
      aFill: new Map(c.aFill ?? []),
      bFill: new Map(c.bFill ?? []),
    }]));
    this.position = new Map(s.position ?? []);
    this.invented = s.invented ?? 0;
    this.utterances = s.utterances ?? 0;
    this.composed = s.composed ?? 0;
    this.heardUtterances = s.heardUtterances ?? 0;
    this.babbles = s.babbles ?? 0;
    this.canonicalBabbles = s.canonicalBabbles ?? 0;
    this.imitations = s.imitations ?? 0;
    this.imitationSuccess = s.imitationSuccess ?? 0;
    this.comprehensionHits = s.comprehensionHits ?? 0;
    this.comprehensionTries = s.comprehensionTries ?? 0;
    this.jointAnchors = s.jointAnchors ?? 0;
    this.repairs = s.repairs ?? 0;
    this.stage = s.stage ?? 'babble';
    this.stageHistory = s.stageHistory ?? [];
  }
}
