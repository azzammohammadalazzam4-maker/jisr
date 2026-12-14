import { useEffect, useMemo, useState } from "react";
import { HumanoidAvatar } from "../components/HumanoidAvatar";
import { api } from "../lib/api";
import type { Template } from "../lib/types";

type Props = { dataVersion: number };

export function AvatarStudio({ dataVersion }: Props) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [sequence, setSequence] = useState<number[]>([]);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .allTemplates(true)
      .then(setTemplates)
      .catch((err) => setError(err instanceof Error ? err.message : "تعذّر تحميل الحركات."));
  }, [dataVersion]);

  const latestPerSign = useMemo(() => {
    const map = new Map<number, Template>();
    for (const template of templates) {
      if (!template.features?.length) continue;
      const current = map.get(template.sign_id);
      if (!current || template.id > current.id) map.set(template.sign_id, template);
    }
    return Array.from(map.values()).sort((a, b) => a.gloss.localeCompare(b.gloss, "ar"));
  }, [templates]);

  const chosen = sequence
    .map((signId) => latestPerSign.find((t) => t.sign_id === signId))
    .filter((t): t is Template => Boolean(t));

  const frames = chosen.flatMap((t) => t.features ?? []);
  const durationMs = chosen.reduce((sum, t) => sum + Math.max(700, (t.duration_ms ?? t.frames * 40)), 0);
  const label = chosen.map((t) => t.gloss).join(" + ") || "لا شيء";

  const add = (signId: number) => {
    setSequence((prev) => [...prev, signId]);
    setPlaying(false);
  };

  return (
    <div className="page avatar-page">
      <header className="page-head">
        <div>
          <p className="eyebrow">الوحدة السادسة — أفاتار</p>
          <h1>استوديو الأفاتار</h1>
          <p className="sub">
            ركّب تسلسلاً من الحركات المسجّلة وشاهدها كهيكل متحرك. لا حركة تُولَّد من العدم: كل إطار
            هو تسجيل حقيقي.
          </p>
        </div>
      </header>

      <div className="avatar-grid">
        <section className="card">
          <h2>المفردات المتاحة</h2>
          {latestPerSign.length === 0 && (
            <p className="hint">لا توجد حركات مسجّلة. سجّل من صفحة القاموس أولاً.</p>
          )}
          <div className="chips">
            {latestPerSign.map((template) => (
              <button key={template.sign_id} className="chip" onClick={() => add(template.sign_id)}>
                {template.gloss}
                <small>{template.frames} إطار</small>
              </button>
            ))}
          </div>
        </section>

        <section className="card">
          <div className="conversation-head">
            <h2>التسلسل</h2>
            <span className="tag">{chosen.length} حركة</span>
          </div>

          <div className="sequence">
            {chosen.map((template, index) => (
              <span className="seq-item" key={`${template.sign_id}-${index}`}>
                {template.gloss}
                <button
                  className="seq-remove"
                  aria-label={`إزالة ${template.gloss}`}
                  onClick={() => setSequence((prev) => prev.filter((_, i) => i !== index))}
                >
                  ✕
                </button>
              </span>
            ))}
            {chosen.length === 0 && <span className="hint">أضف إشارة من القائمة.</span>}
          </div>

          <HumanoidAvatar
            frames={frames.length ? frames : null}
            playing={playing}
            durationMs={durationMs || 2000}
            speed={speed}
            onFinish={() => setPlaying(false)}
          />

          <div className="avatar-controls">
            <button
              className="btn btn-primary"
              disabled={!frames.length}
              onClick={() => setPlaying(true)}
            >
              تشغيل التسلسل
            </button>
            <button className="btn btn-ghost" disabled={!sequence.length} onClick={() => setSequence([])}>
              تفريغ
            </button>
            <label className="slider compact">
              <span>السرعة {speed.toFixed(1)}×</span>
              <input
                type="range"
                min={0.4}
                max={2}
                step={0.1}
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
              />
            </label>
          </div>

          <p className="hint">
            المعروض الآن: <strong>{label}</strong>. العرض هيكلي (نقاط ومفاصل)، وليس أفاتاراً واقعياً
            بمظهر بشري كامل — وهذا موثّق كحدّ حالي.
          </p>
          {error && <div className="inline-error">{error}</div>}
        </section>
      </div>
    </div>
  );
}
