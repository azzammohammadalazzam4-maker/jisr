/**
 * Browser speech helpers. Speech synthesis works offline on most devices;
 * recognition depends on the browser (Chrome/Edge) and may use the cloud, so the
 * UI always keeps a text input as a fallback and labels the source.
 */

export function speechSynthesisSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export function speak(text: string, lang = "ar-JO", rate = 1): Promise<void> {
  if (!speechSynthesisSupported() || !text.trim()) return Promise.resolve();
  return new Promise((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = rate;
    const voices = window.speechSynthesis.getVoices();
    const arabic = voices.find((v) => v.lang?.toLowerCase().startsWith("ar"));
    if (arabic) utterance.voice = arabic;
    utterance.onend = () => resolve();
    utterance.onerror = () => resolve();
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  });
}

export function stopSpeaking(): void {
  if (speechSynthesisSupported()) window.speechSynthesis.cancel();
}

type RecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: (() => void) | null;
  onresult: ((event: any) => void) | null;
  onerror: ((event: any) => void) | null;
  onend: (() => void) | null;
};

export type MicState = "idle" | "starting" | "listening";

export type ListenHandlers = {
  /** Words that are still being recognised, shown live on the big screen. */
  onInterim?: (text: string) => void;
  /** A finished phrase. */
  onFinal: (text: string) => void;
  onState?: (state: MicState) => void;
  onError: (message: string) => void;
  /** The browser is holding the mic request, usually an unanswered permission prompt. */
  onSlow?: (message: string) => void;
  /** Listening but no sound arrived yet. A hint, not an error. */
  onHint?: (message: string) => void;
};

export function recognitionSupported(): boolean {
  const w = window as any;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

const ERRORS: Record<string, string> = {
  "not-allowed":
    "لم يُسمح بالمايكروفون. اضغط أيقونة القفل بجانب العنوان، اسمح بالمايك، ثم اضغط «اسمع» مرة أخرى.",
  "service-not-allowed": "المتصفح منع خدمة الكلام. اسمح بها من إعدادات الموقع، أو اكتب النص.",
  network:
    "تحويل الكلام إلى نص يحتاج اتصالاً بالإنترنت وخدمة كلام من المتصفح. تأكد من الاتصال، أو استخدم Google Chrome، أو اكتب النص.",
  "audio-capture": "لا يوجد مايكروفون متصل بهذا الجهاز.",
  "language-not-supported": "المتصفح لا يدعم هذه اللغة للكلام. بدّل اللغة أو اكتب النص.",
};

/**
 * Listen until the returned function is called.
 * The microphone is requested first, so the browser shows its permission prompt
 * and a refusal is explained instead of failing silently.
 */
export function startListening(lang: string, handlers: ListenHandlers): () => void {
  const w = window as any;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  let active = true;
  let recognition: RecognitionLike | null = null;
  let slowTimer: number | undefined;
  let silenceTimer: number | undefined;

  const stop = () => {
    active = false;
    if (slowTimer) window.clearTimeout(slowTimer);
    if (silenceTimer) window.clearTimeout(silenceTimer);
    try {
      recognition?.abort();
    } catch {
      /* already stopped */
    }
    handlers.onState?.("idle");
  };

  const fail = (message: string) => {
    stop();
    handlers.onError(message);
  };

  if (!Ctor) {
    fail("هذا المتصفح لا يحوّل الكلام إلى نص. افتح الرابط في Google Chrome، أو اكتب كلام الشخص في الصندوق.");
    return stop;
  }

  const begin = () => {
    if (!active) return;
    if (slowTimer) window.clearTimeout(slowTimer);
    const recognitionInstance: RecognitionLike = new Ctor();
    recognition = recognitionInstance;
    recognitionInstance.lang = lang;
    recognitionInstance.continuous = true;
    recognitionInstance.interimResults = true;
    recognitionInstance.maxAlternatives = 1;

    recognitionInstance.onstart = () => {
      handlers.onState?.("listening");
      if (silenceTimer) window.clearTimeout(silenceTimer);
      silenceTimer = window.setTimeout(() => {
        if (active) {
          handlers.onHint?.(
            "المايك مفتوح لكن لم يصل صوت. اقترب من المايك وتكلّم، أو اكتب النص في الصندوق.",
          );
        }
      }, 9000);
    };
    recognitionInstance.onresult = (event: any) => {
      if (silenceTimer) window.clearTimeout(silenceTimer);
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const text: string = result[0]?.transcript ?? "";
        if (result.isFinal) {
          const clean = text.trim();
          if (clean) handlers.onFinal(clean);
        } else {
          interim += text;
        }
      }
      if (interim.trim()) handlers.onInterim?.(interim.trim());
    };
    recognitionInstance.onerror = (event: any) => {
      const code: string = event?.error ?? "unknown";
      // Not errors: a pause in speech, or our own stop().
      if (code === "no-speech" || code === "aborted") return;
      fail(ERRORS[code] ?? `تعذر التعرف على الكلام (${code}). استخدم صندوق الكتابة.`);
    };
    // Chrome ends the session after a pause; keep the mic open while the user wants it.
    recognitionInstance.onend = () => {
      if (!active) {
        handlers.onState?.("idle");
        return;
      }
      window.setTimeout(() => {
        if (active) begin();
      }, 300);
    };

    try {
      recognitionInstance.start();
    } catch {
      /* InvalidStateError: a session is already running */
    }
  };

  handlers.onState?.("starting");
  // A permission prompt can stay open forever; say so instead of hanging here.
  slowTimer = window.setTimeout(() => {
    if (active && !recognition) {
      handlers.onSlow?.(
        "المتصفح ينتظر إذن المايكروفون. اضغط أيقونة المايك أو القفل بجانب العنوان واسمح، ثم اضغط «اسمع» من جديد.",
      );
    }
  }, 6000);
  const media = navigator.mediaDevices;
  if (media?.getUserMedia) {
    media
      .getUserMedia({ audio: true })
      .then((stream) => {
        stream.getTracks().forEach((track) => track.stop());
        if (active) begin();
      })
      .catch(() => fail(ERRORS["not-allowed"]));
  } else {
    begin();
  }

  return stop;
}
