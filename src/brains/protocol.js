// Protocolo de conexión entre Digital Earth y cerebros externos.
// Independiente de cualquier proveedor de IA (VB/VirtualBrain es un adaptador,
// no un requisito). Todo va en JSON sobre WebSocket, con API HTTP equivalente.

export const PROTOCOL = 'digital-earth/1';
export const BRAIN_ADAPTERS = ['generic', 'virtualbrain'];

// --- Mensajes servidor -> cerebro ---------------------------------------

export const SERVER_MSG = {
  WELCOME: 'welcome',
  OBSERVATION: 'observation',
  INTEROCEPTION: 'interoception',
  COMMAND_RESULT: 'command_result',
  EVENT: 'event',
  ERROR: 'error',
  PONG: 'pong',
  WORLD_STATE: 'world_state',
};

// --- Mensajes cerebro -> servidor ---------------------------------------

export const BRAIN_MSG = {
  HELLO: 'hello',
  COMMAND: 'command',
  SUBSCRIBE: 'subscribe',
  UNSUBSCRIBE: 'unsubscribe',
  PING: 'ping',
  ACK: 'ack',
  DISCONNECT: 'disconnect',
};

// Acciones válidas por el protocolo (se validan también en human/actions.js).
export const ALLOWED_ACTIONS = [
  'move', 'turn', 'drink', 'eat', 'eatItem', 'pickup', 'drop', 'gather',
  'craft', 'build', 'use', 'interact', 'communicate', 'rest', 'sleep', 'wake', 'wait',
];

export function validateHello(msg) {
  if (!msg || typeof msg !== 'object') return { ok: false, reason: 'malformed_message' };
  if (msg.protocol && msg.protocol !== PROTOCOL) {
    return { ok: false, reason: 'protocol_mismatch', supported: PROTOCOL };
  }
  if (!msg.humanId && !msg.organism) return { ok: false, reason: 'missing_humanId' };
  const humanId = msg.humanId ?? msg.organism;
  if (!/^HUMAN_\d{3}$/.test(humanId)) return { ok: false, reason: 'invalid_humanId' };
  const adapter = BRAIN_ADAPTERS.includes(msg.adapter) ? msg.adapter : 'generic';
  return {
    ok: true,
    humanId,
    brainId: msg.brainId ?? `BRAIN_INSTANCE_${humanId.slice(-3)}`,
    adapter,
    protocol: PROTOCOL,
  };
}

export function makeWelcome({ humanId, brainId, tick, world, adapter }) {
  return {
    type: SERVER_MSG.WELCOME,
    protocol: PROTOCOL,
    adapter,
    humanId,
    brainId,
    tick,
    world: {
      width: world.grid.width,
      height: world.grid.height,
      metersPerTile: world.config.metersPerTile,
      seaLevel: world.config.seaLevel,
      clock: world.clock.describe(),
    },
    note: 'Digital Earth valida y ejecuta cada orden. El organismo muere si no lo cuidas.',
  };
}

export function makeCommandResult({ seq, ok, reason = null, detail = null, tick }) {
  return { type: SERVER_MSG.COMMAND_RESULT, seq, ok, reason, detail, tick };
}

// --- Adaptador VirtualBrain ---------------------------------------------
// Convierte nuestro paquete de percepción al formato plano que suele consumir VB:
// { type, timestamp, payload }. No requiere instalar nada de VB.

export function toVirtualBrain(observation) {
  return {
    type: 'perception',
    timestamp: observation.tick,
    payload: {
      agent_id: observation.humanId,
      simulation_time: observation.tick,
      visual: {
        light_level: observation.sensors.vision.light,
        range: observation.sensors.vision.rangeTiles,
        entities: observation.sensors.vision.entities.map((e) => ({
          id: e.id,
          category: e.kind,
          type: e.species,
          distance: e.distance,
          bearing: e.bearing,
          relative: e.relative ?? null,
        })),
        terrain: observation.sensors.vision.tiles.slice(0, 60).map((t) => ({
          x: t.x, y: t.y, biome: t.biome, elevation: t.elevation,
        })),
      },
      auditory: observation.sensors.hearing.map((a) => ({
        event: a.type, distance: a.distance, bearing: a.bearing, loudness: a.loudness,
      })),
      olfactory: observation.sensors.olfaction.map((o) => ({
        scent: o.kind, distance: o.distance, intensity: o.intensity,
      })),
      tactile: observation.sensors.touch,
      proprioception: observation.sensors.proprioception,
      interoception: observation.interoception,
      capabilities: observation.capabilities,
      body: observation.body,
      cognition: {
        brain_connected: observation.cognition.connected,
        brain_id: observation.cognition.brainId,
      },
    },
  };
}

// Traduce una orden en formato VB/plano a una orden canónica de Digital Earth.
export function fromVirtualBrain(msg) {
  if (!msg || typeof msg !== 'object') return null;
  const action = msg.action ?? (msg.type === 'action' ? msg.payload?.action : null) ?? msg;
  if (!action) return null;
  const kind = String(action.kind ?? action.action ?? action.type ?? '').toLowerCase();
  const params = action.params ?? action;
  switch (kind) {
    case 'move':
      return { type: 'move', dx: params.dx ?? params.x ?? 0, dy: params.dy ?? params.y ?? 0, minutes: params.minutes ?? 5 };
    case 'move_to': {
      const bearing = params.bearing_deg ?? params.bearing;
      if (bearing === undefined) return null;
      const rad = (bearing * Math.PI) / 180;
      return { type: 'move', dx: Math.cos(rad), dy: Math.sin(rad), minutes: params.minutes ?? 5 };
    }
    case 'eat':
      return params.item ? { type: 'eatItem', item: params.item } : { type: 'eat' };
    case 'drink':
      return { type: 'drink' };
    case 'gather':
      return { type: 'gather', x: params.x, y: params.y };
    case 'build':
      return { type: 'build', blueprint: params.blueprint ?? params.kind_of_structure, x: params.x, y: params.y };
    case 'craft':
      return { type: 'craft', recipe: params.recipe };
    case 'interact':
      return { type: 'interact', target: params.target };
    case 'communicate':
      return { type: 'communicate', message: params.message ?? '', channel: params.channel };
    case 'rest':
      return { type: 'rest', minutes: params.minutes ?? 15 };
    case 'sleep':
      return { type: 'sleep', minutes: params.minutes ?? 480 };
    case 'wait':
      return { type: 'wait', minutes: params.minutes ?? 5 };
    default:
      return { type: kind, ...params };
  }
}

// --- Documentación del protocolo (se sirve en /api/protocol) -------------

export function protocolDocs() {
  return {
    protocol: PROTOCOL,
    transports: {
      websocket: 'ws://<host>:<port>/brain?humanId=HUMAN_001&brainId=BRAIN_INSTANCE_001&adapter=generic|virtualbrain',
      http: 'POST /api/brains/:humanId/command  |  GET /api/brains/:humanId/observation',
    },
    handshake: {
      client: { type: 'hello', humanId: 'HUMAN_001', brainId: 'BRAIN_INSTANCE_001', adapter: 'generic', protocol: PROTOCOL },
      server: { type: 'welcome', protocol: PROTOCOL, humanId: 'HUMAN_001', brainId: 'BRAIN_INSTANCE_001' },
    },
    serverToBrain: {
      observation: 'Paquete sensorial + interocepción + capacidades. Se emite cada N ticks.',
      command_result: 'Aceptación o rechazo de cada orden con motivo.',
      event: 'Eventos del mundo (fuego, muertes, partos, construcciones).',
    },
    brainToServer: {
      command: { type: 'command', seq: 1, action: { type: 'move', dx: 1, dy: 0, minutes: 5 } },
    },
    actions: ALLOWED_ACTIONS,
    rules: [
      'Sin cerebro conectado el organismo no acepta órdenes: sigue vivo pero inmóvil.',
      'Toda orden se valida contra la capacidad física real del organismo.',
      'Las acciones consumen tiempo simulado: mientras se ejecuta una, las demás se rechazan.',
      'La muerte del organismo cierra la sesión del cerebro.',
    ],
  };
}
