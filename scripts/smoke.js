import { spawn } from 'node:child_process';

// Smoke test: arranca el servidor real y ejercita la API + el WebSocket de cerebros.

const PORT = 8791;
const child = spawn(process.execPath, ['src/server/index.js', '--port', String(PORT), '--seed', 'smoke', '--no-autosave'], {
  cwd: process.cwd(),
  stdio: ['ignore', 'pipe', 'pipe'],
});

let serverLog = '';
child.stdout.on('data', (d) => { serverLog += d.toString(); });
child.stderr.on('data', (d) => { serverLog += d.toString(); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(path) {
  const res = await fetch(`http://localhost:${PORT}${path}`);
  return { status: res.status, body: await res.json() };
}
async function post(path, data) {
  const res = await fetch(`http://localhost:${PORT}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(data),
  });
  return { status: res.status, body: await res.json() };
}

async function main() {
  // espera arranque
  for (let i = 0; i < 60; i++) {
    try {
      const h = await get('/api/health');
      if (h.body.ok) break;
    } catch { /* aún no */ }
    await sleep(250);
  }

  const health = await get('/api/health');
  console.log('health       ', health.status, health.body.service, 'protocol', health.body.protocol);

  const humans = await get('/api/humans');
  console.log('humans       ', humans.status, humans.body.humans.map((h) => `${h.id}:${h.alive ? 'vivo' : 'muerto'}`).join(' '));

  const layers = await get('/api/world/layers');
  console.log('layers       ', layers.status, `${layers.body.width}x${layers.body.height}`, 'capas:', Object.keys(layers.body).filter((k) => typeof layers.body[k] === 'string').join(','));

  const world = await get('/api/world');
  console.log('world        ', world.status, 'tick', world.body.world.clock.tick, 'plantas', world.body.world.populations.plants, 'animales', world.body.world.populations.animals);

  // 1) El organismo nace con su cerebro NATIVO ya adjunto. Se informa y se
  //    corta, porque la regla "sin cerebro no se aceptan órdenes" sólo se
  //    puede comprobar con el organismo desconectado.
  const before = await get('/api/humans/HUMAN_001');
  console.log('cerebro nativo', before.status,
    'conectado', before.body.human?.brain?.connected ?? '-',
    'brainId', before.body.human?.brain?.brainId ?? '-');
  await post('/api/humans/HUMAN_001/disconnect', {});
  await sleep(250);

  // 1b) Sin cerebro conectado -> la orden DEBE rechazarse
  const rejected = await post('/api/humans/HUMAN_001/command', { action: { type: 'move', dx: 1, dy: 0, minutes: 5 } });
  console.log('sin cerebro  ', rejected.status, JSON.stringify(rejected.body));

  // 2) Conectar cerebro por HTTP y ordenar movimiento
  const connect = await post('/api/humans/HUMAN_001/connect', { brainId: 'BRAIN_INSTANCE_001' });
  console.log('connect      ', connect.status, JSON.stringify(connect.body));

  const accepted = await post('/api/humans/HUMAN_001/command', { seq: 1, action: { type: 'move', dx: 1, dy: 0, minutes: 5 } });
  console.log('con cerebro  ', accepted.status, JSON.stringify(accepted.body));

  const busy = await post('/api/humans/HUMAN_001/command', { seq: 2, action: { type: 'move', dx: 0, dy: 1, minutes: 5 } });
  console.log('ocupado      ', busy.status, JSON.stringify(busy.body));

  // 3) Observación sensorial completa
  const obs = await get('/api/humans/HUMAN_001/observation');
  const o = obs.body.observation;
  console.log('observación  ', obs.status,
    'visionTiles', o?.sensors?.vision?.tiles?.length ?? '-',
    'entidades', o?.sensors?.vision?.entities?.length ?? '-',
    'audición', o?.sensors?.hearing?.length ?? '-',
    'olores', o?.sensors?.olfaction?.length ?? '-',
    'hambre', o?.interoception?.hunger,
    'FC', Math.round(o?.interoception?.heartRateBpm));

  // 4) Desconectar: la acción en curso debe cancelarse y el cuerpo seguir vivo
  await post('/api/humans/HUMAN_001/disconnect', {});
  await sleep(400);
  const after = await get('/api/humans/HUMAN_001');
  console.log('tras cortar  ', after.status, 'brain', after.body.human.brain.connected, 'action', JSON.stringify(after.body.human.action), 'alive', after.body.human.alive);

  // 5) WebSocket de cerebro
  await testWebSocket();

  console.log('\n--- log del servidor (últimas líneas) ---');
  console.log(serverLog.split('\n').slice(-8).join('\n'));
}

async function testWebSocket() {
  if (typeof WebSocket === 'undefined') {
    console.log('websocket    (Node sin WebSocket global: omitido)');
    return;
  }
  await new Promise((resolve) => {
    const ws = new WebSocket(`ws://localhost:${PORT}/brain?humanId=HUMAN_002&brainId=BRAIN_INSTANCE_002`);
    const seen = [];
    let done = false;
    // `close()` dispara `onerror` en algunos runtimes: sin guard el smoke
    // imprimía "websocket ERROR" aunque el protocolo hubiera funcionado.
    const finish = (label) => {
      if (done) return;
      done = true;
      if (label) console.log('websocket     ERROR');
      try { ws.close(); } catch { /* ya cerrado */ }
      resolve();
    };
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'hello', humanId: 'HUMAN_002', brainId: 'BRAIN_INSTANCE_002', adapter: 'generic' }));
    };
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      seen.push(msg.type);
      if (msg.type === 'welcome') {
        ws.send(JSON.stringify({ type: 'command', seq: 7, action: { type: 'drink' } }));
      }
      if (msg.type === 'command_result') {
        console.log('websocket    ', 'welcome+obs:', seen.filter((t) => t === 'observation').length,
          'ok:', msg.ok, msg.reason ? `reason:${msg.reason}` : '');
        finish();
      }
    };
    ws.onerror = () => finish('ERROR');
    setTimeout(() => finish(), 4000);
  });
}

main()
  .catch((err) => console.error('SMOKE ERROR', err))
  .finally(async () => {
    await sleep(200);
    child.kill();
    process.exit(0);
  });
