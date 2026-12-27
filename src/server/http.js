import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { protocolDocs, SERVER_MSG, PROTOCOL } from '../brains/protocol.js';
import { ITEMS } from '../items/items.js';
import { RECIPES, availableRecipes } from '../items/crafting.js';
import { BLUEPRINTS } from '../items/building.js';
import { listSnapshots, saveSnapshot, loadSnapshot } from '../persist/snapshot.js';
import { readInteroception } from '../human/physiology.js';
import { capabilities } from '../human/human.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../../public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// Servidor HTTP: sirve el cliente de render y expone la API pública de Digital Earth.
export function createHttpServer({ world, registry, bridge = null }) {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const method = req.method ?? 'GET';

    // CORS abierto: los cerebros externos viven en otras máquinas.
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'content-type');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
    if (method === 'OPTIONS') {
      res.writeHead(204).end();
      return;
    }

    try {
      if (url.pathname.startsWith('/api/')) {
        const handled = await handleApi({ req, res, url, method, world, registry, bridge });
        if (handled) return;
        sendJson(res, 404, { ok: false, error: 'endpoint_not_found', path: url.pathname });
        return;
      }
      serveStatic(res, url.pathname);
    } catch (err) {
      sendJson(res, 500, { ok: false, error: 'internal_error', message: String(err?.message ?? err) });
    }
  });

  return server;
}

async function handleApi({ req, res, url, method, world, registry, bridge = null }) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]

  // --- Salud y metadatos ---------------------------------------------------
  if (parts[1] === 'health') {
    sendJson(res, 200, {
      ok: true,
      service: 'digital-earth',
      protocol: PROTOCOL,
      tick: world.clock.tick,
      uptime: process.uptime(),
      brains: registry.sessions.size,
      bridge: bridge ? bridge.status() : null,
    });
    return true;
  }
  if (parts[1] === 'protocol') {
    sendJson(res, 200, { ok: true, ...protocolDocs() });
    return true;
  }

  // --- Cerebro nativo (observabilidad) -------------------------------------
  // Sin esto el cerebro sólo se podía inspeccionar con `node -e`.
  if (parts[1] === 'brain') {
    const brains = world.brains ?? null;
    if (!brains) {
      sendJson(res, 200, { ok: true, brains: null });
      return true;
    }
    if (parts[2] && method === 'GET') {
      const b = brains.get(parts[2]);
      if (!b) {
        sendJson(res, 404, { ok: false, error: 'unknown_brain', humanId: parts[2] });
        return true;
      }
      sendJson(res, 200, { ok: true, brain: b.describe() });
      return true;
    }
    sendJson(res, 200, { ok: true, brains: brains.health() });
    return true;
  }

  // --- Mundo ---------------------------------------------------------------
  if (parts[1] === 'world') {
    if (parts[2] === 'layers' && method === 'GET') {
      sendJson(res, 200, { ok: true, ...world.layerSnapshot() });
      return true;
    }
    if (parts[2] === 'live' && method === 'GET') {
      sendJson(res, 200, { ok: true, ...world.liveSnapshot() });
      return true;
    }
    if (parts[2] === 'dna' && method === 'GET') {
      sendJson(res, 200, { ok: true, dna: world.dna.status(world) });
      return true;
    }
    if (parts[2] === 'biomes' && method === 'GET') {
      sendJson(res, 200, { ok: true, biomes: world.biomeStats() });
      return true;
    }
    if (parts[2] === 'time' && method === 'GET') {
      sendJson(res, 200, { ok: true, clock: world.clock.describe() });
      return true;
    }
    if (parts[2] === 'time' && method === 'POST') {
      const body = await readBody(req);
      if (body.speed !== undefined) {
        world.clock.setSpeed(Number(body.speed));
        sendJson(res, 200, { ok: true, clock: world.clock.describe() });
        return true;
      }
      if (body.paused !== undefined) {
        world.clock.running = !body.paused;
        sendJson(res, 200, { ok: true, clock: world.clock.describe() });
        return true;
      }
      sendJson(res, 400, { ok: false, error: 'missing_speed_or_paused' });
      return true;
    }
    if (parts[2] === 'step' && method === 'POST') {
      const body = await readBody(req);
      const ticks = Math.max(1, Math.min(10000, Number(body.ticks ?? 1)));
      world.step(ticks);
      sendJson(res, 200, { ok: true, ticks, clock: world.clock.describe() });
      return true;
    }
    if (parts[2] === 'save' && method === 'POST') {
      const body = await readBody(req);
      const result = saveSnapshot(world, { name: body.name ?? 'world' });
      sendJson(res, 200, { ok: true, ...result });
      return true;
    }
    if (parts[2] === 'load' && method === 'POST') {
      sendJson(res, 501, { ok: false, error: 'load_requires_restart', hint: 'Arranca con --load <nombre> o usa el CLI' });
      return true;
    }
    if (parts[2] === 'saves' && method === 'GET') {
      sendJson(res, 200, { ok: true, saves: listSnapshots() });
      return true;
    }
    sendJson(res, 200, { ok: true, world: world.describe(), biomes: world.biomeStats() });
    return true;
  }

  // --- Humanos -------------------------------------------------------------
  if (parts[1] === 'humans') {
    if (parts.length === 2) {
      sendJson(res, 200, {
        ok: true,
        humans: world.humans.humans.map((h) => world.humans.summary(h.id)),
      });
      return true;
    }
    const humanId = parts[2];
    const human = world.humans.get(humanId);
    if (!human) {
      sendJson(res, 404, { ok: false, error: 'unknown_human' });
      return true;
    }
    const sub = parts[3];
    if (sub === 'observation' || sub === 'perception') {
      sendJson(res, 200, { ok: true, observation: world.humans.observation(humanId) });
      return true;
    }
    if (sub === 'interoception') {
      sendJson(res, 200, {
        ok: true,
        humanId,
        interoception: readInteroception(human),
        capabilities: capabilities(human),
        alive: human.life.alive,
        brainConnected: human.cognition.connected,
      });
      return true;
    }
    if (sub === 'command' && method === 'POST') {
      const body = await readBody(req);
      const action = body.action ?? body;
      const result = world.humans.submitCommand(humanId, action);
      sendJson(res, result.ok ? 200 : 422, result);
      return true;
    }
    if (sub === 'connect' && method === 'POST') {
      const body = await readBody(req);
      const bridge = registry.attachHttpBridge(humanId, body.brainId ?? null);
      sendJson(res, 200, { ok: true, ...bridge });
      return true;
    }
    if (sub === 'disconnect' && method === 'POST') {
      const session = registry.sessionForHuman(humanId);
      if (session) registry.disconnect(session.brainId, 'http_disconnect');
      // El cerebro NATIVO no es una sesión del registry: si no se suelta aquí,
      // el organismo seguía "conectado" y la orden nunca se rechazaba.
      if (world.brains?.detach) world.brains.detach(humanId);
      sendJson(res, 200, { ok: true });
      return true;
    }
    if (sub === 'inventory') {
      sendJson(res, 200, { ok: true, inventory: human.inventory });
      return true;
    }
    if (sub === 'body' || sub === undefined) {
      sendJson(res, 200, { ok: true, human: world.humans.summary(humanId), organs: human.anatomy.organs, sensors: human.sensors });
      return true;
    }
    sendJson(res, 404, { ok: false, error: 'unknown_subresource' });
    return true;
  }

  // --- Cerebros ------------------------------------------------------------
  if (parts[1] === 'brains') {
    if (parts.length === 2 && method === 'GET') {
      sendJson(res, 200, { ok: true, brains: registry.list() });
      return true;
    }
    const humanId = parts[2];
    if (parts[3] === 'observation' && method === 'GET') {
      const obs = world.humans.observation(humanId);
      if (!obs) {
        sendJson(res, 404, { ok: false, error: 'unknown_human' });
        return true;
      }
      sendJson(res, 200, { ok: true, ...obs });
      return true;
    }
    if (parts[3] === 'command' && method === 'POST') {
      const body = await readBody(req);
      const session = registry.sessionForHuman(humanId);
      const action = body.action ?? body;
      const result = world.humans.submitCommand(humanId, action);
      sendJson(res, result.ok ? 200 : 422, {
        type: SERVER_MSG.COMMAND_RESULT,
        seq: body.seq ?? 0,
        ...result,
        tick: world.clock.tick,
        brainConnected: !!session,
      });
      return true;
    }
    sendJson(res, 404, { ok: false, error: 'unknown_subresource' });
    return true;
  }

  // --- Catálogos y eventos -------------------------------------------------
  if (parts[1] === 'items') {
    sendJson(res, 200, { ok: true, items: ITEMS });
    return true;
  }
  if (parts[1] === 'recipes') {
    sendJson(res, 200, {
      ok: true,
      recipes: Object.values(RECIPES),
      availability: world.humans.humans.map((h) => ({ humanId: h.id, recipes: availableRecipes(h.inventory) })),
    });
    return true;
  }
  if (parts[1] === 'blueprints') {
    sendJson(res, 200, { ok: true, blueprints: BLUEPRINTS });
    return true;
  }
  if (parts[1] === 'events') {
    const since = Number(url.searchParams.get('since') ?? 0);
    sendJson(res, 200, { ok: true, events: world.events.filter((e) => (e.tick ?? 0) >= since).slice(-300) });
    return true;
  }
  if (parts[1] === 'stats') {
    sendJson(res, 200, {
      ok: true,
      stats: world.stats,
      populations: {
        plants: world.flora.countBySpecies(),
        animals: world.fauna.countBySpecies(),
      },
    });
    return true;
  }

  return false;
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1_000_000) req.destroy();
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function serveStatic(res, pathname) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const file = path.resolve(PUBLIC_DIR, rel);
  // Evita path traversal fuera de public/
  if (!file.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('not found');
    return;
  }
  const ext = path.extname(file);
  const content = fs.readFileSync(file);
  res.writeHead(200, {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    'Content-Length': content.length,
    'Cache-Control': 'no-cache',
  });
  res.end(content);
}
