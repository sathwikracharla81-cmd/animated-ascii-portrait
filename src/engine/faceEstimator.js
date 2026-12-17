import { clamp } from "./mathUtils.js";

/**
 * Lightweight client-side facial landmark & oval estimator.
 * Runs entirely in-browser on a downsampled pixel buffer so newly uploaded
 * portraits animate eyes, blinking, and hair wind immediately out of the box.
 * Users can still refine exact eye/chin landmarks with 3-click calibration.
 */
export function estimatePortraitLandmarks(image) {
  const aspect = image.width / Math.max(1, image.height);
  const W = 96;
  const H = Math.max(48, Math.round(W / Math.max(0.4, Math.min(2.2, aspect))));

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, W, H);
  const data = ctx.getImageData(0, 0, W, H).data;

  const lum = new Float32Array(W * H);
  const fg = new Uint8Array(W * H);

  for (let i = 0; i < W * H; i++) {
    const j = i * 4;
    const r = data[j];
    const g = data[j + 1];
    const b = data[j + 2];
    const a = data[j + 3];
    lum[i] = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    const isWhiteBg = a < 200 || (lum[i] > 0.82 && sat < 28);
    fg[i] = isWhiteBg ? 0 : 1;
  }

  // Estimate foreground horizontal center in upper half (head region)
  let sumX = 0;
  let fgCount = 0;
  let minY = H;
  let maxY = 0;
  for (let y = Math.floor(H * 0.05); y < Math.floor(H * 0.72); y++) {
    for (let x = Math.floor(W * 0.12); x < Math.floor(W * 0.88); x++) {
      if (fg[y * W + x]) {
        sumX += x;
        fgCount++;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const headCenterX = fgCount > 30 ? sumX / fgCount : W * 0.5;
  const headTop = fgCount > 30 ? minY : H * 0.1;
  const headBottom = fgCount > 30 ? Math.max(headTop + H * 0.35, maxY) : H * 0.75;
  const headH = headBottom - headTop;

  // Score candidate horizontal eye pairs inside the expected upper-face band
  const yStart = Math.max(4, Math.floor(headTop + headH * 0.22));
  const yEnd = Math.min(H - 6, Math.floor(headTop + headH * 0.62));
  const xMin = Math.max(6, Math.floor(headCenterX - W * 0.26));
  const xMax = Math.min(W - 7, Math.floor(headCenterX + W * 0.26));

  let bestScore = -1e9;
  let bestLx = headCenterX - W * 0.09;
  let bestRx = headCenterX + W * 0.09;
  let bestEy = headTop + headH * 0.4;

  // Precompute local "eye socket contrast" (dark center vs brighter cheek/forehead surroundings)
  const eyeScore = new Float32Array(W * H);
  for (let y = yStart; y <= yEnd; y++) {
    for (let x = xMin; x <= xMax; x++) {
      const c = lum[y * W + x];
      const below = lum[(y + 2) * W + x];
      const above = lum[(y - 2) * W + x];
      const left = lum[y * W + (x - 2)];
      const right = lum[y * W + (x + 2)];
      const surround = (below + above + left + right) * 0.25;
      // Eyes are darker than surrounding cheek/brow bridge and have sharp local contrast
      const contrast = surround - c;
      const horizGrad = Math.abs(left - right);
      eyeScore[y * W + x] = contrast * 2.2 + horizGrad * 0.45 - c * 0.35;
    }
  }

  for (let y = yStart; y <= yEnd; y++) {
    // Prefer eye height near 35-45% of head height
    const yPrior = 1 - Math.abs((y - (headTop + headH * 0.38)) / Math.max(8, headH * 0.35));
    for (let cx = Math.floor(headCenterX - W * 0.14); cx <= Math.ceil(headCenterX + W * 0.14); cx++) {
      for (let halfSep = Math.max(4, Math.floor(W * 0.06)); halfSep <= Math.floor(W * 0.16); halfSep++) {
        const lx = cx - halfSep;
        const rx = cx + halfSep;
        if (lx < xMin || rx > xMax) continue;

        const sl = eyeScore[y * W + lx];
        const sr = eyeScore[y * W + rx];
        if (sl <= 0 || sr <= 0) continue;

        const symmetry = 1 - Math.min(1, Math.abs(lum[y * W + lx] - lum[y * W + rx]) * 3);
        const noseBridgeBonus = lum[y * W + cx] - (lum[y * W + lx] + lum[y * W + rx]) * 0.5;
        const total = (sl + sr) * 0.7 + symmetry * 0.35 + noseBridgeBonus * 0.6 + yPrior * 0.25;

        if (total > bestScore) {
          bestScore = total;
          bestLx = lx;
          bestRx = rx;
          bestEy = y;
        }
      }
    }
  }

  const lxNorm = clamp(bestLx / W, 0.15, 0.8);
  const rxNorm = clamp(bestRx / W, lxNorm + 0.06, 0.88);
  const eyNorm = clamp(bestEy / H, 0.15, 0.68);
  const dx = rxNorm - lxNorm;

  const ew = clamp(dx * 0.45, 0.04, 0.16);
  const eh = clamp(dx * 0.45 * aspect * 0.42, 0.024, 0.11);

  const faceCx = clamp((lxNorm + rxNorm) * 0.5, 0.2, 0.8);
  const faceCy = clamp(eyNorm + dx * 0.48, 0.24, 0.74);
  const faceW = clamp(dx * 1.15, 0.12, 0.34);
  const faceH = clamp(dx * 1.65, 0.18, 0.42);

  const r3 = (v) => Math.round(v * 1000) / 1000;

  return {
    eyes: [
      { x: r3(lxNorm), y: r3(eyNorm), w: r3(ew), h: r3(eh) },
      { x: r3(rxNorm), y: r3(eyNorm), w: r3(ew), h: r3(eh) },
    ],
    face: {
      x: r3(faceCx),
      y: r3(faceCy),
      w: r3(faceW),
      h: r3(faceH),
    },
    estimated: true,
  };
}
