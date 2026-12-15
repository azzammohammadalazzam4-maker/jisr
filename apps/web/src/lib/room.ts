import type { Mode } from "../pages/ModeScreen";
import { API_BASE } from "./api";
import { connectRelay } from "./relayRoom";

/** The static site (https, no API) has no server, so it pairs through a relay. */
export function usesRelay(): boolean {
  return !API_BASE && window.location.protocol === "https:";
}

export type RoomEvent =
  | { kind: "status"; status: "connecting" | "open" | "closed" }
  | { kind: "presence"; members: number; roles: Mode[] }
  | { kind: "text"; from: string; text: string };

export type RoomLink = {
  send: (text: string) => boolean;
  claim: (role: Mode) => void;
  close: () => void;
};

/**
 * Two devices, one room, text only. The socket reconnects on its own until
 * close() is called, so a short Wi-Fi drop does not end the conversation.
 *
 * `role` may be "guest" (one of the callers does this to listen for the other
 * side's choice) — see `Mode | "guest"`.
 */
export function connectRoom(
  code: string,
  role: Mode | "guest",
  onEvent: (event: RoomEvent) => void,
): RoomLink {
  if (usesRelay()) return connectRelay(code, role, onEvent);
  let socket: WebSocket | null = null;
  let closed = false;
  let retry: number | undefined;

  const open = () => {
    if (closed) return;
    onEvent({ kind: "status", status: "connecting" });
    // Same origin locally; on GitHub Pages the socket goes to the hosted API.
    const root = API_BASE
      ? API_BASE.replace(/^http/, "ws")
      : `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}`;
    const url = `${root}/ws/rooms/${encodeURIComponent(code)}?role=${role}`;
    const ws = new WebSocket(url);
    socket = ws;

    ws.onopen = () => onEvent({ kind: "status", status: "open" });
    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as {
          type?: string;
          from?: string;
          text?: string;
          members?: number;
          roles?: string[];
          last?: { from?: string; text?: string } | null;
        };
        if (data.type === "joined" || data.type === "presence") {
          const roles = (data.roles ?? []).filter(
            (item): item is Mode => item === "deaf" || item === "hearing",
          );
          onEvent({ kind: "presence", members: Number(data.members ?? roles.length), roles });
          // The last sentence said before this device joined.
          if (data.type === "joined" && data.last?.text) {
            onEvent({ kind: "text", from: data.last.from ?? "guest", text: data.last.text });
          }
          return;
        }
        if (data.type === "text" && data.text) {
          onEvent({ kind: "text", from: data.from ?? "guest", text: data.text });
        }
      } catch {
        /* ignore a malformed frame */
      }
    };
    ws.onerror = () => ws.close();
    ws.onclose = () => {
      socket = null;
      onEvent({ kind: "status", status: "closed" });
      if (!closed) retry = window.setTimeout(open, 2000);
    };
  };

  open();

  return {
    send(text) {
      const clean = text.trim();
      if (!clean || !socket || socket.readyState !== WebSocket.OPEN) return false;
      socket.send(JSON.stringify({ type: "text", text: clean }));
      return true;
    },
    claim(next) {
      if (!socket || socket.readyState !== WebSocket.OPEN) return;
      socket.send(JSON.stringify({ type: "claim", role: next }));
    },
    close() {
      closed = true;
      if (retry) window.clearTimeout(retry);
      socket?.close();
      socket = null;
    },
  };
}
