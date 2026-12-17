/**
 * Pure math, geometry, color, and validation utilities for the ASCII Portrait Engine.
 */

export const SUPPORTED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

export const SUPPORTED_IMAGE_EXTENSIONS = /\.(jpe?g|png|webp)$/i;
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024; // 25 MB safety limit for client-side canvas

/**
 * Clamp a number into [lo, hi].
 */
export function clamp(value, lo, hi) {
  return Math.max(lo, Math.min(hi, value));
}

/**
 * Cubic Hermite smoothstep interpolation between edges a and b.
 */
export function smooth(a, b, x) {
  if (a === b) return x >= b ? 1 : 0;
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Cubic ease-out curve on [0, 1].
 */
export function easeOut(x) {
  return 1 - Math.pow(1 - clamp(x, 0, 1), 3);
}

/**
 * Deterministic pseudo-random hash in [0, 1).
 */
export function hash(a, b, c = 0) {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Ray-casting point-in-polygon test.
 * @param {number} x
 * @param {number} y
 * @param {Array<[number, number]>} poly
 */
export function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Map a UI density slider value (1..100) to character cell height in CSS px
 * and maximum grid row count. Higher density = smaller charSize = finer facial detail.
 */
export function mapDensityToGridParams(density) {
  const d = clamp(Number(density) || 88, 1, 100);
  // density 1 -> charSize 12.5px, maxRows 100
  // density 88 -> charSize ~5.0px, maxRows 250
  // density 100 -> charSize 4.0px, maxRows 280
  const t = (d - 1) / 99;
  const charSize = 12.5 - t * 8.5;
  const maxRows = Math.round(100 + t * 180);
  return { charSize, maxRows };
}

/**
 * Face Detail presets controlling edge contour sharpness, local contrast gain,
 * and adaptive detail preservation in facial features.
 */
export const FACE_DETAIL_PRESETS = {
  low: { label: "Low", detailGain: 0.65, edgeWeight: 0.12, localGain: 0.35, gamma: 0.78 },
  medium: { label: "Medium", detailGain: 1.05, edgeWeight: 0.28, localGain: 0.65, gamma: 0.72 },
  high: { label: "High", detailGain: 1.45, edgeWeight: 0.48, localGain: 1.0, gamma: 0.68 },
  ultra: { label: "Ultra", detailGain: 1.85, edgeWeight: 0.68, localGain: 1.35, gamma: 0.64 },
};

export function getFaceDetailConfig(level) {
  return FACE_DETAIL_PRESETS[level] || FACE_DETAIL_PRESETS.high;
}

/**
 * Apply brightness and contrast adjustment to a normalized luminance value [0, 1].
 * brightness: 0.5..1.8 (1.0 = neutral), contrast: 0.5..1.8 (1.0 = neutral).
 */
export function applyToneAdjust(lum, brightness = 1, contrast = 1) {
  const lifted = lum * brightness;
  return clamp((lifted - 0.5) * contrast + 0.5, 0, 1);
}

/**
 * Pick an oriented ASCII contour glyph from gradient components (gx, gy).
 * Returns null if the edge is too weak or mostly flat.
 */
export function pickContourGlyph(gx, gy, minMag = 0.14) {
  const mag = Math.hypot(gx, gy);
  if (mag < minMag) return null;
  // Tangent vector in screen coordinates (x right, y down) is (-gy, gx):
  // 0 -> '-', pi/4 (right+down) -> '\', pi/2 -> '|', 3pi/4 (left+down) -> '/'
  const angle = ((Math.atan2(gx, -gy) % Math.PI) + Math.PI) % Math.PI;
  if (angle < Math.PI / 8 || angle >= (7 * Math.PI) / 8) return "-";
  if (angle < (3 * Math.PI) / 8) return "\\";
  if (angle < (5 * Math.PI) / 8) return "|";
  return "/";
}

/**
 * Compute normalized wind vector { x, y } from angle (degrees) and strength (0..2).
 * 0 deg = blowing right, 90 deg = blowing down, 180 deg = blowing left, -90 deg = blowing up.
 */
export function windFromAngle(angleDeg, strength = 1) {
  const rad = (angleDeg * Math.PI) / 180;
  const s = clamp(strength, 0, 2);
  return {
    x: Math.round(Math.cos(rad) * s * 1000) / 1000,
    y: Math.round(Math.sin(rad) * s * 1000) / 1000,
  };
}

/**
 * Compute eyes and face oval geometry from 3 normalized calibration clicks:
 * left eye center, right eye center, and chin bottom.
 */
export function computeCalibrationGeometry(leftEye, rightEye, chin, imageAspect = 1) {
  const [lx, ly] = leftEye;
  const [rx, ry] = rightEye;
  const [, chinY] = chin;

  // Ensure left/right ordering regardless of which eye was clicked first
  const orderedLeft = lx <= rx ? [lx, ly] : [rx, ry];
  const orderedRight = lx <= rx ? [rx, ry] : [lx, ly];

  const dx = Math.max(0.04, Math.abs(orderedRight[0] - orderedLeft[0]));
  const eyeY = (orderedLeft[1] + orderedRight[1]) / 2;
  const safeChinY = Math.max(eyeY + 0.08, chinY);
  const r3 = (v) => Math.round(clamp(v, 0.01, 0.99) * 1000) / 1000;

  const ew = Math.round(clamp(dx * 0.45, 0.03, 0.22) * 1000) / 1000;
  const eh = Math.round(clamp(dx * 0.45 * imageAspect * 0.42, 0.02, 0.16) * 1000) / 1000;

  return {
    eyes: [
      { x: r3(orderedLeft[0]), y: r3(orderedLeft[1]), w: ew, h: eh },
      { x: r3(orderedRight[0]), y: r3(orderedRight[1]), w: ew, h: eh },
    ],
    face: {
      x: r3((orderedLeft[0] + orderedRight[0]) / 2),
      y: r3(eyeY + (safeChinY - eyeY) * 0.25),
      w: Math.round(clamp(dx * 1.05, 0.08, 0.45) * 1000) / 1000,
      h: Math.round(clamp((safeChinY - eyeY) * 0.85, 0.1, 0.48) * 1000) / 1000,
    },
  };
}

/**
 * Validate an uploaded File object before decoding it locally.
 * Only accepts JPG, JPEG, PNG, and WEBP up to MAX_IMAGE_BYTES.
 */
export function validateImageFile(file) {
  if (!file) {
    return { valid: false, error: "No file was selected." };
  }
  const type = (file.type || "").toLowerCase();
  const name = file.name || "";
  const hasValidType = SUPPORTED_IMAGE_TYPES.has(type);
  const hasValidExt = SUPPORTED_IMAGE_EXTENSIONS.test(name);

  // Some browsers omit MIME type on drag-drop for certain extensions, so allow valid extension if MIME is empty
  if (!hasValidType && !(type === "" && hasValidExt)) {
    return {
      valid: false,
      error: "Unsupported file format. Please upload a JPG, JPEG, PNG, or WEBP image.",
    };
  }
  if (!hasValidExt && !hasValidType) {
    return {
      valid: false,
      error: "Unsupported file extension. Please use JPG, JPEG, PNG, or WEBP.",
    };
  }
  if (typeof file.size === "number") {
    if (file.size === 0) {
      return { valid: false, error: "The selected file is empty (0 bytes)." };
    }
    if (file.size > MAX_IMAGE_BYTES) {
      return {
        valid: false,
        error: "Image is too large (max 25 MB). Please choose a smaller photo.",
      };
    }
  }
  return { valid: true, error: null };
}
