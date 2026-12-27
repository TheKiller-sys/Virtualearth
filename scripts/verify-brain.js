// Verificación del cerebro: lenguaje, identidad y homeostasis tras N ticks.
import { DigitalEarth } from '../src/sim/world.js';

const TICKS = Number(process.argv[2] ?? 2400);
const w = new DigitalEarth({ seed: process.argv[3] ?? 'digital-earth-brain' });
w.init();
for (let n = 0; n < TICKS; n += 100) w.step(Math.min(100, TICKS - n));

for (const [id, b] of w.brains.brains) {
  const h = w.humans.get(id);
  const i = w.humans.observation(id).interoception;
  const d = b.describe();
  console.log('===', id, b.persona.name, `(${b.persona.sex})`);
  console.log('  vivo', h.life.alive, '| salud', h.health.status,
    '| hambre', (i.hunger ?? 0).toFixed(2),
    '| sed', (i.thirst ?? 0).toFixed(2),
    '| temp', (i.skinTemperatureC ?? 0).toFixed(1));
  console.log('  drives: hambre', d.drives.hunger, 'sed', d.drives.thirst, 'frío', d.drives.cold, 'sueño', d.drives.fatigue);
  console.log('  decisiones', d.decisions, '| rechazadas', d.rejectedCommands, '| última', d.lastChosen);
  console.log('  lenguaje:', d.language.stage, '| lexicón', d.language.lexiconSize,
    '| inventadas', d.language.invented, '| comp', d.language.comprehensionAccuracy,
    '| imit', d.language.imitationAccuracy, '| esquemas', d.language.schemas,
    '| construcciones', d.language.constructions);
  console.log('  vocab:', d.language.vocabulary.slice(0, 8).map((x) => `${x.form}=${x.means}(${x.strength})`).join(' '));
  const idn = d.identity;
  console.log('  identidad: agencia', idn.agency, '| autoestima', idn.selfEsteem,
    '| coherencia', idn.coherence, '| madurez', idn.maturity, '| discrepancia', idn.selfDiscrepancy);
  console.log('  autoconcepto', JSON.stringify(idn.selfConcept), '| rasgos', JSON.stringify(idn.traits));
  console.log('  posibles yos', JSON.stringify(idn.possibleSelves), '| yo ideal', JSON.stringify(idn.idealSelf));
  console.log('  capítulo', idn.currentChapter, '| narrativa', JSON.stringify(idn.narrative));
  console.log('  protoSelf', JSON.stringify(idn.protoSelf));
}
const health = w.brains.health();
console.log('\nconvergencia léxica', JSON.stringify(health._sharedVocabulary));
console.log('interlocuciones (últimas 4)', JSON.stringify(w.brains.utteranceLog.slice(-4)));
