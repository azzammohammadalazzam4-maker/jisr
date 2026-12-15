/**
 * Room link without any server: two browsers talk through a public MQTT
 * broker over WebSocket. Only the room code, the chosen side and the text are
 * sent; nothing else. The same event shape as the server room (room.ts), so
 * the pages do not change.
 */

import mqtt from "mqtt";
import type { Mode } from "../pages/ModeScreen";
import type { RoomEvent, RoomLink } from "./room";

const BROKERS = [
  "wss://broker.emqx.io:8084/mqtt",
  "wss://broker.hivemq.com:8884/mqtt",
  "wss://test.mosquitto.org:8081/mqtt",
];
const ALIVE_MS = 45000;
const BEAT_MS = 12000;

type Peer = { role: Mode | "guest"; seen: number };

function randomId(length: number): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  const bytes = new Uint8Array(length);
  window.crypto.getRandomValues(bytes);
  for (let i = 0; i < length; i += 1) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

// Lobby: a device that picks a side with no room yet leaves a short note so the
// other device can join it without scanning the barcode.
const LOBBY = "jisr/v1/lobby";
const LOBBY_TTL = 60000;

type LobbyNote = { mode?: string; ts?: number; id?: string };

/** A random id for one device, so it never reacts to its own lobby note. */
export function newLobbyId(): string {
  return randomId(10);
}

function connectAny(timeoutPerBroker = 4000): Promise<mqtt.MqttClient> {
  return new Promise((resolve, reject) => {
    let index = 0;
    const tryNext = () => {
      if (index >= BROKERS.length) {
        reject(new Error("no broker"));
        return;
      }
      const url = BROKERS[index];
      index += 1;
      let done = false;
      const c = mqtt.connect(url, {
        clientId: `jisr_lobby_${randomId(8)}`,
        clean: true,
        keepalive: 30,
        reconnectPeriod: 0,
        connectTimeout: timeoutPerBroker,
        protocolVersion: 4,
      });
      const timer = window.setTimeout(() => {
        if (done) return;
        done = true;
        try {
          c.end(true);
        } catch {
          /* ignore */
        }
        tryNext();
      }, timeoutPerBroker + 500);
      c.once("connect", () => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        c.on("error", () => {
          /* a lobby socket must never throw after it is open */
        });
        resolve(c);
      });
      c.once("error", () => {
        window.clearTimeout(timer);
        if (done) return;
        done = true;
        try {
          c.end(true);
        } catch {
          /* ignore */
        }
        tryNext();
      });
    };
    tryNext();
  });
}

/** Remove the waiting note of a room, e.g. once the two devices paired. */
export async function clearWaiting(room: string): Promise<void> {
  let client: mqtt.MqttClient | null = null;
  try {
    client = await connectAny();
    const topic = `${LOBBY}/${room.toUpperCase()}`;
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, 1200);
      client?.publish(topic, "", { qos: 0, retain: true }, () => {
        window.clearTimeout(timer);
        resolve();
      });
    });
  } catch {
    /* nothing to clear */
  } finally {
    window.setTimeout(() => {
      try {
        client?.end(true);
      } catch {
        /* ignore */
      }
    }, 300);
  }
}

/** Leave a note for 60 s: "I chose this side and my room is this one". */
export async function publishWaiting(room: string, mode: Mode, id = ""): Promise<void> {
  let client: mqtt.MqttClient | null = null;
  try {
    client = await connectAny();
    const topic = `${LOBBY}/${room.toUpperCase()}`;
    const body = JSON.stringify({ mode, ts: Date.now(), id });
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, 1500);
      client?.publish(topic, body, { qos: 0, retain: true }, () => {
        window.clearTimeout(timer);
        resolve();
      });
    });
    window.setTimeout(() => {
      try {
        client?.end(true);
      } catch {
        /* ignore */
      }
    }, 400);
  } catch {
    try {
      client?.end(true);
    } catch {
      /* ignore */
    }
  }
}

/**
 * Look for a device that is waiting in the lobby. `avoid` skips notes of that
 * side (pass the side we are about to take, so two "deaf" devices never meet).
 * Pass null to take any waiting side. Returns the waiting room and its side.
 */
export async function findWaiting(
  avoid: Mode | null,
  ownRoom: string,
): Promise<{ room: string; mode: Mode } | null> {
  let client: mqtt.MqttClient | null = null;
  try {
    client = await connectAny();
    const mine = ownRoom.toUpperCase();
    const found = await new Promise<{ room: string; mode: Mode; ts: number } | null>((resolve) => {
      let best: { room: string; mode: Mode; ts: number } | null = null;
      const onMessage = (topic: string, payload: { toString: () => string }) => {
        const txt = payload.toString();
        if (!txt) {
          if (best && topic === `${LOBBY}/${best.room}`) best = null;
          return;
        }
        let note: LobbyNote;
        try {
          note = JSON.parse(txt) as LobbyNote;
        } catch {
          return;
        }
        const room = topic.slice(LOBBY.length + 1).toUpperCase();
        if (!room || room === mine) return;
        if (note.mode !== "deaf" && note.mode !== "hearing") return;
        if (avoid && note.mode === avoid) return;
        if (typeof note.ts !== "number" || Date.now() - note.ts > LOBBY_TTL) return;
        if (!best || note.ts > best.ts) best = { room, mode: note.mode, ts: note.ts };
      };
      const finish = () => {
        client?.removeListener("message", onMessage);
        resolve(best);
      };
      window.setTimeout(finish, 1600);
      client?.on("message", onMessage);
      client?.subscribe(`${LOBBY}/+`, { qos: 0 }, () => {
        /* retained notes arrive right after subscribing */
      });
    });
    if (found) {
      // Take the note off the lobby so a third device does not join the same room.
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 1200);
        client?.publish(`${LOBBY}/${found.room}`, "", { qos: 0, retain: true }, () => {
          window.clearTimeout(timer);
          resolve();
        });
      });
    }
    return found ? { room: found.room, mode: found.mode } : null;
  } catch {
    return null;
  } finally {
    window.setTimeout(() => {
      try {
        client?.end(true);
      } catch {
        /* ignore */
      }
    }, 300);
  }
}

/**
 * Stay in the lobby and call `onHit` as soon as another device picks a side.
 * Notes published by this device itself (`selfId`) are ignored. Pass
 * `onlyRoom` to listen to one room only (the room from the scanned barcode).
 * Returns a stop function.
 */
export function watchLobby(
  selfId: string,
  onHit: (room: string, mode: Mode) => void,
  onlyRoom?: string,
): () => void {
  let client: mqtt.MqttClient | null = null;
  let closed = false;
  let found = false;
  const want = (onlyRoom ?? "").toUpperCase();
  const onMessage = (topic: string, payload: { toString: () => string }) => {
    if (closed || found) return;
    const txt = payload.toString();
    if (!txt) return;
    let note: LobbyNote;
    try {
      note = JSON.parse(txt) as LobbyNote;
    } catch {
      return;
    }
    const room = topic.slice(LOBBY.length + 1).toUpperCase();
    if (!room) return;
    if (want && room !== want) return;
    if (note.id && note.id === selfId) return;
    if (note.mode !== "deaf" && note.mode !== "hearing") return;
    if (typeof note.ts !== "number" || Date.now() - note.ts > LOBBY_TTL) return;
    found = true;
    client?.removeListener("message", onMessage);
    // Take the note off the lobby so a third device does not join the same room.
    client?.publish(`${LOBBY}/${room}`, "", { qos: 0, retain: true });
    onHit(room, note.mode);
  };
  connectAny()
    .then((c) => {
      if (closed || found) {
        try {
          c.end(true);
        } catch {
          /* ignore */
        }
        return;
      }
      client = c;
      c.on("message", onMessage);
      c.subscribe(`${LOBBY}/+`, { qos: 0 }, () => {
        /* retained notes arrive right after subscribing */
      });
    })
    .catch(() => {
      /* no lobby */
    });
  return () => {
    closed = true;
    client?.removeListener("message", onMessage);
    const old = client;
    client = null;
    window.setTimeout(() => {
      try {
        old?.end(true);
      } catch {
        /* ignore */
      }
    }, 200);
  };
}

export function connectRelay(
  code: string,
  role: Mode | "guest",
  onEvent: (event: RoomEvent) => void,
): RoomLink {
  const myId = randomId(8);
  const base = `jisr/v1/rooms/${code.toUpperCase()}`;
  const peers = new Map<string, Peer>();
  let myRole: Mode | "guest" = role;
  let lastText = "";
  let client: mqtt.MqttClient | null = null;
  let closed = false;
  let attempt = 0;
  let retry: number | undefined;
  let beat: number | undefined;
  let sweep: number | undefined;
  // Text typed before the link is open waits here and goes out right after.
  const pending: string[] = [];

  const presence = () => {
    const now = Date.now();
    const roles: Mode[] = [];
    for (const peer of peers.values()) {
      if (now - peer.seen > ALIVE_MS) continue;
      if (peer.role === "deaf" || peer.role === "hearing") roles.push(peer.role);
    }
    if (myRole !== "guest") roles.unshift(myRole);
    onEvent({ kind: "presence", members: roles.length, roles });
  };

  const publish = (topic: string, body: object, retain = false) => {
    if (!client?.connected) return false;
    client.publish(`${base}/${topic}`, JSON.stringify(body), { qos: 0, retain });
    return true;
  };

  const sendText = (text: string, to?: string) => {
    const body = { t: "text", id: myId, role: myRole, from: myRole === "guest" ? "guest" : myRole, text };
    publish("m", to ? { ...body, to } : body);
  };

  const announce = () => publish(`p/${myId}`, { role: myRole, ts: Date.now() }, true);

  const connect = () => {
    if (closed) return;
    const url = BROKERS[attempt % BROKERS.length];
    onEvent({ kind: "status", status: "connecting" });
    const c = mqtt.connect(url, {
      clientId: `jisr_${myId}_${randomId(4)}`,
      clean: true,
      keepalive: 30,
      reconnectPeriod: 0,
      connectTimeout: 8000,
      protocolVersion: 4,
    });
    client = c;

    c.on("connect", () => {
      onEvent({ kind: "status", status: "open" });
      c.subscribe([`${base}/#`], { qos: 0 });
      if (myRole !== "guest") announce();
      publish("m", { t: "hello", id: myId });
      while (pending.length > 0) {
        const text = pending.shift();
        if (text) sendText(text);
      }
      beat = window.setInterval(() => {
        if (myRole !== "guest") announce();
      }, BEAT_MS);
      sweep = window.setInterval(() => {
        const now = Date.now();
        for (const [id, peer] of peers) if (now - peer.seen > ALIVE_MS) peers.delete(id);
        presence();
      }, 8000);
    });

    c.on("message", (topic, payload) => {
      const text = payload.toString();
      let data: { t?: string; id?: string; role?: string; from?: string; text?: string; to?: string; ts?: number };
      try {
        data = JSON.parse(text);
      } catch {
        return;
      }
      const tail = topic.slice(base.length + 1);
      if (tail.startsWith("p/")) {
        const id = tail.slice(2);
        if (id === myId) return;
        if (data.role !== "deaf" && data.role !== "hearing") return;
        peers.set(id, { role: data.role, seen: Date.now() });
        presence();
        return;
      }
      if (tail !== "m" || !data.t || data.id === myId) return;
      if (data.t === "text" && data.text) {
        if (data.to && data.to !== myId) return;
        if (!data.to) {
          if (data.id) peers.set(data.id, { role: (data.role as Mode) ?? "guest", seen: Date.now() });
          lastText = data.text;
        }
        onEvent({ kind: "text", from: data.from ?? "guest", text: data.text });
        return;
      }
      if (data.t === "claim" && data.id && (data.role === "deaf" || data.role === "hearing")) {
        const known = peers.get(data.id);
        peers.set(data.id, { role: data.role, seen: known?.seen ?? Date.now() });
        presence();
        return;
      }
      if (data.t === "hello" && lastText) sendText(lastText, data.id);
    });

    const fail = () => {
      if (beat) window.clearInterval(beat);
      if (sweep) window.clearInterval(sweep);
      client = null;
      onEvent({ kind: "status", status: "closed" });
      if (!closed) {
        attempt += 1;
        retry = window.setTimeout(connect, 2000);
      }
    };
    c.on("error", () => {
      try {
        c.end(true);
      } catch {
        /* ignore */
      }
      fail();
    });
    c.on("close", () => {
      if (client === c) fail();
    });
  };

  connect();

  return {
    send(text) {
      const clean = text.trim();
      if (!clean) return false;
      lastText = clean;
      if (!client?.connected) {
        pending.push(clean);
        return true;
      }
      sendText(clean);
      return true;
    },
    claim(next) {
      myRole = next;
      if (!client?.connected) return;
      announce();
      publish("m", { t: "claim", id: myId, role: next });
      presence();
    },
    close() {
      closed = true;
      if (retry) window.clearTimeout(retry);
      if (beat) window.clearInterval(beat);
      if (sweep) window.clearInterval(sweep);
      try {
        client?.end(true);
      } catch {
        /* ignore */
      }
      client = null;
    },
  };
}
