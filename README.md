# DIGITAL EARTH

Mundo digital autónomo: un planeta 2D top-down que simula geografía, clima, ciclo del agua,
geología, fuego, ecosistemas y dos organismos humanos **sin cognición**, con arquitectura
para conectarles cerebros artificiales externos.

No es un videojuego. Es un sistema con reglas propias que evoluciona aunque nadie lo mire.

---

## Arrancar

Cero dependencias. Solo Node ≥ 20.

```bash
node src/server/index.js                 # mundo + API + WebSocket + render
node src/server/index.js --headless      # solo simulación, sin HTTP
node src/server/index.js --port 8787 --seed mi-planeta
node src/server/index.js --load autosave # restaura un snapshot
node src/server/index.js --headless --ticks 1440 --save prueba
```

- Render: `http://localhost:8787/`
- API: `http://localhost:8787/api/world`
- Protocolo de cerebros: `GET /api/protocol`
- WebSocket cerebro: `ws://localhost:8787/brain?humanId=HUMAN_001&brainId=BRAIN_INSTANCE_001`

Verificación: `node scripts/check-syntax.js` · Prueba integral: `node scripts/smoke.js`

---

## Arquitectura

```
src/
  util/      rng determinista · ruido (fBm, ridged, warped) · matemática
  world/     config · grid (arrays tipados) · terrain · hydrology · climate · geology · fire · biomes
  sim/       clock (día/mes/año/estación) · world (orquestador, subsistemas escalonados)
  flora/     species (catálogo) · flora (crecimiento, reproducción, muerte)
  fauna/     species (catálogo) · fauna (metabolismo, depredación, reproducción)
  human/     physiology · sensors · actions · human
  items/     items · inventory · crafting · building
  brains/    protocol · registry · (adaptador VirtualBrain incluido)
  persist/   snapshot (guardar/cargar/autosave)
  server/    index · http (REST) · ws (RFC 6455 implementado a mano)
public/      index.html + client.js (canvas 2D top-down, sin build)
```

### El mundo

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

### La biosfera

- **13 especies vegetales** (robles, pinos, palmeras, cactus, arbustos, hierba, juncos,
  loto, flores, hongos, musgo, alga) con tolerancias térmicas e hídricas, crecimiento
  limitado por luz/agua/nutrientes, reproducción con competencia por espacio y muerte
  por vejez, estrés o fuego.
- **12 especies animales** (mamíferos, aves, reptiles, anfibios, peces, insectos) con
  metabolismo ligado a la masa, homeotermia/ectotermia, hambre, sed, miedo, huida,
  depredación, carroñeo, reproducción con gestación, camadas y senescencia.
- Relaciones: herbivoría, depredación, polinización, competencia, descomposición.

### Los dos organismos humanos

`HUMAN_001` y `HUMAN_002`. Cada uno es un **estado fisiológico**, no un personaje.

Sistemas modelados en `src/human/physiology.js` (~650 líneas):

| Sistema | Qué simula |
|---|---|
| Anatomía | masa magra/grasa, esqueleto con integridad por articulación, musculatura, piel |
| Cardiovascular | FC, volumen sistólico, gasto cardíaco, presión arterial, volemia, hematocrito, SpO₂, perfusión por órgano |
| Respiratorio | frecuencia, volumen corriente, ventilación minuto, VO₂, PaCO₂, disnea |
| Digestivo | estómago con vaciado, intestino, absorción de kJ y agua, saciedad |
| Metabolismo | BMR por masa, glucógeno, glucosa, lactato, cetonas, agua corporal total |
| Termorregulación | gradiente cutáneo, convección, radiación, sudoración, temblor, vaso-dilatación/constricción |
| Autónomo | tono simpático/parasimpático, vigilancia, presión de sueño, arquitectura REM/profundo |
| Endocrino | insulina, glucagón, adrenalina, cortisol, aldosterona, ADH, tiroides, grelina, leptina, melatonina |
| Inmunológico | carga patógena, inflamación, fiebre, anticuerpos, infección de heridas |
| Reproductivo | ciclo menstrual, ovulación, espermatogénesis, gestación, declive por edad |
| Salud | heridas con sangrado e infección, enfermedades, dolor, condición corporal |
| Motores | fuerza, coordinación, destreza, equilibrio, resistencia, velocidad máxima |

Ejemplo de acoplamiento real: moverse → aumenta el consumo → sube el gasto cardíaco y la
respiración → genera calor → sudoración → pérdida de agua → sube la osmolaridad → sed.

**Los organismos nacen vacíos de cognición.** No hay IA, ni personalidad, ni deseos,
ni árboles de comportamiento, ni NPC. Solo reflejos autonómicos: respirar, bombear,
sudar, temblar, orinar.

### Cerebros externos

```js
// cerebro -> Digital Earth
{ type: 'command', seq: 1, action: { type: 'move', dx: 1, dy: 0, minutes: 5 } }
```

Acciones: `move` `turn` `drink` `eat` `eatItem` `pickup` `drop` `gather` `craft`
`build` `use` `interact` `communicate` `rest` `sleep` `wake` `wait`.

Digital Earth recibe la orden, **valida** que el cuerpo pueda físicamente cumplirla y
calcula las consecuencias. Motivos de rechazo: `no_brain_connected`, `out_of_reach`,
`no_capability`, `action_in_progress`, `unconscious`, `organism_dead`, `resources_missing`.

Lo que recibe el cerebro (`observation`): visión con campo de visión, línea de visión y
luz; audición con atenuación por distancia; olfato con dirección del viento; tacto;
propiocepción; interocepción completa; y las capacidades reales del organismo.

**Desconexión**: el organismo conserva su estado, se cancela su acción en curso y sigue
funcionando fisiológicamente. No toma decisiones por iniciativa propia. Se morirá de sed
si nadie lo cuida — que es exactamente lo que debe pasar.

Compatibilidad: `adapter=generic` (protocolo propio) o `adapter=virtualbrain`
(convierte al formato plano `{type:'perception', payload:{...}}` que consume VB).
No depende de VB ni de ninguna IA.

### Persistencia

Formato `.dews.json`: estado completo del mundo (rejilla cuantizada en base64, reloj,
RNG, flora, fauna, humanos, estructuras). Autoguardado cada 1440 ticks y snapshot al salir.

---

## Estado verificado

- 33/33 archivos con sintaxis válida.
- Generación: 315 ms para 65 536 tiles.
- 1440 ticks (1 día simulado): 2,8 s. 2 260 plantas, 69 animales.
- Biomas: 45 % océano / 55 % tierra.
- 1 día sin cerebro: organismos vivos, SpO₂ 98.5 %, FC 82, 36.6 °C, hidratación 32 %.
- API REST + WebSocket operativos; orden rechazada sin cerebro y aceptada tras conectar.


---

## Cerebro externo: VirtualBrain

Digital Earth puede usar **VirtualBrain** (`cerebro-digital-v4`) como la conciencia de
los dos organismos. El cuerpo sigue sin cognición: el cerebro vive fuera y solo decide.

### Arranque en dos pasos

```bash
npm run vb            # levanta VirtualBrain en http://127.0.0.1:3100
npm run start:brain   # levanta Digital Earth con el puente conectado
```

```bash
npm run vb:install    # instala dependencias de VirtualBrain si faltan
npm run vb:check      # comprueba si VirtualBrain responde
```

### Qué hace el puente

`src/brains/virtualbrain-bridge.js` se registra en `BrainRegistry` como cerebro de cada
organismo (el mismo camino validado que un cliente WebSocket). El ciclo completo:

1. Digital Earth empuja la percepción del organismo (visión, audición, olfato, tacto,
   propiocepción, interocepción, capacidades, inventario).
2. El puente la convierte en un informe corporal en español: sensaciones con etiquetas
   cualitativas ("Sed alta (48%)"), constantes (pulso, SpO₂, temperatura central),
   estado interno, lo que ve con celda y distancia en metros, lo que oye y huele,
   inventario y capacidades.
3. Lo envía a `POST /api/chat` de VirtualBrain con `x-session-id` propio por organismo
   y el `system` que define su personalidad.
4. VirtualBrain responde un JSON. El puente lo interpreta (tolerando variantes como
   `walk`, `grab`, `talk`, `direction`, `distance_m`, `target_cell`) y lo convierte en
   orden del protocolo.
5. La orden pasa por la misma validación que cualquier cerebro: si el cuerpo no puede,
   se rechaza y el cerebro recibe el motivo.

Si VirtualBrain se cae, el organismo conserva su estado y sigue respirando, digiriendo y
sudando, pero no decide nada. Es el comportamiento pedido.

### Dos organismos distintos

`src/brains/personas.js` define dos personas, cada una con su sexo y su carácter:

| Organismo | Nombre | Sexo | Carácter | Sesión de VirtualBrain |
|---|---|---|---|---|
| HUMAN_001 | Mara | F | cautelosa y metódica | `digital-earth-human-001` |
| HUMAN_002 | Iker | M | impulsivo y curioso | `digital-earth-human-002` |

La personalidad **no vive en el cuerpo**: se le entrega al cerebro en su `system prompt`,
junto con su orden de prioridades (Mara: hidratación > seguridad > alimento; Iker:
alimento > exploración > hidratación). Cada uno tiene su propia sesión, así que su
memoria y su historia conversacional no se mezclan.

### Ritmo: por qué `--pace`

VirtualBrain tarda ~7 s reales en decidir (llamada al LLM incluida). A 50 ms por minuto
simulado el mundo avanzaría 140 minutos mientras el cerebro piensa. Con
`--pace 400` cada minuto simulado dura 400 ms reales: el cerebro decide, el cuerpo
ejecuta la acción y el mundo sigue de forma coherente.

```bash
node src/server/index.js --brain virtualbrain --vb http://127.0.0.1:3100 --pace 400
node src/server/index.js --brain virtualbrain --pace 900 --port 8787
```

Estado del puente: `GET /api/health` → campo `bridge` con peticiones, órdenes,
rechazos, errores y el estado por organismo.

### Credenciales del LLM

VirtualBrain trae en su `.env` rutas de Docker (`/app/database/...`) y una API key de
LLM que devuelve **401 Invalid API Key**. `scripts/vb-service.js` lo arranca con el
entorno corregido para Windows y toma un proveedor válido del `.env` de AetherCode, sin
tocar el `.env` de VirtualBrain. Se puede sobreescribir con `VB_LLM_API_KEY`,
`VB_LLM_BASE_URL` y `VB_LLM_MODEL`.

### Verificado

- 37 peticiones al cerebro, 27 órdenes ejecutadas, 0 rechazadas por el mundo.
- Órdenes aceptadas: `move`, `drink`, `eat`, `gather`, `rest`, `sleep`, `wait`.
- Ambos organismos vivos, `healthy`, hidratación 81–94 %, 36,6 °C y 36,8 °C.
- Rechazos reales del mundo cuando el cerebro pide algo imposible (recetas que no
  existen, recursos que no tiene): el cerebro recibe el motivo y corrige.
- `virtualbrain` responde en ~7,5 s por decisión.

### Limitaciones conocidas

- El cerebro puede inventar verbos sin equivalente físico (`urinate`, `plank`). El
  puente los descarta y no se ejecuta nada.
- Cada decisión cuesta una llamada al LLM: es lento y consume cuota. No está pensado
  para simular semanas a velocidad alta.
- `build` requiere materiales en inventario; el cerebro lo descubre por rechazo.
- `craft` con un plano (`campfire`) en vez de una receta devuelve `unknown recipe`.
