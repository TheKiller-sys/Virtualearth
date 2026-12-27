// Cognición social: modelo del otro, atención conjunta, reciprocidad, empatía.
//
// No es una capa de "comportamiento social": es la capacidad de representar el
// estado mental de otro organismo y usarlo para decidir.
//
//   1. TEORÍA DE LA MENTE (Premack & Woodruff 1978): mantener una estimación
//      del estado del otro (qué necesita, qué está haciendo), actualizada por
//      lo que se le ve y se le oye. Es un modelo, no una lectura.
//   2. ATENCIÓN CONJUNTA: si el otro actúa sobre un objeto, ese objeto sube en
//      saliencia para mí (Tomasello). Es el mecanismo que ancla el lenguaje en
//      el mundo compartido: "eso que los dos miramos tiene nombre".
//   3. NEURONAS ESPEJO (di Pellegrino et al. 1992): ver al otro hacer A activa
//      en mí la representación de A. Hace que la imitación sea posible y que
//      el dolor ajeno se sienta como propio.
//   4. RECIPROCIDAD (Trivers 1971): llevar cuenta de lo que se da y se recibe.
//      El balance negativo empuja a acercarse; el positivo, a devolver.
//   5. APEGO (Bowlby; oxitocina): la proximidad y la interacción repetida
//      crean un vínculo. La separación prolongada se siente como carencia.
//   6. EMPATÍA: contagiarse del afecto ajeno (afecto compartido) y por tanto
//      sufrir su dolor y disfrutar su calma.

import { clamp, clamp01 } from '../util/math.js';

export const SOCIAL = {
  maxOthers: 12,
  familiarityGain: 0.08,
  trustGain: 0.12,
  decayPerDecision: 0.985,
  empathyGain: 0.25,
  bondGain: 0.05,
};

export class SocialCognition {
  constructor({ rng, selfId = null }) {
    this.rng = rng;
    this.selfId = selfId;
    this.others = new Map();   // id -> modelo del otro
    this.jointAttention = null; // { targetId, kind, since }
    this.giveCount = 0;
    this.takeCount = 0;
    this.lastUtterance = null;
    this.lastUtteranceSpeaker = null;
    this.empathicValence = 0;
    this.empathicArousal = 0;
    this.bond = 0;              // vínculo con el otro más familiar
    this.attachmentTarget = null;
    this.loneliness = 0;
    this.gazeFollows = 0;
    this.mirrorActivations = 0;
  }

  _entry(id) {
    let o = this.others.get(id);
    if (!o) {
      o = {
        id,
        valence: 0, arousal: 0,
        lastAction: null,
        actionAt: -Infinity,
        utterances: [],
        familiarity: 0.05,
        trust: 0.4,
        needGuess: null,
        lastSeen: null,
        distance: null,
        helpedMe: 0,
        IHelped: 0,
        heardCount: 0,
        seenCount: 0,
        mirror: 0,
      };
      this.others.set(id, o);
      if (this.others.size > SOCIAL.maxOthers) {
        // Se olvida al menos familiar.
        let weakest = null, low = Infinity;
        for (const [k, v] of this.others) if (v.familiarity < low) { low = v.familiarity; weakest = k; }
        if (weakest) this.others.delete(weakest);
      }
    }
    return o;
  }

  // Observa al otro: qué hace, a qué distancia está y cómo se le ve.
  observe({ id, distance = null, action = null, affect = null, tick = 0, sex = null } = {}) {
    if (!id || id === this.selfId) return null;
    const o = this._entry(id);
    o.distance = distance;
    o.lastSeen = tick;
    o.seenCount++;
    o.sex = sex ?? o.sex;

    if (action) {
      // Neuronas espejo: ver al otro hacer A prepara A en mi propia corteza.
      if (action !== o.lastAction) {
        o.mirror = clamp01(o.mirror + 0.35);
        this.mirrorActivations++;
      }
      o.lastAction = action;
      o.actionAt = tick;
    }
    if (affect) {
      o.valence = clamp(affect.valence ?? 0, -1, 1);
      o.arousal = clamp01(affect.arousal ?? 0);
    }

    // Familiaridad por exposición: la mera presencia repetida cuenta.
    const prox = distance === null ? 0 : clamp01(1 - distance / 24);
    o.familiarity = clamp01(o.familiarity + SOCIAL.familiarityGain * (0.25 + prox));
    o.mirror *= 0.9;

    return o;
  }

  // Oye hablar a otro. La palabra en sí la procesa el sistema de lenguaje; aquí
  // se registra quién habló y se sube la familiaridad y la atribución de mente.
  hearUtterance({ speakerId, text, tick = 0 }) {
    if (!speakerId || speakerId === this.selfId) return null;
    const o = this._entry(speakerId);
    o.utterances.push({ text, tick });
    if (o.utterances.length > 20) o.utterances.shift();
    o.heardCount++;
    o.familiarity = clamp01(o.familiarity + 0.04);
    // Hablarle a alguien es una señal de atención: sube la confianza un poco.
    o.trust = clamp01(o.trust + 0.03);
    this.lastUtterance = text;
    this.lastUtteranceSpeaker = speakerId;
    return o;
  }

  // Interacción directa con el otro (comercio, ayuda, agresión).
  interaction({ otherId, kind, tick = 0 }) {
    const o = this._entry(otherId);
    if (kind === 'help' || kind === 'give') {
      this.giveCount++;
      o.IHelped++;
      o.trust = clamp01(o.trust + SOCIAL.trustGain);
    } else if (kind === 'helped' || kind === 'received') {
      this.takeCount++;
      o.helpedMe++;
      o.trust = clamp01(o.trust + SOCIAL.trustGain * 1.3);
    } else if (kind === 'attack' || kind === 'threaten') {
      o.trust = clamp01(o.trust - 0.4);
      o.familiarity = clamp01(o.familiarity - 0.1);
    }
    void tick;
    return o;
  }

  // El otro está mirando o actuando sobre algo: atención conjunta.
  // Devuelve el objeto compartido (para que el lenguaje lo nombre).
  setJointAttention({ targetId, kind, tick = 0 }) {
    if (!targetId) { this.jointAttention = null; return null; }
    if (this.jointAttention?.targetId === targetId) return this.jointAttention;
    this.jointAttention = { targetId, kind, since: tick };
    this.gazeFollows++;
    return this.jointAttention;
  }

  // Estima qué necesita el otro a partir de lo que hace. Es inferencia, no
  // lectura de mente: si lo veo beber, tiene sed; si duerme, está cansado.
  inferNeed() {
    let best = null;
    for (const o of this.others.values()) {
      if (o.lastSeen === null) continue;
      const map = {
        drink: 'thirst', eat: 'hunger', forage: 'hunger', sleep: 'fatigue',
        rest: 'fatigue', flee: 'fear', attack: 'hunger', explore: 'curiosity',
        speak: 'social', approach: 'social', build: 'safety', craft: 'safety',
      };
      const need = map[o.lastAction] ?? null;
      if (!need) continue;
      if (!best || o.familiarity > best.familiarity) {
        best = { otherId: o.id, need, confidence: clamp01(0.35 + o.familiarity * 0.6), familiarity: o.familiarity };
      }
    }
    return best;
  }

  // Actualiza el estado empático y el vínculo con el organismo.
  //   ownValence, ownArousal: afecto propio antes de la empatía
  //   oxytocin: nivel del neuromodulador (lo aporta el sistema modulador)
  update({ ownValence = 0, ownArousal = 0, oxytocin = 0.3, tick = 0 } = {}) {
    let bestOther = null;
    let bestBond = -1;
    for (const o of this.others.values()) {
      if (o.lastSeen === null) continue;
      const recency = 1;
      const bond = o.familiarity * 0.6 + o.trust * 0.4 * recency;
      if (bond > bestBond) { bestBond = bond; bestOther = o; }
    }
    this.attachmentTarget = bestOther?.id ?? null;
    this.bond = clamp01(bestBond > 0 ? bestBond : 0);

    // Empatía: el afecto ajeno contagia. Cuanto más vínculo y oxitocina, más.
    const gain = SOCIAL.empathyGain * (0.3 + this.bond * 0.8) * (0.4 + oxytocin);
    if (bestOther) {
      this.empathicValence += (bestOther.valence - this.empathicValence) * clamp01(gain);
      this.empathicArousal += (bestOther.arousal - this.empathicArousal) * clamp01(gain * 0.8);
    } else {
      this.empathicValence *= 0.9;
      this.empathicArousal *= 0.9;
    }

    // Aislamiento: si nadie está cerca ni ha sido visto hace mucho, sube.
    const anyNear = [...this.others.values()].some((o) => o.distance !== null && o.distance < 20);
    if (anyNear) this.loneliness = clamp01(this.loneliness - 0.08);
    else this.loneliness = clamp01(this.loneliness + 0.02);

    // Decaimiento de los modelos no refrescados: sin contacto, el otro se
    // desdibuja (no se olvida, pero pesa menos).
    for (const o of this.others.values()) {
      if (o.lastSeen !== null && tick - o.lastSeen > 60) {
        o.familiarity *= SOCIAL.decayPerDecision;
      }
    }
    return this.loneliness;
  }

  // Empuje social: si el organismo está solo o quiere devolver algo, esto
  // empuja a acercarse. Es una señal, no una orden.
  approachDrive() {
    const rec = this.balance();
    return clamp01(this.loneliness * 0.9 + Math.max(0, -rec) * 0.5 + this.bond * 0.15);
  }

  // Balance recíproco: positivo si he recibido más de lo que he dado.
  balance() {
    return clamp((this.takeCount - this.giveCount) * 0.25, -1, 1);
  }

  // Empuje de la atención conjunta: sube la saliencia del objeto compartido.
  sharedFocus() {
    return this.jointAttention;
  }

  describe() {
    const list = [];
    for (const o of this.others.values()) {
      list.push({
        id: o.id,
        familiarity: Math.round(o.familiarity * 100) / 100,
        trust: Math.round(o.trust * 100) / 100,
        lastAction: o.lastAction,
        distance: o.distance === null ? null : Math.round(o.distance * 10) / 10,
        heard: o.heardCount,
        mirror: Math.round(o.mirror * 100) / 100,
      });
    }
    return {
      bonded: this.attachmentTarget,
      bond: Math.round(this.bond * 100) / 100,
      loneliness: Math.round(this.loneliness * 100) / 100,
      reciprocity: Math.round(this.balance() * 100) / 100,
      empathicValence: Math.round(this.empathicValence * 100) / 100,
      jointAttention: this.jointAttention,
      gazeFollows: this.gazeFollows,
      mirrorActivations: this.mirrorActivations,
      inferredNeed: this.inferNeed(),
      others: list,
    };
  }

  toJSON() {
    return {
      others: [...this.others.entries()],
      giveCount: this.giveCount,
      takeCount: this.takeCount,
      bond: this.bond,
      loneliness: this.loneliness,
    };
  }

  fromJSON(s) {
    if (!s) return;
    if (Array.isArray(s.others)) this.others = new Map(s.others);
    this.giveCount = s.giveCount ?? 0;
    this.takeCount = s.takeCount ?? 0;
    this.bond = s.bond ?? 0;
    this.loneliness = s.loneliness ?? 0;
  }
}
