import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PageId } from "../App";
import { HumanoidAvatar, type AvatarAngle } from "../components/HumanoidAvatar";
import { api } from "../lib/api";
import { BODY_SIGN_NOTICE } from "../lib/bodySigns";
import { LETTER_NOTICE } from "../lib/letters";
import { buildSignSequence, type BuiltSequence } from "../lib/signSequence";
import { speak, stopSpeaking } from "../lib/speech";
import { useSettings } from "../lib/settings";
import type { AIStatus, ComposeResponse, Template } from "../lib/types";

type Props = {
  onNavigate: (page: PageId) => void;
  dataVersion: number;
};

const EXAMPLES = ["مرحبا", "أريد ماء", "أين الطبيب", "شكرا"];

export function TextToSign({ onNavigate, dataVersion }: Props) {
  const [settings] = useSettings();
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"fingerspell" | "strict">("fingerspell");
  const [useAI, setUseAI] = useState(false);
  const [auto, setAuto] = useState(true);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [plan, setPlan] = useState<ComposeResponse | null>(null);
  const [sequence, setSequence] = useState<BuiltSequence | null>(null);
  const [ai, setAi] = useState<AIStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [angle, setAngle] = useState<AvatarAngle>("front");
  const [restartKey, setRestartKey] = useState(0);

  const requestRef = useRef(0);

  const loadTemplates = useCallback(() => {
    api
      .allTemplates(true)
      .then(setTemplates)
      .catch(() => setTemplates([]));
  }, []);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates, dataVersion]);

  useEffect(() => {
    api
      .aiStatus()
      .then(setAi)
      .catch(() => setAi(null));
  }, []);

  const runCompose = useCallback(
    async (raw: string) => {
      const clean = raw.trim();
      if (!clean) {
        setPlan(null);
        setSequence(null);
        setPlaying(false);
        return;
      }
      const id = requestRef.current + 1;
      requestRef.current = id;
      setBusy(true);
      setError(null);
      try {
        const result = await api.compose(clean, mode, useAI);
        if (requestRef.current !== id) return;
        setPlan(result);
        const built = buildSignSequence(result.items, templates);
        setSequence(built);
        setPlaying(built.frames.length > 0);
      } catch (err) {
        if (requestRef.current !== id) return;
        setError(err instanceof Error ? err.message : "تعذّر تحويل النص إلى إشارة.");
      } finally {
        if (requestRef.current === id) setBusy(false);
      }
    },
    [mode, useAI, templates],
  );

  // Live typing: debounce so the avatar follows what is being written.
  useEffect(() => {
    if (!auto) return;
    if (!text.trim()) {
      setPlan(null);
      setSequence(null);
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => void runCompose(text), 650);
    return () => window.clearTimeout(timer);
  }, [text, auto, runCompose]);

  const segments = sequence?.segments ?? [];
  const hasMotion = (sequence?.frames.length ?? 0) > 0;
  const coveragePct = Math.round((plan?.coverage ?? 0) * 100);
  const sourceLabel = useMemo(() => {
    if (!plan) return null;
    if (plan.source === "llm") return "مخطِّط LLM (مقيَّد بالمفردات)";
    if (plan.source === "cache") return "نتيجة مخزّنة من المخطِّط";
    return "مخطِّط قواعدي محلي";
  }, [plan]);

  const replay = () => {
    setRestartKey((value) => value + 1);
    setPlaying(true);
  };

  return (
    <div className="page compose-page">
      <header className="page-head">
        <div>
          <p className="eyebrow">الاتجاه العكسي — نص إلى إشارة</p>
          <h1>اكتب… وشاهد الإشارة</h1>
          <p className="sub">
            اكتب بالعربية فيظهر أفاتار بشري يؤدّي ما لديك من إشارات مسجّلة. الكلمات غير
            المسجّلة تُهجّأ بشكل توضيحي أو تُترك — ولا تُختلق حركة.
          </p>
        </div>
        <div className="head-actions">
          <span className={`pill ${ai?.configured ? "pill-ok" : ""}`}>
            {ai?.configured ? `مخطِّط ذكي: ${ai.model ?? "مهيَّأ"}` : "محلي بالكامل — بلا مفاتيح"}
          </span>
          <button className="btn btn-ghost" onClick={() => onNavigate("dictionary")}>
            سجّل إشارات جديدة
          </button>
        </div>
      </header>

      <div className="compose-grid">
        <section className="card compose-input">
          <label className="field">
            <span>النص العربي</span>
            <textarea
              value={text}
              onChange={(event) => setText(event.target.value)}
              rows={3}
              placeholder="مثال: مرحبا، أريد ماء من فضلك"
              aria-label="اكتب النص العربي لتحويله إلى إشارة"
            />
          </label>

          <div className="examples">
            {EXAMPLES.map((example) => (
              <button
                key={example}
                className="chip chip-inline"
                type="button"
                onClick={() => setText(example)}
              >
                {example}
              </button>
            ))}
          </div>

          <div className="compose-options">
            <label className="field">
              <span>طريقة التعامل مع الكلمات غير المسجّلة</span>
              <select value={mode} onChange={(event) => setMode(event.target.value as typeof mode)}>
                <option value="fingerspell">تهجئة توضيحية (حرفاً حرفاً)</option>
                <option value="strict">تجاهل الكلمات غير المسجّلة</option>
              </select>
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={auto}
                onChange={(event) => setAuto(event.target.checked)}
              />
              <span>يترجم أثناء الكتابة</span>
            </label>
            <label className={`check ${ai?.configured ? "" : "is-muted"}`}>
              <input
                type="checkbox"
                checked={useAI && Boolean(ai?.configured)}
                disabled={!ai?.configured}
                onChange={(event) => setUseAI(event.target.checked)}
              />
              <span>مخطِّط LLM اختياري (مقيَّد بمفرداتك)</span>
            </label>
          </div>

          <p className="hint">
            التخطيط محلي وسريع (بضع مللي ثوانٍ)، ولا يحتاج إنترنت. إضافة مفتاح LLM متوافق مع
            OpenAI في <code>.env</code> اختيارية لتحسين صياغة الجملة فقط؛ لا يُرسل أي فيديو، ولا
            يمكن للمخطِّط اختراع إشارات خارج مفرداتك.
          </p>

          <div className="compose-actions">
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => void runCompose(text)}
              disabled={busy || !text.trim()}
            >
              {busy ? "يحوّل…" : "حوّل إلى إشارة"}
            </button>
            <button
              className="btn btn-ghost"
              type="button"
              onClick={() => void speak(text, settings.speechLang)}
              disabled={!text.trim()}
            >
              نطق النص
            </button>
            <button
              className="btn btn-ghost"
              type="button"
              onClick={() => {
                stopSpeaking();
                setText("");
                setPlan(null);
                setSequence(null);
                setPlaying(false);
              }}
            >
              مسح
            </button>
          </div>

          {error && <div className="inline-error">{error}</div>}

          {plan && (
            <div className="plan" aria-live="polite">
              <div className="plan-head">
                <h3>الخطة</h3>
                <span className="tag">{sourceLabel}</span>
              </div>

              <div className="coverage">
                <div className="coverage-head">
                  <span>التغطية: {coveragePct}%</span>
                  <span className="hint-inline">
                    {plan.matched_tokens} من {plan.tokens} كلمة · {plan.latency_ms} م.ث
                  </span>
                </div>
                <span className="bar">
                  <i style={{ width: `${coveragePct}%` }} />
                </span>
              </div>

              <div className="plan-items">
                {plan.items.map((item, index) => (
                  <span
                    key={`${item.kind}-${item.sign_id ?? item.word}-${index}`}
                    className={`plan-chip ${
                      item.kind === "letters" ? "plan-letters" : item.has_motion ? "plan-sign" : "plan-missing"
                    }`}
                  >
                    <strong>{item.kind === "sign" ? item.gloss : item.word}</strong>
                    <small>
                      {item.kind === "letters"
                        ? "إشارة جسمية أو تهجئة"
                        : item.has_motion
                          ? "حركة مسجّلة"
                          : "إشارة جسمية"}
                    </small>
                  </span>
                ))}
                {plan.items.length === 0 && <p className="hint">لا عناصر قابلة للعرض في هذا النص.</p>}
              </div>

              {plan.unknown_tokens.length > 0 && (
                <p className="hint">
                  كلمات خارج المفردات: <span className="mono">{plan.unknown_tokens.join(" · ")}</span>
                </p>
              )}

              {plan.warnings.length > 0 && (
                <ul className="warnings">
                  {plan.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              )}

              {plan.items.some((item) => item.kind === "letters") && (
                <p className="hint">{LETTER_NOTICE}</p>
              )}
            </div>
          )}
        </section>

        <section className="card compose-avatar">
          <div className="conversation-head">
            <div>
              <h2>الأفاتار</h2>
              <p className="hint-inline">
                {busy
                  ? "يحلّل النص…"
                  : hasMotion
                    ? `${segments.length} مقطع · ${((sequence?.durationMs ?? 0) / 1000).toFixed(1)} ث`
                    : "لا حركة بعد — اكتب أو سجّل إشارات"}
              </p>
            </div>
            <span className={`dot ${hasMotion ? "ok" : ""}`} />
          </div>

          <HumanoidAvatar
            frames={sequence?.frames ?? null}
            playing={playing}
            speed={speed}
            durationMs={sequence?.durationMs}
            angle={angle}
            restartKey={restartKey}
            onFinish={() => setPlaying(false)}
          />

          <div className="avatar-toolbar">
            <button
              className={`btn btn-small ${playing ? "btn-danger" : "btn-primary"}`}
              type="button"
              disabled={!hasMotion}
              onClick={() => setPlaying((value) => !value)}
            >
              {playing ? "إيقاف مؤقت" : "تشغيل"}
            </button>
            <button
              className="btn btn-small btn-ghost"
              type="button"
              disabled={!hasMotion}
              onClick={replay}
            >
              إعادة
            </button>
            <label className="slider compact">
              <span>السرعة {speed.toFixed(1)}×</span>
              <input
                type="range"
                min={0.5}
                max={1.6}
                step={0.1}
                value={speed}
                onChange={(event) => setSpeed(Number(event.target.value))}
              />
            </label>
            <div className="angle-group" role="group" aria-label="زاوية الكاميرا">
              {(
                [
                  ["front", "أمامي"],
                  ["quarter", "مائل"],
                  ["side", "جانبي"],
                ] as [AvatarAngle, string][]
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={`angle-btn ${angle === value ? "is-active" : ""}`}
                  onClick={() => setAngle(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {segments.length > 0 && (
            <div className="segment-strip">
              {segments.map((segment, index) => (
                <span
                  key={`${segment.label}-${index}`}
                  className={`segment segment-${
                    segment.kind === "sign" ? "sign" : segment.kind === "body" ? "body" : "letters"
                  }`}
                  title={segment.where ? `الموضع: ${segment.where}` : undefined}
                >
                  <strong>{segment.label}</strong>
                  <small>{segment.where ?? `${(segment.ms / 1000).toFixed(1)} ث`}</small>
                </span>
              ))}
            </div>
          )}

          {sequence && sequence.missing.length > 0 && (
            <div className="notice">
              <strong>بلا حركة مسجّلة:</strong> {sequence.missing.join("، ")}. سجّل هذه الكلمات
              من <button className="linkish" onClick={() => onNavigate("dictionary")}>القاموس</button>{" "}
              ليظهر الأفاتار يؤديها.
            </div>
          )}

                    <p className="hint">
            الأفاتار هيكل بشري مبسّط. يعيد الحركة المسجّلة، ويؤدي إشارات الجسم المدمجة (يد على
            البطن، يد على الشعر، يد على الصدر…) للكلمات المعروفة. {BODY_SIGN_NOTICE}
          </p>
        </section>
      </div>
    </div>
  );
}
