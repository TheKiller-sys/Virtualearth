import { PROTOCOL, validateHello, makeWelcome, makeCommandResult, toVirtualBrain, fromVirtualBrain, SERVER_MSG } from './protocol.js';

// Registro de cerebros externos. Gestiona conexiones, handshake, despacho de
// observaciones y recepción de órdenes. Agnóstico al proveedor de IA.

export class BrainRegistry {
  constructor(world) {
    this.world = world;
    this.sessions = new Map();     // brainId -> session
    this.byHuman = new Map();      // humanId -> brainId
    this.observationInterval = 5;  // ticks entre observaciones
    this.lastPushTick = 0;
    this.log = [];

    // Eventos del mundo que se reenvían a los cerebros conectados.
    world.onEvent((ev) => {
      if (ev.type === 'organism_death') {
        const session = this.sessionForHuman(ev.humanId);
        if (session) this.send(session, { type: SERVER_MSG.EVENT, event: ev, tick: ev.tick });
      } else if (ev.type === 'communication' || ev.type === 'structure_built' || ev.type === 'lightning_fire') {
        for (const session of this.sessions.values()) {
          this.send(session, { type: SERVER_MSG.EVENT, event: ev, tick: ev.tick });
        }
      }
    });
  }

  sessionForHuman(humanId) {
    const brainId = this.byHuman.get(humanId);
    return brainId ? this.sessions.get(brainId) : null;
  }

  // Transporte: cualquier objeto con send(data:object) y close().
  connect(transport, helloMsg) {
    const check = validateHello(helloMsg);
    if (!check.ok) {
      const err = { type: SERVER_MSG.ERROR, reason: check.reason, supported: check.supported ?? PROTOCOL };
      transport.send?.(err);
      return { ok: false, reason: check.reason };
    }

    const human = this.world.humans.get(check.humanId);
    if (!human) {
      const err = { type: SERVER_MSG.ERROR, reason: 'unknown_human' };
      transport.send?.(err);
      return { ok: false, reason: 'unknown_human' };
    }

    // Un cerebro por organismo: si había otro, se desplaza.
    const previous = this.sessionForHuman(check.humanId);
    if (previous) {
      this.send(previous, { type: SERVER_MSG.ERROR, reason: 'replaced_by_new_session' });
      previous.transport.close?.();
      this.sessions.delete(previous.brainId);
    }

    const session = {
      brainId: check.brainId,
      humanId: check.humanId,
      adapter: check.adapter,
      transport,
      connectedAt: this.world.clock.tick,
      lastObservationTick: -Infinity,
      commands: 0,
      rejected: 0,
      subscribed: true,
    };
    this.sessions.set(session.brainId, session);
    this.byHuman.set(session.humanId, session.brainId);

    this.world.humans.setBrainConnected(check.humanId, true, check.brainId);

    const welcome = makeWelcome({
      humanId: check.humanId,
      brainId: check.brainId,
      tick: this.world.clock.tick,
      world: this.world,
      adapter: check.adapter,
    });
    this.send(session, welcome);
    this._log(`connect ${session.brainId} -> ${session.humanId} (${session.adapter})`);

    // Primera observación inmediata: el cerebro no arranca a ciegas.
    this.pushObservation(session);
    return { ok: true, session };
  }

  disconnect(brainId, reason = 'client_disconnect') {
    const session = this.sessions.get(brainId);
    if (!session) return false;
    this.sessions.delete(brainId);
    if (this.byHuman.get(session.humanId) === brainId) this.byHuman.delete(session.humanId);
    this.world.humans.setBrainConnected(session.humanId, false);
    this._log(`disconnect ${brainId} (${reason})`);
    return true;
  }

  disconnectTransport(transport) {
    for (const session of this.sessions.values()) {
      if (session.transport === transport) this.disconnect(session.brainId, 'transport_closed');
    }
  }

  send(session, message) {
    try {
      session.transport.send?.(message);
      return true;
    } catch {
      this.disconnect(session.brainId, 'send_failed');
      return false;
    }
  }

  // Mensaje entrante de un cerebro.
  handleMessage(session, msg) {
    if (!msg || typeof msg !== 'object') return { ok: false, reason: 'malformed' };

    if (msg.type === 'ping') {
      this.send(session, { type: SERVER_MSG.PONG, tick: this.world.clock.tick });
      return { ok: true };
    }

    if (msg.type === 'unsubscribe' || msg.type === 'pause') {
      session.subscribed = false;
      return { ok: true };
    }
    if (msg.type === 'subscribe' || msg.type === 'resume') {
      session.subscribed = true;
      this.pushObservation(session);
      return { ok: true };
    }
    if (msg.type === 'state') {
      this.send(session, { type: SERVER_MSG.WORLD_STATE, world: this.world.describe() });
      return { ok: true };
    }

    if (msg.type === 'command' || msg.type === 'action') {
      const canonical = session.adapter === 'virtualbrain' ? fromVirtualBrain(msg) : (msg.action ?? null);
      if (!canonical) {
        session.rejected++;
        const result = makeCommandResult({ seq: msg.seq ?? 0, ok: false, reason: 'malformed_action', tick: this.world.clock.tick });
        this.send(session, result);
        return result;
      }
      const result = this.world.humans.submitCommand(session.humanId, canonical);
      session.commands++;
      if (!result.ok) session.rejected++;
      const out = makeCommandResult({
        seq: msg.seq ?? 0, ok: result.ok, reason: result.reason ?? null,
        detail: result.detail ?? null, tick: this.world.clock.tick,
      });
      this.send(session, out);
      this._log(`command ${session.humanId} ${canonical.type} -> ${result.ok ? 'ok' : result.reason}`);
      return out;
    }

    return { ok: false, reason: 'unknown_message_type' };
  }

  // Empuja observaciones a todos los cerebros conectados.
  pushObservations(force = false) {
    const tick = this.world.clock.tick;
    if (!force && tick - this.lastPushTick < this.observationInterval) return 0;
    this.lastPushTick = tick;
    let n = 0;
    for (const session of this.sessions.values()) {
      if (!session.subscribed) continue;
      this.pushObservation(session);
      n++;
    }
    return n;
  }

  pushObservation(session) {
    const obs = this.world.humans.observation(session.humanId);
    if (!obs) return false;
    const payload = session.adapter === 'virtualbrain' ? toVirtualBrain(obs) : { type: SERVER_MSG.OBSERVATION, ...obs };
    session.lastObservationTick = this.world.clock.tick;
    return this.send(session, payload);
  }

  // Cerebro conectado por HTTP puro (sin WebSocket): sesión implícita que
  // acepta órdenes por REST y consulta observaciones con GET.
  attachHttpBridge(humanId, brainId = null) {
    const existing = this.sessionForHuman(humanId);
    if (existing) {
      return { brainId: existing.brainId, humanId, reused: true };
    }
    const transport = { send: () => true, close: () => {} };
    const res = this.connect(transport, {
      type: 'hello',
      humanId,
      brainId: brainId ?? `BRAIN_HTTP_${humanId.slice(-3)}`,
      adapter: 'generic',
      protocol: PROTOCOL,
    });
    if (!res.ok) return { ok: false, reason: res.reason };
    res.session.httpBridge = true;
    return { ok: true, brainId: res.session.brainId, humanId, transport: 'http' };
  }

  list() {
    return [...this.sessions.values()].map((s) => ({
      brainId: s.brainId, humanId: s.humanId, adapter: s.adapter,
      connectedAt: s.connectedAt, commands: s.commands, rejected: s.rejected,
      subscribed: s.subscribed,
    }));
  }

  _log(line) {
    this.log.push({ tick: this.world.clock.tick, line });
    if (this.log.length > 300) this.log.shift();
  }
}
