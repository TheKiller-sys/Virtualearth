# DIGITAL EARTH

Mundo digital autónomo: un planeta 2D top-down que simula geografía, clima, ciclo del agua,
geología, fuego, ecosistemas y dos organismos humanos con fisiología completa. La cognición
**no vive en el cuerpo**: la aporta un **cerebro nativo de neurociencia**, embebido en el bucle
de simulación, sin LLM y sin dependencias externas.

No es un videojuego. Es un sistema con reglas propias que evoluciona aunque nadie lo mire.

---

## Arrancar

Cero dependencias. Solo Node ≥ 20.

```bash
npm start                                # mundo + cerebro nativo + API + WebSocket + render
npm run sim                              # solo simulación (headless)
node src/server/index.js --port 8787 --seed mi-planeta
node src/server/index.js --idle 64       # arranca a velocidad 64x
node src/server/index.js --load autosave # restaura un snapshot
node src/server/index.js --headless --ticks 1440 --save prueba
```

- Render: `http://localhost:8787/`
- API: `http://localhost:8787/api/world`
- Protocolo de cerebros: `GET /api/protocol`
- WebSocket cerebro: `ws://localhost:8787/brain?humanId=HUMAN_001&brainId=BRAIN_INSTANCE_001`

### Verificación

```bash
npm run check        # sintaxis de los 59 archivos
npm run brain        # 2400 ticks + estado completo de ambos cerebros
npm run brain:verify # lenguaje, identidad y homeostasis tras N ticks
npm run brain:debug  # diagnóstico: rechazos, agua, temperatura
npm run brain:language
npm run life         # movimiento, acciones, reproducción, ataques, ADN
npm run smoke        # servidor real: API REST + WebSocket
npm test             # suite con asserts: 40 pruebas, sale con código 1 si algo falla
```

`npm test` no es un informe: verifica sintaxis, homeostasis, la regla del cerebro
(`no_brain_connected` y que el instinto no tome el control al cortarlo), muros que
bloquean, ida y vuelta de la persistencia del cerebro, gestación y estado de la
identidad. Cualquier regresión rompe la build.

---

## Arquitectura

```
src/                                        59 archivos · 16 350 líneas
  util/      rng determinista · ruido (fBm, ridged, warped) · matemática
  world/     config · grid (arrays tipados) · terrain · hydrology · climate · geology · fire · biomes
  sim/       clock (día/mes/año/estación) · world (orquestador, subsistemas escalonados)
  flora/     species (catálogo) · flora (crecimiento, reproducción, muerte)
  fauna/     species (catálogo) · fauna (metabolismo, depredación, reproducción)
  human/     physiology · sensors · actions · human · instinct
  items/     items · inventory · crafting · building
  genetics/  genome (crossover + mutación) · world-dna (ADN del planeta)
  brain/     cerebro nativo — 14 módulos, 6 659 líneas (ver abajo)
  brains/    protocol · registry · personas · virtualbrain-bridge (opcional)
  persist/   snapshot (guardar/cargar/autosave)
  server/    index · http (REST) · ws (RFC 6455 implementado a mano)
public/      index.html + client.js (canvas 2D top-down, sin build)
scripts/     check-syntax · test-brain · verify-brain · debug-* · test-life · smoke · vb-service
```

---

## El mundo

- **256×256 tiles** (1 tile = 4 m) en `Float32Array` planos: 65 536 celdas.
- Generación procedural determinista: continentes con *domain warping*, cordilleras *ridged*,
  volcanes, y **nivel del mar calibrado por percentil** para garantizar ~55 % de tierra.
- Hidrología: D8 por descenso más pronunciado, acumulación de flujo, lagos endorreicos,
  ríos, infiltración, percolación a acuífero, escorrentía y caudal base.
- Clima: latitud + estación (con hemisferios invertidos) + gradiente altitudinal + ciclo
  diario, viento estacional con turbulencia, evaporación, advección semi-lagrangiana,
  condensación, lluvia, nieve, fusión, tormentas y rayos que pueden prender fuego.
- Geología: yacimientos por ruido y contexto (carbón, hierro, cobre, oro, arcilla, sal,
  azufre, cristal), sistemas de cuevas 3D, erosión, sedimentación y formación de suelo.
- Fuego: ignición por rayo, calor o volcán; propagación avivada por el viento;
  evapora humedad, mata flora, deja ceniza y cicatriz.
- El mundo avanza **sin renderizado y fuera de cámara**. El reloj es independiente del
  bucle de dibujo.

## La biosfera

- **13 especies vegetales** (robles, pinos, palmeras, cactus, arbustos, hierba, juncos,
  loto, flores, hongos, musgo, alga) con tolerancias térmicas e hídricas, crecimiento
  limitado por luz/agua/nutrientes, reproducción con competencia por espacio y muerte
  por vejez, estrés o fuego.
- **12 especies animales** (mamíferos, aves, reptiles, anfibios, peces, insectos) con
  metabolismo ligado a la masa, homeotermia/ectotermia, hambre, sed, miedo, huida,
  depredación, carroñeo, reproducción con gestación, camadas y senescencia.
- Relaciones: herbivoría, depredación, polinización, competencia, descomposición.

### Los dos organismos humanos

`HUMAN_001` (Mara) y `HUMAN_002` (Iker). Cada uno es un **estado fisiológico**, no un personaje.

Sistemas modelados en `src/human/physiology.js`:

| Sistema | Qué simula |
|---|---|
| Anatomía | masa magra/grasa, esqueleto con integridad por articulación, musculatura, piel |
| Cardiovascular | FC, volumen sistólico, gasto cardíaco, presión arterial, volemia, hematocrito, SpO₂, perfusión por órgano |
| Respiratorio | frecuencia, volumen corriente, ventilación minuto, VO₂, PaCO₂, disnea |
| Digestivo | estómago con vaciado, intestino, absorción de kJ y agua, saciedad |
| Metabolismo | BMR por masa, glucógeno, glucosa, lactato, cetonas, agua corporal total |
| Termorregulación | gradiente cutáneo, convección, radiación, sudoración, temblor, vasodilatación/constricción |
| Autónomo | tono simpático/parasimpático, vigilancia, presión de sueño, arquitectura REM/profundo |
| Endocrino | insulina, glucagón, adrenalina, cortisol, aldosterona, ADH, tiroides, grelina, leptina, melatonina |
| Inmunológico | carga patógena, inflamación, fiebre, anticuerpos, infección de heridas |
| Reproductivo | ciclo menstrual, ovulación, espermatogénesis, gestación, declive por edad |
| Salud | heridas con sangrado e infección, enfermedades, dolor, condición corporal |
| Motores | fuerza, coordinación, destreza, equilibrio, resistencia, velocidad máxima |

Acoplamiento real: moverse → aumenta el consumo → sube el gasto cardíaco y la respiración →
genera calor → sudoración → pérdida de agua → sube la osmolaridad → sed.

**El cuerpo no decide.** Solo reflejos autonómicos: respirar, bombear, sudar, temblar, orinar.
Toda decisión viene del cerebro, y toda orden se valida contra lo que el cuerpo puede hacer.

---

## El cerebro nativo (`src/brain/`)

Cerebro de neurociencia clásica, sin LLM, sin red neuronal entrenada, sin reglas de guion.
14 módulos, 6 659 líneas. Se adjunta solo en `world.init()` (`src/sim/world.js:71`) y se
ejecuta en cada tick (`src/sim/world.js:189`).

| Módulo | Qué modela | Referencia |
|---|---|---|
| `substrate.js` | 264 neuronas LIF (48 sensoriales, 96 asociativas, 32 motoras, 48 límbicas, 16 de recompensa, 24 inhibitorias). STDP de **tres factores** con traza de elegibilidad, adaptación AHP, poda sináptica, `motorVote()` por z-score de población | Frémaux & Gerstner 2016 · Bi & Poo 1998 · Turrigiano 2008 |
| `neuromodulators.js` | DA fásica bifásica, 5-HT, NE (fásica tónica), ACh, cortisol con eje HPA, oxitocina, endorfina, melatonina, orexina, adenosina, acoplamientos cruzados | Schultz 1997 · Aston-Jones 2005 · Hasselmo 1999 |
| `thalamus.js` | Compuerta atencional: núcleo reticular que inhibe lo no atendido, modo tónico↔ráfaga, competencia softmax entre 6 modalidades | Jahnsen & Llinás 1984 |
| `drives.js` | 10 impulsos con histéresis y aliestesia | Cabanac 1971 |
| `appraisal.js` | Amígdala/ínsula: valencia-arousal, condicionamiento Rescorla-Wagner, extinción con recuperación | Russell 1980 · LeDoux |
| `memory.js` | 96 campos de lugar, episodios con carga, mapa cognitivo de recursos, semántica, consolidación por replay | O'Keefe 1971 · Wilson & McNaughton 1994 |
| `cerebellum.js` | Modelo hacia adelante Marr-Albus-Ito: 72 granulares, 7 Purkinje, fibra trepadora como error, LTD de Purkinje | Marr 1969 · Ito 1984 |
| `prefrontal.js` | Memoria de trabajo con decaimiento (capacidad 6, cae con estrés), meta con histéresis, control inhibitorio, cambio de set, memoria prospectiva | Baddeley · Miller & Cohen 2001 |
| `action-selection.js` | Ganglios basales: arbitraje meta vs hábito, TD, softmax, umbral de inhibición tónica | Balleine & Dickinson 1998 |
| `sleep.js` | Interruptor biestable VLPO↔orexina, proceso S y C, ciclo ultradiano de 90 min, ondas lentas, husos, REM | Saper 2005 · Borbély 1982 |
| `social.js` | Teoría de la mente, atención conjunta, neuronas espejo, reciprocidad, apego, empatía | Rizzolatti · Baron-Cohen |
| `language.js` | Lenguaje emergente sin LLM (ver abajo) | Hickok & Poeppel · Saffran & Aslin · Oller |
| `identity.js` | Identidad narrativa emergente (ver abajo) | Damasio · McAdams · Bem · Markus |
| `index.js` | `NativeBrain` + `NativeBrainSystem`: ciclo cognitivo, contexto, candidatos, consolidación | — |

### Ciclo cognitivo (`BRAIN_CONFIG`)

Cada `decisionEvery: 3` minutos simulados, con `substrateSteps: 4` pasos de disparo:

```
interocepción + sentidos (visión, audición, olfato, tacto, propiocepción)
  → tálamo: compuerta atencional por modalidad
  → valoración amigdalar de amenaza
  → impulsos homeostáticos (déficit con histéresis)
  → neuromoduladores: toda la red cambia de modo (DA, 5-HT, NE, ACh, cortisol…)
  → sustrato: disparo + STDP con compuerta ACh × DA × (1 − cortisol)
  → cerebelo: predice el delta de estado de cada acción candidata
  → prefrontal: meta activa, control inhibitorio, memoria prospectiva
  → ganglios basales: utilidad esperada × hábito (Q cacheado) × voto motor plástico
  → identidad: sesgo de autoverificación entra en la selección
  → orden validada por Digital Earth, igual que la de cualquier cerebro externo
  → recompensa = alivio del déficit → RPE → dopamina fásica + memoria episódica
```

Otros parámetros: `speakEvery: 24` minutos, `hearRange: 26` tiles,
`consolidateEvery: 240` minutos, `sleepMinutes: 480`.

### Los dos organismos son distintos

Los sexos y los caracteres son puntos de ajuste neuromoduladores. Mismo cuerpo, química
distinta, conducta distinta.

| | HUMAN_001 | HUMAN_002 |
|---|---|---|
| Nombre | Mara | Iker |
| Sexo | F | M |
| Arquetipo | cautelosa y metódica | impulsivo y curioso |
| DA / 5-HT / NE basal | 0,30 / 0,62 / 0,30 | 0,58 / 0,28 / 0,48 |
| Sesgo | inhibición alta, paciencia alta | exploración alta, inhibición baja |

---

## Lenguaje emergente (sin LLM)

`src/brain/language.js` — modelo de **doble ruta** (Hickok & Poeppel): dorsal para repetir,
ventral para comprender.

| Mecanismo | Qué hace |
|---|---|
| Símbolo anclado en el cuerpo | Una palabra es un vector de 16 rasgos corporales (hambre, sed, frío, peligro…), no una etiqueta |
| Fonología con rasgos articulatorios | Los errores al imitar son de **un rasgo** (`/p/→/b/`, `/t/→/k/`): parafasia fonológica, no ruido |
| Balbuceo | Sílabas al azar al inicio de la vida | 
| Imitación (neuronas espejo) | Al oír, se activa el programa motor para reproducir |
| Bucle fonológico (Baddeley) | Buffer de ~7 sílabas con decaimiento y repaso subvocal |
| Segmentación estadística | Probabilidades de transición entre sílabas (Saffran & Aslin 1996) |
| Cohort (Marslen-Wilson) | Reconocer no es igualar cadenas: se activan candidatos y compiten |
| Asociación hebbiana forma↔estado | Resonancia afectiva: dos organismos anclan la misma forma a su propio cuerpo sin profesor |
| Atención conjunta | Si hay referente compartido, la palabra ancla al objeto, no al estado |
| Exclusividad mutua · mapeo rápido | Si ya hay palabra para eso, la nueva se ancla al **residuo** |
| Acumulación de evidencia | Intersección entre situaciones (Yu & Smith): significa lo estable |
| Construcciones → esquemas | Cuando un hueco lo ocupan ≥2 formas distintas, el hueco se vuelve productivo |
| Categorías por distribución | Operador/argumento derivado de `position`, sin etiquetar nada |
| Comprensión composicional | Con dos trozos y uno desconocido, se infiere por el residuo |
| Pragmática | Turnos con ventana, `repair()` cuando lo dicho no surtió efecto |

**Etapas por logro**, no por recuento: `babble → canonical → one_word → two_words → grammar`.

Medido en 3600 ticks (`npm run brain:verify`): `canonical`, lexicón 3, imitación 1,
convergencia léxica `doke` (similitud 0.98).

---

## Identidad emergente

`src/brain/identity.js` — la identidad no es una etiqueta: **se deriva de la conducta**.

| Componente | Qué hace |
|---|---|
| Proto-yo | Mapa interoceptivo continuo: energía, hidratación, abrigo, calma, saciedad |
| Yo nuclear | `agency` = comparar orden con efecto. Un rechazo del mundo es *no tener control* |
| Yo autobiográfico | Capítulos por tema dominante, episodios con carga, secuencias de redención |
| Autopercepción | Los rasgos salen de contar lo que hace (`ACTION_TRAITS`) |
| Esquemas del yo · autoestima · autoeficacia | Markus · Leary · Bandura |
| Posibles yos · yo ideal · discrepancia | Markus & Nurius · Higgins |
| Red por defecto | Se enciende en reposo/sueño y escribe la narrativa (Raichle) |
| Autoverificación | `biasFor(action)` entra en la selección de acción (Swann) |

Medido: agencia 1,0 · autoestima 0,5 · coherencia 0,90 · madurez 0,42 ·
autoconcepto `{"autocuidado":0.56}` · narrativa `["soy autocuidado"]`.

---

## Acciones

El motor (`src/human/actions.js`) implementa:

`move` `turn` `drink` `eat` `eatItem` `pickup` `drop` `gather` `craft` `build` `use`
`interact` `communicate` `rest` `sleep` `wake` `wait` `travel` `attack` `reproduce` `attackHuman`

Superficie del protocolo externo (`ALLOWED_ACTIONS` en `src/brains/protocol.js`):

```
move turn drink eat eatItem pickup drop gather craft build use interact
communicate rest sleep wake wait
```

Digital Earth recibe la orden, **valida** que el cuerpo pueda físicamente cumplirla y
calcula las consecuencias. Motivos de rechazo: `no_brain_connected`, `out_of_reach`,
`no_capability`, `action_in_progress`, `unconscious`, `organism_dead`, `resources_missing`,
`nothing_to_gather`, `missing_materials`.

### Interacción con el mundo

- Materiales con propiedades físicas (`massKg`, `hardness`, `thermalConductivity`, `burnKj`).
- Inventario con peso, recolección, 9 recetas de fabricación, 9 planos de construcción
  (refugio, casa, pared, puerta, ventana, puente, camino, almacén, hoguera).
- Toda acción consume tiempo simulado y energía (vía fisiología), y deja consecuencias.

---

## Cerebros externos (opcional)

El cerebro nativo es el camino por defecto. La arquitectura externa sigue viva y es
independiente de cualquier proveedor de IA.

```js
// cerebro -> Digital Earth
{ type: 'command', seq: 1, action: { type: 'move', dx: 1, dy: 0, minutes: 5 } }
```

Lo que recibe el cerebro (`observation`): visión con campo de visión, línea de visión y
luz; audición con atenuación por distancia; olfato con dirección del viento; tacto;
propiocepción; interocepción completa; y las capacidades reales del organismo.

**Desconexión**: el organismo conserva su estado, se cancela su acción en curso y sigue
funcionando fisiológicamente. No toma decisiones por iniciativa propia.

Compatibilidad: `adapter=generic` (protocolo propio) o `adapter=virtualbrain`
(formato plano `{type:'perception', payload:{...}}`).

### VirtualBrain (opcional)

```bash
npm run vb            # levanta VirtualBrain en http://127.0.0.1:3100
npm run start:brain   # Digital Earth con el puente conectado, --pace 400
npm run vb:install    # instala dependencias de VirtualBrain
npm run vb:check      # comprueba si responde
```

`src/brains/virtualbrain-bridge.js` se registra en `BrainRegistry` como un cerebro más
(mismo camino validado que un WebSocket). Convierte la percepción en un informe corporal
en español, lo manda a `POST /api/chat` con `x-session-id` por organismo y el `system`
de su persona, y traduce la respuesta JSON a orden del protocolo.

VirtualBrain trae en su `.env` rutas de Docker y una API key que devuelve **401**;
`scripts/vb-service.js` lo arranca con entorno corregido para Windows sin tocar su `.env`.
Override: `VB_LLM_API_KEY`, `VB_LLM_BASE_URL`, `VB_LLM_MODEL`.

⚠️ El cerebro nativo y el puente **no conviven**: un cerebro por organismo. Al activar
`--brain virtualbrain`, el registro sustituye la sesión del nativo.

---

## Persistencia

Formato `.dews.json`: estado completo del mundo (rejilla cuantizada en base64, reloj,
RNG, flora, fauna, humanos, estructuras) **y los cerebros**.

El cerebro se guarda entero: pesos sinápticos, neuromoduladores, appraisal, memoria
episódica y mapa de recursos, acción-hábito (valores Q), lexicón y construcciones,
tálamo, cerebelo, prefrontal, sueño, cognición social e identidad. Al cargar, cada
cerebro se reanuda con su historia en vez de nacer vacío. Autoguardado cada 1440 ticks
y snapshot al salir.

Al cortar un cerebro con `detach` se conserva dormido: `attach` lo reanuda tal cual,
sin perder lo aprendido.

---

## Estado verificado

- **59/59 archivos** con sintaxis válida (`npm run check`).
- Generación: 315 ms para 65 536 tiles.
- 1440 ticks (1 día simulado): 2,8 s. 2 260 plantas, 69 animales. Biomas: 45 % océano / 55 % tierra.
- Cerebro: **2,4 ms por tick** con los 14 módulos activos.
- 3600 ticks sin intervención: ambos organismos vivos, `healthy`, hidratación 0,74–0,99,
  hambre 0,00–0,33, sed máxima 0,62. 857 y 741 decisiones, 2 y 1 rechazadas.
- Acciones ejecutadas: 3027 `travel` · 1727 `sleep` · 510 `gather` · 297 `drink` ·
  78 `rest` · 78 `communicate`.
- Cerebro desconectado: orden → `422 no_brain_connected`; WebSocket → `ok: true`.

## Limitaciones conocidas

- **El lenguaje se queda en `one_word`**: léxico de 5–8 formas, convergencia real en
  4 (`le`, `ne`, `no`, `mo`), pero las construcciones productivas rara vez se disparan.
  Ya hay motivo para hablar (llamada de contacto + rumbo de la voz), todavía no
  suficiente presión social para que la gramática se estabilice.
- **`selfName` sigue null**: ningún organismo se ha nombrado a sí mismo.
- **Frío sin refugio**: pueden acabar con piel a 10 °C. Es equilibrio térmico del mundo,
  no del cerebro: `goto_comfort` existe y se elige, pero el entorno es más frío de lo
  que pueden compensar. Ahora las paredes aíslan de verdad, pero nadie construye aún
  refugio de forma sostenida.
- **Sin gravedad ni objetos físicos que caigan**: en 2D top-down solo hay colisión
  contra agua, pendiente y muros. Los muros y puertas sí bloquean el paso ya; no hay
  objetos sueltos con masa que caigan.
- **La casa (135 kg de material) sigue fuera de alcance**: el acarreo máximo es 45 kg.
  Refugio y pared ya se pueden construir; para la casa hace falta depositar material
  en un almacén, y el cerebro no tiene aún candidato de `deposit`.
- **Embarazo**: hay coste energético gestacional acoplado a la fisiología y parto con
  herencia; falta el ciclo hormonal completo (ovulación/ventana fértil) conectado.
- **No hay navegador en el sandbox**: el render (`public/client.js`) sirve por API, pero
  no se ha visto dibujado.
- **El cerebro externo por LLM cuesta ~7,5 s por decisión**: no sirve para simular
  semanas a velocidad alta.
