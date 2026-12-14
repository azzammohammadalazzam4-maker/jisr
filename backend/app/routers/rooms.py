"""Pairing rooms: two devices talk through one local server.

Nothing is stored. A room lives in memory while the two devices are connected
and disappears with the server. Text only: video never leaves a device.
"""

from __future__ import annotations

import asyncio
import secrets

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

router = APIRouter(tags=["rooms"])

ROLES = ("deaf", "hearing")

# code -> {websocket: role}
ROOMS: dict[str, dict[WebSocket, str]] = {}
# code -> the last sentence said, so a device that joins a moment later still sees it.
LAST_TEXT: dict[str, dict] = {}
LOCK = asyncio.Lock()

# No 0/O/1/I: the code is read from a screen and typed by people.
ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def _new_code(length: int = 6) -> str:
    return "".join(secrets.choice(ALPHABET) for _ in range(length))


def _roles(code: str) -> list[str]:
    """Roles already taken in the room, in connection order."""
    return [role for role in ROOMS.get(code, {}).values() if role in ROLES]


def _count(code: str) -> int:
    return len(_roles(code))


async def _broadcast(code: str, payload: dict, skip: WebSocket | None = None) -> None:
    for socket in list(ROOMS.get(code, {})):
        if socket is skip:
            continue
        try:
            await socket.send_json(payload)
        except Exception:  # a dead socket must not stop the others
            ROOMS.get(code, {}).pop(socket, None)


@router.post("/api/rooms/new")
async def create_room() -> dict:
    """Reserve a short code for one conversation."""
    async with LOCK:
        code = _new_code()
        while code in ROOMS:
            code = _new_code()
        ROOMS[code] = {}
    return {"room": code}


@router.get("/api/rooms/{code}")
async def room_state(code: str) -> dict:
    members = ROOMS.get(code.upper())
    return {
        "room": code.upper(),
        "exists": members is not None,
        "members": _count(code.upper()),
        "roles": _roles(code.upper()),
    }


@router.websocket("/ws/rooms/{code}")
async def join_room(websocket: WebSocket, code: str, role: str = "guest") -> None:
    code = code.upper()[:12]
    role = role if role in ROLES else "guest"
    await websocket.accept()

    async with LOCK:
        members = ROOMS.setdefault(code, {})
        members[websocket] = role
        roles = _roles(code)
        count = len(roles)

    await websocket.send_json(
        {
            "type": "joined",
            "room": code,
            "role": role,
            "members": count,
            "roles": roles,
            "last": LAST_TEXT.get(code),
        }
    )
    # A guest is only listening for the other side's choice: it does not count
    # as present, so it does not make the partner show "paired" too early.
    if role != "guest":
        await _broadcast(code, {"type": "presence", "members": count, "roles": roles}, skip=websocket)

    try:
        while True:
            data = await websocket.receive_json()
            kind = str(data.get("type") or "text")

            if kind == "ping":
                await websocket.send_json({"type": "pong"})
                continue

            if kind == "claim":
                wanted = str(data.get("role") or "")
                if wanted in ROLES:
                    async with LOCK:
                        ROOMS.setdefault(code, {})[websocket] = wanted
                        roles = _roles(code)
                        count = len(roles)
                    await websocket.send_json(
                        {"type": "presence", "members": count, "roles": roles}
                    )
                    await _broadcast(
                        code, {"type": "presence", "members": count, "roles": roles}, skip=websocket
                    )
                continue

            payload = {"type": kind, "from": role, "text": str(data.get("text") or "")[:2000]}
            if kind == "text" and payload["text"].strip():
                LAST_TEXT[code] = {"from": role, "text": payload["text"]}
            await _broadcast(code, payload, skip=websocket)
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        async with LOCK:
            members = ROOMS.get(code, {})
            members.pop(websocket, None)
            roles = _roles(code)
            count = len(roles)
            if not members:
                ROOMS.pop(code, None)
                LAST_TEXT.pop(code, None)
        await _broadcast(code, {"type": "presence", "members": count, "roles": roles})
