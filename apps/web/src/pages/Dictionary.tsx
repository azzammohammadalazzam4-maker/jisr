import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PageId } from "../App";
import { Camera } from "../components/Camera";
import { api } from "../lib/api";
import { useSettings } from "../lib/settings";
import type { Sign, Template } from "../lib/types";
import type { Frame } from "../lib/vision";

type Props = {
  onNavigate: (page: PageId) => void;
  onDataChanged: () => void;
  dataVersion: number;
};

const RECORD_MS = 3000;

export function Dictionary({ onNavigate, onDataChanged, dataVersion }: Props) {
  const [settings, updateSettings] = useSettings();
  const [signs, setSigns] = useState<Sign[]>([]);
  const [query, setQuery] = useState("");
  const [gloss, setGloss] = useState("");
  const [notes, setNotes] = useState("");
  const [signer, setSigner] = useState(settings.signerName);

  const [selected, setSelected] = useState<Sign | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [recording, setRecording] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const bufferRef = useRef<number[][]>([]);
  const recordingRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  const loadSigns = useCallback(async () => {
    try {
      setSigns(await api.signs());
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر تحميل القاموس.");
    }
  }, []);

  const loadTemplates = useCallback(async (sign: Sign) => {
    try {
      setTemplates(await api.templates(sign.id, false));
    } catch {
      setTemplates([]);
    }
  }, []);

  useEffect(() => {
    void loadSigns();
  }, [loadSigns, dataVersion]);

  useEffect(() => {
    if (selected) void loadTemplates(selected);
  }, [selected, loadTemplates]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim();
    if (!q) return signs;
    return signs.filter((s) => s.gloss.includes(q) || s.arabic.includes(q) || (s.notes ?? "").includes(q));
  }, [signs, query]);

  const addSign = async () => {
    const clean = gloss.trim();
    if (!clean) return;
    try {
      const created = await api.createSign({ gloss: clean, arabic: clean, notes: notes.trim() || undefined });
      setGloss("");
      setNotes("");
      setSelected(created);
      setStatus(`أُضيفت «${created.gloss}». سجّل حركتها الآن.`);
      await loadSigns();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر إضافة الكلمة.");
    }
  };

  const deleteSign = async (sign: Sign) => {
    if (!window.confirm(`حذف «${sign.gloss}» وكل تسجيلاتها؟`)) return;
    try {
      await api.deleteSign(sign.id);
      if (selected?.id === sign.id) {
        setSelected(null);
        setTemplates([]);
      }
      await loadSigns();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر الحذف.");
    }
  };

  const deleteTemplate = async (template: Template) => {
    try {
      await api.deleteTemplate(template.id);
      if (selected) await loadTemplates(selected);
      await loadSigns();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر حذف التسجيل.");
    }
  };

  const onFrame = (frame: Frame) => {
    if (recordingRef.current) bufferRef.current.push(frame.features);
  };

  const startRecording = () => {
    if (!selected) return;
    setError(null);
    setStatus("جارٍ التسجيل — نفّذ الإشارة الآن، بيدين واضحتين داخل الإطار.");
    bufferRef.current = [];
    recordingRef.current = true;
    setRecording(true);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(async () => {
      recordingRef.current = false;
      setRecording(false);
      const captured = bufferRef.current;
      const frames = captured.filter((_, index) => index % 2 === 0);
      if (frames.length < 8) {
        setError("التسجيل قصير جداً أو لم تظهر اليدان. تأكد من الإضاءة والمسافة وأعد المحاولة.");
        return;
      }
      try {
        await api.addTemplate(selected.id, {
          features: frames,
          duration_ms: Math.round(frames.length * 33),
          signer: signer.trim() || undefined,
        });
        updateSettings({ signerName: signer.trim() });
        setStatus(`حُفظ تسجيل «${selected.gloss}» (${frames.length} إطاراً). كرّر مرتين إضافيتين لدقة أفضل.`);
        await loadTemplates(selected);
        await loadSigns();
        onDataChanged();
      } catch (err) {
        setError(err instanceof Error ? err.message : "تعذّر حفظ التسجيل.");
      }
    }, RECORD_MS);
  };

  return (
    <div className="page dictionary">
      <header className="page-head">
        <div>
          <p className="eyebrow">الوحدة الثالثة</p>
          <h1>القاموس والتسجيل</h1>
          <p className="sub">
            الكلمات هنا تسميات فقط. الحركة تُسجَّل منك، وتُحفظ محلياً كقالب من ١٠٥ قيمة لكل إطار.
          </p>
        </div>
        <div className="head-actions">
          <button className="btn btn-ghost" onClick={() => onNavigate("live")}>
            إلى المحادثة
          </button>
        </div>
      </header>

      <div className="dict-grid">
        <section className="card">
          <div className="dict-toolbar">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ابحث عن كلمة…"
              aria-label="بحث في القاموس"
            />
            <span className="tag">{filtered.length} كلمة</span>
          </div>

          <div className="add-row">
            <input
              value={gloss}
              onChange={(e) => setGloss(e.target.value)}
              placeholder="كلمة جديدة (مثال: ماء)"
              aria-label="كلمة جديدة"
            />
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="ملاحظة (اختياري)"
              aria-label="ملاحظة"
            />
            <button className="btn btn-small" onClick={addSign}>
              إضافة
            </button>
          </div>

          <div className="sign-list">
            {filtered.map((sign) => (
              <button
                key={sign.id}
                className={`sign-row ${selected?.id === sign.id ? "is-selected" : ""}`}
                onClick={() => {
                  setSelected(sign);
                  setStatus(null);
                  setError(null);
                }}
                type="button"
              >
                <span className="sign-gloss">{sign.gloss}</span>
                <span className="sign-meta">
                  {sign.templates > 0 ? (
                    <span className="badge badge-ok">{sign.templates} تسجيل</span>
                  ) : (
                    <span className="badge">بلا حركة</span>
                  )}
                  {!sign.validated && <span className="badge badge-warn">غير مُتحقَّق</span>}
                </span>
                <span
                  className="sign-delete"
                  role="button"
                  tabIndex={0}
                  aria-label={`حذف ${sign.gloss}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    void deleteSign(sign);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void deleteSign(sign);
                  }}
                >
                  ✕
                </span>
              </button>
            ))}
            {filtered.length === 0 && <p className="empty">لا نتائج.</p>}
          </div>
        </section>

        <section className="card enroll">
          {!selected ? (
            <div className="empty">
              <h2>اختر كلمة من القائمة</h2>
              <p className="hint">أو أضف كلمة جديدة، ثم سجّل حركتها من الكاميرا.</p>
            </div>
          ) : (
            <>
              <div className="enroll-head">
                <div>
                  <p className="eyebrow">تسجيل إشارة</p>
                  <h2>{selected.gloss}</h2>
                </div>
                <span className="tag">{templates.length} تسجيل</span>
              </div>

              <Camera
                active
                onFrame={onFrame}
                label="الكاميرا تعمل — الإطارات تُعالَج هنا فقط"
              />

              <div className="enroll-controls">
                <input
                  value={signer}
                  onChange={(e) => setSigner(e.target.value)}
                  placeholder="اسم/معرّف المُسجِّل (اختياري، يُحفظ محلياً)"
                  aria-label="اسم المسجل"
                />
                <button
                  className={`btn ${recording ? "btn-danger" : "btn-primary"}`}
                  onClick={startRecording}
                  disabled={recording}
                >
                  {recording ? "يسجّل الآن…" : `سجّل ${RECORD_MS / 1000} ثوانٍ`}
                </button>
              </div>

              {status && <div className="inline-ok">{status}</div>}
              {error && <div className="inline-error">{error}</div>}

              <div className="templates">
                <h3>التسجيلات المحفوظة</h3>
                {templates.length === 0 && <p className="hint">لا يوجد أي تسجيل بعد.</p>}
                {templates.map((template) => (
                  <div className="template-row" key={template.id}>
                    <span className="mono">#{template.id}</span>
                    <span>{template.frames} إطار</span>
                    <span>{template.duration_ms ? `${template.duration_ms} م.ث` : "—"}</span>
                    <span>{template.signer || "بدون اسم"}</span>
                    <button className="btn btn-tiny btn-ghost" onClick={() => void deleteTemplate(template)}>
                      حذف
                    </button>
                  </div>
                ))}
              </div>

              <p className="hint">
                نصيحة: سجّل الإشارة ٣ مرات بسرعات مختلفة. الحد الأدنى المقبول هو تسجيلان لكل كلمة.
              </p>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
