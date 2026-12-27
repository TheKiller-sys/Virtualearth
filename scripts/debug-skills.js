// Diagnóstico del sistema de habilidades motoras.
// Uso: node scripts/debug-skills.js [ticks]

import { DigitalEarth } from '../src/sim/world.js';

const ticks = Number(process.argv[2] ?? 2400);
const world = new DigitalEarth({ seed: 'skills-debug' });
world.init();

const t0 = Date.now();
for (let n = 0; n < ticks; n += 100) world.step(Math.min(100, ticks - n));
console.log(`[skills] ${ticks} ticks en ${Date.now() - t0} ms\n`);

for (const [id, brain] of world.brains.brains) {
  const s = brain.skills.stats();
  const human = world.humans.get(id);
  const d = brain.drives.values;
  console.log(`=== ${id} · ${brain.persona.name} ===`);
  console.log(`  viva: ${human.life.alive} · ${human.health?.status ?? '?'}`);
  console.log(`  decisiones: ${brain.decisions} · rechazadas: ${brain.rejectedCommands}`);
  console.log(`  impulsos: sed ${d.thirst?.toFixed(2)} hambre ${d.hunger?.toFixed(2)} frio ${d.cold?.toFixed(2)} fatiga ${d.fatigue?.toFixed(2)}`);
  console.log(`  inventario: ${human.inventory.items.map((i) => `${i.id}x${(i.count ?? i.amount ?? 1).toFixed?.(1) ?? 1}`).join(' ') || '(vacío)'}`);
  console.log(`  habilidades: ${s.total} (creadas ${s.created}, completadas ${s.completed}, descartadas ${s.discarded})`);
  console.log(`  fases: ${JSON.stringify(s.byStage)} · origen: ${JSON.stringify(s.byOrigin)}`);
  console.log(`  repertorio: ${s.repertoire} primitivas · en curso: ${s.running}`);
  for (const sk of s.skills) {
    console.log(`    · ${sk.id} «${sk.name}» ${sk.label} [${sk.origin}] ${sk.stage} prof=${sk.proficiency} ok=${sk.successes} fail=${sk.failures} q=${sk.q} :: ${sk.steps.join('>')}`);
  }
  console.log('');
}
