// Test de vida: simula un mundo headless y comprueba que ocurren los eventos
// que pediste: movimiento, acciones, reproducción, ataques, ADN.
import { DigitalEarth } from '../src/sim/world.js';

const world = new DigitalEarth({ seed: 'life-test' }).init();

const start = world.humans.humans.map((h) => ({ id: h.id, x: h.position.x, y: h.position.y }));

// Simula ~2 días simulados (2880 ticks) a pasos de 10.
const TOTAL = 2880;
for (let t = 0; t < TOTAL; t += 10) {
  world.step(10);
}

const end = world.humans.humans.map((h) => ({
  id: h.id, x: Math.round(h.position.x * 10) / 10, y: Math.round(h.position.y * 10) / 10,
  alive: h.life.alive, gen: h.genome?.generation ?? 0, age: Math.round(h.life.ageYears * 10) / 10,
  action: h.action?.type ?? null, pregnant: !!h.reproductive?.gestational,
  inv: h.inventory.items.map((i) => i.id).join(','),
}));

let moved = 0;
for (const s of start) {
  const e = end.find((x) => x.id === s.id);
  if (e && Math.hypot(e.x - s.x, e.y - s.y) > 0.5) moved++;
}

const eventCounts = {};
for (const ev of world.events) eventCounts[ev.type] = (eventCounts[ev.type] || 0) + 1;

console.log('=== HUMANOS ===');
console.log('iniciales:', start.length, '· finales:', end.length, '· movidos:', moved);
for (const h of end.slice(0, 12)) console.log(JSON.stringify(h));
console.log('=== EVENTOS ===');
const keys = ['birth', 'conception', 'attack', 'hunt', 'organism_death', 'harvested', 'resource_gathered', 'courtship'];
for (const k of keys) console.log(k.padEnd(20), eventCounts[k] || 0);
console.log('=== ADN DEL MUNDO ===');
console.log(JSON.stringify({
  births: world.dna.births, deaths: world.dna.deaths, mutations: world.dna.mutations,
  maxGeneration: world.dna.maxGeneration,
  humanDiversity: world.dna.status(world).humanDiversity,
  animalDiversity: world.dna.status(world).animalDiversity,
}));
console.log('animales:', world.fauna.animals.length, '· plantas:', world.flora.stats.total);
console.log('humanAttacks:', world.fauna.stats.humanAttacks, '· kills:', world.fauna.stats.kills);
