import { useCallback, useEffect, useRef, useState } from "react";
import { Camera } from "../components/Camera";
import { HumanoidAvatar } from "../components/HumanoidAvatar";
import { api } from "../lib/api";
import { connectRoom, usesRelay, type RoomLink } from "../lib/room";
import { clearWaiting } from "../lib/relayRoom";
import { SignSegmenter } from "../lib/segmenter";
import { buildSignSequence, type SequenceSegment } from "../lib/signSequence";
import { localComposeItems } from "../lib/localCompose";
import { loadLocalSigns, localTemplates, recognizeLocal, saveLocalSign } from "../lib/localSigns";
import { recognizeBuiltin } from "../lib/builtinSigns";
import { recognitionSupported, speak, startListening, stopSpeaking, type MicState } from "../lib/speech";
import { useSettings } from "../lib/settings";
import type { FaceRead, Frame } from "../lib/vision";
import type { Template } from "../lib/types";

export type Mode = "deaf" | "hearing";

type Props = {
  mode: Mode;
  onExit: () => void;
  /** Pairing code: when set, the two devices exchange text in this room. */
  room?: string;
  /** A short line shown once, e.g. "you got the other side automatically". */
  note?: string;
};

const SIZE_PRESETS: { label: string; value: number }[] = [
  { label: "صغيرة", value: 30 },
  { label: "متوسطة", value: 42 },
  { label: "كبيرة", value: 56 },
];

/**
 * One conversation screen with two roles:
 *  - "deaf": a small camera at the side, an avatar under it that signs what
 *    the hearing person says, and a big panel with their words written out.
 *  - "hearing": a small camera + a big panel that shows the answer written out.
 */
export function ModeScreen({ mode, onExit, room = "", note }: Props) {
  const [settings, updateSettings] = useSettings();
  // The camera starts on its own so the conversation needs no extra click.
  const [running, setRunning] = useState(true);
  const [camPercent, setCamPercent] = useState(mode === "deaf" ? 34 : 38);
  const [signLine, setSignLine] = useState("");
  const [signLog, setSignLog] = useState<string[]>([]);
  const [speechLine, setSpeechLine] = useState("");
  const [speechLog, setSpeechLog] = useState<string[]>([]);
  const [micState, setMicState] = useState<MicState>("idle");
  const [interim, setInterim] = useState("");
  const [typing, setTyping] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [partner, setPartner] = useState("");
  // What this device just said or read from the camera: shown big for a while.
  const [ownLine, setOwnLine] = useState("");
  const ownTimerRef = useRef<number | null>(null);
  const quickRef = useRef<HTMLInputElement | null>(null);
  const [members, setMembers] = useState(0);
  const [wire, setWire] = useState<"idle" | "connecting" | "open" | "closed">("idle");
  const [face, setFace] = useState<FaceRead | null>(null);
  const [hands, setHands] = useState(0);

  // Avatar: shows the hearing person's words as sign motion.
  const [templates, setTemplates] = useState<Template[]>([]);
  const [avatarFrames, setAvatarFrames] = useState<number[][] | null>(null);
  const [avatarPlaying, setAvatarPlaying] = useState(false);
  const [avatarMs, setAvatarMs] = useState(0);
  const [avatarSegments, setAvatarSegments] = useState<SequenceSegment[]>([]);
  const [avatarRestart, setAvatarRestart] = useState(0);

  // Quick recording: one motion becomes one word, so the camera answers back.
  const [quickLabel, setQuickLabel] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedWord, setSavedWord] = useState<string | null>(null);

  const segmenterRef = useRef<SignSegmenter | null>(null);
  const busyRef = useRef(false);
  const stopMicRef = useRef<(() => void) | null>(null);
  const linkRef = useRef<RoomLink | null>(null);
  const clearedRef = useRef(false);
  const lastSegmentRef = useRef<number[][] | null>(null);

  useEffect(() => {
    if (!room) {
      setWire("idle");
      return;
    }
    const link = connectRoom(room, mode, (event) => {
      if (event.kind === "status") setWire(event.status);
      else if (event.kind === "presence") setMembers(event.members);
      else if (event.kind === "text") setPartner(event.text);
    });
    linkRef.current = link;
    return () => {
      link.close();
      linkRef.current = null;
    };
  }, [room, mode]);

  // Once the two devices are in the room, no new device should be pulled in
  // by a leftover waiting note.
  useEffect(() => {
    if (!room || members < 2 || clearedRef.current || !usesRelay()) return;
    clearedRef.current = true;
    void clearWaiting(room);
  }, [room, members]);

  useEffect(() => {
    segmenterRef.current = new SignSegmenter({ threshold: settings.energy });
  }, [settings.energy]);

  useEffect(() => {
    api
      .allTemplates(true)
      .then(setTemplates)
      .catch(() => setTemplates([]));
  }, []);

  useEffect(() => () => stopSpeaking(), []);

  useEffect(
    () => () => {
      if (ownTimerRef.current) window.clearTimeout(ownTimerRef.current);
    },
    [],
  );

  const showOwn = useCallback((text: string) => {
    setOwnLine(text);
    if (ownTimerRef.current) window.clearTimeout(ownTimerRef.current);
    ownTimerRef.current = window.setTimeout(() => setOwnLine(""), 4000);
  }, []);

  const handleSegment = useCallback(
    async (frames: number[][]) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      lastSegmentRef.current = frames;
      try {
        // Works with the server, and on the public site without one.
        const local = recognizeLocal(frames, settings.maxDistance);
        const builtin = recognizeBuiltin(frames, 0.7);
        const bestLocal = local && (!builtin || local.distance <= builtin.distance) ? local : builtin;
        const result = await api.recognize(frames, settings.maxDistance, 3).catch(() => null);
        const apiBest = result && !result.unknown && result.matches.length > 0 ? result.matches[0] : null;
        const label = apiBest?.arabic ?? bestLocal?.label ?? "";
        if (!label) {
          setQuickLabel("");
          const nothingSaved =
            loadLocalSigns().length === 0 && (!result || result.n_templates === 0);
          setNotice(
            nothingSaved
              ? "لم تُسجَّل إشارة بعد. اكتب الكلمة تحت الكاميرا واضغط «احفظ هذه الحركة» مرة واحدة، فتظهر الكلمة عند تكرار الحركة."
              : "إشارة غير معروفة. أعدها بوضوح، أو احفظها باسم من تحت الكاميرا.",
          );
          quickRef.current?.focus();
          return;
        }
        setNotice(null);
        setSignLine(label);
        setSignLog((prev) => [...prev, label].slice(-8));
        showOwn(label);
        linkRef.current?.send(label);
        if (settings.tts) void speak(label, settings.speechLang);
      } catch {
        setNotice("تعذّرت قراءة الحركة. أعد المحاولة.");
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [settings.maxDistance, settings.speechLang, settings.tts, showOwn],
  );

  const onFrame = useCallback(
    (frame: Frame) => {
      if (frame.face) {
        setFace((prev) =>
          prev && prev.expression === frame.face?.expression && prev.head === frame.face?.head
            ? prev
            : frame.face,
        );
      }
      setHands((prev) => (prev === frame.hands.length ? prev : frame.hands.length));
      const segmenter = segmenterRef.current;
      if (!segmenter) return;
      const event = segmenter.push(frame.features, frame.ts);
      if (event.kind === "complete") void handleSegment(event.frames);
    },
    [handleSegment],
  );

  const addSpeech = (value: string) => {
    const clean = value.trim();
    if (!clean) return;
    setSpeechLine(clean);
    setSpeechLog((prev) => [...prev, clean].slice(-8));
    showOwn(clean);
    linkRef.current?.send(clean);
    setTyping("");
    if (settings.tts) void speak(clean, settings.speechLang);
  };

  // The hearing side writes on its own device: the deaf device shows it big.
  const sendHearingText = (value: string) => {
    const clean = value.trim();
    if (!clean) return;
    setSpeechLine(clean);
    setSpeechLog((prev) => [...prev, clean].slice(-8));
    showOwn(clean);
    linkRef.current?.send(clean);
    setTyping("");
  };

  const stopMic = () => {
    stopMicRef.current?.();
    stopMicRef.current = null;
    setMicState("idle");
    setInterim("");
  };

  const toggleMic = () => {
    if (micState !== "idle") {
      stopMic();
      return;
    }
    setNotice(null);
    stopMicRef.current = startListening(settings.speechLang, {
      onInterim: (text) => {
        setInterim(text);
        setTyping(text);
      },
      onFinal: (text) => {
        addSpeech(text);
        setInterim("");
      },
      onState: setMicState,
      onError: (message) => {
        setNotice(message);
        setMicState("idle");
        setInterim("");
      },
      onSlow: (message) => {
        setNotice(message);
        stopMic();
      },
      onHint: (message) => setNotice(message),
    });
  };

  /** Save the motion just seen as a new sign, then read it again at once. */
  const saveMotion = async () => {
    const label = quickLabel.trim();
    const frames = lastSegmentRef.current;
    if (!label || !frames || saving) return;
    setSaving(true);
    setNotice(null);
    try {
      // The word may already be in the dictionary: then only add the motion.
      const existing = (await api.signs()).find(
        (item) => item.gloss === label || item.arabic === label,
      );
      const sign = existing ?? (await api.createSign({ gloss: label, arabic: label }));
      await api.addTemplate(sign.id, {
        features: frames,
        duration_ms: Math.round(frames.length * 66),
      });
      const fresh = await api.allTemplates(true);
      setTemplates(fresh);
      setSavedWord(label);
      setQuickLabel("");
      const again = await api.recognize(frames, settings.maxDistance, 3);
      if (!again.unknown && again.matches.length > 0) {
        const best = again.matches[0];
        setSignLine(best.arabic);
        setSignLog((prev) => [...prev, best.arabic].slice(-8));
        showOwn(best.arabic);
        linkRef.current?.send(best.arabic);
        if (settings.tts) void speak(best.arabic, settings.speechLang);
      }
      setNotice(`حفظت «${label}». كرر الحركة نفسها فتظهر الكلمة.`);
    } catch {
      // No server (the public site): keep the sign on this device.
      saveLocalSign(label, frames, Math.round(frames.length * 66));
      setSavedWord(label);
      setQuickLabel("");
      setSignLine(label);
      setSignLog((prev) => [...prev, label].slice(-8));
      showOwn(label);
      linkRef.current?.send(label);
      setNotice(`حفظت «${label}» على هذا الجهاز. كرر الحركة نفسها فتظهر الكلمة.`);
    } finally {
      setSaving(false);
    }
  };

  const speechAvailable = recognitionSupported();
  const linked = Boolean(room);
  // Linked: big screen shows the other person, and briefly what this side just said.
  const bigText = ownLine || (linked ? partner : mode === "deaf" ? interim || speechLine : signLine);

  // The avatar signs what the hearing person said.
  const heardText = (linked ? partner : speechLine).trim();
  useEffect(() => {
    if (mode !== "deaf") return;
    if (!heardText) {
      setAvatarFrames(null);
      setAvatarSegments([]);
      setAvatarPlaying(false);
      return;
    }
    let cancelled = false;
    const play = (items: Parameters<typeof buildSignSequence>[0]) => {
      if (cancelled) return;
      const built = buildSignSequence(items, [...templates, ...localTemplates()]);
      setAvatarFrames(built.frames);
      setAvatarSegments(built.segments);
      setAvatarMs(built.durationMs);
      setAvatarPlaying(built.frames.length > 0);
      setAvatarRestart((value) => value + 1);
    };
    api
      .compose(heardText, "fingerspell", false)
      .then((plan) => play(plan.items))
      .catch(() => play(localComposeItems(heardText)));
    return () => {
      cancelled = true;
    };
    // `templates` is read, not watched: a new template must not replay old text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heardText, mode]);

  return (
    <div className="page mode-page">
      <header className="mode-head">
        <button className="btn btn-ghost btn-small" onClick={onExit} type="button">
          ← رجوع
        </button>
        <div>
          <h1>{mode === "deaf" ? "أنا أصمّ" : "أتكلم بلغة الصم"}</h1>
          <p className="sub">
            {mode === "deaf"
              ? "الكاميرا صغيرة على الجانب. كلام الطرف الآخر يظهر كبيراً هنا، والمجسّم يؤدي الإشارة. اكتب ما تريد قوله في الأسفل."
              : "اكتب ما تريد قوله في الأسفل، أو تكلّم بالمايك. وما يكتبه الطرف الآخر يظهر كبيراً هنا."}
          </p>
          {note && <p className="room-pill is-ok">{note}</p>}
          {linked && (
            <p className={`room-pill ${wire === "open" ? "is-ok" : ""}`}>
              غرفة {room} ·{" "}
              {wire === "open"
                ? members > 1
                  ? "مربوط ✓"
                  : "بانتظار الطرف الآخر…"
                : wire === "connecting"
                  ? "يتصل…"
                  : "انقطع الاتصال — يعيد المحاولة"}
            </p>
          )}
        </div>
        <button
          className={`btn ${running ? "btn-danger" : "btn-primary"}`}
          onClick={() => setRunning((value) => !value)}
          type="button"
        >
          {running ? "إيقاف الكاميرا" : "تشغيل الكاميرا"}
        </button>
      </header>

      <div
        className={`mode-grid ${mode === "deaf" ? "is-deaf" : ""}`}
        style={
          mode === "deaf"
            ? undefined
            : { gridTemplateColumns: `minmax(0, ${camPercent}fr) minmax(0, ${100 - camPercent}fr)` }
        }
      >
        <section className="card mode-panel" aria-live="polite">
          <div className="mode-panel-head">
            <span className="eyebrow">
              {linked ? "كلام الطرف الآخر" : mode === "deaf" ? "كلام الشخص السامع" : "الجواب مكتوباً"}
            </span>
            {signLine && <span className="tag">آخر إشارة: {signLine}</span>}
          </div>

          <p className="big-text">
            {bigText ||
              (linked
                ? "بانتظار الطرف الآخر…"
                : mode === "deaf"
                  ? "لم يتكلم أحد بعد…"
                  : "لم تُقرأ إشارة بعد…")}
          </p>

          {mode === "deaf" && !speechAvailable && (
            <p className="hint">
              هذا المتصفح لا يحوّل الكلام إلى نص. استخدم صندوق الكتابة، أو افتح الرابط في Google Chrome.
            </p>
          )}

          {mode === "deaf" ? (
            <div className="mode-controls">
              <input
                value={typing}
                onChange={(event) => setTyping(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") addSpeech(typing);
                }}
                placeholder="اكتب ما تريد قوله…"
                aria-label="اكتب ما تريد قوله"
              />
              <button className="btn btn-small btn-primary" type="button" onClick={() => addSpeech(typing)}>
                إضافة
              </button>
              <button
                className={`btn btn-small ${micState === "idle" ? "btn-ghost" : "btn-danger"}`}
                type="button"
                onClick={toggleMic}
                title={speechAvailable ? "استمع لكلام السامع" : "هذا المتصفح لا يحوّل الكلام إلى نص"}
              >
                {micState === "idle" ? "🎤 اسمع" : micState === "starting" ? "… يفتح المايك" : "■ أوقف المايك"}
              </button>
              <select
                className="speech-lang"
                value={settings.speechLang}
                aria-label="لغة الكلام"
                onChange={(event) => {
                  stopMic();
                  updateSettings({ speechLang: event.target.value });
                }}
              >
                <option value="ar-JO">عربي (الأردن)</option>
                <option value="ar-SA">عربي (فصحى)</option>
                <option value="en-US">English</option>
              </select>
              {micState === "listening" && <span className="mic-live">● يستمع</span>}
            </div>
          ) : (
            <div className="mode-controls">
              <input
                value={typing}
                onChange={(event) => setTyping(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") sendHearingText(typing);
                }}
                placeholder="اكتب ما تريد قوله…"
                aria-label="اكتب ما تريد قوله"
              />
              <button
                className="btn btn-small btn-primary"
                type="button"
                onClick={() => sendHearingText(typing)}
              >
                أرسل
              </button>
              <button
                className="btn btn-small btn-primary"
                type="button"
                onClick={() => void speak(signLine, settings.speechLang)}
                disabled={!signLine}
              >
                نطق الجواب
              </button>
              <button
                className="btn btn-small btn-ghost"
                type="button"
                onClick={() => {
                  setSignLine("");
                  setSignLog([]);
                  stopSpeaking();
                }}
              >
                مسح
              </button>
            </div>
          )}

          <div className="mode-logs">
            <div>
              <small>الإشارات المقروءة</small>
              <p>{signLog.length ? signLog.join(" · ") : "—"}</p>
            </div>
            <div>
              <small>{mode === "deaf" ? "كلام الشخص السامع" : "رسائلي"}</small>
              <p>{speechLog.length ? speechLog.join(" · ") : "—"}</p>
            </div>
          </div>
        </section>

        <section className="card mode-camera">
          <Camera active={running} onFrame={onFrame} label="الكاميرا متوقفة — شغّلها للبدء" />

          {mode === "hearing" && (
            <>
              <div className="cam-size">
                <span className="cam-size-label">حجم الكاميرا</span>
                <button
                  type="button"
                  className="cam-size-btn"
                  onClick={() => setCamPercent((value) => Math.max(20, value - 6))}
                  aria-label="تصغير الكاميرا"
                >
                  −
                </button>
                <input
                  type="range"
                  min={20}
                  max={70}
                  step={2}
                  value={camPercent}
                  aria-label="حجم الكاميرا"
                  onChange={(event) => setCamPercent(Number(event.target.value))}
                />
                <button
                  type="button"
                  className="cam-size-btn"
                  onClick={() => setCamPercent((value) => Math.min(70, value + 6))}
                  aria-label="تكبير الكاميرا"
                >
                  +
                </button>
              </div>

              <div className="cam-size-presets">
                {SIZE_PRESETS.map((preset) => (
                  <button
                    key={preset.value}
                    type="button"
                    className={`chip chip-inline ${Math.abs(camPercent - preset.value) <= 2 ? "is-active" : ""}`}
                    onClick={() => setCamPercent(preset.value)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="face-read">
            <span className={`face-chip ${hands > 0 ? "is-live" : "is-off"}`}>
              اليد: {hands === 0 ? "لا يد أمام الكاميرا" : hands === 1 ? "يد واحدة" : "يدان"}
            </span>
            {face && (
              <>
                <span className={`face-chip ${face.present ? "" : "is-off"}`}>
                  الوجه: {face.expression}
                </span>
                <span className="face-chip">الرأس: {face.head}</span>
              </>
            )}
          </div>

          {busy && <p className="hint">جارٍ التعرف على الحركة…</p>}
          {savedWord && <p className="hint">محفوظة: {savedWord}</p>}
          {notice && <div className="inline-error">{notice}</div>}

          <div className="quick-save">
            <input
              ref={quickRef}
              value={quickLabel}
              onChange={(event) => setQuickLabel(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void saveMotion();
              }}
              placeholder="اسم الحركة (مثال: ماء)"
              aria-label="اسم الحركة التي أديتها"
            />
            <button
              className="btn btn-small btn-primary"
              type="button"
              onClick={() => void saveMotion()}
              disabled={saving || !quickLabel.trim()}
            >
              {saving ? "يحفظ…" : "احفظ هذه الحركة"}
            </button>
          </div>
        </section>

        {mode === "deaf" && (
          <section className="card mode-avatar">
            <div className="mode-panel-head">
              <span className="eyebrow">المجسّم يؤدي الإشارة</span>
              {avatarSegments.length > 0 && (
                <span className="tag">
                  {avatarSegments.map((segment) => segment.label).join(" · ")}
                </span>
              )}
            </div>
            <HumanoidAvatar
              frames={avatarFrames}
              playing={avatarPlaying}
              durationMs={avatarMs}
              restartKey={avatarRestart}
              onFinish={() => setAvatarPlaying(false)}
            />
            {!avatarFrames?.length && <p className="hint">سيحرّك المجسّم يديه عندما يكتب السامع كلامه.</p>}
          </section>
        )}
      </div>

      <section className="card tuning">
        <h3>ضبط سريع</h3>
        <div className="tuning-row">
          <label className="slider">
            <span>حساسية بدء الحركة ({settings.energy.toFixed(3)})</span>
            <input
              type="range"
              min={0.002}
              max={0.03}
              step={0.001}
              value={settings.energy}
              onChange={(event) => updateSettings({ energy: Number(event.target.value) })}
            />
          </label>
          <label className="slider">
            <span>عتبة قبول التعرّف ({settings.maxDistance.toFixed(2)})</span>
            <input
              type="range"
              min={0.1}
              max={1.5}
              step={0.01}
              value={settings.maxDistance}
              onChange={(event) => updateSettings({ maxDistance: Number(event.target.value) })}
            />
          </label>
        </div>
      </section>
    </div>
  );
}
