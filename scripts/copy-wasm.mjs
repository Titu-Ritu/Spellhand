// MediaPipe's WebAssembly runtime is served from our own origin, not a CDN.
import { cpSync, existsSync, rmSync } from 'node:fs';
const from = 'node_modules/@mediapipe/tasks-vision/wasm', to = 'public/wasm';
rmSync(to, { recursive: true, force: true });
if (existsSync(from)) cpSync(from, to, { recursive: true, filter: (path) => !path.includes('mask_tracker') });
