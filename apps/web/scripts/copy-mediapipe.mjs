// Copies the MediaPipe WASM runtime from node_modules into public/ so the app
// can load it from its own origin instead of a third-party CDN (privacy and
// offline-friendliness).
import { access, cp, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(here, "..");
const src = resolve(webRoot, "node_modules/@mediapipe/tasks-vision/wasm");
const dst = resolve(webRoot, "public/mediapipe/wasm");

try {
  await access(src);
} catch {
  console.log("[copy-mediapipe] tasks-vision not installed yet, skipping");
  process.exit(0);
}

await mkdir(dst, { recursive: true });
await cp(src, dst, { recursive: true });
console.log("[copy-mediapipe] wasm runtime copied to public/mediapipe/wasm");
