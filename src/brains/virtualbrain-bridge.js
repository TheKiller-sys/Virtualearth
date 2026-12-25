import { PERSONAS, buildSystemPrompt, personaFor } from './personas.js';
import { SERVER_MSG } from './protocol.js';

// Puente entre Digital Earth y VirtualBrain (cerebro-digital-v4).
//
// El puente NO es un cerebro: es el cable. Se registra ante BrainRegistry como
// si fuera un cerebro externo (mismo camino validado que un cliente WebSocket),
// recibe la percepción del organismo, la convierte en un informe corporal en
// español, se la manda a VirtualBrain por HTTP y traduce su respuesta JSON en
// una orden que Digital Earth valida y ejecuta.
//
// Cada organismo tiene su propia sesión de VirtualBrain (x-session-id), su
// propia persona (sexo, carácter, prioridades) y su propia memoria.

const ACTION_KEYS = ['action', 'kind', 'type'];

export function extractJsonObject(text) {
  if (typeof text !== 'string') return null;
  // Quita fences de markdown si el modelo las añade.
  const clean = text.replace(/```(?:json)?/gi, ' ').trim();

  for (let start = clean.indexOf('{'); start >= 0; start = clean.indexOf('{', start + 1)) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < clean.length; i++) {
      const ch = clean[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') { inString = true; continue; }
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          const candidate = clean.slice(start, i + 1);
          try {
            const parsed = JSON.parse(candidate);
            if (parsed && typeof parsed === 'object' && ACTION_KEYS.some((k) => k in parsed)) return parsed;
          } catch {
            // bloque inválido: probamos con el siguiente '{'
          }
          break;
        }
      }
    }
  }
  return null;
}

// Direcciones en palabras -> vector unitario. El eje Y crece hacia el sur.
const DIRECTIONS = {
  north: [0, -1], norte: [0, -1], n: [0, -1], arriba: [0, -1],
  south: [0, 1], sur: [0, 1], s: [0, 1], abajo: [0, 1],
  east: [1, 0], este: [1, 0], e: [1, 0], derecha: [1, 0],
  west: [-1, 0], oeste: [-1, 0], w: [-1, 0], izquierda: [-1, 0],
  northeast: [0.7071, -0.7071], noreste: [0.7071, -0.7071], ne: [0.7071, -0.7071],
  northwest: [-0.7071, -0.7071], noroeste: [-0.7071, -0.7071], no: [-0.7071, -0.7071],
  southeast: [0.7071, 0.7071], sureste: [0.7071, 0.7071], se: [0.7071, 0.7071],
  southwest: [-0.7071, 0.7071], suroeste: [-0.7071, 0.7071], so: [-0.7071, 0.7071],
};

// Rumbo en grados (0 = este, 90 = sur) -> vector.
function vectorFromBearing(deg) {
  const rad = (Number(deg) * Math.PI) / 180;
  return [Math.cos(rad), Math.sin(rad)];
}

function directionVector(raw) {
  const word = raw.direction ?? raw.dir ?? raw.heading ?? raw.rumbo ?? raw.direccion;
  if (typeof word === 'string') {
    const v = DIRECTIONS[word.toLowerCase().trim()];
    if (v) return v;
  }
  for (const key of ['bearing', 'bearing_deg', 'angle', 'angulo', 'angle_deg']) {
    if (raw[key] !== undefined && Number.isFinite(Number(raw[key]))) return vectorFromBearing(raw[key]);
  }
  return null;
}

// El cerebro suele hablar en metros; el cuerpo se mueve en metros por minuto.
const WALK_METERS_PER_MINUTE = 84; // ~1,4 m/s a paso normal

// Convierte la acción que escribe el cerebro en una orden del protocolo.
// Acepta tanto el vocabulario documentado como las variantes naturales que el
// cerebro produce por su cuenta ("walk", "grab", "talk", direction, distance_m).
export function toBrainCommand(raw, ctx = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const kindRaw = String(raw.action ?? raw.kind ?? raw.type ?? '').toLowerCase().trim();
  if (!kindRaw) return null;
  const kind = kindRaw.replace(/[\s-]+/g, '_');

  const minutes = (v, def) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(1, Math.min(240, Math.round(n))) : def;
  };

  // --- Movimiento -----------------------------------------------------------
  if (['move', 'walk', 'go', 'run', 'step', 'caminar', 'avanzar', 'mover', 'moverme', 'ir', 'correr'].includes(kind)) {
    let dx = Number(raw.dx);
    let dy = Number(raw.dy);
    if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) {
      const v = directionVector(raw);
      if (v) {
        [dx, dy] = v;
      } else {
        // El cerebro dio una celda destino en vez de una dirección.
        const cell = raw.target_cell ?? raw.targetCell ?? raw.target_position ?? raw.target ?? raw.to ?? null;
        const self = ctx.selfPosition?.();
        // La celda destino puede venir como texto: "(96,124)".
        if (typeof cell === 'string' && self) {
          const mm = cell.match(/\(?\s*(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)\s*\)?/);
          if (mm) {
            const gx = Number(mm[1]) - self.x;
            const gy = Number(mm[2]) - self.y;
            if (gx === 0 && gy === 0) return null;
            const mins = Math.max(1, Math.round((Math.hypot(gx, gy) * (ctx.metersPerTile ?? 4)) / WALK_METERS_PER_MINUTE));
            return { kind: 'move', dx: gx, dy: gy, minutes: minutes(raw.minutes ?? raw.minutos ?? mins, 5) };
          }
        }
        if (cell && typeof cell === 'object' && Number.isFinite(Number(cell.x)) && Number.isFinite(Number(cell.y)) && self) {
          dx = Number(cell.x) - self.x;
          dy = Number(cell.y) - self.y;
          if (dx === 0 && dy === 0) return null;
          // La distancia a la celda destino marca cuántos minutos camina.
          const distTiles = Math.hypot(dx, dy);
          const mins = Math.max(1, Math.round((distTiles * (ctx.metersPerTile ?? 4)) / WALK_METERS_PER_MINUTE));
          return { kind: 'move', dx, dy, minutes: minutes(raw.minutes ?? raw.minutos ?? mins, 5) };
        }
        return null;
      }
    }
    // Minutos: si el cerebro dio distancia en metros, se convierte a tiempo.
    let mins = raw.minutes ?? raw.minutos;
    if (mins === undefined) {
      const dist = Number(raw.distance_m ?? raw.distanceMeters ?? raw.distance ?? raw.distancia);
      mins = Number.isFinite(dist) && dist > 0
        ? Math.max(1, Math.round(dist / WALK_METERS_PER_MINUTE * (raw.speed === 'rapido' ? 0.6 : 1)))
        : 5;
    }
    return { kind: 'move', dx, dy, minutes: minutes(mins, 5) };
  }

  // --- Giros ---------------------------------------------------------------
  if (['turn', 'girar', 'turn_to', 'mirar', 'face'].includes(kind)) {
    const v = directionVector(raw);
    if (!v) return null;
    return { kind: 'turn', angle: Math.round((Math.atan2(v[1], v[0]) * 180) / Math.PI) };
  }

  // --- Ingesta -------------------------------------------------------------
  if (['drink', 'beber', 'tomar', 'hydrate', 'hidratarse', 'hidratar'].includes(kind)) return { kind: 'drink' };
  if (['eat', 'eat_item', 'eatitem', 'comer', 'feed', 'alimentarse'].includes(kind)) {
    const item = raw.item ?? raw.itemId ?? raw.food ?? raw.alimento;
    return item ? { kind: 'eat', item: String(item) } : { kind: 'eat' };
  }

  // --- Recolección ---------------------------------------------------------
  if (['gather', 'grab', 'grasp', 'pickup', 'pick_up', 'take', 'harvest', 'recolectar', 'recoger', 'agarrar', 'coger', 'tomar_objeto', 'collect'].includes(kind)) {
    let x = Number(raw.x);
    let y = Number(raw.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      // El cerebro nombró un objetivo ("plant PINE") en vez de dar coordenadas.
      const resolved = ctx.resolveTarget?.(raw.target ?? raw.objetivo ?? raw.species ?? raw.name);
      if (!resolved) return null;
      x = resolved.x;
      y = resolved.y;
    }
    return { kind: 'gather', x, y };
  }

  // --- Fabricación y construcción -------------------------------------------
  if (['craft', 'fabricar', 'make', 'construir_herramienta'].includes(kind)) {
    // El cerebro puede escribir la receta en recipe, receta, item, target o en
    // params. Si no existe, Digital Earth responde "unknown recipe" y aprende.
    const recipe = raw.recipe ?? raw.receta ?? raw.item
      ?? raw.target ?? raw.params?.recipe ?? raw.params?.item ?? raw.params?.material;
    return recipe ? { kind: 'craft', recipe: String(recipe) } : null;
  }
  if (['build', 'construir', 'place', 'colocar', 'edificar'].includes(kind)) {
    const blueprint = raw.blueprint ?? raw.plano ?? raw.structure ?? raw.estructura
      ?? raw.building ?? raw.recipe ?? raw.target_blueprint;
    let x = Number(raw.x);
    let y = Number(raw.y);
    if (!blueprint) return null;
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      // La celda puede venir como texto: "(93,124)".
      const rawCell = raw.target_cell ?? raw.target ?? raw.position ?? null;
      const mm = typeof rawCell === 'string'
        ? rawCell.match(/\(?\s*(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)\s*\)?/)
        : null;
      if (mm) {
        x = Number(mm[1]); y = Number(mm[2]);
      } else {
        const at = ctx.selfPosition?.();
        if (!at) return null;
        x = at.x; y = at.y;
      }
    }
    return { kind: 'build', blueprint: String(blueprint), x, y };
  }

  // --- Interacción ---------------------------------------------------------
  if (['interact', 'interactuar', 'use', 'usar', 'utilizar', 'open', 'abrir'].includes(kind)) {
    let x = Number(raw.x);
    let y = Number(raw.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      const resolved = ctx.resolveTarget?.(raw.target ?? raw.objetivo);
      if (!resolved) return null;
      x = resolved.x; y = resolved.y;
    }
    return { kind: 'interact', x, y, target: raw.target ?? null };
  }

  // --- Comunicación --------------------------------------------------------
  if (['communicate', 'talk', 'speak', 'say', 'shout', 'hablar', 'comunicar', 'decir', 'gritar'].includes(kind)) {
    const message = raw.message ?? raw.params?.message ?? raw.text ?? raw.params?.text
      ?? raw.texto ?? raw.content ?? raw.say ?? raw.note;
    return message ? { kind: 'communicate', message: String(message).slice(0, 280) } : null;
  }

  // --- Descanso ------------------------------------------------------------
  if (['rest', 'descansar', 'relax', 'sentarse', 'sit'].includes(kind)) {
    return { kind: 'rest', minutes: minutes(raw.minutes ?? raw.minutos, 15) };
  }
  if (['sleep', 'dormir', 'descansar_profundo'].includes(kind)) {
    return { kind: 'sleep', minutes: minutes(raw.minutes ?? raw.minutos, 480) };
  }
  if (['wait', 'esperar', 'idle', 'nada', 'none', 'noop', 'observe', 'look', 'mirar_alrededor', 'observar'].includes(kind)) {
    return { kind: 'wait', minutes: minutes(raw.minutes ?? raw.minutos, kind === 'wait' ? 5 : 1) };
  }

  return null;
}

const pct = (v) => `${Math.round((v ?? 0) * 100)}%`;
const n1 = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : 0);

function qualitative(label, v) {
  const x = Number(v ?? 0);
  if (x >= 0.75) return `${label} MUY ALTA (${pct(x)})`;
  if (x >= 0.45) return `${label} alta (${pct(x)})`;
  if (x >= 0.2) return `${label} moderada (${pct(x)})`;
  if (x > 0.05) return `${label} leve (${pct(x)})`;
  return `${label} casi nula (${pct(x)})`;
}

function compass(deg) {
  const dirs = ['este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste', 'norte', 'noreste'];
  const i = Math.round(((deg % 360) + 360) % 360 / 45) % 8;
  return dirs[i];
}

// --- Informe corporal: lo que el organismo siente y percibe ---------------

export function describeBody(payload, world, persona) {
  const t = payload.interoception ?? {};
  const body = payload.body ?? {};
  const vis = payload.visual ?? {};
  const prop = payload.proprioception ?? {};
  const touch = payload.tactile ?? {};
  const cap = payload.capabilities ?? {};
  const human = world.humans.get(payload.agent_id);
  const clock = world.clock.describe();
  const L = [];

  // Los sensores miden en celdas (tiles). El cerebro razona en metros.
  const MPT = world.config?.metersPerTile ?? 4;
  const m = (tiles) => n1((Number(tiles) || 0) * MPT);
  const selfX = prop.position?.x ?? 0;
  const selfY = prop.position?.y ?? 0;

  L.push(`=== INFORME DEL CUERPO — ${persona.humanId} (${persona.name}, ${persona.sex === 'F' ? 'femenino' : 'masculino'}) ===`);
  L.push(`Momento simulado: día ${clock.day}, ${clock.clock}, ${clock.seasonEs}. Tick ${payload.simulation_time}.`);

  // Estado fisiológico
  L.push('');
  L.push('SENSACIONES (interocepción):');
  L.push(`  ${qualitative('Sed', t.thirst)} | ${qualitative('Hambre', t.hunger)} | ${qualitative('Fatiga', t.fatigue)} | ${qualitative('Somnolencia', t.sleepiness)}`);
  L.push(`  ${qualitative('Dolor', t.pain)} | náuseas ${pct(t.nausea)} | vejiga ${pct(t.bladder)} | intestino ${pct(t.bowel)}`);
  L.push(`  Malestar general ${pct(t.discomfort)} · estrés ${pct(t.stress)} · disnea ${pct(t.dyspnea)}`);
  L.push('');
  L.push('ESTADO INTERNO:');
  L.push(`  Temperatura corporal ${n1(t.coreTemperatureC)} °C (piel ${n1(t.skinTemperatureC)} °C) · escalofrío ${pct(t.shivering)}`);
  L.push(`  Pulso ${Math.round(t.heartRateBpm ?? 0)} lpm · presión ${t.bloodPressure?.sys ?? '?'}/${t.bloodPressure?.dia ?? '?'} · resp ${n1(t.respiratoryRate)} rpm · SpO2 ${n1(t.oxygenSaturation)}%`);
  L.push(`  Glucosa ${n1(t.bloodGlucoseMmol)} mmol/L · reserva energética ${Math.round(t.energyReserveKj ?? 0)} kJ · saciedad ${pct(t.satiety)}`);
  L.push(`  Hidratación ${pct(t.hydration)} · sudoración ${n1(t.sweatRateMlPerMin)} ml/min · condición corporal ${pct(t.bodyCondition)}`);
  L.push(`  Conciencia ${pct(t.consciousness)} · estado ${body.status ?? 'desconocido'}`);
  if (body.actionInProgress) {
    L.push(`  ACCIÓN EN CURSO: ${body.actionInProgress.type} (quedan ${Math.round(body.actionInProgress.ticksLeft)} min)`);
  } else {
    L.push('  ACCIÓN EN CURSO: ninguna — el cuerpo está libre y espera una orden tuya.');
  }

  // Sensores
  L.push('');
  L.push('LO QUE PERCIBES:');
  L.push(`  Celda actual (${n1(selfX)}, ${n1(selfY)}) · mirando al ${compass(prop.facingDeg ?? 0)} (${Math.round(prop.facingDeg ?? 0)}°)`);
  L.push(`  Postura ${prop.posture ?? 'de pie'} · velocidad ${n1(prop.speedMps)} m/s · equilibrio ${pct(prop.balance)} · carga ${n1(prop.carryingKg)} kg`);
  L.push(`  Músculos: activación ${pct(prop.muscleRecruitment)} · fatiga ${pct(prop.muscleFatigue)} · esfuerzo ${pct(prop.strain)} · extremidades ${prop.limbsIntact ? 'intactas' : 'LESIONADAS'}`);
  L.push(`  Tacto: suelo ${touch.ground ?? '?'} a ${n1(touch.temperatureC)} °C · humedad del suelo ${pct(touch.wet)} · nieve ${Math.round(touch.snowCm ?? 0)} cm · fuego ${pct(touch.fire)}`);
  if (Array.isArray(touch.objects) && touch.objects.length) {
    L.push(`  Tocas: ${touch.objects.map((o) => (o.kind === 'plant' ? `planta ${o.species}` : `estructura ${o.type}`)).join(', ')}`);
  }

  L.push(`  Luz ambiente: ${pct(vis.light_level)} (alcance visual ${m(vis.range)} m)`);
  const terrain = Array.isArray(vis.terrain) ? vis.terrain : [];
  if (terrain.length) {
    const counts = {};
    for (const tile of terrain) counts[tile.biome] = (counts[tile.biome] ?? 0) + 1;
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 4);
    L.push(`  Terreno visible: ${top.map(([b, c]) => `${b} (${c} celdas)`).join(', ')}`);
  }
  const entities = Array.isArray(vis.entities) ? vis.entities : [];
  if (entities.length) {
    L.push('  Ves (con la celda donde está cada cosa, para poder apuntar):');
    for (const e of entities.slice(0, 12)) {
      const rel = e.relative ?? null;
      const cell = rel ? ` — celda (${Math.round(selfX + rel.dx)}, ${Math.round(selfY + rel.dy)})` : '';
      L.push(`    - ${e.category} ${e.type ?? ''} a ${m(e.distance)} m al ${compass(e.bearing ?? 0)}${cell}`);
    }
  } else {
    L.push('  No ves ninguna entidad a tu alcance.');
  }
  const heard = Array.isArray(payload.auditory) ? payload.auditory : [];
  L.push(heard.length
    ? `  Oyes: ${heard.slice(0, 6).map((a) => `${a.event} a ${m(a.distance)} m (${compass(a.bearing ?? 0)}, volumen ${pct(a.loudness)})`).join('; ')}`
    : '  No oyes nada relevante.');
  const scents = Array.isArray(payload.olfactory) ? payload.olfactory : [];
  L.push(scents.length
    ? `  Hueles: ${scents.slice(0, 6).map((o) => `${o.scent} a ${m(o.distance)} m (${compass(o.bearing ?? 0)}, intensidad ${pct(o.intensity)})`).join('; ')}`
    : '  No hueles nada relevante.');

  // Inventario y capacidades
  if (human) {
    const items = human.inventory?.items ?? [];
    const mass = n1(human.inventory?.totalMassKg ?? 0);
    L.push('');
    L.push(`INVENTARIO (${mass} kg de ${n1((human.inventory?.capacityKg ?? 0) * (human.motor?.strength ?? 1))} kg máx):`);
    L.push(items.length
      ? `  ${items.map((it) => `${it.id} x${it.quantity}`).join(', ')}`
      : '  Vacío. No llevas nada encima.');
  }
  L.push(`CAPACIDADES: caminar=${cap.canWalk ? 'sí' : 'NO'} · correr=${cap.canRun ? 'sí' : 'no'} · agarrar=${cap.canGrab ? 'sí' : 'NO'} · fabricar=${cap.canCraft ? 'sí' : 'no'} · construir=${cap.canBuild ? 'sí' : 'no'} · hablar=${cap.canSpeak ? 'sí' : 'no'} · ver=${cap.canSee ? 'sí' : 'NO'}`);

  L.push('');
  L.push('DECIDE AHORA. Devuelve SOLO el objeto JSON de la acción.');
  return L.join('\n');
}

// --- Cliente de VirtualBrain ---------------------------------------------

async function askVirtualBrain({ vbUrl, sessionId, system, message, timeoutMs, temperature }) {
  const res = await fetch(`${vbUrl}/api/chat`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-session-id': sessionId,
    },
    body: JSON.stringify({ message, system, temperature }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`VB HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  const json = await res.json();
  return json?.message ?? json?.response ?? '';
}

// --- Puente ---------------------------------------------------------------

export class VirtualBrainBridge {
  constructor({
    world,
    registry,
    vbUrl = 'http://127.0.0.1:3100',
    personas = PERSONAS,
    timeoutMs = 60000,
    maxThinkingMs = 90000,
    log = console.log,
  } = {}) {
    this.world = world;
    this.registry = registry;
    this.vbUrl = vbUrl.replace(/\/+$/, '');
    this.personas = personas;
    this.timeoutMs = timeoutMs;
    this.maxThinkingMs = maxThinkingMs;
    this.log = log;

    this.sessions = new Map();   // humanId -> { session, persona, system }
    this.state = new Map();      // humanId -> { thinking, lastDecisionTick, decisions, rejected, lastAction, lastReason, lastError }
    this.running = false;
    this.requests = 0;
    this.commands = 0;
    this.rejected = 0;
    this.errors = 0;
  }

  // Registra un cerebro por organismo dentro del BrainRegistry.
  start() {
    if (this.running) return this;
    this.running = true;

    for (const persona of this.personas) {
      const human = this.world.humans.get(persona.humanId);
      if (!human) {
        this.log(`[vb] ${persona.humanId} no existe en este mundo; se omite.`);
        continue;
      }

      const transport = {
        send: (msg) => this._onServerMessage(persona.humanId, msg),
        close: () => { this.state.get(persona.humanId).disconnected = true; },
      };

      const hello = {
        type: 'hello',
        humanId: persona.humanId,
        brainId: persona.brainId,
        adapter: 'virtualbrain',
        protocol: 'digital-earth/1',
      };

      const res = this.registry.connect(transport, hello);
      if (!res.ok) {
        this.log(`[vb] no se pudo conectar ${persona.humanId}: ${res.reason}`);
        continue;
      }

      this.sessions.set(persona.humanId, {
        session: res.session,
        persona,
        system: buildSystemPrompt(persona),
      });
      this.state.set(persona.humanId, {
        thinking: false,
        thinkingSince: 0,
        decisions: 0,
        rejected: 0,
        lastAction: null,
        lastReason: null,
        lastError: null,
        lastDecisionTick: -1,
        disconnected: false,
      });
      this.log(`[vb] cerebro registrado para ${persona.humanId} (${persona.name}, ${persona.sex}) -> ${persona.brainId}`);
    }

    // Con cerebros activos conviene observar cada tick.
    this.registry.observationInterval = 1;
    return this;
  }

  stop(reason = 'bridge_stopped') {
    for (const [humanId, entry] of this.sessions) {
      this.registry.disconnect(entry.session.brainId, reason);
      this.log(`[vb] desconectado ${humanId}`);
    }
    this.sessions.clear();
    this.running = false;
  }

  _onServerMessage(humanId, msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === SERVER_MSG.COMMAND_RESULT) {
      const st = this.state.get(humanId);
      if (!st) return;
      if (!msg.ok) {
        st.rejected++;
        this.rejected++;
        st.lastReason = msg.reason;
        this.log(`[vb] ${humanId} orden rechazada: ${msg.reason}${msg.detail ? ` (${msg.detail})` : ''}`);
      }
      return;
    }
    if (msg.type === 'perception') {
      this._onPerception(humanId, msg.payload ?? msg).catch((err) => {
        this.errors++;
        const st = this.state.get(humanId);
        if (st) {
          st.thinking = false;
          st.lastError = String(err?.message ?? err);
        }
        this.log(`[vb] ${humanId} error: ${err?.message ?? err}`);
      });
      return;
    }
    if (msg.type === SERVER_MSG.EVENT && msg.event?.type === 'organism_death') {
      this.log(`[vb] ${humanId} ha muerto: ${msg.event.cause}`);
    }
  }

  async _onPerception(humanId, payload) {
    const entry = this.sessions.get(humanId);
    const st = this.state.get(humanId);
    if (!entry || !st || !this.running) return;

    const human = this.world.humans.get(humanId);
    if (!human || !human.life.alive) return;
    if (human.cognition.connected !== true) return;

    // Una decisión a la vez por organismo. Si el cuerpo está ocupado, no se
    // molesta al cerebro: ya sabe que está ejecutando.
    if (st.thinking) return;
    if (human.action) return;

    // El cuerpo debe seguir consciente para obedecer.
    if (human.autonomic.consciousness < 0.25) return;

    st.thinking = true;
    st.thinkingSince = Date.now();

    const dedupeKey = `t${payload.simulation_time}`;
    if (st.lastPromptTick === dedupeKey) { st.thinking = false; return; }
    st.lastPromptTick = dedupeKey;

    const report = describeBody(payload, this.world, entry.persona);
    this.requests++;

    let reply;
    try {
      reply = await askVirtualBrain({
        vbUrl: this.vbUrl,
        sessionId: entry.persona.sessionId,
        system: entry.system,
        message: report,
        timeoutMs: this.timeoutMs,
        temperature: 0.7,
      });
    } catch (err) {
      st.thinking = false;
      st.lastError = String(err?.message ?? err);
      throw err;
    }

    st.thinking = false;
    st.lastError = null;

    const parsed = extractJsonObject(reply);
    if (!parsed) {
      st.lastReason = 'unparseable_reply';
      this.log(`[vb] ${humanId} respuesta sin JSON: ${String(reply).slice(0, 120)}`);
      return;
    }

    const cmd = toBrainCommand(parsed, {
      metersPerTile: this.world.config?.metersPerTile ?? 4,
      selfPosition: () => {
        const h = this.world.humans.get(humanId);
        return h ? { x: Math.round(h.position.x), y: Math.round(h.position.y) } : null;
      },
      resolveTarget: (name) => this._resolveTarget(humanId, name),
    });
    if (!cmd) {
      st.lastReason = 'unknown_action';
      this.log(`[vb] ${humanId} acción no reconocida: ${JSON.stringify(parsed).slice(0, 120)}`);
      return;
    }

    st.decisions++;
    st.lastAction = cmd;
    st.lastDecisionTick = this.world.clock.tick;

    // Se despacha por el registro: la orden pasa por la misma validación que
    // la de un cerebro conectado por WebSocket.
    const result = this.registry.handleMessage(entry.session, {
      type: 'command',
      seq: st.decisions,
      action: cmd,
    });
    this.commands++;
    this.log(`[vb] ${humanId} -> ${cmd.kind}${result.ok ? ' ✔' : ` ✘ ${result.reason}`}`);
  }

  // El cerebro suele nombrar lo que quiere en vez de dar coordenadas
  // ("plant PINE"). Aquí se busca la entidad más cercana que coincida.
  _resolveTarget(humanId, name) {
    const human = this.world.humans.get(humanId);
    if (!human) return null;
    const needle = String(name ?? '').toLowerCase().trim();
    const px = human.position.x;
    const py = human.position.y;
    const R = 4; // celdas de alcance razonable

    // El cerebro a veces escribe la celda como texto: "(93,125)".
    const cellMatch = needle.match(/\(?\s*(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)\s*\)?/);
    if (cellMatch) {
      const x = Math.round(Number(cellMatch[1]));
      const y = Math.round(Number(cellMatch[2]));
      if (Math.hypot(x - px, y - py) <= 6) return { x, y };
    }

    // Coincidencia por palabras: "plant PINE" contra "PINE Pino plant planta".
    const tokens = needle.split(/[^a-z0-9_]+/).filter((t) => t.length >= 3);
    const scoreOf = (label) => {
      if (!tokens.length) return 1;
      const l = String(label ?? '').toLowerCase();
      return tokens.filter((t) => l.includes(t)).length;
    };

    let best = null;
    let bestD = Infinity;
    let bestScore = -1;

    const consider = (x, y, label) => {
      const d = Math.hypot(x - px, y - py);
      if (d > R) return;
      const s = scoreOf(label);
      if (tokens.length && s === 0) return;
      if (s > bestScore || (s === bestScore && d < bestD)) {
        bestScore = s;
        bestD = d;
        best = { x: Math.round(x), y: Math.round(y) };
      }
    };

    for (const p of this.world.flora?.plants ?? []) {
      if (!p.alive) continue;
      if (Math.abs(p.x - px) > R || Math.abs(p.y - py) > R) continue;
      consider(p.x, p.y, `${p.species ?? ''} ${p.spec?.name ?? ''} plant planta ${p.spec?.kind ?? ''}`);
    }
    for (const a of this.world.fauna?.animals ?? []) {
      if (!a.alive) continue;
      if (Math.abs(a.x - px) > R || Math.abs(a.y - py) > R) continue;
      consider(a.x, a.y, `${a.species ?? ''} animal ${a.spec?.diet ?? ''}`);
    }
    for (const s of this.world.structures?.list ?? []) {
      if (Math.abs(s.x - px) > R || Math.abs(s.y - py) > R) continue;
      consider(s.x, s.y, `${s.type} structure estructura ${s.blueprint ?? ''}`);
    }
    for (const other of this.world.humans.humans) {
      if (other.id === humanId || !other.life.alive) continue;
      consider(other.position.x, other.position.y, `human ${other.id} humano persona`);
    }
    // Agua y minerales como último recurso: el objetivo puede ser "water".
    if (!best && needle) {
      const cells = this._nearestCells(px, py, R, (i, x, y) => {
        const fresh = this.world.grid.isFreshWater[i] === 1;
        const sea = this.world.grid.elevation[i] < this.world.config.seaLevel;
        if (!fresh && !sea) return null;
        return fresh ? 'water agua rio lago fresh' : 'water agua mar sea ocean';
      }, needle);
      if (cells) best = cells;
    }
    return best;
  }

  _nearestCells(px, py, R, classify, needle) {
    let best = null;
    let bestD = Infinity;
    const grid = this.world.grid;
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        const x = Math.round(px) + dx;
        const y = Math.round(py) + dy;
        if (!grid.inBounds(x, y)) continue;
        const label = classify(grid.idx(x, y), x, y);
        if (!label) continue;
        if (!label.toLowerCase().includes(needle) && !needle.includes(label.toLowerCase().split(' ')[0])) continue;
        const d = Math.hypot(dx, dy);
        if (d < bestD) { bestD = d; best = { x, y }; }
      }
    }
    return best;
  }

  status() {
    return {
      running: this.running,
      vbUrl: this.vbUrl,
      requests: this.requests,
      commands: this.commands,
      rejected: this.rejected,
      errors: this.errors,
      organisms: [...this.state.entries()].map(([humanId, st]) => ({
        humanId,
        persona: personaFor(humanId)?.name ?? null,
        sex: personaFor(humanId)?.sex ?? null,
        thinking: st.thinking,
        decisions: st.decisions,
        rejected: st.rejected,
        lastAction: st.lastAction?.kind ?? null,
        lastReason: st.lastReason,
        lastError: st.lastError,
        lastDecisionTick: st.lastDecisionTick,
      })),
    };
  }
}
