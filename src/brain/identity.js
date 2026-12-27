// Identidad: el yo que emerge de la propia conducta.
//
// Esto NO es una etiqueta puesta por el mundo. La persona es temperamento (un
// punto de ajuste de la química); la IDENTIDAD es lo que el organismo construye
// a partir de su propia historia. Dos cerebros con el mismo cuerpo y el mismo
// temperamento terminan con identidades distintas porque vivieron distinto.
//
// NIVELES DEL YO (Damasio 1999, "The Feeling of What Happens")
//
//   1. PROTO-YO (proto-self) — el mapa del estado interno del cuerpo momento a
//      momento. No es "yo pienso": es "mi cuerpo está así". Sin él no hay yo.
//
//   2. YO NUCLEAR (core self) — el yo del aquí y ahora, que existe cuando el
//      organismo modifica el mundo y detecta que la modificación fue SUYA.
//      Es la SENSACIÓN DE AGENCIA: comparar la orden motora con el efecto
//      observado (Frith & Blakemore). Si la intención y el efecto coinciden,
//      "lo hice yo". Si no, el cuerpo aprende que no controlaba eso.
//
//   3. YO AUTOBIOGRÁFICO (autobiographical self) — el yo con pasado. Aparece
//      cuando los episodios se integran en una HISTORIA con continuidad
//      temporal (Conway 2005, sistema de memoria del yo).
//
// CÓMO SE FORMA LA IDENTIDAD
//
//   · TEORÍA DE LA AUTOPERCEPCIÓN (Bem 1972): un organismo no nace sabiendo
//     cómo es — se observa actuar y de ahí se infiere. Si construye refugios,
//     "soy alguien que construye". Los rasgos son ESTADÍSTICA DE LA CONDUCTA
//     PROPIA, no una declaración.
//
//   · ESQUEMAS DEL YO (Markus 1977): el autoconcepto es una red de esquemas
//     ("soy sociable", "soy precavido"). Lo que encaja con un esquema se
//     procesa más rápido y se recuerda mejor: efecto de auto-referencia
//     (Rogers, Kuiper & Kirker 1977).
//
//   · IDENTIDAD NARRATIVA (McAdams 2001): la historia internalizada y
//     cambiante que da unidad y propósito. Tiene TEMAS: agencia (dominar el
//     entorno) y comunión (vincularse). Y SECUENCIAS DE REDENCIÓN: un
//     sufrimiento que condujo a algo mejor.
//
//   · AUTOESTIMA SOCIOMÉTRICA (Leary & Baumeister 2000): el yo no se evalúa en
//     el vacío; rastrea la aceptación del otro. Sube cuando se es recibido,
//     baja cuando se es rechazado.
//
//   · AUTOEFICACIA (Bandura 1977): no es intención, es la creencia derivada de
//     las propias experiencias de dominio. Se construye con éxitos repetidos y
//     se derriba con fracasos.
//
//   · POSIBLES YOS (Markus & Nurius 1986): lo que este organismo imagina que
//     puede llegar a ser. Sin ellos no hay dirección. Se derivan de los
//     impulsos que quedan sin saciar y de lo que ya se logró.
//
//   · AUTOVERIFICACIÓN (Swann 1983): las personas buscan información coherente
//     con su autoconcepto. Aquí: la identidad SESGA la acción hacia lo que
//     encaja con el yo, de forma proporcional a su confianza.
//
//   · RED POR DEFECTO (Raichle 2001): el yo se enciende cuando no hay tarea
//     externa — en reposo, esperando, durmiendo. No hay identidad sólida en un
//     organismo permanentemente ocupado: la narrativa necesita tiempo muerto.
//
//   · DISCREPANCIA DEL YO (Higgins 1987): la distancia entre el yo real y el
//     yo ideal se siente como tensión. Se mide y sube el impulso de cambio.
//
//   · DIFERENCIACIÓN YO-OTRO (Rochat 2003): distinguir que el otro es otro.
//     Se deriva de la cognición social; aquí se registra como un índice.

import { clamp, clamp01 } from '../util/math.js';

export const IDENTITY = {
  protoClasses: [
    // Núcleos temáticos del proto-yo. No son categorías de la conducta: son
    // continuidades del estado del cuerpo.
    'energia', 'hidratado', 'abrigado', 'tranquilo', 'sacio',
  ],
  // Rasgos que la identidad puede llegar a atribuirse. Se activan SOLO si la
  // conducta propia los supera por encima de la línea base del azar.
  traitKeys: [
    'agencia', 'sociabilidad', 'laboriosidad', 'cautela',
    'exploracion', 'curiosidad', 'autocuidado', 'persistencia',
  ],
  // Peso de la autoverificación: cuánto empuja la identidad a repetirse.
  verifyWeight: 0.11,
  // Cuántas acciones hacen falta antes de atribuirse un rasgo con confianza.
  traitMinObs: 24,
};

// La clase de rasgo que corresponde a cada acción. Es la base de la inferencia
// por autopercepción: el organismo cuenta lo que hace y de ahí sale el "cómo soy".
const ACTION_TRAITS = {
  build: { laboriosidad: 1.0, agencia: 0.7, persistencia: 0.5 },
  craft: { laboriosidad: 0.9, agencia: 0.6, persistencia: 0.4 },
  gather: { laboriosidad: 0.8, persistencia: 0.4 },
  forage: { laboriosidad: 0.6, autocuidado: 0.4 },
  pickup: { laboriosidad: 0.7, agencia: 0.4 },
  attack: { agencia: 1.0, cautela: -0.3 },
  flee: { cautela: 1.0 },
  leave_water: { cautela: 0.5, autocuidado: 0.6 },
  goto_comfort: { autocuidado: 0.8, cautela: 0.3 },
  drink: { autocuidado: 0.8 },
  eat: { autocuidado: 0.8 },
  sleep: { autocuidado: 0.7 },
  rest: { autocuidado: 0.5 },
  seek_shelter: { autocuidado: 0.7, cautela: 0.6 },
  explore: { exploracion: 1.0, curiosidad: 0.7 },
  goto_water: { autocuidado: 0.5, persistencia: 0.3 },
  goto_food: { autocuidado: 0.5, persistencia: 0.3 },
  approach: { sociabilidad: 1.0 },
  speak: { sociabilidad: 1.0, agencia: 0.2 },
  interact: { sociabilidad: 0.9 },
  reproduce: { sociabilidad: 0.8 },
  use: { agencia: 0.6, laboriosidad: 0.3 },
  wait: { persistencia: 0.2 },
  // Habilidades propias (programas motores compuestos por el organismo). El
  // autoconcepto las cuenta por su clase, no por su nombre.
  skill_shelter: { laboriosidad: 1.0, agencia: 0.8, persistencia: 0.7 },
  skill_warmth: { laboriosidad: 0.9, agencia: 0.7, persistencia: 0.6 },
  skill_hydration: { autocuidado: 0.9, persistencia: 0.5 },
  skill_nutrition: { autocuidado: 0.9, persistencia: 0.4 },
  skill_tools: { laboriosidad: 0.9, agencia: 0.7, curiosidad: 0.6 },
  skill_social: { sociabilidad: 0.9, agencia: 0.4 },
  skill_defense: { cautela: 0.8, agencia: 0.7 },
  skill_stockpile: { laboriosidad: 0.8, persistencia: 0.6 },
  skill_general: { curiosidad: 0.8, exploracion: 0.3 },
};

export class IdentitySystem {
  constructor({ rng, persona = {}, selfId = null, tick = 0 } = {}) {
    this.rng = rng;
    this.persona = persona;
    this.selfId = selfId;
    this.bornTick = tick;

    // --- 1. Proto-yo: mapa corporal continuo --------------------------------
    this.protoSelf = {
      energia: 0.5, hidratado: 0.5, abrigado: 0.5, tranquilo: 0.5, sacio: 0.5,
    };
    this.protoHistory = [];     // muestra para estabilidad
    this.protoContinuity = 1;   // 1 = cuerpo estable, 0 = cambio brusco

    // --- 2. Yo nuclear: agencia --------------------------------------------
    // Se compara la intención (utilidad esperada) con el efecto. Es el
    // comparador de la sensación de agencia.
    this.agency = 0.5;          // 0..1  "¿mis órdenes cambian el mundo?"
    this.agencySamples = 0;
    this.agencyHits = 0;
    this.commandsIssued = 0;
    this.commandsRejected = 0;
    this.rejectionRate = 0;
    this.recentRejections = [];

    // --- 3. Yo autobiográfico: la historia ---------------------------------
    this.chapters = [];         // capítulos: tramos con un tema dominante
    this.currentChapter = null;
    this.episodes = [];         // episodios auto-referentes, con valencia
    this.selfReferenceHits = 0;
    this.coherence = 0.5;       // 1 = historia con sentido, 0 = ruido
    this.redemptions = 0;       // secuencias de redención (McAdams)
    this._lastDip = null;

    // --- Autoconcepto: esquemas inferidos de la conducta --------------------
    this.observations = {};     // rasgo -> n observaciones
    this.traits = {};           // rasgo -> 0..1 (con línea base)
    for (const k of IDENTITY.traitKeys) {
      this.observations[k] = 0;
      this.traits[k] = 0;
    }
    this.actionCounts = {};
    this.selfConcept = new Map();   // "soy X" -> confianza
    this.selfConceptVersion = 0;

    // --- Autoeficacia por dominio ------------------------------------------
    this.efficacy = {};         // dominio -> { tries, wins }
    for (const d of ['agua', 'comida', 'cobijo', 'fabricar', 'social']) {
      this.efficacy[d] = { tries: 0, wins: 0 };
    }

    // --- Autoestima sociométrica -------------------------------------------
    this.selfEsteem = 0.5;
    this.acceptanceSignals = 0;
    this.rejectionSignals = 0;
    this.mirrorMoments = 0;     // veces que se "vio" reflejado en el otro

    // --- Posibles yos ------------------------------------------------------
    this.possibleSelves = [];   // [{ kind, strength, since }]
    this.idealSelf = { saciado: 0.5, seguro: 0.5, acompanado: 0.5, competente: 0.5 };
    this.selfDiscrepancy = 0;

    // --- Identidad narrativa: el relato -------------------------------------
    this.narrative = [];        // frases auto-generadas, en orden
    this.lastReflection = -Infinity;
    this.reflections = 0;
    this.dmnActivation = 0;
    this.selfName = null;       // se lo da a sí mismo, no el mundo
    this._nameCandidates = [];

    // --- Diferenciación yo-otro --------------------------------------------
    this.selfOtherDistinction = 0.4;
    this.otherModelsSeen = 0;

    // --- Envejecimiento del yo ---------------------------------------------
    this.maturity = 0;          // 0..1 con las horas vividas
    this.decisionsLived = 0;
  }

  // --- Actualización --------------------------------------------------------

  // Un instante de vida. Se llama tras cada decisión, con el resultado real.
  observe({
    tick = 0, drives = null, physiology = null, action = null,
    outcome = null, social = null, affect = null, language = null,
  } = {}) {
    this.decisionsLived++;

    // 1) Proto-yo a partir de la interocepción.
    if (drives) this._updateProtoSelf(drives, physiology);

    // 2) Agencia: ¿la orden produjo el efecto?
    if (action) {
      this.commandsIssued++;
      this.actionCounts[action] = (this.actionCounts[action] ?? 0) + 1;
      this._inferTraits(action);
      if (outcome) this._updateAgency(action, outcome, tick);
    }

    // 3) Autoestima: rastreo de aceptación (sociómetro).
    if (social) this._updateEsteem(social, language, tick);

    // 4) Episodio auto-referente: sólo se guarda lo que tiene carga o novedad
    //    (efecto de auto-referencia: lo relevante para el yo se consolida más).
    if (affect && action) this._maybeEpisode(tick, action, affect);

    // 5) Posibles yos y discrepancia.
    this._updatePossibleSelves(drives, tick);
    this._updateIdeal(drives);

    // 6) Coherencia narrativa.
    this._updateCoherence();

    // 7) Madurez: el yo se asienta con el tiempo vivido.
    this.maturity = clamp01(this.decisionsLived / 900);

    // 8) Red por defecto: el yo se enciende en reposo / espera / sueño.
    const idle = action === 'wait' || action === 'rest' || action === 'sleep';
    this.dmnActivation = clamp01(this.dmnActivation + (idle ? 0.12 : -0.06));

    // 9) Diferenciación yo-otro.
    if (social && social.others) {
      const n = social.others.length ?? 0;
      this.otherModelsSeen = Math.max(this.otherModelsSeen, n);
    }
    if (social && typeof social.loneliness === 'number') {
      this.selfOtherDistinction = clamp01(
        this.selfOtherDistinction * 0.98 + (0.35 + social.loneliness * 0.3) * 0.02,
      );
    }

    return this;
  }

  // El proto-yo se actualiza con el estado del cuerpo. No es opinión: es mapa.
  _updateProtoSelf(drives, physiology) {
    const d = drives;
    const prev = { ...this.protoSelf };
    this.protoSelf = {
      energia: clamp01(1 - (d.fatigue ?? 0)),
      hidratado: clamp01(1 - (d.thirst ?? 0)),
      abrigado: clamp01(1 - Math.max(d.cold ?? 0, (d.heat ?? 0) * 0.8)),
      tranquilo: clamp01(1 - Math.max(d.fear ?? 0, d.pain ?? 0)),
      sacio: clamp01(1 - (d.hunger ?? 0)),
    };
    // Continuidad: cuánto cambió el cuerpo entre decisiones. Un cuerpo estable
    // sostiene mejor un yo estable.
    let diff = 0;
    for (const k of IDENTITY.protoClasses) diff += Math.abs(this.protoSelf[k] - prev[k]);
    diff /= IDENTITY.protoClasses.length;
    this.protoContinuity = clamp01(this.protoContinuity * 0.9 + (1 - diff * 2) * 0.1);
    this.protoHistory.push(diff);
    if (this.protoHistory.length > 64) this.protoHistory.shift();

    if (physiology) {
      // La temperatura corporal y la consciencia afinan el "abrigado/tranquilo".
      const t = physiology.skinTemperatureC ?? 33;
      this.protoSelf.abrigado = clamp01(this.protoSelf.abrigado * 0.6 + clamp01((t - 30) / 7) * 0.4);
    }
  }

  // Agencia: la orden se aceptó y el estado se movió en la dirección prevista.
  // Un rechazo del mundo es, literalmente, descubrir que no se tiene control.
  _updateAgency(action, outcome, tick) {
    const ok = outcome.ok !== false;
    this.recentRejections.push(ok ? 0 : 1);
    if (this.recentRejections.length > 40) this.recentRejections.shift();
    let r = 0;
    for (const v of this.recentRejections) r += v;
    this.rejectionRate = r / (this.recentRejections.length || 1);

    this.agencySamples++;
    if (ok) this.agencyHits++;
    // Media exponencial: la sensación de agencia es fluida, no histórica.
    const target = ok ? 1 : 0;
    this.agency = clamp01(this.agency * 0.92 + target * 0.08);

    // Autoeficacia por dominio: el éxito alimenta la creencia de poder.
    const domain = this._domainOf(action);
    if (domain) {
      const e = this.efficacy[domain];
      e.tries++;
      if (ok) e.wins++;
    }

    // Secuencia de redención: un momento malo seguido de uno bueno.
    if (this._lastDip !== null && tick - this._lastDip.tick < 90 && ok) {
      // sólo cuenta si el último tramo fue realmente malo
      if (this._lastDip.valence <= -0.2 && this.agency > 0.45) {
        this.redemptions++;
        this._lastDip = null;
      }
    }
  }

  _domainOf(action) {
    switch (action) {
      case 'drink': case 'goto_water': return 'agua';
      case 'eat': case 'forage': case 'goto_food': case 'attack': return 'comida';
      case 'build': case 'seek_shelter': case 'goto_comfort': return 'cobijo';
      case 'craft': case 'gather': case 'pickup': return 'fabricar';
      case 'speak': case 'approach': case 'interact': case 'reproduce': return 'social';
      default: return null;
    }
  }

  // Autopercepción (Bem): cuenta lo que hace y atribuye rasgos sólo cuando la
  // evidencia supera lo que el azar produciría.
  _inferTraits(action) {
    const weights = ACTION_TRAITS[action];
    if (!weights) return;
    for (const [k, w] of Object.entries(weights)) {
      this.observations[k] = (this.observations[k] ?? 0) + Math.abs(w);
      const cur = this.traits[k] ?? 0;
      // Media exponencial hacia la conducta observada (w ∈ [-1,1]).
      const v = clamp01((w + 1) / 2);
      this.traits[k] = clamp01(cur * 0.94 + v * 0.06);
    }
  }

  // Autoestima sociométrica: el yo se mide contra la aceptación del otro.
  _updateEsteem(social, language, tick) {
    let signal = 0;
    if (social.bond > 0.35) signal += 0.3 * social.bond;
    if (social.reciprocity > 0) signal += 0.2;
    if (social.empathicValence > 0.15) signal += 0.2;
    if (social.loneliness > 0.5) signal -= 0.25;
    if (social.rejectedBy?.length) signal -= 0.3;

    if (signal > 0.05) this.acceptanceSignals++;
    if (signal < -0.05) this.rejectionSignals++;

    // Lenguaje: ser entendido es una señal de estar con el otro.
    if (language) {
      const hits = language.comprehensionHits ?? 0;
      const tries = language.comprehensionTries ?? 0;
      if (tries > 4 && hits / tries > 0.5) signal += 0.12;
      // Ser respondido: el otro reacciona a mi voz.
      if (language.pendingReply > 0) signal += 0.08;
    }

    this.selfEsteem = clamp01(this.selfEsteem * 0.96 + (0.5 + signal) * 0.04);

    // "Espejo": cuando el otro hace lo mismo que yo acabo de hacer, el yo se
    // reconoce en el otro (auto-reconocimiento especular).
    if (social.others) {
      for (const o of social.others) {
        if (o && o.lastAction && this.actionCounts[o.lastAction] > 0 && o.mirror > 0.3) {
          this.mirrorMoments++;
          break;
        }
      }
    }
    void tick;
  }

  // Episodios auto-referentes: se guardan los que tienen carga afectiva o son
  // novedad; el yo recuerda lo que le importó.
  _maybeEpisode(tick, action, affect) {
    const v = clamp(affect.valence ?? 0, -1, 1);
    const a = clamp01(affect.arousal ?? 0);
    if (Math.abs(v) < 0.15 && a < 0.5) return;
    this.episodes.push({
      tick, action, valence: Math.round(v * 100) / 100,
      arousal: Math.round(a * 100) / 100,
    });
    if (this.episodes.length > 96) this.episodes.shift();
    this.selfReferenceHits++;
    if (v <= -0.2) this._lastDip = { tick, valence: v };
  }

  // Posibles yos: lo que se imagina llegar a ser sale de lo que falta.
  _updatePossibleSelves(drives, tick) {
    const want = [];
    if ((drives.hunger ?? 0) > 0.4) want.push('saciado');
    if ((drives.cold ?? 0) > 0.3 || (drives.fear ?? 0) > 0.4) want.push('seguro');
    if ((drives.social ?? 0) > 0.4) want.push('acompanado');
    if (this.agency < 0.5) want.push('competente');

    // Los posibles yos decaen si dejan de estar motivados.
    for (const ps of this.possibleSelves) ps.strength *= 0.98;
    for (const kind of want) {
      const ex = this.possibleSelves.find((p) => p.kind === kind);
      if (ex) ex.strength = clamp01(ex.strength + 0.15);
      else this.possibleSelves.push({ kind, strength: 0.4, since: tick });
    }
    this.possibleSelves = this.possibleSelves.filter((p) => p.strength > 0.08);
    if (this.possibleSelves.length > 4) {
      this.possibleSelves.sort((a, b) => b.strength - a.strength);
      this.possibleSelves.length = 4;
    }
  }

  // Yo ideal (Higgins): aquello a lo que se aspira, formado por los impulsos
  // crónicamente insatisfechos.
  _updateIdeal(drives) {
    this.idealSelf.saciado = clamp01(this.idealSelf.saciado * 0.98 + (drives.hunger ?? 0) * 0.02 + 0.005);
    this.idealSelf.seguro = clamp01(this.idealSelf.seguro * 0.98 + Math.max(drives.cold ?? 0, drives.fear ?? 0) * 0.02 + 0.005);
    this.idealSelf.acompanado = clamp01(this.idealSelf.acompanado * 0.98 + (drives.social ?? 0) * 0.02 + 0.008);
    this.idealSelf.competente = clamp01(this.idealSelf.competente * 0.98 + (1 - this.agency) * 0.02 + 0.008);

    // Discrepancia: distancia entre el yo real y el ideal.
    const real = {
      saciado: this.protoSelf.sacio,
      seguro: this.protoSelf.tranquilo,
      acompanado: clamp01(1 - (this.lastLoneliness ?? 0.5)),
      competente: this.agency,
    };
    let d = 0;
    for (const k of Object.keys(this.idealSelf)) {
      d += Math.max(0, this.idealSelf[k] - (real[k] ?? 0.5));
    }
    this.selfDiscrepancy = clamp01(d / 4);
  }

  // Coherencia: ¿la historia se parece a algo? Se mide por concentración de
  // los temas y por estabilidad del autoconcepto.
  _updateCoherence() {
    const counts = {};
    let total = 0;
    for (const e of this.episodes) {
      const t = this._themeOf(e.action);
      if (!t) continue;
      counts[t] = (counts[t] ?? 0) + 1;
      total++;
    }
    if (total < 4) { this.coherence = clamp01(this.coherence * 0.99 + 0.02); return; }
    let max = 0;
    for (const k in counts) max = Math.max(max, counts[k]);
    const concentration = max / total;      // 0.3 = ruido; 1 = un solo tema
    const stability = 1 - clamp01(this.selfDiscrepancy * 1.4);
    this.coherence = clamp01(this.coherence * 0.9 + (concentration * 0.6 + stability * 0.4) * 0.1);
  }

  _themeOf(action) {
    if (['build', 'craft', 'gather', 'pickup', 'use'].includes(action)) return 'agencia';
    if (['speak', 'approach', 'interact', 'reproduce'].includes(action)) return 'comunion';
    if (['drink', 'eat', 'sleep', 'rest', 'goto_comfort', 'seek_shelter'].includes(action)) return 'supervivencia';
    if (['explore', 'wait'].includes(action)) return 'exploracion';
    if (['flee', 'leave_water', 'attack'].includes(action)) return 'defensa';
    return null;
  }

  // --- Consolidación (sueño / reposo) --------------------------------------

  // La narrativa se escribe cuando no hay tarea. Es la red por defecto en
  // acción: se repasan los episodios, se destilan esquemas y se produce una
  // frase que el organismo puede llegar a decirse a sí mismo.
  consolidate(tick = 0) {
    this.reflections++;
    this.dmnActivation = 1;

    // 1) Autoconcepto: los rasgos con evidencia suficiente se convierten en
    //    esquemas ("soy alguien que..."). Con menos evidencia no se afirma.
    let changed = false;
    for (const k of IDENTITY.traitKeys) {
      const n = this.observations[k] ?? 0;
      if (n < IDENTITY.traitMinObs) continue;
      const v = this.traits[k] ?? 0;
      // El rasgo se nombra si se aparta claramente del neutro (0.5).
      const conf = clamp01((Math.abs(v - 0.5) * 2) * clamp01(n / (IDENTITY.traitMinObs * 4)));
      if (conf > 0.12) {
        const key = `${v > 0.5 ? '' : 'no '}${k}`;
        const prev = this.selfConcept.get(key) ?? 0;
        // El esquema nace con la evidencia que lo sostiene y se asienta con el
        // tiempo. Un EMA desde 0 tardaba decenas de consolidaciones en cruzar
        // el umbral, así que el autoconcepto quedaba vacío aunque la conducta
        // ya fuera claramente sesgada.
        const next = clamp01(prev === 0 ? conf : prev * 0.82 + conf * 0.18);
        if (Math.abs(next - prev) > 0.01) changed = true;
        this.selfConcept.set(key, next);
      }
    }
    if (changed) this.selfConceptVersion++;

    // 2) Capítulos: tramos con un tema dominante. La historia se divide en
    //    épocas, no en días.
    const dominant = this.dominantTheme();
    if (!this.currentChapter || this.currentChapter.theme !== dominant) {
      if (this.currentChapter) {
        this.currentChapter.endedAt = tick;
        this.currentChapter = null;
      }
      if (dominant) {
        this.currentChapter = { theme: dominant, startedAt: tick, endedAt: null };
        this.chapters.push(this.currentChapter);
        if (this.chapters.length > 24) this.chapters.shift();
      }
    }

    // 3) Frase de identidad. Se construye, no se copia.
    const line = this.composeReflection(tick);
    if (line) {
      this.narrative.push(line);
      if (this.narrative.length > 32) this.narrative.shift();
    }

    // 4) Nombre propio: si nunca se ha llamado de sí mismo, se acuña del
    //    repertorio que oye o del que tiene. No viene del mundo.
    if (!this.selfName && this._nameCandidates.length >= 2) {
      this.selfName = this._nameCandidates[0];
    }

    // 5) Poda de episodios: el yo recuerda mejor lo intenso que lo plano.
    if (this.episodes.length > 48) {
      this.episodes.sort((a, b) => Math.abs(b.valence) * b.arousal - Math.abs(a.valence) * a.arousal);
      this.episodes.length = 32;
    }

    this.lastReflection = tick;
    return this.describe();
  }

  dominantTheme() {
    const counts = {};
    for (const e of this.episodes) {
      const t = this._themeOf(e.action);
      if (t) counts[t] = (counts[t] ?? 0) + 1;
    }
    let best = null, n = 0;
    for (const k in counts) if (counts[k] > n) { n = counts[k]; best = k; }
    return n >= 3 ? best : null;
  }

  // Frase que resume el estado del yo. Es una descripción, no una promesa.
  composeReflection(tick = 0) {
    const parts = [];
    const top = [...this.selfConcept.entries()]
      .filter(([, v]) => v > 0.25)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([k]) => k);
    if (top.length) parts.push(`soy ${top.join(' y ')}`);
    if (this.selfEsteem > 0.62) parts.push('el otro me tiene en cuenta');
    else if (this.selfEsteem < 0.38) parts.push('el otro no me mira');
    if (this.selfDiscrepancy > 0.35) parts.push('todavía no soy lo que quiero ser');
    if (this.redemptions > 0 && this.redemptions % 3 === 0) parts.push('salí de algo malo');
    if (this.agency < 0.4) parts.push('mis órdenes no sirven');
    if (parts.length === 0) return null;
    void tick;
    return parts.join('; ');
  }

  // --- Influencia sobre la decisión ----------------------------------------

  // Autoverificación: lo que encaja con el yo se prefiere. Es un sesgo pequeño
  // y proporcional a la confianza del rasgo, no una regla.
  biasFor(action) {
    const weights = ACTION_TRAITS[action];
    if (!weights) return 0;
    let bias = 0;
    for (const [k, w] of Object.entries(weights)) {
      const trait = this.traits[k] ?? 0.5;
      // Si el rasgo está por encima del neutro, la acción encaja; si por debajo,
      // choca con el yo.
      bias += (trait - 0.5) * 2 * w;
    }
    // La identidad pesa más cuanto más asentada está (madurez y coherencia).
    const strength = 0.4 + this.maturity * 0.6;
    return clamp(bias * IDENTITY.verifyWeight * strength * (0.5 + this.coherence * 0.5), -0.25, 0.25);
  }

  // Tensión por discrepancia: empuja a reducir la distancia entre el yo real y
  // el ideal. Se expone como un pequeño coste de la inacción.
  tension() {
    return clamp01(this.selfDiscrepancy * 0.8 + (this.dmnActivation > 0.7 ? 0.1 : 0));
  }

  // Registra una palabra que el organismo usó para referirse a sí mismo
  // (normalmente su nombre oído al otro).
  hearName(name) {
    if (!name) return;
    if (this._nameCandidates.includes(name)) return;
    this._nameCandidates.push(name);
    if (this._nameCandidates.length > 4) this._nameCandidates.shift();
    if (!this.selfName) this.selfName = name;
  }

  // --- Lectura -------------------------------------------------------------

  describe() {
    const traits = {};
    for (const k of IDENTITY.traitKeys) {
      const v = this.traits[k] ?? 0;
      const n = this.observations[k] ?? 0;
      if (n >= IDENTITY.traitMinObs) traits[k] = Math.round(v * 100) / 100;
    }
    const concept = {};
    for (const [k, v] of this.selfConcept) {
      if (v > 0.12) concept[k] = Math.round(v * 100) / 100;
    }
    const eff = {};
    for (const d in this.efficacy) {
      const e = this.efficacy[d];
      eff[d] = e.tries ? Math.round((e.wins / e.tries) * 100) / 100 : null;
    }
    return {
      protoSelf: Object.fromEntries(
        Object.entries(this.protoSelf).map(([k, v]) => [k, Math.round(v * 100) / 100]),
      ),
      protoContinuity: Math.round(this.protoContinuity * 100) / 100,
      agency: Math.round(this.agency * 100) / 100,
      rejectionRate: Math.round(this.rejectionRate * 100) / 100,
      commandsIssued: this.commandsIssued,
      selfEsteem: Math.round(this.selfEsteem * 100) / 100,
      coherence: Math.round(this.coherence * 100) / 100,
      maturity: Math.round(this.maturity * 100) / 100,
      selfDiscrepancy: Math.round(this.selfDiscrepancy * 100) / 100,
      selfOtherDistinction: Math.round(this.selfOtherDistinction * 100) / 100,
      traits,
      selfConcept: concept,
      efficacy: eff,
      possibleSelves: this.possibleSelves.map((p) => ({ kind: p.kind, strength: Math.round(p.strength * 100) / 100 })),
      idealSelf: Object.fromEntries(
        Object.entries(this.idealSelf).map(([k, v]) => [k, Math.round(v * 100) / 100]),
      ),
      chapters: this.chapters.map((c) => ({ theme: c.theme, startedAt: c.startedAt, endedAt: c.endedAt })),
      currentChapter: this.currentChapter?.theme ?? null,
      redemptions: this.redemptions,
      mirrorMoments: this.mirrorMoments,
      selfName: this.selfName,
      dmnActivation: Math.round(this.dmnActivation * 100) / 100,
      reflections: this.reflections,
      narrative: this.narrative.slice(-4),
      episodes: this.episodes.length,
    };
  }

  toJSON() {
    return {
      protoSelf: this.protoSelf,
      protoContinuity: this.protoContinuity,
      agency: this.agency,
      agencySamples: this.agencySamples,
      agencyHits: this.agencyHits,
      commandsIssued: this.commandsIssued,
      observations: this.observations,
      traits: this.traits,
      actionCounts: this.actionCounts,
      selfConcept: [...this.selfConcept.entries()],
      efficacy: this.efficacy,
      selfEsteem: this.selfEsteem,
      acceptanceSignals: this.acceptanceSignals,
      rejectionSignals: this.rejectionSignals,
      mirrorMoments: this.mirrorMoments,
      possibleSelves: this.possibleSelves,
      idealSelf: this.idealSelf,
      selfDiscrepancy: this.selfDiscrepancy,
      narrative: this.narrative,
      reflections: this.reflections,
      selfName: this.selfName,
      chapters: this.chapters,
      episodes: this.episodes,
      redemptions: this.redemptions,
      coherence: this.coherence,
      selfOtherDistinction: this.selfOtherDistinction,
      decisionsLived: this.decisionsLived,
      maturity: this.maturity,
    };
  }

  fromJSON(s) {
    if (!s) return;
    this.protoSelf = s.protoSelf ?? this.protoSelf;
    this.protoContinuity = s.protoContinuity ?? this.protoContinuity;
    this.agency = s.agency ?? this.agency;
    this.agencySamples = s.agencySamples ?? 0;
    this.agencyHits = s.agencyHits ?? 0;
    this.commandsIssued = s.commandsIssued ?? 0;
    this.observations = s.observations ?? this.observations;
    this.traits = s.traits ?? this.traits;
    this.actionCounts = s.actionCounts ?? {};
    this.selfConcept = new Map(s.selfConcept ?? []);
    this.efficacy = s.efficacy ?? this.efficacy;
    this.selfEsteem = s.selfEsteem ?? this.selfEsteem;
    this.acceptanceSignals = s.acceptanceSignals ?? 0;
    this.rejectionSignals = s.rejectionSignals ?? 0;
    this.mirrorMoments = s.mirrorMoments ?? 0;
    this.possibleSelves = s.possibleSelves ?? [];
    this.idealSelf = s.idealSelf ?? this.idealSelf;
    this.selfDiscrepancy = s.selfDiscrepancy ?? this.selfDiscrepancy;
    this.narrative = s.narrative ?? [];
    this.reflections = s.reflections ?? 0;
    this.selfName = s.selfName ?? null;
    this.chapters = s.chapters ?? [];
    this.episodes = s.episodes ?? [];
    this.redemptions = s.redemptions ?? 0;
    this.coherence = s.coherence ?? this.coherence;
    this.selfOtherDistinction = s.selfOtherDistinction ?? this.selfOtherDistinction;
    this.decisionsLived = s.decisionsLived ?? 0;
    this.maturity = s.maturity ?? 0;
  }
}
