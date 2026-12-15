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
      if (!clean || !client?.connected) return false;
      lastText = clean;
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
