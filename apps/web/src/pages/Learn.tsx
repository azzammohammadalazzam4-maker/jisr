import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HumanoidAvatar } from "../components/HumanoidAvatar";
import { Camera } from "../components/Camera";
import { api } from "../lib/api";
import { useSettings } from "../lib/settings";
import type { RecognizeResponse, Template } from "../lib/types";
import type { Frame } from "../lib/vision";

type Props = { dataVersion: number };

const PRACTICE_MS = 2500;

export function Learn({ dataVersion }: Props) {
  const [settings] = useSettings();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [target, setTarget] = useState<string>("");
  const [collecting, setCollecting] = useState(false);
  const [result, setResult] = useState<RecognizeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showReference, setShowReference] = useState(false);
  const [playing, setPlaying] = useState(false);

  const bufferRef = useRef<number[][]>([]);
  const collectingRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    api
      .allTemplates(true)
      .then((rows) => {
        setTemplates(rows);
        if (rows.length && !target) setTarget(rows[0].gloss);
      })
      .catch(() => setTemplates([]));
  }, [dataVersion, target]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const practice = useMemo(() => templates.filter((t) => t.gloss === target), [templates, target]);
  const glosses = useMemo(() => Array.from(new Set(templates.map((t) => t.gloss))), [templates]);

  const onFrame = (frame: Frame) => {
    if (collectingRef.current) bufferRef.current.push(frame.features);
  };

  const startPractice = useCallback(() => {
    setResult(null);
    setError(null);
    bufferRef.current = [];
    collectingRef.current = true;
    setCollecting(true);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(async () => {
      collectingRef.current = false;
      setCollecting(false);
      const frames = bufferRef.current.filter((_, index) => index % 2 === 0);
      if (frames.length < 8) {
        setError("لم ألتقط حركة كافية. اقترب قليلاً من الكاميرا وأعد المحاولة.");
        return;
      }
      try {
        setResult(await api.recognize(frames, settings.maxDistance, 3));
      } catch (err) {
        setError(err instanceof Error ? err.message : "تعذّر تنفيذ المحاولة.");
      }
    }, PRACTICE_MS);
  }, [settings.maxDistance]);

  const feedback = (() => {
    if (!result) return null;
    if (result.unknown || !result.matches.length) {
      return { tone: "warn", title: "لم أتعرّف", body: "الحركة بعيدة عن كل القوالب. جرّب أبطأ وأوضح، أو سجّل قالباً جديداً لهذه الإشارة." };
    }
    const best = result.matches[0];
    const pct = Math.round(best.confidence * 100);
    if (best.gloss !== target) {
      return {
        tone: "warn",
        title: `الأقرب كان «${best.gloss}»`,
        body: "لم تطابق الإشارة المستهدفة. راجع الحركة المرجعية جانبه وأعد المحاولة.",
      };
    }
    if (pct >= 75) return { tone: "ok", title: `مطابقة قوية (${pct}%)`, body: "شكل الحركة وتوقيتها قريبان من قالبه المسجّل." };
    if (pct >= 45) return { tone: "mid", title: `مطابقة متوسطة (${pct}%)`, body: "قريب، لكن جرّب نفس السرعة والارتفاع كالتسجيل المرجعي." };
    return { tone: "warn", title: `مطابقة ضعيفة (${pct}%)`, body: "المسافة عالية — قد تكون السرعة أو موضع اليدين مختلفاً." };
  })();

  return (
    <div className="page learn">
      <header className="page-head">
        <div>
          <p className="eyebrow">الوحدة السادسة</p>
          <h1>تدرّب على إشارة</h1>
          <p className="sub">
            قارن أداءك بقالبك المسجّل. الدرجات مشتقة من مسافة DTW الفعلية — ليست حكماً لغوياً.
          </p>
        </div>
      </header>

      {glosses.length === 0 ? (
        <div className="card empty">
          <h2>لا توجد إشارات مسجّلة بعد</h2>
          <p className="hint">سجّل إشارة واحدة على الأقل من صفحة «القاموس والتسجيل» ثم عُد إلى هنا.</p>
        </div>
      ) : (
        <div className="learn-grid">
          <section className="card">
            <label className="field">
              <span>اختر الإشارة المستهدفة</span>
              <select value={target} onChange={(e) => setTarget(e.target.value)}>
                {glosses.map((gloss) => (
                  <option key={gloss} value={gloss}>
                    {gloss}
                  </option>
                ))}
              </select>
            </label>

            <Camera active onFrame={onFrame} label="كاميرا التدريب" />

            <div className="learn-actions">
              <button className={`btn ${collecting ? "btn-danger" : "btn-primary"}`} onClick={startPractice} disabled={collecting}>
                {collecting ? "يسجّل محاولتك…" : `سجّل محاولتك (${PRACTICE_MS / 1000} ث)`}
              </button>
              <button className="btn btn-ghost" onClick={() => setShowReference((v) => !v)}>
                {showReference ? "إخفاء المرجع" : "عرض الحركة المرجعية"}
              </button>
            </div>
            {error && <div className="inline-error">{error}</div>}
          </section>

          <section className="card">
            <h2>النتيجة</h2>
            {!feedback && <p className="hint">سجّل محاولتك لتظهر النتيجة.</p>}
            {feedback && (
              <div className={`feedback feedback-${feedback.tone}`}>
                <h3>{feedback.title}</h3>
                <p>{feedback.body}</p>
              </div>
            )}

            {result && result.matches.length > 0 && (
              <div className="matches">
                {result.matches.map((m) => (
                  <div className="match-row" key={m.sign_id}>
                    <strong>{m.arabic}</strong>
                    <span className="bar">
                      <i style={{ width: `${Math.round(m.confidence * 100)}%` }} />
                    </span>
                    <span className="mono">{m.distance.toFixed(3)}</span>
                  </div>
                ))}
              </div>
            )}

            {showReference && practice[0]?.features && (
              <div className="reference">
                <div className="avatar-inline-head">
                  <strong>المرجع: {target}</strong>
                  <button className="btn btn-small" onClick={() => setPlaying(true)}>
                    تشغيل
                  </button>
                </div>
                <HumanoidAvatar
                  frames={practice[0].features}
                  playing={playing}
                  durationMs={Math.max(1000, (practice[0].duration_ms ?? 2000) * 1.2)}
                  onFinish={() => setPlaying(false)}
                />
              </div>
            )}

            <p className="hint">
              المرجع هو أحد قوالبك أنت، لذا هذه المقارنة تقيس الاتساق لا صحة اللغة. التحقق النهائي
              يحتاج مُشيراً أصلياً مؤهلاً.
            </p>
          </section>
        </div>
      )}
    </div>
  );
}
