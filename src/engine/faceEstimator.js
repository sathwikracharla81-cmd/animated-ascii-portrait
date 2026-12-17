import { clamp } from "./mathUtils.js";

/**
 * Lightweight client-side facial region & eye-pair estimator.
 * Uses warm skin chroma + local eye-socket contrast to locate human faces
 * (including off-center or multi-person portraits) without falsely locking onto
 * bright windows or symmetrical background frames.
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
  const skin = new Float32Array(W * H);

  for (let i = 0; i < W * H; i++) {
    const j = i * 4;
    const r = data[j];
    const g = data[j + 1];
    const b = data[j + 2];
    const a = data[j + 3];
    const l = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    lum[i] = l;
    if (a < 180) continue;

    // Broad YCbCr-inspired skin affinity (works across fair, olive, brown, and deep skin tones)
    const cb = 128 - 0.1687 * r - 0.3313 * g + 0.5 * b;
    const cr = 128 + 0.5 * r - 0.4187 * g - 0.0813 * b;
    const inSkinChroma = cr >= 133 && cr <= 178 && cb >= 75 && cb <= 132 && l > 0.14 && l < 0.9;
    // Slight warmth check (R >= G >= B-15) to avoid grey/blue backgrounds
    const warm = r >= g - 6 && r > b + 6;
    skin[i] = inSkinChroma && warm ? 1 : 0;
  }

  // Find candidate face centers via sliding window skin density in upper-middle frame
  const winRx = Math.max(5, Math.round(W * 0.085));
  const winRy = Math.max(6, Math.round(H * 0.1));
  const candidates = [];

  for (let cy = Math.floor(H * 0.18); cy <= Math.floor(H * 0.66); cy += 2) {
    for (let cx = Math.floor(W * 0.16); cx <= Math.floor(W * 0.84); cx += 2) {
      let skinSum = 0;
      let count = 0;
      for (let y = Math.max(0, cy - winRy); y <= Math.min(H - 1, cy + winRy); y++) {
        for (let x = Math.max(0, cx - winRx); x <= Math.min(W - 1, cx + winRx); x++) {
          skinSum += skin[y * W + x];
          count++;
        }
      }
      const density = skinSum / Math.max(1, count);
      if (density > 0.32) {
        // Gentle center-upper prior
        const centerPrior = 1 - Math.abs(cx / W - 0.5) * 0.25;
        candidates.push({ cx, cy, score: density * centerPrior });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  // Non-maximum suppression to collect distinct faces (supports single & couple portraits)
  const faces = [];
  for (const cand of candidates) {
    const tooClose = faces.some(
      (f) => Math.hypot((f.cx - cand.cx) / W, (f.cy - cand.cy) / H) < 0.18
    );
    if (!tooClose) {
      faces.push(cand);
      if (faces.length >= 3) break;
    }
  }

  const primary = faces[0] || { cx: W * 0.5, cy: H * 0.42, score: 0 };
  const faceCx = clamp(primary.cx / W, 0.18, 0.82);
  const faceCy = clamp(primary.cy / H, 0.2, 0.68);
  const faceW = 0.18;
  const faceH = 0.24;

  // Attempt high-confidence eye-pair localization inside the primary face window
  let eyes = [];
  let estimated = true;

  if (primary.score > 0.36) {
    const yStart = Math.max(3, Math.floor(primary.cy - H * 0.12));
    const yEnd = Math.min(H - 4, Math.floor(primary.cy + H * 0.04));
    const xMin = Math.max(4, Math.floor(primary.cx - W * 0.16));
    const xMax = Math.min(W - 5, Math.floor(primary.cx + W * 0.16));

    let bestEyeScore = -1e9;
    let bestLx = primary.cx - W * 0.06;
    let bestRx = primary.cx + W * 0.06;
    let bestEy = primary.cy - H * 0.03;

    for (let y = yStart; y <= yEnd; y++) {
      for (let cx = Math.floor(primary.cx - W * 0.06); cx <= Math.ceil(primary.cx + W * 0.06); cx++) {
        for (let sep = Math.max(3, Math.floor(W * 0.045)); sep <= Math.floor(W * 0.11); sep++) {
          const lx = cx - sep;
          const rx = cx + sep;
          if (lx < xMin || rx > xMax) continue;

          const cL = lum[y * W + lx];
          const cR = lum[y * W + rx];
          const cheekL = lum[Math.min(H - 1, y + 3) * W + lx];
          const cheekR = lum[Math.min(H - 1, y + 3) * W + rx];
          const bridge = lum[y * W + cx];

          const contrastL = cheekL - cL;
          const contrastR = cheekR - cR;
          if (contrastL < 0.06 || contrastR < 0.06) continue;

          const symmetry = 1 - Math.min(1, Math.abs(cL - cR) * 4);
          const bridgeBoost = bridge - (cL + cR) * 0.5;
          const total = (contrastL + contrastR) * 2.0 + symmetry * 0.4 + bridgeBoost * 0.8;

          if (total > bestEyeScore) {
            bestEyeScore = total;
            bestLx = lx;
            bestRx = rx;
            bestEy = y;
          }
        }
      }
    }

    if (bestEyeScore > 0.72) {
      const lxNorm = clamp(bestLx / W, 0.12, 0.84);
      const rxNorm = clamp(bestRx / W, lxNorm + 0.05, 0.9);
      const eyNorm = clamp(bestEy / H, 0.14, 0.65);
      const dx = rxNorm - lxNorm;
      const ew = clamp(dx * 0.42, 0.035, 0.13);
      const eh = clamp(dx * 0.42 * aspect * 0.38, 0.02, 0.085);
      eyes = [
        { x: round3(lxNorm), y: round3(eyNorm), w: round3(ew), h: round3(eh) },
        { x: round3(rxNorm), y: round3(eyNorm), w: round3(ew), h: round3(eh) },
      ];
    }
  }

  return {
    eyes,
    face: {
      x: round3(faceCx),
      y: round3(faceCy),
      w: faceW,
      h: faceH,
    },
    faces: faces.map((f) => ({
      x: round3(clamp(f.cx / W, 0.12, 0.88)),
      y: round3(clamp(f.cy / H, 0.15, 0.75)),
    })),
    estimated,
  };
}

function round3(v) {
  return Math.round(v * 1000) / 1000;
}
