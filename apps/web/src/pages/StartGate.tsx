import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import qrcode from "qrcode-generator";
import { api } from "../lib/api";
import { usesRelay } from "../lib/room";
import { findWaiting, publishWaiting } from "../lib/relayRoom";
import type { ShareInfo } from "../lib/types";
import type { Mode } from "./ModeScreen";

type Props = {
  onPick: (mode: Mode, room: string, note?: string) => void;
  onNavigate?: (target: "dictionary" | "text") => void;
  initialRoom?: string;
};

const OPTIONS: { mode: Mode; title: string; body: string; glyph: string }[] = [
  {
    mode: "deaf",
    title: "أنا أصمّ",
    body: "اكتب ما تريد قوله، واقرأ كلام الطرف الآخر مكتوباً بخط كبير. لا تحتاج لغة إشارة.",
    glyph: "◉",
  },
  {
    mode: "hearing",
    title: "أتكلّم بلغة الصم",
    body: "اكتب ما تريد قوله أو تكلّم بالمايك، وتقرأ الجواب بخط كبير. لا تحتاج لغة إشارة.",
    glyph: "🗣",
  },
];

function localCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(6);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

/** First screen: a barcode (QR) that pairs two devices, then the two sides. */
export function StartGate({ onPick, onNavigate, initialRoom }: Props) {
  const [share, setShare] = useState<ShareInfo | null>(null);
  const [room, setRoom] = useState((initialRoom ?? "").toUpperCase());
  const [joining, setJoining] = useState<Mode | null>(null);
  const autoTriedRef = useRef(false);

  // No barcode: when the other device is already waiting in the lobby, enter
  // its room on the free side by itself as soon as this page opens.
  useEffect(() => {
    if (initialRoom || !usesRelay() || !room || autoTriedRef.current) return;
    autoTriedRef.current = true;
    let cancelled = false;
    findWaiting(null, room)
      .then((hit) => {
        if (!hit || cancelled) return;
        const mine: Mode = hit.mode === "deaf" ? "hearing" : "deaf";
        onPick(
          mine,
          hit.room,
          `الطرف الآخر اختار «${hit.mode === "deaf" ? "أنا أصمّ" : "أتكلّم بلغة الصم"}»، فدخلتَ تلقائياً كـ${mine === "deaf" ? "أصمّ" : "سامع"}.`,
        );
      })
      .catch(() => {
        /* no lobby: stay on this page */
      });
    return () => {
      cancelled = true;
    };
    // onPick is stable enough; the room is set once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialRoom, room]);

  useEffect(() => {
    api
      .share()
      .then(setShare)
      .catch(() => setShare(null));
  }, []);

  useEffect(() => {
    if (initialRoom) {
      setRoom(initialRoom.toUpperCase());
      return;
    }
    api
      .newRoom()
      .then((result) => setRoom(result.room))
      // The static site has no server: make the code here.
      .catch(() => setRoom(usesRelay() ? localCode() : ""));
  }, [initialRoom]);

  const newRoom = useCallback(() => {
    api
      .newRoom()
      .then((result) => setRoom(result.room))
      .catch(() => {
        if (usesRelay()) setRoom(localCode());
      });
  }, []);

  /**
   * Public site with no scan: look for the other device that already picked the
   * opposite side. When one waits, join its room; otherwise leave our room.
   */
  const pickSide = async (mode: Mode) => {
    if (joining) return;
    if (initialRoom || !usesRelay() || !room) {
      onPick(mode, room);
      return;
    }
    setJoining(mode);
    let code = room;
    let note: string | undefined;
    try {
      const partner = await findWaiting(mode, room);
      if (partner) {
        code = partner.room;
        note = "دخلت مع الطرف الآخر الذي ينتظر. اكتبا مباشرة.";
      } else {
        // In the background: the button opens the screen at once.
        void publishWaiting(room, mode);
      }
    } catch {
      /* the lobby is a shortcut only: the barcode still works */
    }
    setJoining(null);
    onPick(mode, code, note);
  };

  const base =
    share?.url ??
    (typeof window !== "undefined"
      ? `${window.location.origin}${import.meta.env.BASE_URL}`.replace(/\/$/, "")
      : "");
  // Without a server and without the relay there is no room, so no barcode.
  const link = room ? `${base}/?room=${room}` : "";

  const qrSvg = useMemo(() => {
    if (!link) return "";
    try {
      const qr = qrcode(0, "M");
      qr.addData(link);
      qr.make();
      return qr.createSvgTag({ cellSize: 4, margin: 1, scalable: true });
    } catch {
      return "";
    }
  }, [link]);

  return (
    <div className="gate">
      <div className="gate-head">
        <p className="eyebrow">منصة تواصل ثنائية الاتجاه · جهاز لكل شخص</p>
        <h1>{initialRoom ? `أنت في غرفة ${room}` : "اختر طرف المحادثة"}</h1>
                  <p className="sub">
          {initialRoom
            ? "اختر طرفك، وسيتصل جهازك بالطرف الآخر في نفس الغرفة تلقائياً."
            : "افتح الموقع على جهاز الطرف الثاني، واضغطا زرّين مختلفين (أنا أصمّ / أتكلّم بلغة الصم) فيتصل الجهازان وحدهما. أو امسح الباركود."}
        </p>
      </div>

      <section className="gate-qr" aria-label="باركود الغرفة">
        <div className="qr-box" aria-hidden={!qrSvg}>
          {qrSvg ? (
            <div dangerouslySetInnerHTML={{ __html: qrSvg }} />
          ) : (
            <span className="qr-missing">الباركود يحتاج الخادم</span>
          )}
        </div>
        <div className="qr-text">
          <strong>باركود الربط {room ? `· غرفة ${room}` : ""}</strong>
          <p>صوّر هذا الباركود بالجوال ← يفتح نفس الغرفة ← يختار طرفه ← يبدأ الكلام.</p>
          <code className="mono">{link || "الخادم غير متاح — لا غرفة"}</code>
          <div className="qr-actions">
            <button className="btn btn-small btn-ghost" type="button" onClick={newRoom}>
              غرفة جديدة
            </button>
            <button
              className="btn btn-small btn-ghost"
              type="button"
              onClick={() => {
                if (navigator.clipboard && link) void navigator.clipboard.writeText(link);
              }}
            >
              نسخ الرابط
            </button>
          </div>
          {share && !share.lan_enabled && (
            <p className="hint">
              هذا الرابط يعمل على هذا الجهاز فقط. ليقرأه الجوال: ضع
              <code className="mono"> JISR_HOST=0.0.0.0 </code>
              في ملف <code className="mono">.env</code> وأعد تشغيل الخادم — سيصير الباركود عنوان
              الشبكة وحده.
            </p>
          )}
        </div>
      </section>

      <div className="gate-options">
        {OPTIONS.map((option) => (
          <button
            key={option.mode}
            type="button"
            className="gate-card"
            onClick={() => void pickSide(option.mode)}
            disabled={joining !== null}
          >
            <span className="gate-icon" aria-hidden>
              {option.glyph}
            </span>
            <strong>{option.title}</strong>
            <span className="gate-body">{option.body}</span>
            <span className="gate-go">
              {joining === option.mode ? "يتصل بالطرف الآخر…" : "ابدأ ←"}
            </span>
          </button>
        ))}
      </div>

      <p className="gate-foot">
        أول مرة؟ سجّل إشاراتك من{" "}
        <button className="linkish" type="button" onClick={() => onNavigate?.("dictionary")}>
          القاموس والتسجيل
        </button>{" "}
        — ثلاث ثوانٍ لكل إشارة. أو اكتب جملة وشاهدها:{" "}
        <button className="linkish" type="button" onClick={() => onNavigate?.("text")}>
          اكتب → إشارة
        </button>
        .
      </p>
    </div>
  );
}
