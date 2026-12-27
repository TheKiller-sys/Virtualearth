import { DigitalEarth } from '../src/sim/world.js';

const world = new DigitalEarth({ seed: 'digital-earth-brain' });
world.init();

const reasons = new Map();
const orig = world.humans.submitCommand.bind(world.humans);
world.humans.submitCommand = (id, cmd, opts) => {
  const r = orig(id, cmd, opts);
  const key = `${id} ${cmd.type} -> ${r.ok ? 'ok' : r.reason + (r.detail ? ':' + r.detail : '')}`;
  reasons.set(key, (reasons.get(key) ?? 0) + 1);
  return r;
};

for (let n = 0; n < 2400; n += 100) world.step(100);

console.log('MOTIVOS:');
for (const [k, v] of [...reasons.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`  ${v}  ${k}`);

for (const id of ['HUMAN_001', 'HUMAN_002']) {
  const h = world.humans.get(id);
  const i = world.humans.observation(id).interoception;
  console.log(`\n${id}: sed=${i.thirst} hambre=${i.hunger} hidrat=${i.hydration} osm?`,
    `temp piel=${i.skinTemperatureC} nucleo=${i.coreTemperatureC}`,
    `pos=(${h.position.x.toFixed(1)},${h.position.y.toFixed(1)})`,
    `acción=${h.action?.type ?? '-'} ticks=${h.action?.ticksLeft ?? 0}`);
  console.log('  agua en la celda:', world.grid.isFreshWater[world.grid.idx(Math.round(h.position.x), Math.round(h.position.y))] === 1,
    'temp terreno:', world.grid.temperature[world.grid.idx(Math.round(h.position.x), Math.round(h.position.y))].toFixed(1));
}
console.log('\nclock:', world.clock.describe());
