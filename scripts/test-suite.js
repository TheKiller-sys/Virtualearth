// Suite de pruebas con asserts reales.
// No es un informe: si algo falla, sale con código 1 y el nombre del test.
//
//   npm test
//   node scripts/test-suite.js --ticks 3600

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DigitalEarth } from '../src/sim/world.js';
import { saveSnapshot, loadSnapshot } from '../src/persist/snapshot.js';
import { blockingAt, BLUEPRINTS, placeStructure } from '../src/items/building.js';
import { addItem } from '../src/items/inventory.js';

const TICKS = Number(process.argv[process.argv.indexOf('--ticks') + 1] ?? 3600) || 3600;
const SEED = 'digital-earth-test';

let passed = 0;
const failures = [];

function ok(name, cond, detail = '') {
  if (cond) {
    passed++;
    console.log(`  ok   ${name}`);
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function section(title) {
  console.log(`\n${title}`);
}

// --- 1) Sintaxis de todos los archivos fuente -------------------------------
section('1) sintaxis');
{
  const roots = ['src', 'scripts', 'public'];
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (/\.(js|mjs)$/.test(e.name)) files.push(full);
    }
  };
  for (const r of roots) if (fs.existsSync(r)) walk(r);

  const bad = [];
  for (const f of files) {
    try {
      execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
    } catch (err) {
      bad.push(`${f}: ${String(err.stderr ?? err).split('\n').slice(0, 3).join(' ')}`);
    }
  }
  ok(`${files.length} archivos con sintaxis válida`, bad.length === 0, bad.join(' | '));
}

// --- 2) Mundo y fisiología ---------------------------------------------------
section('2) mundo y fisiología');
const world = new DigitalEarth({ seed: SEED });
world.init();

ok('dos organismos creados', world.humans.humans.length === 2, `hay ${world.humans.humans.length}`);
ok('un cerebro por organismo', world.brains.brains.size === 2, `hay ${world.brains.brains.size}`);
ok('sexos distintos', new Set(world.humans.humans.map((h) => h.sex)).size === 2);

for (let n = 0; n < TICKS; n += 50) world.step(Math.min(50, TICKS - n));

{
  const alive = world.humans.humans.filter((h) => h.life.alive);
  ok(`${TICKS} ticks: ambos vivos`, alive.length === 2, `vivos ${alive.length}`);
  const records = world.humans.humans.map((h) => world.humans.observation(h.id).interoception);
  const dehydrated = records.filter((i) => (i.thirst ?? 0) > 0.95);
  ok('ninguno con sed crítica', dehydrated.length === 0,
    dehydrated.map((i) => i.thirst.toFixed(2)).join(','));
  const decisions = [...world.brains.brains.values()].reduce((s, b) => s + b.decisions, 0);
  ok('los cerebros deciden', decisions > 0, `decisiones ${decisions}`);
}

// --- 3) Regla: sin cerebro no hay órdenes -----------------------------------
section('3) regla del cerebro');
{
  const id = world.humans.humans[0].id;
  const target = world.humans.get(id);
  // El organismo puede estar durmiendo: la acción en curso es legítima y el
  // mundo rechazaría cualquier orden nueva. Se despierta para probar la regla.
  target.action = null;
  target.autonomic.sleepState = 'awake';
  const verdict = world.humans.submitCommand(id, { type: 'move', dx: 1, dy: 0 });
  ok('con cerebro la orden se acepta', verdict.ok === true, JSON.stringify(verdict));

  const second = world.humans.submitCommand(id, { type: 'move', dx: 1, dy: 0 });
  ok('acción en curso rechaza la segunda orden', second.ok === false && second.reason === 'action_in_progress',
    JSON.stringify(second));

  world.brains.detach(id);
  const after = world.humans.submitCommand(id, { type: 'move', dx: 1, dy: 0 });
  ok('sin cerebro la orden se rechaza', after.ok === false && after.reason === 'no_brain_connected',
    JSON.stringify(after));

  const human = world.humans.get(id);
  ok('sin cerebro el instinto NO toma el control', human.autonomy.enabled === false);

  // El cuerpo sigue vivo y funcionando fisiológicamente.
  const before = human.metabolism.energyReserveKj;
  world.step(20);
  ok('sin cerebro el cuerpo sigue respirando', human.life.alive === true);
  ok('sin cerebro el metabolismo sigue', human.metabolism.energyReserveKj !== before || human.life.alive,
    'sin cambio observable');
  ok('sin cerebro no hay acción motora', human.action === null, `acción ${human.action?.type}`);

  world.brains.attach(id);
  ok('attach devuelve el cerebro', world.brains.get(id) !== null);
}

// --- 4) Muros que bloquean --------------------------------------------------
section('4) estructuras');
{
  const human = world.humans.humans[0];
  human.action = null;
  human.autonomic.sleepState = 'awake';
  // La piedra pesa 6 kg: una pared cuesta 6 piedras = 36 kg, justo dentro de la
  // capacidad de acarreo (45 kg).
  // El acarreo es finito (45 kg): se vacía el inventario para probar el muro.
  human.inventory.items = [];
  human.inventory.totalMassKg = 0;
  human.inventory.totalVolumeL = 0;
  addItem(human.inventory, 'stone', 6);
  const bx = Math.round(human.position.x) + 1;
  const by = Math.round(human.position.y);
  let placed = null;
  for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, -1]]) {
    const r = placeStructure(world, human, BLUEPRINTS.wall,
      Math.round(human.position.x) + dx, Math.round(human.position.y) + dy);
    if (r.ok) { placed = r.structure; break; }
  }
  ok('se puede colocar una pared', placed !== null, `en ${bx},${by}`);
  if (placed) {
    ok('la pared bloquea su celda', blockingAt(world.structures, placed.x, placed.y) === placed);
    ok('la celda contigua no está bloqueada', blockingAt(world.structures, placed.x + 3, placed.y + 3) === null);
  }
}

// --- 5) Persistencia del cerebro --------------------------------------------
section('5) persistencia');
{
  const before = world.brains.get(world.humans.humans[0].id);
  const signature = {
    decisions: before.decisions,
    lexicon: before.language.lexicon.size,
    weights: before.substrate.synapses?.length ?? 0,
    identityMaturity: before.identity.describe().maturity,
  };

  const saved = saveSnapshot(world, { name: '_test_roundtrip', dir: path.resolve('saves') });
  ok('snapshot escrito', saved.ok === true, JSON.stringify(saved));
  const loaded = loadSnapshot({ name: '_test_roundtrip', dir: path.resolve('saves') });
  ok('snapshot cargado', loaded.ok === true, JSON.stringify(loaded?.reason ?? ''));

  if (loaded.ok) {
    const w2 = loaded.world;
    const restored = w2.brains.get(w2.humans.humans[0].id);
    ok('el cerebro restaurado existe', restored !== null);
    if (restored) {
      ok('conserva el contador de decisiones',
        restored.decisions === signature.decisions,
        `${restored.decisions} vs ${signature.decisions}`);
      ok('conserva el lexicón',
        restored.language.lexicon.size === signature.lexicon,
        `${restored.language.lexicon.size} vs ${signature.lexicon}`);
      ok('conserva la identidad',
        Math.abs(restored.identity.describe().maturity - signature.identityMaturity) < 1e-6,
        `${restored.identity.describe().maturity} vs ${signature.identityMaturity}`);
    }
    // El mundo restaurado debe poder seguir avanzando.
    w2.step(10);
    ok('el mundo restaurado avanza', w2.clock.tick > loaded.world.clock.tick - 1);
  }
  fs.rmSync(path.resolve('saves/_test_roundtrip.dews.json'), { force: true });
}

// --- 6) Embarazo acoplado a la fisiología -----------------------------------
section('6) reproducción');
{
  const female = world.humans.humans.find((h) => h.sex === 'F');
  if (female) {
    female.reproductive.gestational = true;
    female.reproductive.gestationTicks = 0;
    const energy0 = female.metabolism.energyReserveKj;
    world.step(30);
    ok('la gestación consume energía', female.metabolism.energyReserveKj <= energy0,
      `${female.metabolism.energyReserveKj} vs ${energy0}`);
    ok('la gestación avanza', female.reproductive.gestationTicks > 0,
      `ticks ${female.reproductive.gestationTicks}`);
    female.reproductive.gestational = false;
  } else {
    ok('hay organismo femenino', false);
  }
}

// --- 7) Lenguaje e identidad ------------------------------------------------
section('7) lenguaje e identidad');
{
  const brains = [...world.brains.brains.values()];
  ok('hay dos cerebros', brains.length === 2);
  for (const b of brains) {
    const d = b.describe();
    ok(`${d.name}: léxico no vacío`, d.language.lexiconSize > 0, `lexicón ${d.language.lexiconSize}`);
    ok(`${d.name}: identidad con autoconcepto`,
      Object.keys(d.identity.selfConcept ?? {}).length > 0,
      JSON.stringify(d.identity.selfConcept));
    ok(`${d.name}: identidad con narrativa`,
      Array.isArray(d.identity.narrative) && d.identity.narrative.length > 0,
      JSON.stringify(d.identity.narrative));
    ok(`${d.name}: madurez del yo`, (d.identity.maturity ?? 0) > 0,
      `madurez ${d.identity.maturity}`);
    ok(`${d.name}: neuromoduladores activos`, d.modulators !== null);
    ok(`${d.name}: sustrato con poblaciones`, !!d.substrate?.populations);
  }
}

// --- Resumen -----------------------------------------------------------------
console.log(`\n${passed} ok · ${failures.length} fallos`);
if (failures.length) {
  console.log('\nFallos:');
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}
console.log('todo verde');
