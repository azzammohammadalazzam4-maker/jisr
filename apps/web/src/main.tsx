import { Component, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

/**
 * Without this, one render error leaves a white page and no clue.
 * Now the page says what failed and stays readable.
 */
class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 28, fontFamily: "Segoe UI, Tahoma, sans-serif", direction: "rtl" }}>
          <h1 style={{ fontSize: 22, marginBottom: 10 }}>تعذّر عرض الواجهة</h1>
          <p style={{ marginBottom: 10 }}>
            أعد تحميل الصفحة (Ctrl+Shift+R). إن تكرر الخطأ فأرسل النص التالي:
          </p>
          <pre
            style={{
              direction: "ltr",
              textAlign: "left",
              whiteSpace: "pre-wrap",
              background: "#f4f4f2",
              padding: 12,
              borderRadius: 10,
              fontSize: 12.5,
            }}
          >
            {String(this.state.error?.message ?? this.state.error)}
          </pre>
        </div>
      );
    }
    return this.props.children;
  }
}

const container = document.getElementById("root");
if (!container) throw new Error("root element missing");
createRoot(container).render(
  <Boundary>
    <App />
  </Boundary>,
);
