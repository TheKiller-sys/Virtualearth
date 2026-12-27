import { clamp, clamp01, ema, lerp } from '../util/math.js';
import { expressHuman } from '../genetics/genome.js';

// Fisiología humana simulada.
// Un organismo es un estado fisiológico, no un personaje: aquí no hay IA,
// ni voluntad, ni árbol de comportamiento. Solo procesos acoplados.
//
// Unidades: tiempo en MINUTOS simulados; energía en kJ; agua en mL;
// temperatura en °C; presiones en mmHg; volúmenes en mL/L.

export const BODY_CONSTANTS = {
  normalCoreTempC: 36.8,
  ambientComfortC: 22,
  sweatMaxMlPerMin: 30,
  insensibleLossMlPerMin: 0.6,
  basalKjPerKgPerMin: 0.0058,     // ~1 kcal/kg/h
  waterDensity: 1,
  bloodVolumePerKgMl: 70,
  atpFromFatKjPerKg: 32000,
  glycogenMaxKj: 8400,
  glucoseNormalMin: 3.9,
  glucoseNormalMax: 6.1,
};

// --- Creación de un organismo --------------------------------------------

export function createHuman({ id, name, x, y, sex = 'M', ageYears = 24, heightCm, massKg, genome = null }) {
  const sex_ = sex === 'F' ? 'F' : 'M';
  const expo = genome ? expressHuman(genome) : null;
  const height = heightCm ?? (sex_ === 'F' ? 166 : 176) * (expo ? expo.heightMul : 1);
  const mass = massKg ?? (sex_ === 'F' ? 61 : 72) * (expo ? expo.massMul : 1);
  const bloodVolumeMl = mass * BODY_CONSTANTS.bloodVolumePerKgMl * (sex_ === 'F' ? 0.92 : 1);

  const human = {
    id,
    name,
    sex: sex_,

    // --- Anatomía ---------------------------------------------------------
    anatomy: {
      heightCm: height,
      massKg: mass,
      leanMassKg: mass * 0.76,
      fatMassKg: mass * 0.24,
      bmi: mass / (height / 100) ** 2,
      skeleton: {
        boneMassKg: mass * 0.15,
        integrity: 1,          // 0..1, fracturas la reducen
        joints: { neck: 1, shoulders: 1, elbows: 1, spine: 1, hips: 1, knees: 1, ankles: 1 },
      },
      musculature: {
        massKg: mass * 0.36,
        fibreRecruitment: 0,   // 0..1 esfuerzo actual
        fatigue: 0,            // fatiga muscular local 0..1
        strain: 0,             // lesión por sobreesfuerzo
        tone: 1,
      },
      organs: ['brain', 'heart', 'lungs', 'liver', 'kidneys', 'stomach', 'intestines', 'skin', 'pancreas', 'thyroid'],
      skin: { areaCm2: 1.8 * Math.pow(height, 0.725) * Math.pow(mass, 0.425), integrity: 1, sweatGlands: 1 },
    },

    // --- Sistema cardiovascular -------------------------------------------
    cardiovascular: {
      heartRateBpm: 68,
      strokeVolumeMl: 70,
      cardiacOutputLpm: 68 * 70 / 1000,
      bloodPressure: { sys: 118, dia: 74 },
      bloodVolumeMl,
      plasmaVolumeMl: bloodVolumeMl * 0.55,
      hematocrit: sex_ === 'F' ? 0.40 : 0.44,
      oxygenSaturation: 0.98,
      perfusionQuality: 1,
      perfusionMap: { brain: 1, heart: 1, skin: 1, muscle: 1, gut: 1, kidneys: 1 },
    },

    // --- Sistema respiratorio ---------------------------------------------
    respiratory: {
      ratePerMin: 14,
      tidalVolumeMl: 500,
      minuteVentilationL: 7,
      oxygenConsumptionMlPerMin: 250,
      co2ProductionMlPerMin: 200,
      airwayResistance: 1,
      lungCapacity: 1,
      bloodO2PartialPressure: 96,
      bloodCo2PartialPressure: 40,
      breathlessness: 0,
    },

    // --- Sistema digestivo ------------------------------------------------
    digestive: {
      stomach: { volumeMl: 0, capacityMl: 1100, emptyingRateMlPerMin: 2.2, acidPh: 1.8 },
      intestine: { contentKj: 0, waterMl: 300, absorptionKjPerMin: 0.9, waterAbsorptionMlPerMin: 4 },
      contents: [],           // [{ name, kj, waterMl, massG, digestTicksLeft }]
      satiety: 0,             // 0..1
      hydrated: 0.8,          // 0..1
    },

    // --- Metabolismo ------------------------------------------------------
    metabolism: {
      basalKjPerMin: mass * BODY_CONSTANTS.basalKjPerKgPerMin,
      energyReserveKj: 42000,     // glucógeno + grasa disponible
      glycogenKj: 5200,
      bodyFatKg: mass * 0.24,
      glucoseMmol: 5.0,
      lactateMmol: 1.0,
      ketonesMmol: 0.2,
      totalBodyWaterMl: mass * (sex_ === 'F' ? 0.52 : 0.6),
      insensibleLossMlPerMin: BODY_CONSTANTS.insensibleLossMlPerMin,
      coreTempC: BODY_CONSTANTS.normalCoreTempC,
      skinTempC: 33.5,
      muscleTempC: 36.5,
      sweatRateMlPerMin: 0,
      shiveringIntensity: 0,
      shiveringKjPerMin: 0,
    },

    // --- Sistema nervioso autónomo ----------------------------------------
    autonomic: {
      sympatheticTone: 0.25,
      parasympatheticTone: 0.6,
      vigilance: 0.7,
      sleepPressure: 0.15,
      sleepArchitecture: { rem: 0, deep: 0 },
      consciousness: 1,       // 1 = alerta, 0 = inconsciente
      sleepState: 'awake',    // awake | light | deep | rem
    },

    // --- Sistema endocrino ------------------------------------------------
    endocrine: {
      insulin: 1,
      glucagon: 0.4,
      adrenaline: 0.08,
      cortisol: 0.3,
      aldosterone: 0.5,
      adh: 0.5,
      thyroid: 0.6,
      ghrelin: 0.3,
      leptin: 0.6,
      melatonin: 0.05,
      growthHormone: 0.3,
      sexHormones: { testosterone: sex_ === 'M' ? 1 : 0.15, estrogen: sex_ === 'F' ? 1 : 0.1, progesterone: 0.1 },
      stressLoad: 0.1,
    },

    // --- Sistema inmunológico ---------------------------------------------
    immune: {
      pathogenLoad: 0,
      inflammation: 0,
      feverSetpointC: 36.8,
      antibodyTiter: 0.2,
      activeResponse: false,
      woundInfectionRisk: 0,
    },

    // --- Termorregulación -------------------------------------------------
    thermoregulation: {
      setPointC: 36.8,
      tumorToleranceC: 0.6,
      vasodilation: 0,
      vasoconstriction: 0,
      sweatRateMlPerMin: 0,
      shivering: 0,
      fever: 0,
    },

    // --- Reproducción -----------------------------------------------------
    reproductive: {
      fertile: ageYears >= 14,
      menstrualCycleDay: sex_ === 'F' ? 14 : 0,
      cycleLengthDays: sex_ === 'F' ? 28 : 0,
      ovulating: false,
      spermQuality: sex_ === 'M' ? 1 : 0,
      conceptionChance: 0,
      gestational: false,
      gestationTicks: 0,
      fertilityDecline: clamp01((ageYears - 30) / 20),
    },

    // --- Vida ------------------------------------------------------------
    life: {
      ageYears,
      bornTick: 0,
      alive: true,
      causeOfDeath: null,
      growTicks: 0,
      growthStage: ageYears < 14 ? 'child' : ageYears < 20 ? 'adolescent' : ageYears < 60 ? 'adult' : 'elder',
    },

    // --- Sensores ---------------------------------------------------------
    sensors: {
      vision: { acuity: 1, fieldOfView: 130, rangeTiles: 22, nightVision: 0.18, colorVision: 1 },
      hearing: { sensitivity: 1, rangeTiles: 24 },
      olfaction: { sensitivity: sex_ === 'F' ? 1.1 : 1.0, rangeTiles: 10 },
      touch: { sensitivity: 1, painThreshold: 0.35 },
      proprioception: { accuracy: 0.95 },
      interoception: {
        hungerSensitivity: 1, thirstSensitivity: 1, painSensitivity: 1,
        temperatureSensitivity: 1, fatigueSensitivity: 1,
      },
    },

    // --- Necesidades señalizadas (interocepción) --------------------------
    needs: {
      hunger: 0.15,
      thirst: 0.12,
      fatigue: 0.1,
      sleepiness: 0.15,
      pain: 0,
      nausea: 0,
      bladder: 0.1,
      bowel: 0.08,
      dyspnea: 0,
      discomfort: 0,
    },

    // --- Salud ------------------------------------------------------------
    health: {
      status: 'healthy',
      injuries: [],   // [{ part, severity, bleeding, infected, healTicksLeft }]
      illnesses: [],  // [{ id, severity, tickLeft, fever }]
      bodyCondition: 1,
      painLevel: 0,
      immuneLoad: 0,
    },

    // --- Motores ----------------------------------------------------------
    motor: {
      strength: 1,
      coordination: 1,
      dexterity: 1,
      maxSpeedMps: 4.5,
      currentSpeedMps: 0,
      balance: 1,
      staminaMax: 1,
      stamina: 1,
      breathHoldingSec: 0,
      locomotion: 'bipedal',
    },

    // --- Estado en el mundo ----------------------------------------------
    position: { x, y, facing: 0, layer: 0, elevationM: 0 },
    inventory: { capacityKg: 45, capacityL: 60, items: [], totalMassKg: 0, totalVolumeL: 0 },
    action: null,
    actionQueue: [],
    cognition: {
      brainId: null,
      connected: false,
      lastHeartbeatTick: 0,
      lastCommandTick: null,
      commandsAccepted: 0,
      commandsRejected: 0,
    },
    lastTick: 0,

    // --- Genoma (ADN) -----------------------------------------------------
    genome,
    generation: genome?.generation ?? 0,

    // --- Autonomía / instinto --------------------------------------------
    // Cuando no hay cerebro externo conectado, el instinto controla el cuerpo.
    autonomy: { enabled: true, cooldownTicks: 0, intent: null },
  };

  // Expresión fenotípica del genoma: el ADN se manifiesta en el cuerpo.
  if (expo) {
    human.motor.strength *= expo.strengthMul;
    human.motor.maxSpeedMps *= expo.speedMul;
    human.motor.staminaMax *= expo.staminaMul;
    human.motor.stamina = human.motor.staminaMax;
    human.metabolism.basalKjPerMin *= expo.metabolicMul;
    human.sensors.vision.rangeTiles *= expo.senseMul;
    human.sensors.hearing.rangeTiles *= expo.senseMul;
    human.sensors.olfaction.rangeTiles *= expo.senseMul;
    human.reproductive.fertilityMul = expo.fertilityMul;
    human.immunityMul = expo.immunityMul;
    human.life.maxAgeYears = expo.lifespanYears;
    human.thermoregulation.coldTolerance = expo.coldTolerance;
    human.thermoregulation.heatTolerance = expo.heatTolerance;
    human.metabolism.waterRetentionMul = expo.waterRetentionMul;
    human.genomeExpression = expo;
  } else {
    human.reproductive.fertilityMul = 1;
    human.immunityMul = 1;
    human.life.maxAgeYears = 100;
    human.thermoregulation.coldTolerance = 0.5;
    human.thermoregulation.heatTolerance = 0.5;
    human.metabolism.waterRetentionMul = 1;
  }

  return human;
}

// --- Paso fisiológico ----------------------------------------------------
// dtMinutes: minutos simulados transcurridos.
// env: { temperatureC, humidity, windSpeed, altitudeM, solarRadiation, terrain }

export function stepPhysiology(human, dtMinutes, env = {}) {
  const m = human.metabolism;
  const car = human.cardiovascular;
  const res = human.respiratory;
  const dig = human.digestive;
  const auto = human.autonomic;
  const endo = human.endocrine;
  const thermo = human.thermoregulation;
  const immune = human.immune;
  const needs = human.needs;

  const dt = Math.max(0, dtMinutes);
  if (dt === 0) return;

  const ambientC = env.temperatureC ?? 20;
  const humidity = clamp01(env.humidity ?? 0.5);
  const windSpeed = env.windSpeed ?? 0;

  // 1) Demanda por actividad física ----------------------------------------
  const motor = human.motor;
  const activityFactor = 1 + motor.currentSpeedMps * 0.75 + human.anatomy.musculature.fibreRecruitment * 1.8;
  const exerciseKjPerMin = m.basalKjPerMin * (activityFactor * 2.2 - 1);

  // 2) Termorregulación ----------------------------------------------------
  // Pérdida por convección + radiación depende del gradiente térmico y el viento.
  const skinT = clamp(m.skinTempC, 20, 40);
  const gradient = skinT - ambientC;
  // Aislamiento: ropa y refugio reducen la pérdida convectiva.
  const insulation = clamp01(env.insulation ?? 0.35);
  const convectiveCoef = (0.035 + windSpeed * 0.03) * (1 - insulation * 0.6);
  let heatFlux = gradient * convectiveCoef;                       // kJ/min que pierde
  if (env.solarRadiation) heatFlux -= env.solarRadiation * 0.008;
  // Evaporación: la humedad alta limita la sudoración eficaz.
  const evapEfficiency = clamp01(1 - humidity * 0.7);

  // El cerebro autónomo ajusta el sudor y la vasoconstricción.
  const coreT = m.coreTempC;
  const targetT = thermo.setPointC + thermo.fever;

  if (coreT > targetT) {
    const excess = coreT - targetT;
    thermo.vasodilation = clamp01(thermo.vasodilation + dt * 0.12 * excess);
    thermo.vasoconstriction = clamp01(thermo.vasoconstriction - dt * 0.2);
    const maxRate = BODY_CONSTANTS.sweatMaxMlPerMin * (0.5 + human.anatomy.skin.sweatGlands * 0.5);
    const driven = excess * 12 * evapEfficiency * (1 - humidity * 0.5);
    thermo.sweatRateMlPerMin = clamp(lerp(thermo.sweatRateMlPerMin, driven, clamp01(dt * 0.5)), 0, maxRate);
    thermo.shivering = clamp01(thermo.shivering - dt * 0.4);
  } else if (coreT < targetT) {
    const deficit = targetT - coreT;
    thermo.vasoconstriction = clamp01(thermo.vasoconstriction + dt * 0.15 * deficit);
    thermo.vasodilation = clamp01(thermo.vasodilation - dt * 0.2);
    thermo.sweatRateMlPerMin = clamp01(thermo.sweatRateMlPerMin - dt * 0.8);
    thermo.shivering = clamp01(deficit * 3.5);
  } else {
    thermo.sweatRateMlPerMin *= Math.exp(-dt * 0.1);
    thermo.shivering *= Math.exp(-dt * 0.3);
  }

  // Evaporación real: 2.43 kJ por gramo de agua evaporada.
  // Solo una fracción del sudor se evapora de forma eficaz (el resto gotea).
  const sweatEvapMl = thermo.sweatRateMlPerMin * dt * evapEfficiency;
  const evaporationKj = sweatEvapMl * 2.43 * 0.35;
  heatFlux += evaporationKj;

  // Temblor: termogénesis por contracción involuntaria, a costa de energía.
  const shiveringKjPerMin = thermo.shivering * m.basalKjPerMin * 3.5;

  // Balance térmico -> cambio de temperatura corporal (capacidad ~3.47 kJ/°C/kg).
  const bodyHeatCapacity = human.anatomy.massKg * 3.47;
  const heatBalance = -heatFlux + exerciseKjPerMin * 0.35 + shiveringKjPerMin;
  m.coreTempC = clamp(coreT + (heatBalance * dt) / bodyHeatCapacity, 20, 45);
  m.skinTempC = clamp(lerp(m.skinTempC, ambientC + (m.coreTempC - 36.8) * 0.4 + thermo.vasodilation * 2.5 - thermo.vasoconstriction * 2, clamp01(dt * 0.25)), 10, 42);
  thermo.fever = clamp01(immune.feverSetpointC - 36.8);

  // 3) Cardiovascular ------------------------------------------------------
  // Demanda metabólica + termorregulación + tono simpático.
  const demand = activityFactor + thermo.sweatRateMlPerMin * 0.06 + (m.coreTempC - 36.8) * 0.15;
  const targetHr = clamp(58 + (demand - 1) * 42 + auto.sympatheticTone * 25 - auto.parasympatheticTone * 10, 42, 195);
  car.heartRateBpm = ema(car.heartRateBpm, targetHr, clamp01(dt * 0.18));
  car.strokeVolumeMl = clamp(ema(car.strokeVolumeMl, 65 + (demand - 1) * 22, clamp01(dt * 0.12)), 35, 130);
  car.cardiacOutputLpm = (car.heartRateBpm * car.strokeVolumeMl) / 1000;

  // Presión arterial: volemia + tono vasomotor.
  const volumeFactor = clamp01(car.bloodVolumeMl / (human.anatomy.massKg * BODY_CONSTANTS.bloodVolumePerKgMl));
  const vasoTone = 1 + auto.sympatheticTone * 0.12 + thermo.vasoconstriction * 0.1 - thermo.vasodilation * 0.08;
  car.bloodPressure.sys = clamp(lerp(car.bloodPressure.sys, (100 + volumeFactor * 18) * vasoTone, clamp01(dt * 0.1)), 40, 240);
  car.bloodPressure.dia = clamp(lerp(car.bloodPressure.dia, (60 + volumeFactor * 14) * vasoTone, clamp01(dt * 0.1)), 20, 150);

  // Perfusión: el cuerpo sacrifica piel y músculo para proteger cerebro y corazón.
  const hypotensive = car.bloodPressure.sys < 88;
  car.perfusionQuality = clamp01(volumeFactor * (1 - thermo.vasoconstriction * 0.2));
  car.perfusionMap.skin = clamp01(car.perfusionQuality - thermo.vasoconstriction * 0.5);
  car.perfusionMap.muscle = clamp01(car.perfusionQuality - auto.sympatheticTone * 0.2);
  car.perfusionMap.brain = hypotensive ? clamp01(car.perfusionQuality * 0.9) : clamp01(car.perfusionQuality * 1.05);
  car.perfusionMap.gut = clamp01(car.perfusionQuality - 0.15 * auto.sympatheticTone);

  // Saturación de oxígeno
  // Capacidad de transporte: gasto cardíaco (L/min) × contenido arterial de O2 (mL/dL).
  // Hb ≈ 20 g/dL × hematocrito; 1.34 mL O2 por gramo de Hb.
  const o2Delivery = car.cardiacOutputLpm * 1000 * car.hematocrit * 0.4467;
  const o2Need = res.oxygenConsumptionMlPerMin;
  const o2Ratio = o2Need / Math.max(1, o2Delivery);
  car.oxygenSaturation = clamp01(0.985 - Math.max(0, o2Ratio - 0.35) * 0.9);
  car.hematocrit = clamp01(car.hematocrit + (0.44 - car.hematocrit) * 0.0002 * dt);

  // 4) Respiratorio --------------------------------------------------------
  // Ventilación impulsada por CO2 (quimiorrecepción) y demanda.
  const co2Drive = clamp01((res.bloodCo2PartialPressure - 40) / 12);
  const targetRespRate = clamp(11 + co2Drive * 22 + (activityFactor - 1) * 8 + (m.coreTempC - 36.8) * 3, 6, 48);
  res.ratePerMin = ema(res.ratePerMin, targetRespRate, clamp01(dt * 0.2));
  res.tidalVolumeMl = ema(res.tidalVolumeMl, clamp(500 + (activityFactor - 1) * 350, 300, 1600), clamp01(dt * 0.2));
  res.minuteVentilationL = (res.ratePerMin * res.tidalVolumeMl) / 1000;
  res.oxygenConsumptionMlPerMin = clamp(250 * activityFactor * (env.altitudeM > 2000 ? 1.3 : 1), 120, 4000);
  res.co2ProductionMlPerMin = res.oxygenConsumptionMlPerMin * 0.8;
  res.bloodCo2PartialPressure = clamp(res.bloodCo2PartialPressure + ((res.co2ProductionMlPerMin - res.minuteVentilationL * 35) * 0.02 * dt), 20, 80);
  res.bloodO2PartialPressure = clamp(96 + (car.oxygenSaturation - 0.97) * 200, 40, 120);
  res.breathlessness = clamp01(activityFactor - 1.2);

  // 5) Digestión y absorción ----------------------------------------------
  const stomach = dig.stomach;
  stomach.volumeMl = Math.max(0, stomach.volumeMl - stomach.emptyingRateMlPerMin * dt);
  // Contenido -> intestino
  for (let i = dig.contents.length - 1; i >= 0; i--) {
    const c = dig.contents[i];
    c.digestTicksLeft -= dt;
    if (c.digestTicksLeft <= 0) {
      dig.intestine.contentKj += c.kj;
      dig.intestine.waterMl += c.waterMl;
      dig.contents.splice(i, 1);
    }
  }
  // Absorción intestinal a glucosa/agua corporal.
  const absorbKj = Math.min(dig.intestine.contentKj, dig.intestine.absorptionKjPerMin * dt * (0.5 + auto.parasympatheticTone));
  dig.intestine.contentKj -= absorbKj;
  const absorbWater = Math.min(dig.intestine.waterMl, dig.intestine.waterAbsorptionMlPerMin * dt);
  dig.intestine.waterMl -= absorbWater;

  // Reparto: glucosa sanguínea y reservas.
  const glucoseKj = absorbKj * 0.35;
  m.glucoseMmol += glucoseKj / 180 * 2.2;
  m.energyReserveKj = Math.min(m.energyReserveKj + absorbKj * 0.7, human.anatomy.massKg * 40000);
  m.glycogenKj = Math.min(BODY_CONSTANTS.glycogenMaxKj, m.glycogenKj + absorbKj * 0.35);
  if (absorbWater > 0) {
    car.bloodVolumeMl = Math.min(car.bloodVolumeMl + absorbWater * 0.6, human.anatomy.massKg * 90);
    m.totalBodyWaterMl += absorbWater * 0.6;
    dig.hydrated = clamp01(dig.hydrated + absorbWater / 2500);
  }
  dig.satiety = clamp01(stomach.volumeMl / stomach.capacityMl + dig.intestine.contentKj / 6000);

  // 6) Metabolismo energético ----------------------------------------------
  // Gestación: el feto consume ~300 kcal/día extra en el tercer trimestre y
  // añade demanda hídrica. Se modela como coste basal creciente, no como flag.
  let gestationalExtra = 0;
  const preg = human.reproductive;
  if (preg?.gestational) {
    const frac = clamp01((preg.gestationTicks ?? 0) / Math.max(1, human.reproductive.gestationTicks ?? 1));
    gestationalExtra = m.basalKjPerMin * (0.10 + 0.22 * frac);
  }
  const expenditure = (exerciseKjPerMin + shiveringKjPerMin + m.basalKjPerMin * 0.35 + gestationalExtra) * dt;
  if (m.energyReserveKj > 0) m.energyReserveKj = Math.max(0, m.energyReserveKj - expenditure);

  // Regulación de la glucemia (insulina / glucagón / cortisol / adrenalina).
  const targetGlucose = 5.0;
  const glucoseError = m.glucoseMmol - targetGlucose;
  endo.insulin = clamp01(endo.insulin + (glucoseError * 0.25 - endo.insulin * 0.1) * dt * 0.2);
  endo.glucagon = clamp01(endo.glucagon + (-glucoseError * 0.2 - endo.glucagon * 0.05 + (1 - dig.satiety) * 0.02) * dt * 0.3);

  if (glucoseError > 0.5) {
    m.glucoseMmol -= Math.min(0.6, glucoseError * 0.05 * dt * (0.4 + endo.insulin));
    m.glycogenKj = Math.min(BODY_CONSTANTS.glycogenMaxKj, m.glycogenKj + 4 * dt);
  } else if (glucoseError < -0.3) {
    const fromGly = Math.min(m.glycogenKj, (0.5 + endo.glucagon) * 2.5 * dt);
    m.glycogenKj -= fromGly;
    m.glucoseMmol += fromGly * 0.0004;
    if (fromGly < 0.1) {
      // Gluconeogénesis desde grasa
      const fromFat = Math.min(m.energyReserveKj, 2 * dt);
      m.energyReserveKj -= fromFat;
      m.glucoseMmol += fromFat * 0.0002;
      m.ketonesMmol = clamp01(m.ketonesMmol + 0.004 * dt);
    }
  }
  m.glucoseMmol = clamp(m.glucoseMmol, 1.2, 26);
  m.bodyFatKg = Math.max(3, m.energyReserveKj / BODY_CONSTANTS.atpFromFatKjPerKg + 3);
  human.anatomy.fatMassKg = m.bodyFatKg;
  human.anatomy.massKg = clamp(human.anatomy.leanMassKg + m.bodyFatKg, 12, 300);

  // Lactato: acumulación por esfuerzo anaeróbico.
  const anaerobic = clamp01(activityFactor - 1.6);
  m.lactateMmol = clamp(m.lactateMmol + (anaerobic * 0.6 - (m.lactateMmol - 1) * 0.02) * dt, 0.4, 25);

  // 7) Balance hídrico y renal ---------------------------------------------
  const losses = {
    sweat: sweatEvapMl,
    insensible: m.insensibleLossMlPerMin * dt * (0.7 + (m.coreTempC - 36.8) * 0.2),
    respiration: res.minuteVentilationL * 0.35 * dt,
    urine: 0,
    feces: 0,
  };
  // --- Orina y ADH -------------------------------------------------------
  // La ADH (vasopresina) se dispara con la OSMOLARIDAD plasmática, no con un
  // flag: umbral ~280 mOsm/kg. Por encima, el riñón concentra la orina.
  const hydrationRatio = clamp01(dig.hydrated);
  const plasmaOsmolality = 285 + (1 - hydrationRatio) * 70;   // euvolemia 285 → deshidratación 355
  endo.adh = clamp01((plasmaOsmolality - 278) / 14);
  const baseUrine = lerp(1.4, 0.25, endo.adh) * dt;
  losses.urine = baseUrine;

  m.totalBodyWaterMl = Math.max(0, m.totalBodyWaterMl - (losses.sweat + losses.insensible + losses.respiration + losses.urine));

  // --- Volumen plasmático ------------------------------------------------
  // Solo el sudor y la orina contraen el lecho vascular (las pérdidas
  // insensibles salen de piel y pulmón). Y cuando hay agua disponible el
  // líquido intersticial rellena el plasma (equilibrio de Starling). Sin este
  // retorno la volemia se vaciaba para siempre: la sed quedaba clavada en 1.0
  // aunque el organismo estuviera perfectamente hidratado.
  const volSetpoint = human.anatomy.massKg * (human.sex === 'F' ? 62 : 65);
  const plasmaDelta = losses.sweat * 0.35 + losses.urine * 0.15;
  car.bloodVolumeMl = Math.max(1800, car.bloodVolumeMl - plasmaDelta * (1 - hydrationRatio * 0.6));
  if (hydrationRatio > 0.8 && car.bloodVolumeMl < volSetpoint) {
    car.bloodVolumeMl += (volSetpoint - car.bloodVolumeMl) * clamp01(dt * 0.003);
  }
  car.bloodVolumeMl = Math.min(car.bloodVolumeMl, human.anatomy.massKg * 90);

  // El agua corporal total ronda los 40-43 L: se tolera una pérdida de ~8-9 L
  // antes de entrar en deshidratación crítica, no de 4.
  dig.hydrated = clamp01(dig.hydrated - (losses.sweat + losses.insensible + losses.respiration + losses.urine) / 9000);

  // Vejiga: se llena con la orina producida.
  needs.bladder = clamp01(needs.bladder + losses.urine / 450);
  if (needs.bladder >= 1) {
    // La micción es un reflejo autónomo (no es una decisión).
    needs.bladder = 0;
    m.totalBodyWaterMl = Math.max(0, m.totalBodyWaterMl - losses.urine * 0.25);
  }

  // --- Sed ---------------------------------------------------------------
  // Dos señales, como en la fisiología real (OVLT + órganos circunventriculares):
  //   · osmótica — hipertonicidad plasmática. Umbral 290 mOsm/kg.
  //   · volémica — hipovolemia (angiotensina II). Umbral ~8 % de déficit.
  // Se combinan de forma saturada. Con el cuerpo euvolemico e isotónico la sed
  // es CERO: la sed no puede inventarse si no falta agua.
  const volDeficit = clamp01((volSetpoint - car.bloodVolumeMl) / (volSetpoint * 0.25));
  const osmoticDrive = clamp01((plasmaOsmolality - 290) / 18);
  const thirstDrive = clamp01(osmoticDrive * 0.85 + volDeficit * 0.55);
  m.plasmaOsmolality = plasmaOsmolality;
  m.bloodVolumeMl = car.bloodVolumeMl;
  needs.thirst = clamp01(ema(needs.thirst, thirstDrive, clamp01(dt * 0.08)));

  // 8) Hambre ---------------------------------------------------------------
  endo.ghrelin = clamp01(ema(endo.ghrelin, clamp01(0.1 + (1 - dig.satiety) * 1.1), clamp01(dt * 0.02)));
  endo.leptin = clamp01(ema(endo.leptin, clamp01(m.bodyFatKg / 25), clamp01(dt * 0.005)));
  const reserveFrac = clamp01(m.energyReserveKj / 42000);
  needs.hunger = clamp01(ema(needs.hunger, clamp01((1 - reserveFrac) * 0.9 + endo.ghrelin * 0.3 - dig.satiety * 0.5), clamp01(dt * 0.03)));

  // 9) Sistema endocrino del estrés -----------------------------------------
  const stressInput = clamp01(auto.sympatheticTone * 0.6 + (m.coreTempC < 35 ? 0.5 : 0) + needs.pain * 0.8 + (m.glucoseMmol < 3.5 ? 0.6 : 0));
  endo.adrenaline = clamp01(ema(endo.adrenaline, stressInput, clamp01(dt * 0.06)));
  endo.cortisol = clamp01(ema(endo.cortisol, clamp01(0.2 + stressInput * 0.8), clamp01(dt * 0.004)));
  endo.thyroid = clamp01(ema(endo.thyroid, clamp01(0.5 + (m.coreTempC - 36.8) * 1.5 + (1 - reserveFrac) * 0.3), clamp01(dt * 0.01)));
  endo.aldosterone = clamp01(ema(endo.aldosterone, clamp01(1 - hydrationRatio), clamp01(dt * 0.01)));
  endo.stressLoad = clamp01(endo.cortisol * 0.6 + endo.adrenaline * 0.4);

  // 10) Sueño y ritmo circadiano -------------------------------------------
  const hour = env.hour ?? 12;
  const darkness = (hour < 6 || hour > 20) ? 1 : 0;
  endo.melatonin = clamp01(ema(endo.melatonin, darkness * 0.9, clamp01(dt * 0.01)));
  needs.sleepiness = clamp01(needs.sleepiness + (1 / (60 * 16)) * dt * (1 + endo.stressLoad * 0.5));
  if (auto.sleepState !== 'awake') {
    // Dormir reduce la presión de sueño y el tono simpático.
    needs.sleepiness = clamp01(needs.sleepiness - dt / 300);
    auto.parasympatheticTone = clamp01(auto.parasympatheticTone + dt * 0.02);
    auto.sympatheticTone = clamp01(auto.sympatheticTone - dt * 0.02);
    auto.sleepArchitecture.deep = clamp01(0.4 + needs.sleepiness * 0.5);
  } else {
    auto.parasympatheticTone = clamp01(auto.parasympatheticTone - dt * 0.005 + (needs.sleepiness > 0.7 ? -0.01 : 0));
    auto.sympatheticTone = clamp01(auto.sympatheticTone + dt * 0.004);
  }
  auto.vigilance = clamp01(1 - needs.sleepiness * 0.8 - needs.pain * 0.3);

  // 11) Sistema inmunológico -----------------------------------------------
  immune.pathogenLoad = clamp01(immune.pathogenLoad + immune.woundInfectionRisk * 0.002 * dt - immune.antibodyTiter * 0.0008 * dt);
  if (immune.pathogenLoad > 0.25) {
    immune.activeResponse = true;
    immune.inflammation = clamp01(immune.inflammation + 0.004 * dt);
    immune.feverSetpointC = clamp(36.8 + immune.pathogenLoad * 4.5, 36, 41.5);
    immune.antibodyTiter = clamp01(immune.antibodyTiter + 0.002 * dt);
    if (immune.pathogenLoad < 0.05) {
      immune.pathogenLoad = 0;
      immune.inflammation = clamp01(immune.inflammation - 0.01 * dt);
      immune.feverSetpointC = ema(immune.feverSetpointC, 36.8, clamp01(dt * 0.02));
    }
  } else {
    immune.activeResponse = false;
    immune.inflammation = clamp01(immune.inflammation - 0.002 * dt);
    immune.feverSetpointC = ema(immune.feverSetpointC, 36.8, clamp01(dt * 0.02));
    immune.antibodyTiter = clamp01(immune.antibodyTiter + (0.2 - immune.antibodyTiter) * 0.0005 * dt);
  }

  // 12) Lesiones -----------------------------------------------------------
  for (let i = human.health.injuries.length - 1; i >= 0; i--) {
    const inj = human.health.injuries[i];
    if (inj.bleeding > 0) {
      car.bloodVolumeMl = Math.max(1500, car.bloodVolumeMl - inj.bleeding * dt);
      inj.bleeding = clamp01(inj.bleeding - dt * 0.02);
    }
    if (inj.infected) {
      immune.woundInfectionRisk = clamp01(immune.woundInfectionRisk + 0.005 * dt);
      immune.pathogenLoad = clamp01(immune.pathogenLoad + 0.001 * dt);
    }
    inj.healTicksLeft -= dt;
    if (inj.healTicksLeft <= 0) {
      inj.severity = clamp01(inj.severity - 0.01 * dt);
      if (inj.severity <= 0.02) human.health.injuries.splice(i, 1);
    }
  }
  human.health.painLevel = clamp01(
    human.health.injuries.reduce((s, i) => s + i.severity * 0.8, 0) +
    human.health.illnesses.reduce((s, i) => s + i.severity * 0.4, 0)
  );
  needs.pain = clamp01(human.health.painLevel * human.sensors.interoception.painSensitivity);

  // 13) Enfermedades -------------------------------------------------------
  for (let i = human.health.illnesses.length - 1; i >= 0; i--) {
    const ill = human.health.illnesses[i];
    ill.tickLeft -= dt;
    if (ill.tickLeft <= 0) human.health.illnesses.splice(i, 1);
  }

  // 14) Fatiga y recuperación muscular -------------------------------------
  const musculo = human.anatomy.musculature;
  musculo.fatigue = clamp01(musculo.fatigue + (activityFactor - 1) * 0.004 * dt - 0.002 * dt * (auto.sleepState === 'awake' ? 1 : 2.5));
  musculo.strain = clamp01(musculo.strain + (activityFactor > 1.8 ? 0.0005 * dt : 0));
  human.motor.stamina = clamp01(1 - musculo.fatigue * 0.7 - musculo.strain * 0.5);
  needs.fatigue = clamp01(musculo.fatigue * 0.6 + needs.sleepiness * 0.4);

  // 15) Conciencia y muerte ------------------------------------------------
  const criticalHeat = m.coreTempC > 42.5 || m.coreTempC < 28;
  const criticalGlucose = m.glucoseMmol < 1.6;
  const criticalWater = dig.hydrated < 0.02;
  const criticalEnergy = m.energyReserveKj <= 0;
  const criticalBlood = car.bloodVolumeMl < human.anatomy.massKg * 35;

  if (criticalHeat || criticalGlucose || criticalWater || criticalEnergy || criticalBlood || car.bloodPressure.sys < 50) {
    human.health.status = 'critical';
    auto.consciousness = clamp01(auto.consciousness - dt * 0.05);
  } else if (needs.pain > 0.7 || immune.pathogenLoad > 0.5) {
    human.health.status = 'impaired';
    auto.consciousness = clamp01(ema(auto.consciousness, 0.75, clamp01(dt * 0.05)));
  } else {
    human.health.status = 'healthy';
    auto.consciousness = clamp01(ema(auto.consciousness, 1, clamp01(dt * 0.05)));
  }

  human.health.bodyCondition = clamp01(
    1 - needs.hunger * 0.25 - needs.thirst * 0.25 - needs.fatigue * 0.15 - human.health.painLevel * 0.35
  );

  if (auto.consciousness <= 0.05) {
    if (criticalHeat) human.life.causeOfDeath = 'thermal';
    else if (criticalWater) human.life.causeOfDeath = 'dehydration';
    else if (criticalEnergy) human.life.causeOfDeath = 'starvation';
    else if (criticalBlood) human.life.causeOfDeath = 'hemorrhage';
    else if (criticalGlucose) human.life.causeOfDeath = 'hypoglycemia';
    else human.life.causeOfDeath = 'shock';
    human.life.alive = false;
  }

  // 16) Envejecimiento -----------------------------------------------------
  const yearsPerMinute = 1 / (60 * 24 * 365);
  const ageDelta = dt * yearsPerMinute;
  human.life.ageYears += ageDelta;
  human.anatomy.massKg = human.anatomy.massKg;
  human.life.growthStage = human.life.ageYears < 14 ? 'child' : human.life.ageYears < 20 ? 'adolescent' : human.life.ageYears < 60 ? 'adult' : 'elder';
  if (human.life.ageYears > 60) {
    human.health.bodyCondition = clamp01(human.health.bodyCondition - ageDelta * 0.6);
    human.health.illnesses.push({
      id: 'senescence', severity: clamp01((human.life.ageYears - 60) / 40), tickLeft: 1e9, fever: 0,
    });
  }
  if (human.life.ageYears > 100) human.life.alive = false;
}

// --- Interocepción -------------------------------------------------------
// Lo que el organismo "siente" de sí mismo. Es la única información interna
// que un cerebro externo puede recibir.

export function readInteroception(human) {
  const n = human.needs;
  const m = human.metabolism;
  return {
    hunger: round3(n.hunger),
    thirst: round3(n.thirst),
    fatigue: round3(n.fatigue),
    sleepiness: round3(n.sleepiness),
    pain: round3(n.pain),
    nausea: round3(n.nausea),
    bladder: round3(n.bladder),
    bowel: round3(n.bowel),
    dyspnea: round3(n.dyspnea),
    discomfort: round3(n.discomfort),
    coreTemperatureC: round3(m.coreTempC),
    skinTemperatureC: round3(m.skinTempC),
    heartRateBpm: round3(human.cardiovascular.heartRateBpm),
    bloodPressure: {
      sys: Math.round(human.cardiovascular.bloodPressure.sys),
      dia: Math.round(human.cardiovascular.bloodPressure.dia),
    },
    respiratoryRate: round3(human.respiratory.ratePerMin),
    oxygenSaturation: round3(human.cardiovascular.oxygenSaturation),
    bloodGlucoseMmol: round3(m.glucoseMmol),
    hydration: round3(human.digestive.hydrated),
    plasmaOsmolality: round3(m.plasmaOsmolality ?? 285),
    bloodVolumeMl: Math.round(human.cardiovascular.bloodVolumeMl),
    antidiureticHormone: round3(human.endocrine.adh),
    satiety: round3(human.digestive.satiety),
    energyReserveKj: Math.round(m.energyReserveKj),
    bodyCondition: round3(human.health.bodyCondition),
    consciousness: round3(human.autonomic.consciousness),
    stress: round3(human.endocrine.stressLoad),
    sweatRateMlPerMin: round3(human.metabolism.sweatRateMlPerMin),
    shivering: round3(human.thermoregulation.shivering),
  };
}

function round3(v) {
  return Math.round((v ?? 0) * 1000) / 1000;
}
