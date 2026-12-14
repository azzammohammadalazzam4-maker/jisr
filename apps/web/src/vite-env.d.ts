/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Backend origin when the UI is hosted apart from the API (GitHub Pages). */
  readonly VITE_API_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
