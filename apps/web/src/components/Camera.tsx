import { useEffect, useRef, useState } from "react";
import { detect, drawOverlay, isVisionReady, loadVision, type Frame } from "../lib/vision";

type Props = {
  active: boolean;
  onFrame?: (frame: Frame) => void;
  onStatus?: (status: string) => void;
  label?: string;
};

/**
 * Camera first, models after: the preview shows as soon as the browser allows
 * it, so a slow or failed model download never keeps the camera off.
 */
export function Camera({ active, onFrame, onStatus, label }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number>(0);
  const readyRef = useRef(false);
  const frameHandler = useRef(onFrame);
  const statusHandler = useRef(onStatus);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [models, setModels] = useState<"loading" | "ready" | "failed">("loading");
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    frameHandler.current = onFrame;
  }, [onFrame]);

  useEffect(() => {
    statusHandler.current = onStatus;
  }, [onStatus]);

  useEffect(() => {
    let cancelled = false;
    let timer = 0;

    // While the page is hidden the camera is freed, so another program or tab
    // can use it. Coming back asks for it again.
    let releasedForHide = false;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        if (!streamRef.current) return;
        releasedForHide = true;
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        readyRef.current = false;
        setReady(false);
      } else if (releasedForHide) {
        releasedForHide = false;
        setAttempt((value) => value + 1);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    const stop = () => {
      document.removeEventListener("visibilitychange", onVisibility);
      cancelAnimationFrame(rafRef.current);
      window.clearInterval(timer);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      readyRef.current = false;
      const video = videoRef.current;
      if (video) video.srcObject = null;
      setReady(false);
    };

    if (!active) {
      stop();
      setError(null);
      setLoading(null);
      return stop;
    }

    // Models run at most ~18 times a second: three of them per frame is heavy.
    // Every stamp uses one clock and only grows: the landmark graph breaks if a
    // timestamp goes back (that is what mixing two clocks did).
    let lastRun = 0;
    let lastTick = 0;
    let lastStamp = 0;
    const analyse = () => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      const now = performance.now();
      if (video && canvas && readyRef.current && isVisionReady() && now - lastRun > 38) {
        lastRun = now;
        const stamp = now > lastStamp ? now : lastStamp + 1;
        lastStamp = stamp;
        try {
          // Keep the overlay canvas the same size as the video (camera can
          // change the size after start), so the drawing sits on the hand.
          if (video.videoWidth && video.videoHeight) {
            if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;
            }
          }
          const frame = detect(video, stamp);
          if (frame) {
            drawOverlay(canvas, frame);
            frameHandler.current?.(frame);
          }
        } catch (err) {
          console.warn("[jisr] analysis failed", err);
        }
      }
    };

    const loop = () => {
      lastTick = performance.now();
      analyse();
      rafRef.current = requestAnimationFrame(loop);
    };

    // Some windows stop requestAnimationFrame (minimised or covered): a slow
    // timer keeps the reading alive instead of freezing the camera.
    timer = window.setInterval(() => {
      if (performance.now() - lastTick > 400) analyse();
    }, 200);

    (async () => {
      try {
        setError(null);
        setLoading("طلب إذن الكاميرا…");

        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error(
            window.isSecureContext
              ? "هذا المتصفح لا يسمح بالكاميرا."
              : "الكاميرا تعمل فقط على localhost أو رابط https. هذا العنوان غير آمن، لذلك يمنع المتصفح الكاميرا.",
          );
        }

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
            audio: false,
          });
        } catch (first) {
          if (first instanceof DOMException && first.name === "NotFoundError") throw first;
          // Some cameras refuse the size or the facing mode: ask for anything.
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas) return;

        video.srcObject = stream;
        await video.play();

        canvas.width = video.videoWidth || 1280;
        canvas.height = video.videoHeight || 720;
        readyRef.current = true;
        setReady(true);
        setLoading(null);
        statusHandler.current?.("الكاميرا جاهزة — المعالجة على جهازك");
        rafRef.current = requestAnimationFrame(loop);

        // The preview is live now; the landmark models arrive in the background.
        setLoading("تحميل نماذج اليد والجسم والوجه (محلياً)…");
        loadVision()
          .then(() => {
            if (cancelled) return;
            setModels("ready");
            setLoading(null);
          })
          .catch((err) => {
            console.warn("[jisr] models failed", err);
            if (cancelled) return;
            setModels("failed");
            setLoading(null);
          });
      } catch (err) {
        const insecure = !window.isSecureContext;
        const busyCamera =
          (err instanceof DOMException && err.name === "NotReadableError") ||
          (err instanceof Error && /in use|not readable|Could not start/i.test(err.message));
        const message =
          insecure
            ? `المتصفح يمنع الكاميرا على هذا العنوان (${window.location.host}). افتح http://127.0.0.1:8000 على هذا الجهاز، أو في Chrome: chrome://flags → «Unsafely treat insecure origin as secure» → أضف ${window.location.origin}`
            : busyCamera
            ? "الكاميرا مستخدمة في برنامج آخر أو تبويب آخر. أغلق البرنامج أو التبويب ثم اضغط «أعِد المحاولة»."
            : err instanceof DOMException && err.name === "NotAllowedError"
            ? "تم رفض إذن الكاميرا. اسمح بالوصول من إعدادات المتصفح ثم أعد المحاولة."
            : err instanceof DOMException && err.name === "NotFoundError"
              ? "لم يجد المتصفح كاميرا على هذا الجهاز."
              : err instanceof Error
                ? err.message
                : "تعذر تشغيل الكاميرا.";
        setError(message);
        setLoading(null);
        statusHandler.current?.(message);
      }
    })();

    return () => {
      cancelled = true;
      stop();
    };
  }, [active, attempt]);

  return (
    <div className="camera">
      <div className={`camera-stage ${ready ? "is-ready" : ""}`}>
        <video ref={videoRef} playsInline muted autoPlay className="camera-video" />
        <canvas ref={canvasRef} className="camera-canvas" />
        {!ready && (
          <div className="camera-placeholder">
            <div className="camera-icon" aria-hidden>
              ◉
            </div>
            <p>{loading ?? label ?? "الكاميرا متوقفة"}</p>
          </div>
        )}
        {ready && models === "ready" && (
          <span className="camera-badge">معالجة محلية · لا رفع للفيديو</span>
        )}
        {ready && models === "loading" && (
          <span className="camera-badge">الكاميرا تعمل · النماذج تُحمّل…</span>
        )}
        {error && (
          <div className="camera-error">
            {error}
            <button
              className="btn btn-small btn-ghost"
              type="button"
              onClick={() => {
                setError(null);
                setReady(false);
                readyRef.current = false;
                setAttempt((value) => value + 1);
              }}
            >
              أعِد المحاولة
            </button>
          </div>
        )}
        {ready && models === "failed" && (
          <div className="camera-error">
            الكاميرا تعمل، لكن نماذج الحركة لم تُحمّل. أعِد تحميل الصفحة.
          </div>
        )}
      </div>
    </div>
  );
}
