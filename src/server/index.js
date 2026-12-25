import { DigitalEarth } from '../sim/world.js';
import { BrainRegistry } from '../brains/registry.js';
import { VirtualBrainBridge } from '../brains/virtualbrain-bridge.js';
import { createHttpServer } from './http.js';
import { attachWebSocket } from './ws.js';
import { loadSnapshot, saveSnapshot, createAutosaver, listSnapshots } from '../persist/snapshot.js';
import { WORLD_CONFIG } from '../world/config.js';
import { PROTOCOL, validateHello } from '../brains/protocol.js';

// Punto de entrada de Digital Earth.
//   node src/server/index.js                 -> mundo + API + WebSocket + render
//   node src/server/index.js --headless      -> solo simulación (sin HTTP)
//   node src/server/index.js --seed mi-mundo --port 8787
//   node src/server/index.js --load autosave
//   node src/server/index.js --idle 64       -> arranca a velocidad 64x

const argv = process.argv.slice(2);
const arg = (name, def = null) => {
  const i = argv.indexOf(`--${name}`);
  if (i < 0) return def;
  const next = argv[i + 1];
  return next && !next.startsWith('--') ? next : true;
};

const HEADLESS = argv.includes('--headless');
const PORT = Number(arg('port', 8787));
const SEED = arg('seed', WORLD_CONFIG.seed);
const LOAD = arg('load', null);
const IDLE_SPEED = Number(arg('idle', 0));
const AUTOSAVE = !argv.includes('--no-autosave');

// --- Cerebro externo -------------------------------------------------------
//   --brain virtualbrain         activa el puente hacia VirtualBrain
//   --vb http://127.0.0.1:3100   URL del servicio de VirtualBrain
//   --pace 900                   ms reales por minuto simulado (ritmo del mundo)
const BRAIN = arg('brain', null);
const VB_URL = arg('vb', 'http://127.0.0.1:3100');
const PACE_MS = Math.max(5, Number(arg('pace', 50)));

console.log('╔══════════════════════════════════════════════════╗');
console.log('║   DIGITAL EARTH · mundo autónomo persistente      ║');
console.log('╚══════════════════════════════════════════════════╝');

// --- Arranque del mundo ----------------------------------------------------
let world;
if (LOAD) {
  const loaded = loadSnapshot({ name: String(LOAD) });
  if (loaded.ok) {
    world = loaded.world;
    console.log(`[world] snapshot restaurado: ${loaded.file} (tick ${world.clock.tick})`);
  } else {
    console.warn(`[world] no se pudo cargar "${LOAD}" (${loaded.reason}); se genera mundo nuevo`);
    world = new DigitalEarth({ seed: SEED }).init();
  }
} else {
  const t0 = Date.now();
  world = new DigitalEarth({ seed: SEED }).init();
  console.log(`[world] generado en ${Date.now() - t0} ms · semilla "${SEED}" · ${world.grid.width}x${world.grid.height} tiles`);
  console.log(`[world] biomas: ${Object.entries(world.biomeStats()).map(([k, v]) => `${k} ${v.percent}%`).join(', ')}`);
}
if (IDLE_SPEED > 0) world.clock.setSpeed(IDLE_SPEED);

console.log(`[life] plantas iniciales: ${world.flora.stats.total} · animales: ${world.fauna.animals.length}`);
console.log(`[life] organismos: ${world.humans.humans.map((h) => `${h.id}@(${h.position.x},${h.position.y})`).join(' · ')}`);
console.log(`[life] todos los organismos arrancan SIN cognición: ${world.humans.humans.map((h) => `${h.id}:brain=${h.cognition.connected}`).join(' · ')}`);

const registry = new BrainRegistry(world);
const autosave = AUTOSAVE ? createAutosaver(world, { name: 'autosave', everyTicks: 1440 }) : () => null;

// --- Cerebro externo: VirtualBrain ----------------------------------------
// El puente se registra como cerebro de cada organismo y usa VirtualBrain como
// conciencia. Si VirtualBrain no está levantado, Digital Earth sigue vivo: los
// organismos quedan sin quien los dirija y su cuerpo se apaga solo.
let bridge = null;
if (BRAIN === 'virtualbrain') {
  bridge = new VirtualBrainBridge({ world, registry, vbUrl: VB_URL });
  bridge.start();
  console.log(`[vb] puente VirtualBrain activo -> ${bridge.vbUrl} · ritmo ${PACE_MS} ms/min simulado`);
  console.log(`[vb] organismos: ${bridge.personas.map((p) => `${p.humanId}=${p.name}(${p.sex})`).join(' · ')}`);
} else if (BRAIN) {
  console.warn(`[vb] cerebro desconocido "${BRAIN}" (soportado: virtualbrain)`);
}

// --- Bucle de simulación ---------------------------------------------------
let lastRealtime = Date.now();
let accumulator = 0;
// PACE_MS = ms reales por minuto simulado. Con cerebro conectado conviene un
// ritmo lento (p. ej. 900 ms): el cerebro piensa en segundos reales y el cuerpo
// necesita minutos simulados para ejecutar lo que decide.
function simulationLoop() {
  const now = Date.now();
  const elapsed = now - lastRealtime;
  lastRealtime = now;

  if (world.clock.running) {
    const speed = world.clock.speed;
    if (speed > 0) {
      // Presupuesto: como máximo 512 ticks simulados por paso para no bloquear el event loop.
      const wanted = Math.max(1, Math.round((elapsed / PACE_MS) * speed));
      const ticks = Math.min(512, wanted);
      try {
        world.step(ticks);
      } catch (err) {
        console.error('[sim] error en step:', err?.stack ?? err);
      }
    }
  }

  // Las observaciones se empujan también en headless: un cerebro conectado
  // (puente VirtualBrain o cliente WebSocket) no depende del render.
  try {
    registry.pushObservations();
  } catch (err) {
    console.error('[brains] error empujando observaciones:', err?.message ?? err);
  }

  const saved = autosave();
  if (saved?.ok && saved.ticks) {
    console.log(`[persist] autosave tick ${saved.ticks} -> ${saved.file} (${(saved.bytes / 1024).toFixed(0)} KB)`);
  }

  if (HEADLESS && world.clock.tick % 1440 === 0) {
    const d = world.clock.describe();
    console.log(`[sim] día ${d.day} · ${d.clock} · ${d.seasonEs} · plantas ${world.flora.stats.total} · animales ${world.fauna.animals.length} · hum ${world.humans.humans.map((h) => (h.life.alive ? h.health.status : 'muerto')).join('/')}`);
  }
}

setInterval(simulationLoop, Math.min(PACE_MS, 250));

// --- Servidor HTTP + WebSocket --------------------------------------------
if (!HEADLESS) {
  const server = createHttpServer({ world, registry, bridge });

  attachWebSocket(server, {
    path: '/brain',
    onConnection: (conn, url) => {
      const query = Object.fromEntries(url.searchParams.entries());
      const hello = {
        type: 'hello',
        humanId: query.humanId ?? query.organism ?? null,
        brainId: query.brainId ?? null,
        adapter: query.adapter ?? 'generic',
        protocol: query.protocol ?? PROTOCOL,
      };

      const check = validateHello(hello);
      if (!check.ok) {
        conn.send({ type: 'error', reason: check.reason });
        conn.close(1008, 'handshake_failed');
        return;
      }

      const res = registry.connect(conn, hello);
      if (!res.ok) {
        conn.close(1008, res.reason ?? 'connect_failed');
        return;
      }
      const session = res.session;

      conn.on('message', (raw) => {
        let msg;
        try {
          msg = JSON.parse(raw);
        } catch {
          conn.send({ type: 'error', reason: 'invalid_json' });
          return;
        }
        registry.handleMessage(session, msg);
      });
      conn.on('close', () => registry.disconnect(session.brainId, 'transport_closed'));
    },
  });

  server.listen(PORT, () => {
    console.log(`[http]  render:   http://localhost:${PORT}/`);
    console.log(`[http]  mundo:    http://localhost:${PORT}/api/world`);
    console.log(`[http]  humanos:  http://localhost:${PORT}/api/humans`);
    console.log(`[http]  protocolo:http://localhost:${PORT}/api/protocol`);
    console.log(`[ws]    cerebro:  ws://localhost:${PORT}/brain?humanId=HUMAN_001&brainId=BRAIN_INSTANCE_001`);
    console.log('[listo] el mundo ya está evolucionando. Ctrl+C para salir.');
  });

  // --- Cierre ordenado -----------------------------------------------------
  const shutdown = () => {
    console.log('\n[exit] guardando estado...');
    try {
      const saved = saveSnapshot(world, { name: 'shutdown' });
      console.log(`[exit] snapshot: ${saved.file} (tick ${world.clock.tick})`);
    } catch (err) {
      console.error('[exit] no se pudo guardar:', err?.message ?? err);
    }
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

// --- CLI headless ---------------------------------------------------------
if (HEADLESS) {
  const ticksArg = arg('ticks', null);
  if (ticksArg) {
    const total = Math.max(1, Number(ticksArg));
    console.log(`[sim] ejecutando ${total} ticks (${(total / 1440).toFixed(2)} días simulados)...`);
    const t0 = Date.now();
    world.step(total);
    console.log(`[sim] completado en ${Date.now() - t0} ms`);
    const d = world.clock.describe();
    console.log(`[sim] ${JSON.stringify(d)}`);
    console.log(`[sim] humanos: ${JSON.stringify(world.humans.humans.map((h) => world.humans.summary(h.id)), null, 1).slice(0, 1200)}`);
    const saved = saveSnapshot(world, { name: arg('save', 'headless') });
    console.log(`[persist] ${saved.file} (${(saved.bytes / 1024).toFixed(0)} KB)`);
    process.exit(0);
  }
  console.log(`[sim] headless: mundo en marcha a ${world.clock.speed}x. Ctrl+C para salir.`);
  process.on('SIGINT', () => {
    saveSnapshot(world, { name: 'headless-shutdown' });
    process.exit(0);
  });
}
