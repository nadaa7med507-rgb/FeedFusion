// Script files that the app serves itself.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

// hls.js lets browsers without built-in HLS support play Bluesky videos. It is read once
// at startup. If the package is not installed the app still works, and Bluesky videos
// fall back to a link to the original post.
function loadHls() {
  try {
    const file = createRequire(import.meta.url).resolve(
      "hls.js/dist/hls.min.js",
    );
    return readFileSync(file);
  } catch {
    return null;
  }
}

export const hlsScript = loadHls();
