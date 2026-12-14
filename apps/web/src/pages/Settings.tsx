import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useSettings } from "../lib/settings";
import { speak } from "../lib/speech";
import type { EvaluationReport, Stats } from "../lib/types";

type Props = {
  stats: Stats | null;
  onDataChanged: () => void;
};

type Card = {
  name: string;
  version: string;
  method: string;
  limits: string[];
  trained_on_public_data: boolean;
  notes: string[];
};

export function Settings({ stats, onDataChanged }: Props) {
  const [settings, updateSettings] = useSettings();
  const [card, setCard] = useState<Card | null>(null);
  const [report, setReport] = useState<EvaluationReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .modelCard()
      .then((data) => setCard(data as Card))
      .catch(() => setCard(null));
  }, []);

  const runEvaluation = async () => {
    setBusy(true);
    setError(null);
    try {
      setReport(await api.evaluate(settings.maxDistance));
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر تشغيل التقييم.");
    } finally {
      setBusy(false);
    }
  };

  const exportData = async () => {
    try {
      const rows = await api.allTemplates(true);
      const payload = {
        exported_at: new Date().toISOString(),
        feature_dim: 105,
        note: "هذه بيانات حركة مسجّلة من هذا الجهاز. تحقق من الموافقة قبل أي مشاركة.",
        templates: rows,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "jisr-templates.json";
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر التصدير.");
    }
  };

  const wipeTemplates = async () => {
    if (!window.confirm("حذف كل التسجيلات (الحركات) من هذا الجهاز؟ لا يمكن التراجع.")) return;
    try {
      const rows = await api.allTemplates(false);
      await Promise.all(rows.map((row) => api.deleteTemplate(row.id)));
      setMessage(`حُذف ${rows.length} تسجيلاً.`);
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر الحذف.");
    }
  };

  return (
    <div className="page settings">
      <header className="page-head">
        <div>
          <p className="eyebrow">الخصوصية والشفافية</p>
          <h1>الإعدادات</h1>
          <p className="sub">كل ما هنا يخصّ جهازك. لا حساب، ولا رفع تلقائي، ولا أرقام مختلقة.</p>
        </div>
      </header>

      <div className="settings-grid">
        <section className="card">
          <h2>الخصوصية</h2>
          <ul className="bullets">
            <li>الفيديو يبقى في المتصفح، والموديلات تعمل محلياً (WASM).</li>
            <li>يُحفظ فقط متجه أرقام (١٠٥ قيمة لكل إطار) في قاعدة SQLite على جهازك.</li>
            <li>لا تُرسل أي بيانات إلا للخادم المحلي على <code>127.0.0.1</code>.</li>
            <li>يمكنك تصدير كل التسجيلات أو حذفها في أي وقت من هنا.</li>
            <li>التعرّف الصوتي (إن استخدمته) يخضع لسياسة المتصفح وقد يستخدم خدمة سحابية.</li>
            <li>
              مخطِّط الجمل الذكي (LLM) اختياري ومعطّل افتراضياً. إن أضفت مفتاحاً في
              <code>.env</code> على جهازك، يُرسل النص فقط — لا الفيديو ولا التسجيلات — ويبقى
              مقيَّداً بمفردات قاموسك فلا يخترع إشارات.
            </li>
          </ul>
        </section>

        <section className="card">
          <h2>ضبط التعرّف</h2>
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
            <span>سرعة النطق</span>
            <input type="range" min={0.6} max={1.6} step={0.1} defaultValue={1} id="tts-rate" />
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={settings.tts}
              onChange={(e) => updateSettings({ tts: e.target.checked })}
            />
            <span>نطق النتائج تلقائياً (SpeechSynthesis)</span>
          </label>
          <label className="field">
            <span>لغة النطق</span>
            <select value={settings.speechLang} onChange={(e) => updateSettings({ speechLang: e.target.value })}>
              <option value="ar-JO">عربي — أردني</option>
              <option value="ar-SA">عربي — سعودي</option>
              <option value="ar-EG">عربي — مصري</option>
              <option value="ar-SY">عربي — سوري</option>
              <option value="ar">عربي (عام)</option>
            </select>
          </label>
          <div className="row-actions">
            <button
              className="btn btn-small"
              onClick={() => void speak("مرحباً، هذا اختبار لنطق جِسر.", settings.speechLang)}
            >
              اختبار النطق
            </button>
          </div>
        </section>

        <section className="card">
          <h2>التقييم الصادق</h2>
          <p className="hint">
            يشغّل هذا التقييم ترك-واحد-خارجاً على قوالبك: كل تسجيل يُستخدم مرة كسؤال والباقي
            كمرجع. النتيجة تقيس تكرار نفسك، لا التعميم على أشخاص جدد.
          </p>
          <button className="btn btn-primary" onClick={runEvaluation} disabled={busy}>
            {busy ? "جارٍ التقييم…" : "شغّل التقييم الآن"}
          </button>

          {report && !report.ok && <div className="inline-error">تحتاج تسجيلين على الأقل: {report.reason}</div>}

          {report?.ok && (
            <div className="report">
              <div className="report-grid">
                <div>
                  <span className="stat-value">{Math.round((report.accuracy ?? 0) * 100)}%</span>
                  <span className="stat-label">دقة الترك-واحد-خارجاً</span>
                </div>
                <div>
                  <span className="stat-value">{report.evaluated}</span>
                  <span className="stat-label">محاولات مُقيَّمة</span>
                </div>
                <div>
                  <span className="stat-value">{report.n_signs}</span>
                  <span className="stat-label">كلمات</span>
                </div>
                <div>
                  <span className="stat-value">{report.elapsed_ms} م.ث</span>
                  <span className="stat-label">زمن التنفيذ</span>
                </div>
              </div>
              {report.per_sign && (
                <table className="table">
                  <thead>
                    <tr>
                      <th>الكلمة</th>
                      <th>صحيح</th>
                      <th>مُقيَّم</th>
                      <th>الدقة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(report.per_sign).map(([gloss, row]) => (
                      <tr key={gloss}>
                        <td>{gloss}</td>
                        <td>{row.correct}</td>
                        <td>{row.evaluated}</td>
                        <td>{Math.round(row.accuracy * 100)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <ul className="caveats">
                {(report.caveats ?? []).map((caveat) => (
                  <li key={caveat}>{caveat}</li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="card">
          <h2>بطاقة النموذج</h2>
          {!card && <p className="hint">تعذّر تحميل بطاقة النموذج من الخادم المحلي.</p>}
          {card && (
            <>
              <p>
                <strong>{card.name}</strong> · إصدار {card.version} · مدرّب على بيانات عامة:{" "}
                {card.trained_on_public_data ? "نعم" : "لا"}
              </p>
              <p className="hint">{card.method}</p>
              <h3>الحدود المعروفة</h3>
              <ul className="bullets">
                {card.limits.map((limit) => (
                  <li key={limit}>{limit}</li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className="card">
          <h2>البيانات</h2>
          {stats ? (
            <dl className="facts compact">
              <div>
                <dt>كلمات</dt>
                <dd>{stats.signs}</dd>
              </div>
              <div>
                <dt>كلمات فيها حركة</dt>
                <dd>{stats.signs_with_templates}</dd>
              </div>
              <div>
                <dt>تسجيلات</dt>
                <dd>{stats.templates}</dd>
              </div>
              <div>
                <dt>حجم القاعدة</dt>
                <dd>{Math.round(stats.database_bytes / 1024)} ك.ب</dd>
              </div>
            </dl>
          ) : (
            <p className="hint">لا توجد إحصاءات متاحة.</p>
          )}
          {stats && <p className="mono small">{stats.database}</p>}
          <div className="row-actions">
            <button className="btn btn-small" onClick={exportData}>
              تصدير التسجيلات JSON
            </button>
            <button className="btn btn-small btn-danger" onClick={wipeTemplates}>
              حذف كل التسجيلات
            </button>
          </div>
          {message && <div className="inline-ok">{message}</div>}
          {error && <div className="inline-error">{error}</div>}
        </section>
      </div>
    </div>
  );
}
