// Prueba del cerebro nativo: arranca un mundo, lo deja vivir y mide si los
// organismos deciden solos, si sobreviven y si el lenguaje converge.
import { DigitalEarth } from '../src/sim/world.js';

const TICKS = Number(process.argv[2] ?? 1200);
const world = new DigitalEarth({ seed: 'digital-earth-brain' });
world.init();

console.log('[brain] cerebros adjuntos:', [...world.brains.brains.keys()].join(', '));
for (const [id, b] of world.brains.brains) {
  console.log(`  ${id} -> ${b.brainId} · ${b.persona.name} (${b.persona.sex}) · ${b.persona.archetype}`);
}

const t0 = Date.now();
const decisions0 = [...world.brains.brains.values()].map((b) => b.decisionCount);

for (let n = 0; n < TICKS; n += 100) {
  world.step(Math.min(100, TICKS - n));
}

const ms = Date.now() - t0;
console.log(`\n[brain] ${TICKS} ticks en ${ms} ms (${(ms / TICKS).toFixed(2)} ms/tick)`);

for (const [id, b] of world.brains.brains) {
  const h = world.humans.get(id);
  const d = b.describe();
  console.log(`\n=== ${id} · ${b.persona.name} (${b.persona.sex}) ===`);
  console.log(`  vivo: ${h.life.alive} · salud: ${h.health.status} · edad: ${h.life.ageYears?.toFixed?.(2) ?? h.life.ageYears} años`);
  console.log(`  decisiones: ${d.decisions} · rechazadas: ${d.rejectedCommands}`);
  console.log(`  última acción: ${d.lastChosen}`);
  console.log(`  impulsos:`, d.drives);
  console.log(`  impulso dominante: ${d.dominantDrive.drive} (${d.dominantDrive.value})`);
  console.log(`  afecto:`, d.affect);
  console.log(`  moduladores DA/5HT/NE/cortisol:`,
    d.modulators.dopamine.level, d.modulators.serotonin.level,
    d.modulators.noradrenaline.level, d.modulators.cortisol.level);
  console.log(`  sustrato:`, d.substrate.populations);
  console.log(`  memoria:`, d.memory);
  console.log(`  lenguaje:`, {
    stage: d.language.stage,
    lexicón: d.language.lexiconSize,
    inventadas: d.language.invented,
    comprensión: d.language.comprehensionAccuracy,
    imitación: d.language.imitationAccuracy,
    dominante: d.language.dominant,
  });
  console.log(`  vocabulario:`, d.language.vocabulary.slice(0, 8).map((w) => `${w.form}=${w.means}(${w.strength})`).join(' '));
  console.log(`  última emisión:`, d.lastUtterance);
  console.log(`  oyó:`, d.heard.slice(-3));
}

const health = world.brains.health();
console.log('\n[convergencia léxica]', health._sharedVocabulary);
console.log('\n[interlocuciones]', world.brains.utteranceLog.slice(-6));
