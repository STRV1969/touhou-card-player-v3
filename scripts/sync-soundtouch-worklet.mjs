/**
 * Copies the pre-bundled SoundTouch AudioWorklet into `public/` so the browser can load it
 * from a stable same-origin URL. Run by `predev` / `prebuild`, and safe to run by hand.
 */
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const source = join(
  repoRoot,
  "node_modules",
  "@soundtouchjs",
  "audio-worklet",
  ".dist",
  "soundtouch-processor.js",
);
const destination = join(repoRoot, "public", "soundtouch-processor.js");

if (!existsSync(source)) {
  throw new Error(
    `Missing ${source}. Run "npm install" before syncing the SoundTouch worklet.`,
  );
}

mkdirSync(dirname(destination), { recursive: true });
copyFileSync(source, destination);
console.log(
  `[audio] synced soundtouch-processor.js (${statSync(destination).size} bytes)`,
);
