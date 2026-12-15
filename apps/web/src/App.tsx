import { useEffect, useRef, useState } from "react";
import { api } from "./lib/api";
import { connectRoom, usesRelay } from "./lib/room";
import { clearWaiting } from "./lib/relayRoom";
import type { Health, Stats } from "./lib/types";
import { Home } from "./pages/Home";
import { LiveConversation } from "./pages/LiveConversation";
import { Dictionary } from "./pages/Dictionary";
import { Learn } from "./pages/Learn";
import { AvatarStudio } from "./pages/AvatarStudio";
import { Settings } from "./pages/Settings";
import { TextToSign } from "./pages/TextToSign";
import { StartGate } from "./pages/StartGate";
import { ModeScreen, type Mode } from "./pages/ModeScreen";

export type PageId =
  | "start"
  | "deaf"
  | "hearing"
  | "home"
  | "live"
  | "text"
  | "dictionary"
  | "learn"
  | "avatar"
  | "settings";

const NAV: { id: PageId; label: string; glyph: string }[] = [
  { id: "start", label: "طرف المحادثة", glyph: "⚑" },
  { id: "home", label: "الرئيسية", glyph: "⌂" },
  { id: "live", label: "محادثة مباشرة", glyph: "◉" },
  { id: "text", label: "اكتب → إشارة", glyph: "✍" },
  { id: "dictionary", label: "القاموس والتسجيل", glyph: "☰" },
  { id: "learn", label: "تدرّب", glyph: "◎" },
  { id: "avatar", label: "استوديو الأفاتار", glyph: "◈" },
  { id: "settings", label: "الخصوصية والإعدادات", glyph: "⚙" },
];

export default function App() {
  const [page, setPage] = useState<PageId>("start");
  // A QR scan lands on /?room=CODE, which pairs this device with the other one.
  const [linkedRoom] = useState(() => {
    try {
      return (new URLSearchParams(window.location.search).get("room") ?? "").toUpperCase();
    } catch {
      return "";
    }
  });
  const [room, setRoom] = useState(linkedRoom);
  // Set when the partner already took one side, so this device got the other.
  const [autoNote, setAutoNote] = useState("");
  const pickedRef = useRef(false);
  const [health, setHealth] = useState<Health | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const [online, setOnline] = useState(true);

  const refresh = () => setDataVersion((v) => v + 1);

  useEffect(() => {
    api.health().then(setHealth).catch(() => setHealth(null));
  }, [dataVersion]);

  // Browsers give the camera and the microphone only to https or localhost.
  const hostedOnLan = !window.isSecureContext && !/^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
  const localLink = () => {
    const port = window.location.port ? `:${window.location.port}` : ":8000";
    return `http://localhost${port}/${window.location.search}`;
  };

  const pickMode = (mode: Mode, code: string, note = "") => {
    pickedRef.current = true;
    setAutoNote(note);
    setRoom(code);
    setPage(mode);
  };

  // Scanned the barcode and the other device already chose a side: take the
  // free side by itself, so the two devices pair without a second question.
  useEffect(() => {
    if (!linkedRoom || pickedRef.current) return;
    let done = false;
    const link = connectRoom(linkedRoom, "guest", (event) => {
      if (event.kind !== "presence" || done || pickedRef.current) return;
      const taken = event.roles[0];
      if (!taken) return;
      done = true;
      pickedRef.current = true;
      const mine: Mode = taken === "deaf" ? "hearing" : "deaf";
      setAutoNote(
        taken === "deaf"
          ? "الطرف الآخر اختار «أنا أصمّ»، فدخلتَ تلقائياً كسامع."
          : "الطرف الآخر اختار «أتكلّم بلغة الصم»، فدخلتَ تلقائياً كأصمّ.",
      );
      setRoom(linkedRoom);
      setPage(mine);
      void clearWaiting(linkedRoom);
      link.close();
    });
    return () => link.close();
  }, [linkedRoom]);

  useEffect(() => {
    if (page !== "home" && page !== "dictionary") return;
    api.stats().then(setStats).catch(() => setStats(null));
  }, [page, dataVersion]);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand" onClick={() => setPage("start")} role="button" tabIndex={0}>
          <span className="brand-mark" aria-hidden>
            ج
          </span>
          <span>
            <strong>جِسر</strong>
            <small>تواصل بلا حواجز</small>
          </span>
        </div>

        <nav className="nav" aria-label="التنقل الرئيسي">
          {NAV.map((item) => (
            <button
              key={item.id}
              className={`nav-btn ${page === item.id ? "is-active" : ""}`}
              onClick={() => setPage(item.id)}
              type="button"
            >
              <span aria-hidden>{item.glyph}</span>
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="status-pills">
          <span className={`pill ${health || usesRelay() ? "pill-ok" : "pill-bad"}`}>
            {health ? "الخادم متصل" : usesRelay() ? "الربط جاهز بلا خادم" : "الخادم غير متاح"}
          </span>
          <span className={`pill ${online ? "" : "pill-warn"}`}>{online ? "الإنترنت متاح" : "بلا إنترنت"}</span>
        </div>
      </header>

      {hostedOnLan && (
        <div className="sec-banner" role="alert">
          <strong>الكاميرا والمايك لا يعملان على هذا الرابط.</strong>
          <span>
            المتصفح يمنحهما فقط لـ https أو localhost. افتح على هذا الجهاز:{" "}
            <code className="mono">{localLink()}</code>
          </span>
          <a className="btn btn-small btn-primary" href={localLink()}>
            افتح على هذا الجهاز
          </a>
        </div>
      )}

      <main className="main">
        {page === "start" && (
          <StartGate
            onPick={pickMode}
            onNavigate={(target) => setPage(target)}
            initialRoom={linkedRoom}
          />
        )}
        {(page === "deaf" || page === "hearing") && (
          <ModeScreen
            mode={page}
            onExit={() => {
              setAutoNote("");
              setPage("start");
            }}
            room={room}
            note={autoNote}
          />
        )}
        {page === "home" && (
          <Home
            health={health}
            stats={stats}
            onNavigate={setPage}
            onRefresh={refresh}
          />
        )}
        {page === "live" && <LiveConversation onNavigate={setPage} />}
        {page === "text" && <TextToSign onNavigate={setPage} dataVersion={dataVersion} />}
        {page === "dictionary" && (
          <Dictionary
            onNavigate={setPage}
            onDataChanged={refresh}
            dataVersion={dataVersion}
          />
        )}
        {page === "learn" && <Learn dataVersion={dataVersion} />}
        {page === "avatar" && <AvatarStudio dataVersion={dataVersion} />}
        {page === "settings" && <Settings stats={stats} onDataChanged={refresh} />}
      </main>

      <footer className="footer">
        <p>
          جِسر أداة مساعدة للتواصل، وليست بديلاً عن مترجم إشارة مؤهل — خصوصاً في الحالات الطبية
          والقانونية والطارئة. الفيديو يُعالَج على جهازك ولا يُرفع افتراضياً.
        </p>
        <p className="footer-meta">
          نموذج حالي: مطابقة قوالب (DTW) · <button className="linkish" onClick={() => setPage("settings")}>بطاقة النموذج والحدود</button>
        </p>
      </footer>
    </div>
  );
}
