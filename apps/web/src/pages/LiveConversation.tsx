import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PageId } from "../App";
import { HumanoidAvatar } from "../components/HumanoidAvatar";
import { Camera } from "../components/Camera";
import { api } from "../lib/api";
import { SignSegmenter } from "../lib/segmenter";
import { buildSignSequence } from "../lib/signSequence";
import { recognitionSupported, speak, startListening, stopSpeaking } from "../lib/speech";
import { useSettings } from "../lib/settings";
import type { Message, RecognizeResponse, Template } from "../lib/types";
import type { Frame } from "../lib/vision";

type Props = { onNavigate: (page: PageId) => void };

export function LiveConversation({ onNavigate }: Props) {
  const [settings, updateSettings] = useSettings();
  const [running, setRunning] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [last, setLast] = useState<RecognizeResponse | null>(null);
  const [sentence, setSentence] = useState<string[]>([]);
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [avatar, setAvatar] = useState<{ frames: number[][]; durationMs: number; label: string } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const segmenterRef = useRef<SignSegmenter | null>(null);
  const busyRef = useRef(false);
  const stopMicRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    segmenterRef.current = new SignSegmenter({ threshold: settings.energy });
  }, [settings.energy]);

  useEffect(() => {
    api
      .allTemplates(true)
      .then(setTemplates)
      .catch(() => setTemplates([]));
  }, []);

  const append = useCallback((who: Message["who"], body: string, meta?: string) => {
    setMessages((prev) => [
      ...prev,
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, who, text: body, at: Date.now(), meta },
    ]);
  }, []);

  const handleSegment = useCallback(
    async (frames: number[][], durationMs: number) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      try {
        const result = await api.recognize(frames, settings.maxDistance, 3);
        setLast(result);
        if (result.unknown || result.matches.length === 0) {
          setError(
            result.reason === "no_templates"
              ? "لا توجد أي إشارة مسجّلة بعد. اذهب إلى «القاموس والتسجيل» وسجّل أول إشارة."
              : "إشارة غير معروفة. أعد الإشارة بوضوح، أو سجّلها في القاموس.",
          );
          return;
        }
        const best = result.matches[0];
        setError(null);
        append(
          "deaf",
          best.arabic,
          `تشابه ${Math.round(best.confidence * 100)}% · ${Math.round(durationMs)} م.ث حركة · ${result.latency_ms} م.ث معالجة`,
        );
        setSentence((prev) => [...prev, best.arabic]);
        if (settings.tts) void speak(best.arabic, settings.speechLang);
      } catch (err) {
        setError(err instanceof Error ? err.message : "تعذّر الوصول إلى الخادم المحلي.");
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [append, settings.maxDistance, settings.speechLang, settings.tts],
  );

  const onFrame = useCallback(
    (frame: Frame) => {
      const segmenter = segmenterRef.current;
      if (!segmenter) return;
      const event = segmenter.push(frame.features, frame.ts);
      if (event.kind === "complete") void handleSegment(event.frames, event.durationMs);
    },
    [handleSegment],
  );

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setActive(segmenterRef.current?.isActive ?? false), 200);
    return () => window.clearInterval(id);
  }, [running]);

  const sendHearing = async (value: string) => {
    const clean = value.trim();
    if (!clean) return;
    append("hearing", clean);
    setText("");
    const match = templates.find(
      (t) => t.features && t.features.length > 0 && (clean.includes(t.gloss) || t.gloss.includes(clean)),
    );
    if (match?.features) {
      setAvatar({
        frames: match.features,
        durationMs: Math.max(900, (match.duration_ms ?? match.frames * 40) * 1.2),
        label: match.gloss,
      });
      setPlaying(true);
      setError(null);
      return;
    }
    // No recording: build a body-sign sequence from the built-in library.
    try {
      const plan = await api.compose(clean, "fingerspell");
      const built = buildSignSequence(plan.items, templates);
      if (built.frames.length > 0) {
        setAvatar({ frames: built.frames, durationMs: built.durationMs, label: clean });
        setPlaying(true);
        setError(null);
        return;
      }
    } catch {
      /* fall through to the message below */
    }
    setAvatar(null);
    append("system", "لا توجد حركة لهذه العبارة. سجّلها من القاموس ليراها الطرف الآخر.");
  };

  const toggleMic = () => {
    if (listening) {
      stopMicRef.current?.();
      setListening(false);
      return;
    }
    setError(null);
    setListening(true);
    stopMicRef.current = startListening(settings.speechLang, {
      onInterim: (transcript) => setText(transcript),
      onFinal: (transcript) => {
        setText(transcript);
        void sendHearing(transcript);
      },
      onState: (state) => setListening(state !== "idle"),
      onError: (message) => {
        setError(message);
        setListening(false);
      },
      onSlow: (message) => {
        setError(message);
        stopMicRef.current?.();
        stopMicRef.current = null;
        setListening(false);
      },
      onHint: (message) => setError(message),
    });
  };

  const clearAll = () => {
    setMessages([]);
    setLast(null);
    setSentence([]);
    setAvatar(null);
    setPlaying(false);
    setError(null);
    segmenterRef.current?.reset();
    stopSpeaking();
  };

  const speechAvailable = useMemo(() => recognitionSupported(), []);

  return (
    <div className="page live">
      <header className="page-head">
        <div>
          <p className="eyebrow">الوحدة الأولى</p>
          <h1>محادثة مباشرة</h1>
          <p className="sub">أشِر أمام الكاميرا · يقرأ جِسر الحركة · يُنطق بالعربية · ويردّ الآخر.</p>
        </div>
        <div className="head-actions">
          <button className={`btn ${running ? "btn-danger" : "btn-primary"}`} onClick={() => setRunning((v) => !v)}>
            {running ? "إيقاف الكاميرا" : "بدء الاستماع للحركة"}
          </button>
          <button className="btn btn-ghost" onClick={clearAll}>
            مسح الجلسة
          </button>
        </div>
      </header>

      <div className="live-grid">
        <section className="card camera-card">
          <Camera active={running} onFrame={onFrame} label="الكاميرا متوقفة — اضغط «بدء الاستماع»" />
          <div className="camera-meta">
            <span className={`dot ${active ? "ok" : ""}`} />
            <span>{active ? "يقرأ حركة الآن…" : running ? "بانتظار إشارة" : "غير نشط"}</span>
            {busy && <span className="tag">جارٍ التعرف…</span>}
          </div>
          {error && <div className="inline-error">{error}</div>}
          {last && last.matches.length > 0 && (
            <div className="matches">
              <h3>ترتيب الاحتمالات</h3>
              {last.matches.map((m) => (
                <div className="match-row" key={m.sign_id}>
                  <strong>{m.arabic}</strong>
                  <span className="bar">
                    <i style={{ width: `${Math.round(m.confidence * 100)}%` }} />
                  </span>
                  <span className="mono">{m.distance.toFixed(3)}</span>
                </div>
              ))}
              <p className="hint">
                القيمة الرقمية مسافة DTW (أصغر = أقرب). النسبة مشتقة منها وليست احتمالاً مُعايَراً.
              </p>
            </div>
          )}
        </section>

        <section className="card conversation">
          <div className="conversation-head">
            <h2>المحادثة</h2>
            <span className="tag">{messages.length} رسالة</span>
          </div>

          <div className="messages" role="log" aria-live="polite">
            {messages.length === 0 && (
              <div className="empty">
                <p>لا رسائل بعد.</p>
                <p className="hint">
                  سجّل إشاراتك من <button className="linkish" onClick={() => onNavigate("dictionary")}>القاموس</button>{" "}
                  ثم ابدأ المحادثة.
                </p>
              </div>
            )}
            {messages.map((m) => (
              <div key={m.id} className={`bubble bubble-${m.who}`}>
                <span className="bubble-who">
                  {m.who === "deaf" ? "شخص أصمّ" : m.who === "hearing" ? "شخص سامع" : "نظام"}
                </span>
                <p>{m.text}</p>
                {m.meta && <small>{m.meta}</small>}
              </div>
            ))}
          </div>

          {sentence.length > 0 && (
            <div className="sentence">
              <div>
                <small>الجملة الحالية</small>
                <p>{sentence.join(" ")}</p>
              </div>
              <div className="sentence-actions">
                <button
                  className="btn btn-small"
                  onClick={() => void speak(sentence.join(" "), settings.speechLang)}
                >
                  نطق الجملة
                </button>
                <button className="btn btn-small btn-ghost" onClick={() => setSentence([])}>
                  جملة جديدة
                </button>
              </div>
            </div>
          )}

          <div className="composer">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void sendHearing(text);
              }}
              placeholder="ردّ الشخص السامع (نص أو صوت)…"
              aria-label="ردّ الشخص السامع"
            />
            <button className="btn btn-small" onClick={() => void sendHearing(text)}>
              إرسال
            </button>
            <button
              className={`btn btn-small ${listening ? "btn-danger" : "btn-ghost"}`}
              onClick={toggleMic}
              disabled={!speechAvailable}
              title={speechAvailable ? "إدخال صوتي" : "المتصفح لا يدعم التعرف على الكلام — استخدم الكتابة"}
            >
              {listening ? "أوقف المايك" : "تحدّث"}
            </button>
          </div>

          {avatar && (
            <div className="avatar-inline">
              <div className="avatar-inline-head">
                <strong>ردّ بالإشارة: {avatar.label}</strong>
                <button className="btn btn-small" onClick={() => setPlaying(true)}>
                  إعادة
                </button>
              </div>
              <HumanoidAvatar
                frames={avatar.frames}
                playing={playing}
                durationMs={avatar.durationMs}
                speed={1}
                onFinish={() => setPlaying(false)}
              />
              <p className="hint">حركة مسجّلة فعلياً، وليست ترجمة موثّقة من خبير إشارة.</p>
            </div>
          )}
        </section>
      </div>

      <section className="card tuning">
        <h3>ضبط سريع</h3>
        <label className="slider">
          <span>حساسية بدء الحركة ({settings.energy.toFixed(3)})</span>
          <input
            type="range"
            min={0.002}
            max={0.03}
            step={0.001}
            value={settings.energy}
            onChange={(e) => updateSettings({ energy: Number(e.target.value) })}
          />
        </label>
        <label className="slider">
          <span>عتبة قبول التعرّف ({settings.maxDistance.toFixed(2)})</span>
          <input
            type="range"
            min={0.1}
            max={0.8}
            step={0.01}
            value={settings.maxDistance}
            onChange={(e) => updateSettings({ maxDistance: Number(e.target.value) })}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.tts}
            onChange={(e) => updateSettings({ tts: e.target.checked })}
          />
          <span>نطق نتيجة التعرّف تلقائياً</span>
        </label>
      </section>
    </div>
  );
}
