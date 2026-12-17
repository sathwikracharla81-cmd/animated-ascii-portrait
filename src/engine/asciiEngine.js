import {
  clamp,
  smooth,
  easeOut,
  hash,
  pointInPoly,
  mapDensityToGridParams,
  computeCalibrationGeometry,
  getFaceDetailConfig,
  applyToneAdjust,
  pickContourGlyph,
} from "./mathUtils.js";

const FACE_RAMP = " .,:;-~=+*!?%8#@0";
const HAIR_RAMP = " .,:;~-=+*#%8@";
const SPARSE_RAMP = " .,:;-~=+*";
const BG_RAMP = " .,:;~-";
const SCRAMBLE = "!<>-_\\/[]{}=+*^?#%@$&01";
const FONT = "'JetBrains Mono', 'Courier New', ui-monospace, Menlo, monospace";
const REVEAL_SECONDS = 2.6;

export class AsciiPortraitEngine {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.onCalibrationUpdate = options.onCalibrationUpdate || (() => {});
    this.onStatsUpdate = options.onStatsUpdate || (() => {});
    this.onRenderOverlay = options.onRenderOverlay || (() => {});

    this.theme = options.theme === "paper" ? "paper" : "dark";
    this.density = clamp(Number(options.density ?? 88), 1, 100);
    this.intensity = clamp(Number(options.intensity ?? 1.0), 0, 1.5);
    this.wind = options.wind ? { ...options.wind } : { x: 1, y: -0.2 };
    this.portraitFocus = clamp(Number(options.portraitFocus ?? 0.65), 0, 1);
    this.faceDetail = options.faceDetail || "high";
    this.contrast = clamp(Number(options.contrast ?? 1.1), 0.5, 1.8);
    this.brightness = clamp(Number(options.brightness ?? 1.08), 0.5, 1.8);
    this.framing = { zoom: 1, panX: 0, panY: 0 };
    this.debug = false;

    // Measure actual monospace advance ratio so faces never stretch or compress
    this.ctx.font = `700 100px ${FONT}`;
    this.charAspect = clamp(this.ctx.measureText("M").width / 100 || 0.6, 0.52, 0.66);

    this.reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.reducedMotion = this.reducedMotionQuery.matches;
    this._onReducedMotionChange = (e) => {
      this.reducedMotion = e.matches;
    };
    this.reducedMotionQuery.addEventListener("change", this._onReducedMotionChange);

    this.image = null;
    this.settings = {
      eyes: [],
      face: { x: 0.5, y: 0.42, w: 0.18, h: 0.28 },
      body: [],
      hand: [],
      fingers: [],
      estimated: true,
    };

    this.cells = [];
    this.grid = [];
    this.eyes = [];
    this.cols = 0;
    this.rows = 0;
    this.cellW = 0;
    this.cellH = 0;
    this.offsetX = 0;
    this.offsetY = 0;
    this.stage = { x: 0, y: 0, w: 0, h: 0 };
    this.bg = { cols: 0, rows: 0, w: 0, h: 0, skip: null };
    this.mouseRadius = 180;
    this.grain = null;
    this.startTime = performance.now();

    this.mouse = { x: 0, y: 0, sx: 0, sy: 0, active: false, presence: 0 };
    this.gaze = { x: 0, y: 0 };
    this.ripples = [];
    this.calib = null; // null | { pts: Array<[number, number]>, done?: boolean }

    this.dust = Array.from({ length: 90 }, () => ({
      x: Math.random(),
      y: Math.random(),
      s: 0.2 + Math.random() * 0.8,
      p: Math.random() * 6.283,
    }));

    this.bloomCanvas = document.createElement("canvas");
    this.bloomCtx = this.bloomCanvas.getContext("2d");

    this._rafId = null;
    this._resizeTimer = null;
    this._bindEvents();
    this.resizeOnly();
    this._startLoop();
  }

  _bindEvents() {
    this._onPointerMove = (e) => this._setMouse(e.clientX, e.clientY);
    this._onPointerLeave = () => {
      this.mouse.active = false;
    };
    this._onBlur = () => {
      this.mouse.active = false;
    };
    this._onPointerDown = (e) => {
      if (e.target.closest && e.target.closest("[data-ui-interactive]")) return;
      if (this.calib && !this.calib.done) {
        this._handleCalibClick(e.clientX, e.clientY);
        return;
      }
      this._setMouse(e.clientX, e.clientY);
      this.triggerRipple(e.clientX, e.clientY);
    };
    this._onResize = () => {
      clearTimeout(this._resizeTimer);
      this._resizeTimer = setTimeout(() => this.build(), 140);
    };

    window.addEventListener("pointermove", this._onPointerMove);
    document.addEventListener("pointerleave", this._onPointerLeave);
    window.addEventListener("blur", this._onBlur);
    window.addEventListener("pointerdown", this._onPointerDown);
    window.addEventListener("resize", this._onResize);
  }

  destroy() {
    if (this._rafId) cancelAnimationFrame(this._rafId);
    clearTimeout(this._resizeTimer);
    window.removeEventListener("pointermove", this._onPointerMove);
    document.removeEventListener("pointerleave", this._onPointerLeave);
    window.removeEventListener("blur", this._onBlur);
    window.removeEventListener("pointerdown", this._onPointerDown);
    window.removeEventListener("resize", this._onResize);
    this.reducedMotionQuery.removeEventListener("change", this._onReducedMotionChange);
  }

  _setMouse(x, y) {
    if (!this.mouse.active && this.mouse.presence < 0.05) {
      this.mouse.sx = x;
      this.mouse.sy = y;
    }
    this.mouse.x = x;
    this.mouse.y = y;
    this.mouse.active = true;
  }

  triggerRipple(x, y) {
    this.ripples.push({
      x,
      y,
      t: (performance.now() - this.startTime) / 1000,
    });
  }

  setImage(image, newSettings = null) {
    this.image = image;
    this.framing = { zoom: 1, panX: 0, panY: 0 };
    if (newSettings) {
      this.baseSettings = {
        eyes: [],
        face: { x: 0.5, y: 0.42, w: 0.18, h: 0.28 },
        faces: [],
        body: [],
        hand: [],
        fingers: [],
        ...newSettings,
      };
      this.settings = this._mapSettingsToFraming(this.baseSettings);
    }
    this.calib = null;
    this.onCalibrationUpdate({ active: false, step: 0 });
    this.ripples.length = 0;
    this.startTime = performance.now();
    this.build();
  }

  _mapSettingsToFraming(base) {
    const { zoom, panX, panY } = this.framing;
    const mapPt = (x, y) => [
      (x - 0.5) * zoom + 0.5 + panX,
      (y - 0.5) * zoom + 0.5 + panY,
    ];
    const [fx, fy] = mapPt(base.face.x, base.face.y);
    return {
      ...base,
      face: {
        x: fx,
        y: fy,
        w: base.face.w * zoom,
        h: base.face.h * zoom,
      },
      faces: (base.faces || []).map((f) => {
        const [x, y] = mapPt(f.x, f.y);
        return { x, y };
      }),
      eyes: (base.eyes || []).map((e) => {
        const [x, y] = mapPt(e.x, e.y);
        return { x, y, w: e.w * zoom, h: e.h * zoom };
      }),
    };
  }

  setFraming({ zoom, panX, panY }, rebuild = true) {
    const nextZoom = clamp(Number(zoom ?? this.framing.zoom), 1, 3.0);
    const maxPan = Math.max(0.15, (nextZoom - 1) * 0.5 + 0.25);
    this.framing = {
      zoom: nextZoom,
      panX: clamp(Number(panX ?? this.framing.panX), -maxPan, maxPan),
      panY: clamp(Number(panY ?? this.framing.panY), -maxPan, maxPan),
    };
    if (this.baseSettings) {
      this.settings = this._mapSettingsToFraming(this.baseSettings);
    }
    if (rebuild && this.image) {
      this.build();
    }
  }

  autoCenterFace() {
    if (!this.baseSettings) return this.framing;
    const target = this.baseSettings.face || { x: 0.5, y: 0.42, w: 0.18, h: 0.24 };
    const faces = this.baseSettings.faces || [];
    let cx = target.x;
    let cy = target.y;
    let zoom = 1.65;
    if (faces.length >= 2) {
      cx = (faces[0].x + faces[1].x) * 0.5;
      cy = (faces[0].y + faces[1].y) * 0.5;
      const spread = Math.hypot(faces[0].x - faces[1].x, faces[0].y - faces[1].y);
      zoom = clamp(0.65 / Math.max(0.24, spread + 0.22), 1.2, 2.0);
    }
    const panX = (0.5 - cx) * zoom;
    const panY = (0.42 - cy) * zoom;
    this.setFraming({ zoom, panX, panY }, true);
    return { ...this.framing };
  }

  setTheme(theme) {
    this.theme = theme === "paper" ? "paper" : "dark";
    this._applyTheme();
  }

  setDensity(density) {
    const next = clamp(Number(density) || 88, 1, 100);
    if (Math.abs(next - this.density) < 0.5) return;
    this.density = next;
    if (this.image) this.build();
  }

  setIntensity(intensity) {
    this.intensity = clamp(Number(intensity), 0, 1.5);
  }

  setPortraitFocus(focus) {
    this.portraitFocus = clamp(Number(focus), 0, 1);
    if (this.cells.length) this._applyTheme();
  }

  setFaceDetail(level) {
    if (this.faceDetail === level) return;
    this.faceDetail = level;
    if (this.image) this.build();
  }

  setContrast(contrast) {
    this.contrast = clamp(Number(contrast), 0.5, 1.8);
    if (this.cells.length) this._applyTheme();
  }

  setBrightness(brightness) {
    this.brightness = clamp(Number(brightness), 0.5, 1.8);
    if (this.cells.length) this._applyTheme();
  }

  drawFramedImage(targetCtx, x, y, w, h) {
    if (!this.image) return;
    const { zoom, panX, panY } = this.framing;
    targetCtx.save();
    targetCtx.beginPath();
    targetCtx.rect(x, y, w, h);
    targetCtx.clip();
    const dw = w * zoom;
    const dh = h * zoom;
    const dx = x + (w - dw) * 0.5 + panX * w;
    const dy = y + (h - dh) * 0.5 + panY * h;
    targetCtx.imageSmoothingQuality = "high";
    targetCtx.drawImage(this.image, dx, dy, dw, dh);
    targetCtx.restore();
  }

  setWind(wind) {
    this.wind = {
      x: clamp(Number(wind?.x ?? 1), -2, 2),
      y: clamp(Number(wind?.y ?? 0), -2, 2),
    };
  }

  setDebug(enabled) {
    this.debug = Boolean(enabled);
  }

  replay() {
    this.calib = null;
    this.onCalibrationUpdate({ active: false, step: 0 });
    this.startTime = performance.now();
  }

  startCalibration() {
    if (!this.image) return;
    this.calib = { pts: [] };
    // Freeze camera reveal immediately so clicks map 1:1 to portrait coordinates
    this.startTime = performance.now() - 60000;
    this.onCalibrationUpdate({ active: true, step: 1, total: 3 });
  }

  cancelCalibration() {
    if (!this.calib) return;
    this.calib = null;
    this.onCalibrationUpdate({ active: false, step: 0 });
  }

  _handleCalibClick(x, y) {
    if (!this.calib || !this.image) return;
    const nx = (x - this.offsetX) / (this.cols * this.cellW);
    const ny = (y - this.offsetY) / (this.rows * this.cellH);
    this.calib.pts.push([clamp(nx, 0.01, 0.99), clamp(ny, 0.01, 0.99)]);

    const count = this.calib.pts.length;
    if (count < 3) {
      this.onCalibrationUpdate({ active: true, step: count + 1, total: 3 });
      return;
    }

    const [leftEye, rightEye, chin] = this.calib.pts;
    const aspect = this.image.width / Math.max(1, this.image.height);
    const geom = computeCalibrationGeometry(leftEye, rightEye, chin, aspect);

    // Store calibrated geometry in unframed base photo coordinates as well
    const { zoom, panX, panY } = this.framing;
    const unmapPt = (x, y) => [
      clamp((x - 0.5 - panX) / zoom + 0.5, 0.01, 0.99),
      clamp((y - 0.5 - panY) / zoom + 0.5, 0.01, 0.99),
    ];
    if (this.baseSettings) {
      const [bfx, bfy] = unmapPt(geom.face.x, geom.face.y);
      this.baseSettings = {
        ...this.baseSettings,
        eyes: geom.eyes.map((e) => {
          const [bx, by] = unmapPt(e.x, e.y);
          return { x: bx, y: by, w: e.w / zoom, h: e.h / zoom };
        }),
        face: { x: bfx, y: bfy, w: geom.face.w / zoom, h: geom.face.h / zoom },
        estimated: false,
      };
    }

    this.settings = {
      ...this.settings,
      eyes: geom.eyes,
      face: geom.face,
      estimated: false,
    };
    this.calib = null;
    this.build();
    this.onCalibrationUpdate({ active: false, step: 3, completed: true, geometry: geom });
  }

  exportPNG() {
    if (!this.image) return null;
    const prevDebug = this.debug;
    if (prevDebug) {
      this.debug = false;
      this._renderFrame(performance.now());
    }
    const dpr = this.canvas.width / Math.max(1, window.innerWidth);
    const out = document.createElement("canvas");
    out.width = Math.round(this.stage.w * dpr);
    out.height = Math.round(this.stage.h * dpr);
    out
      .getContext("2d")
      .drawImage(
        this.canvas,
        this.stage.x * dpr,
        this.stage.y * dpr,
        out.width,
        out.height,
        0,
        0,
        out.width,
        out.height
      );
    if (prevDebug) {
      this.debug = true;
    }
    return out.toDataURL("image/png");
  }

  resizeOnly() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = window.innerWidth;
    const H = window.innerHeight;
    this.canvas.width = W * dpr;
    this.canvas.height = H * dpr;
    this.canvas.style.width = `${W}px`;
    this.canvas.style.height = `${H}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.stage = { x: 0, y: 0, w: W, h: H };
  }

  build() {
    this.resizeOnly();
    if (!this.image) {
      this.cells = [];
      this.grid = [];
      this._buildGrain();
      return;
    }

    const W = window.innerWidth;
    const H = window.innerHeight;
    const { charSize, maxRows } = mapDensityToGridParams(this.density);
    const responsiveCharSize = W < H ? charSize * 0.82 : charSize;
    const imgAspect = this.image.width / Math.max(1, this.image.height);
    const charAspect = this.charAspect;

    const portraitH =
      W >= H
        ? this.stage.h * (imgAspect > 1 ? 0.96 : 1.06)
        : Math.min(this.stage.h * 0.88, (this.stage.w * 0.96) / imgAspect);

    this.rows = clamp(Math.round(portraitH / responsiveCharSize), 44, maxRows);
    this.cols = Math.max(24, Math.round((this.rows * imgAspect) / charAspect));
    this.cellH = portraitH / this.rows;
    this.cellW = this.cellH * charAspect;
    this.offsetX = this.stage.x + (this.stage.w - this.cols * this.cellW) / 2;
    this.offsetY =
      W >= H
        ? this.stage.y + this.stage.h * 0.04
        : this.stage.y + (this.stage.h - this.rows * this.cellH) / 2;
    this.mouseRadius = Math.max(100, this.stage.h * 0.16);

    const { cols, rows } = this;
    const detailCfg = getFaceDetailConfig(this.faceDetail);

    // 2x supersampled framed image sampling for sharper eyes, glasses, and lip contours
    const sw = cols * 2;
    const sh = rows * 2;
    const off2 = document.createElement("canvas");
    off2.width = sw;
    off2.height = sh;
    const octx2 = off2.getContext("2d", { willReadFrequently: true });
    this.drawFramedImage(octx2, 0, 0, sw, sh);
    const px2 = octx2.getImageData(0, 0, sw, sh).data;

    // Average 2x2 sub-samples into cell RGB + luminance + sub-cell contrast preservation
    const px = new Uint8ClampedArray(cols * rows * 4);
    const lumBuf = new Float32Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let sumA = 0;
        let minL = 1;
        let maxL = 0;
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            const j = ((r * 2 + dy) * sw + (c * 2 + dx)) * 4;
            const r0 = px2[j];
            const g0 = px2[j + 1];
            const b0 = px2[j + 2];
            const a0 = px2[j + 3];
            sumR += r0;
            sumG += g0;
            sumB += b0;
            sumA += a0;
            const l0 = (0.299 * r0 + 0.587 * g0 + 0.114 * b0) / 255;
            if (l0 < minL) minL = l0;
            if (l0 > maxL) maxL = l0;
          }
        }
        const idx = r * cols + c;
        const oi = idx * 4;
        px[oi] = (sumR * 0.25) | 0;
        px[oi + 1] = (sumG * 0.25) | 0;
        px[oi + 2] = (sumB * 0.25) | 0;
        px[oi + 3] = (sumA * 0.25) | 0;
        const meanL = (0.299 * px[oi] + 0.587 * px[oi + 1] + 0.114 * px[oi + 2]) / 255;
        // Preserve tiny dark pupils/eyelashes against bright sclera when 2x2 spans an edge
        lumBuf[idx] = maxL - minL > 0.22 && meanL < 0.55 ? minL * 0.55 + meanL * 0.45 : meanL;
      }
    }

    const lumAt = (c, r) => {
      const cc = clamp(c, 0, cols - 1);
      const rr = clamp(r, 0, rows - 1);
      return lumBuf[rr * cols + cc];
    };

    const localStats = (c, r) => {
      let sum = 0;
      let sumSq = 0;
      let n = 0;
      for (let y = r - 2; y <= r + 2; y++) {
        for (let x = c - 3; x <= c + 3; x++) {
          const v = lumAt(x, y);
          sum += v;
          sumSq += v * v;
          n++;
        }
      }
      const mean = sum / n;
      const std = Math.sqrt(Math.max(0, sumSq / n - mean * mean));
      return { mean, std };
    };

    // Border-connected white/transparent background flood-fill
    const isBackdrop = (c, r) => {
      const j = (r * cols + c) * 4;
      if (px[j + 3] < 200) return true;
      const rCh = px[j];
      const gCh = px[j + 1];
      const bCh = px[j + 2];
      const sat = Math.max(rCh, gCh, bCh) - Math.min(rCh, gCh, bCh);
      return lumBuf[r * cols + c] > 0.8 && sat < 30;
    };

    const bgMask = new Uint8Array(cols * rows);
    const stack = [];
    for (let c = 0; c < cols; c++) stack.push(c, 0, c, rows - 1);
    for (let r = 0; r < rows; r++) stack.push(0, r, cols - 1, r);

    while (stack.length) {
      const r = stack.pop();
      const c = stack.pop();
      if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
      const idx = r * cols + c;
      if (bgMask[idx] || !isBackdrop(c, r)) continue;
      bgMask[idx] = 1;
      stack.push(c + 1, r, c - 1, r, c, r + 1, c, r - 1);
    }

    const bgAt = (c, r) =>
      c < 0 || r < 0 || c >= cols || r >= rows ? r < rows : bgMask[r * cols + c];

    const face = this.settings.face || { x: 0.5, y: 0.42, w: 0.18, h: 0.28 };
    const fcx = face.x * cols;
    const fcy = face.y * rows;
    const faceCenters =
      this.settings.faces && this.settings.faces.length
        ? this.settings.faces
        : [{ x: face.x, y: face.y }];
    let minFx = 1;
    let maxFx = 0;
    let minFy = 1;
    let maxFy = 0;
    for (const fc of faceCenters) {
      if (fc.x < minFx) minFx = fc.x;
      if (fc.x > maxFx) maxFx = fc.x;
      if (fc.y < minFy) minFy = fc.y;
      if (fc.y > maxFy) maxFy = fc.y;
    }
    const groupCx = ((minFx + maxFx) * 0.5) * cols;
    const groupCy = ((minFy + maxFy) * 0.5) * rows;
    const groupRx = Math.max(face.w * cols * 1.25, ((maxFx - minFx) * 0.5 + face.w * 1.1) * cols);
    const groupRy = Math.max(face.h * rows * 1.25, ((maxFy - minFy) * 0.5 + face.h * 1.1) * rows);
    const hand = this.settings.hand && this.settings.hand.length > 2 ? this.settings.hand : null;

    this.cells = [];
    this.grid = Array.from({ length: rows }, () => new Array(cols).fill(null));

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        // Skip background + 1-cell halo trim
        if (
          bgAt(c, r) ||
          bgAt(c - 1, r) ||
          bgAt(c + 1, r) ||
          bgAt(c, r - 1) ||
          bgAt(c, r + 1)
        ) {
          continue;
        }
        const i = (r * cols + c) * 4;
        const R = px[i];
        const G = px[i + 1];
        const B = px[i + 2];

        const base = lumBuf[r * cols + c];
        const { mean, std } = localStats(c, r);
        const detail = base - mean;

        // Sobel gradient (gx, gy) for facial contour & edge preservation
        const gx =
          (lumAt(c + 1, r - 1) + 2 * lumAt(c + 1, r) + lumAt(c + 1, r + 1) -
            (lumAt(c - 1, r - 1) + 2 * lumAt(c - 1, r) + lumAt(c - 1, r + 1))) *
          0.25;
        const gy =
          (lumAt(c - 1, r + 1) + 2 * lumAt(c, r + 1) + lumAt(c + 1, r + 1) -
            (lumAt(c - 1, r - 1) + 2 * lumAt(c, r - 1) + lumAt(c + 1, r - 1))) *
          0.25;
        const edgeMag = Math.hypot(gx, gy);

        let minFaceDist = 1e9;
        for (const fc of faceCenters) {
          const dx = (c - fc.x * cols) / (face.w * cols);
          const dy = (r - fc.y * rows) / (face.h * rows);
          const d = Math.hypot(dx, dy);
          if (d < minFaceDist) minFaceDist = d;
        }
        const gdx = (c - groupCx) / groupRx;
        const gdy = (r - groupCy) / groupRy;
        const minFocusDist = Math.hypot(gdx * 0.85, gdy > 0 ? gdy * 0.45 : gdy);
        const inFace = minFaceDist <= 1.25;
        const fd = minFaceDist;

        // Adaptive detail gain: stronger local feature clarity inside face/eyes, gentler elsewhere
        const faceWeight = inFace ? 1 : 0.6;
        const localStretch =
          inFace && std > 0.03 ? ((base - mean) / Math.max(0.12, std)) * 0.08 * detailCfg.localGain : 0;
        const sharpened = clamp(
          base + detail * detailCfg.detailGain * faceWeight + localStretch,
          0.001,
          1
        );
        const lum = clamp(Math.pow(sharpened, detailCfg.gamma), 0, 1);

        const onBody = (this.settings.body || []).some((poly) =>
          pointInPoly(c / cols, r / rows, poly)
        );
        const hair =
          fd > 1 && lum < 0.34 && !onBody
            ? clamp((fd - 1) * 1.4, 0, 1) * smooth(fcy - face.h * rows, rows * 0.72, r)
            : 0;

        const cell = {
          c,
          r,
          R,
          G,
          B,
          lum,
          std,
          gx,
          gy,
          edgeMag,
          inFace,
          hair,
          fd,
          focusDist: minFocusDist,
          hand: hand ? pointInPoly(c / cols, r / rows, hand) : false,
          body: r / rows,
          delay: 0.15 + clamp(fd / 3.2, 0, 1) * (REVEAL_SECONDS - 0.9) + hash(c, r) * 0.4,
          seed: hash(r, c, 7),
        };

        if (cell.hair) {
          const strand = Math.floor((c + Math.sin(r * 0.08) * 2.5) / 1.5);
          cell.strand = strand;
          cell.sPhase = hash(strand, 1) * 6.283;
          cell.sSpeed = 0.6 + hash(strand, 2) * 0.8;
          cell.windSide = smooth(face.x - 0.05, face.x + 0.3, c / cols);
        }

        this.cells.push(cell);
        this.grid[r][c] = cell;
      }
    }

    // Backdrop ASCII fog grid
    this.bg.h = this.cellH * 2;
    this.bg.w = this.bg.h * this.charAspect;
    this.bg.cols = Math.ceil(this.stage.w / this.bg.w);
    this.bg.rows = Math.ceil(this.stage.h / this.bg.h);
    this.bg.skip = new Uint8Array(this.bg.cols * this.bg.rows);

    for (let r = 0; r < this.bg.rows; r++) {
      for (let c = 0; c < this.bg.cols; c++) {
        const gc = Math.floor((this.stage.x + (c + 0.5) * this.bg.w - this.offsetX) / this.cellW);
        const gr = Math.floor((this.stage.y + (r + 0.5) * this.bg.h - this.offsetY) / this.cellH);
        if (this.grid[gr] && this.grid[gr][gc]) {
          this.bg.skip[r * this.bg.cols + c] = 1;
        }
      }
    }

    // Stretch luminance primarily around detected face/subject regions so bright
    // windows or background highlights don't crush facial midtones.
    if (this.cells.length > 0) {
      const subjectCells = this.cells.filter((k) => k.fd <= 2.3);
      const sample = subjectCells.length >= 80 ? subjectCells : this.cells;
      const sorted = sample.map((k) => k.lum).sort((a, b) => a - b);
      const lo = sorted[Math.floor(sorted.length * 0.02)] || 0;
      const hi = sorted[Math.floor(sorted.length * 0.98)] || 1;
      const span = Math.max(0.18, hi - lo);
      for (const k of this.cells) {
        if (!k.hand) k.lum = clamp((k.lum - lo) / span, 0, 1);
      }
    }

    // BFS distance feathering (~58px soft edge so portrait melts into backdrop)
    const FEATHER = Math.max(3, Math.round(58 / Math.max(1, this.cellH)));
    const dist = new Float32Array(cols * rows).fill(FEATHER);
    const queue = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (bgMask[i]) {
          dist[i] = 0;
          queue.push(i);
        } else {
          const edge = Math.min(c + 1, cols - c, r + 1, rows - r);
          if (edge < FEATHER) {
            dist[i] = edge;
            queue.push(i);
          }
        }
      }
    }

    for (let q = 0; q < queue.length; q++) {
      const i = queue[q];
      const c = i % cols;
      const r = (i / cols) | 0;
      const d = dist[i] + 1;
      if (d >= FEATHER) continue;
      if (c > 0 && dist[i - 1] > d) {
        dist[i - 1] = d;
        queue.push(i - 1);
      }
      if (c < cols - 1 && dist[i + 1] > d) {
        dist[i + 1] = d;
        queue.push(i + 1);
      }
      if (r > 0 && dist[i - cols] > d) {
        dist[i - cols] = d;
        queue.push(i - cols);
      }
      if (r < rows - 1 && dist[i + cols] > d) {
        dist[i + cols] = d;
        queue.push(i + cols);
      }
    }

    for (const k of this.cells) {
      const f = smooth(0, FEATHER, dist[k.r * cols + k.c]);
      k.fade = f;
      if (k.hair) {
        const loose = f < 0.9;
        const active = hash(k.strand, 4) > 0.74 || (loose && hash(k.strand, 5) > 0.38);
        k.sAmp = active ? (0.6 + hash(k.strand, 3) * 0.9) * (0.3 + 0.7 * k.windSide) : 0.08;
      }
    }

    this._addFlyaways();
    this._applyTheme();
    this._buildEyes();
    this.onStatsUpdate({
      cols: this.cols,
      rows: this.rows,
      charCount: this.cells.length,
    });
  }

  _addFlyaways() {
    const SUB = 4;
    const w = this.cols * SUB;
    const h = this.rows * SUB;
    const hi = document.createElement("canvas");
    hi.width = w;
    hi.height = h;
    const hctx = hi.getContext("2d", { willReadFrequently: true });
    this.drawFramedImage(hctx, 0, 0, w, h);
    const d = hctx.getImageData(0, 0, w, h).data;
    const dark = new Uint8Array(w * h);

    for (let i = 0; i < w * h; i++) {
      const j = i * 4;
      if (d[j + 3] < 128) continue;
      if ((0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]) / 255 < 0.8) {
        dark[i] = 1;
      }
    }

    const face = this.settings.face || { x: 0.5 };
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        if (this.grid[r][c]) continue;
        let touching = false;
        for (let y = r - 1; y <= r + 1 && !touching; y++) {
          for (let x = c - 1; x <= c + 1; x++) {
            if (this.grid[y]?.[x]) {
              touching = true;
              break;
            }
          }
        }
        if (touching) continue;

        let n = 0;
        let R = 0;
        let G = 0;
        let B = 0;
        for (let y = r * SUB; y < (r + 1) * SUB; y++) {
          for (let x = c * SUB; x < (c + 1) * SUB; x++) {
            const idx = y * w + x;
            if (dark[idx]) {
              n++;
              R += d[idx * 4];
              G += d[idx * 4 + 1];
              B += d[idx * 4 + 2];
            }
          }
        }
        const cover = n / (SUB * SUB);
        if (cover < 0.06 || cover > 0.55) continue;

        let m = 0;
        let sx = 0;
        let sy = 0;
        let sxx = 0;
        let syy = 0;
        let sxy = 0;
        for (let y = (r - 1) * SUB; y < (r + 2) * SUB; y++) {
          for (let x = (c - 1) * SUB; x < (c + 2) * SUB; x++) {
            if (x < 0 || y < 0 || x >= w || y >= h || !dark[y * w + x]) continue;
            const X = x * this.charAspect;
            const Y = y;
            m++;
            sx += X;
            sy += Y;
            sxx += X * X;
            syy += Y * Y;
            sxy += X * Y;
          }
        }
        if (m === 0) continue;

        const mx = sx / m;
        const my = sy / m;
        const cxx = sxx / m - mx * mx;
        const cyy = syy / m - my * my;
        const cxy = sxy / m - mx * my;
        const angle = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
        const spread = Math.sqrt((cxx - cyy) ** 2 + 4 * cxy * cxy) / (cxx + cyy + 1e-6);

        let ch = "~";
        if (spread > 0.35) {
          const a = ((angle % Math.PI) + Math.PI) % Math.PI;
          ch =
            a < Math.PI / 8 || a > (7 * Math.PI) / 8
              ? "-"
              : a < (3 * Math.PI) / 8
                ? "\\"
                : a < (5 * Math.PI) / 8
                  ? "|"
                  : "/";
        }

        const strand = Math.floor((c + Math.sin(r * 0.08) * 2.5) / 1.5);
        this.cells.push({
          c,
          r,
          R: R / n,
          G: G / n,
          B: B / n,
          lum: 0.3,
          wisp: ch,
          fade: clamp(cover * 2.2, 0.25, 0.85),
          hair: 1,
          fd: 1.6,
          strand,
          body: r / this.rows,
          sPhase: hash(strand, 1) * 6.283,
          sSpeed: 0.6 + hash(strand, 2) * 0.8,
          sAmp:
            (0.7 + hash(strand, 3) * 0.8) *
            (0.4 + 0.6 * smooth(face.x - 0.05, face.x + 0.3, c / this.cols)),
          delay: 0.35 + (REVEAL_SECONDS - 1.2) + hash(c, r) * 0.55,
          seed: hash(r, c, 7),
        });
      }
    }
  }

  _applyTheme() {
    document.body.dataset.theme = this.theme;
    const dark = this.theme === "dark";
    const detailCfg = getFaceDetailConfig(this.faceDetail);

    for (const cell of this.cells) {
      const { lum, R, G, B } = cell;
      const focusD = cell.focusDist ?? cell.fd ?? 1;
      const fdVal = cell.fd ?? 1;
      const focusWeight =
        this.portraitFocus > 0
          ? 1 - this.portraitFocus * 0.78 * smooth(1.15, 3.2, focusD)
          : 1;
      cell.renderAlpha = cell.fade * (0.32 + 0.68 * focusWeight);

      // Apply user Brightness & Contrast controls cleanly
      const tonedLum = applyToneAdjust(lum, this.brightness, this.contrast);
      const n = clamp(((dark ? tonedLum : 1 - tonedLum) - 0.02) / 0.94, 0, 1);
      const inkFloor = cell.inFace ? 0.24 : 0.2;
      const ink =
        (inkFloor + (1 - inkFloor) * Math.pow(n, 0.8)) *
        (0.55 + 0.45 * cell.fade) *
        (0.45 + 0.55 * focusWeight);
      cell.ink = ink;

      // Adaptive character selection:
      // 1. Face & eyes: balanced photographic ramp + crisp contour glyphs only on sharp high-contrast edges
      // 2. Hair: strand ramp + directional flow glyphs
      // 3. Distant background: sparser lighter ramp so faces remain the visual focal point
      if (cell.wisp) {
        cell.ch = cell.wisp;
      } else if (cell.inFace) {
        const edgeThresh = 0.32 - detailCfg.edgeWeight * 0.13;
        const contour =
          detailCfg.edgeWeight > 0.15 &&
          (cell.edgeMag || 0) > edgeThresh &&
          (cell.std || 0) > 0.075 &&
          tonedLum < 0.64
            ? pickContourGlyph(cell.gx, cell.gy, edgeThresh)
            : null;
        cell.ch =
          contour ||
          FACE_RAMP[clamp(Math.round(ink * (FACE_RAMP.length - 1)), 0, FACE_RAMP.length - 1)];
      } else if (cell.hair) {
        const hairStroke =
          (cell.edgeMag || 0) > 0.26 ? pickContourGlyph(cell.gx, cell.gy, 0.26) : null;
        cell.ch =
          hairStroke ||
          HAIR_RAMP[clamp(Math.round(ink * (HAIR_RAMP.length - 1)), 0, HAIR_RAMP.length - 1)];
      } else if (fdVal > 1.65) {
        cell.ch =
          SPARSE_RAMP[clamp(Math.round(ink * (SPARSE_RAMP.length - 1)), 0, SPARSE_RAMP.length - 1)];
      } else {
        cell.ch =
          FACE_RAMP[clamp(Math.round(ink * (FACE_RAMP.length - 1)), 0, FACE_RAMP.length - 1)];
      }

      const grey = (R + G + B) / 3;
      const sat = 1.14;
      let r = grey + (R - grey) * sat;
      let g = grey + (G - grey) * sat;
      let b = grey + (B - grey) * sat;
      const m = Math.max(r, g, b, 1);

      if (dark) {
        const brightBoost = clamp(0.85 + (this.brightness - 1) * 0.4, 0.55, 1.35);
        const value = clamp((175 + ink * 80) * brightBoost, 45, 255) * (0.45 + 0.55 * focusWeight);
        const hiLift = Math.max(0, ink - 0.62) * 0.34 * focusWeight;
        r = clamp((r / m) * value * (1 - hiLift) + 255 * hiLift, 0, 255) | 0;
        g = clamp((g / m) * value * (1 - hiLift) + 255 * hiLift, 0, 255) | 0;
        b = clamp((b / m) * value * (1 - hiLift) + 255 * hiLift, 0, 255) | 0;
      } else {
        const value = clamp((132 - ink * 122) / clamp(this.brightness, 0.65, 1.5), 0, 220);
        r = clamp((r / m) * value, 0, 255) | 0;
        g = clamp((g / m) * value, 0, 255) | 0;
        b = clamp((b / m) * value, 0, 255) | 0;
      }
      cell.color = `rgb(${r},${g},${b})`;
    }

    this._buildGrain();
  }

  _buildGrain() {
    const grainCanvas = document.createElement("canvas");
    grainCanvas.width = 160;
    grainCanvas.height = 160;
    const gctx = grainCanvas.getContext("2d");
    const img = gctx.createImageData(160, 160);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    gctx.putImageData(img, 0, 0);
    this.grain = this.ctx.createPattern(grainCanvas, "repeat");
  }

  _buildEyes() {
    this.eyes = (this.settings.eyes || []).map((e) => {
      const cx = e.x * this.cols;
      const cy = e.y * this.rows;
      const rx = (e.w * this.cols) / 2;
      const ry = Math.max((e.h * this.rows) / 2, 1.5);
      const list = [];

      for (let r = Math.floor(cy - ry); r <= Math.ceil(cy + ry); r++) {
        for (let c = Math.floor(cx - rx); c <= Math.ceil(cx + rx); c++) {
          const cell = this.grid[r] && this.grid[r][c];
          if (!cell) continue;
          const u = (c - cx) / rx;
          const v = (r - cy) / ry;
          if (u * u + v * v <= 1) {
            cell.eye = { u, v };
            list.push(cell);
          }
        }
      }

      const lid =
        this.grid[Math.round(cy - ry - 1.5)]?.[Math.round(cx)] ||
        list[0] || { ch: ":", color: this.theme === "dark" ? "#d9a98c" : "#553e32" };
      for (const cell of list) {
        cell.eye.lid = lid;
      }
      return { cells: list, cx, cy, rx, ry };
    });
  }

  _blinkAmount(t) {
    const period = 4.2;
    const n = Math.floor(t / period);
    const local = t - n * period - hash(n, 3) * 1.5;
    const one = (x) => (x > 0 && x < 0.22 ? Math.sin((x / 0.22) * Math.PI) : 0);
    return Math.max(one(local), hash(n, 9) > 0.7 ? one(local - 0.3) : 0);
  }

  _startLoop() {
    const tick = (now) => {
      this._renderFrame(now);
      this._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  _renderFrame(now) {
    const ctx = this.ctx;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const t = (now - this.startTime) / 1000;
    const baseMotion = this.reducedMotion ? 0.15 : 1;
    const motion = this.calib && !this.calib.done ? 0 : baseMotion * this.intensity;
    const dark = this.theme === "dark";
    const S = this.stage;

    ctx.fillStyle = dark ? "#050506" : "#f3f2ee";
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.beginPath();
    ctx.rect(S.x, S.y, S.w, S.h);
    ctx.clip();

    if (!this.cells.length) {
      // Ambient idle backdrop on upload welcome screen
      this._drawAmbientWelcomeBackdrop(t, dark ? baseMotion * 0.6 : baseMotion * 0.6, dark);
      ctx.restore();
      return;
    }

    // Smooth mouse glide
    this.mouse.sx += (this.mouse.x - this.mouse.sx) * 0.14;
    this.mouse.sy += (this.mouse.y - this.mouse.sy) * 0.14;
    this.mouse.presence += ((this.mouse.active ? 1 : 0) - this.mouse.presence) * 0.06;

    this._drawBackdrop(t, motion, dark);

    // Camera reveal pull-back + organic drift
    const face = this.settings.face || { x: 0.5, y: 0.42 };
    const eyeY = this.eyes.length ? this.eyes[0].cy / this.rows : face.y;
    const intro = this.reducedMotion ? 1 : easeOut(t / (REVEAL_SECONDS + 1.6));
    const fx = this.offsetX + face.x * this.cols * this.cellW;
    const fy = this.offsetY + (eyeY + (face.y - eyeY) * intro) * this.rows * this.cellH;
    const zoom =
      (1 + (1 - intro) * 0.9 * Math.min(1, motion)) *
      (1 +
        motion *
          0.045 *
          smooth(REVEAL_SECONDS, REVEAL_SECONDS + 5, t) *
          (0.5 - 0.5 * Math.cos(t * 0.14)));
    const driftX = Math.sin(t * 0.21) * 7.5 * motion;
    const driftY = Math.cos(t * 0.17) * 4.8 * motion;
    const breathe = Math.sin(t * 1.25) * motion;

    ctx.save();
    ctx.translate(fx + driftX, fy + driftY);
    ctx.scale(zoom, zoom);
    ctx.translate(-fx, -fy);

    const toWorld = (sx, sy) => [(sx - fx - driftX) / zoom + fx, (sy - fy - driftY) / zoom + fy];
    const [mx, my] = toWorld(this.mouse.sx, this.mouse.sy);
    const R = this.mouseRadius / zoom;
    const pres = this.mouse.presence;

    // Soft spotlight under cursor
    if (pres > 0.01) {
      const spot = ctx.createRadialGradient(mx, my, 0, mx, my, R * 1.35);
      spot.addColorStop(0, dark ? `rgba(255,255,255,${0.12 * pres})` : `rgba(255,255,255,${0.48 * pres})`);
      spot.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = spot;
      ctx.fillRect(mx - R * 1.35, my - R * 1.35, R * 2.7, R * 2.7);
    }

    // Gaze tracking + idle eye wander
    const eyeMidX =
      this.offsetX +
      (this.eyes.length ? this.eyes.reduce((s, e) => s + e.cx, 0) / this.eyes.length : this.cols * 0.5) *
        this.cellW;
    const eyeMidY = this.offsetY + (this.eyes.length ? this.eyes[0].cy : this.rows * 0.38) * this.cellH;
    const wanderX = Math.sin(t * 0.4) * 0.38 * Math.min(1, motion);
    const wanderY = Math.sin(t * 0.3) * 0.2 * Math.min(1, motion);
    const targetX = wanderX + (clamp((mx - eyeMidX) / 300, -1, 1) - wanderX) * pres;
    const targetY = wanderY + (clamp((my - eyeMidY) / 300, -1, 1) - wanderY) * pres;
    this.gaze.x += (targetX - this.gaze.x) * 0.08;
    this.gaze.y += (targetY - this.gaze.y) * 0.08;

    const blink = motion > 0.02 ? this._blinkAmount(t) : 0;
    const wind = this.wind;
    const chestX = this.offsetX + this.cols * this.cellW * 0.5;

    for (let i = this.ripples.length - 1; i >= 0; i--) {
      if (t - this.ripples[i].t > 2.5) this.ripples.splice(i, 1);
    }
    const rippleWorld = this.ripples.map((rp) => {
      const [rx, ry] = toWorld(rp.x, rp.y);
      return { x: rx, y: ry, age: t - rp.t };
    });

    ctx.font = `700 ${this.cellH * 1.15}px ${FONT}`;
    ctx.textBaseline = "top";

    let lastColor = "";
    let lastAlpha = -1;
    const glowing = [];
    const instantReveal = this.reducedMotion;
    const chinRow = clamp((face.y || 0.42) + (face.h || 0.24) * 0.96, 0.42, 0.88);

    for (let idx = 0; idx < this.cells.length; idx++) {
      const cell = this.cells[idx];
      const p = instantReveal ? 1 : (t - cell.delay) / 0.6;
      if (p <= 0) continue;

      let ch = cell.ch;
      let color = cell.color;
      let alpha = cell.renderAlpha ?? cell.fade;

      if (p < 1) {
        alpha *= p;
        ch = SCRAMBLE[Math.floor(t * 30 + cell.seed * 100) % SCRAMBLE.length];
      }

      let x = this.offsetX + cell.c * this.cellW;
      let y = this.offsetY + cell.r * this.cellH;
      let glow = 0;

      // Natural breathing anchored strictly below the chin so facial proportions never distort
      const lower = smooth(chinRow, 1, cell.body);
      y -= breathe * 2.8 * lower;
      x += (x - chestX) * 0.005 * breathe * lower + Math.sin(t * 0.55) * 1.4 * lower * motion;

      // Hair in the wind (never moves facial cells)
      if (cell.hair && !cell.inFace) {
        const w = cell.hair * motion * cell.sAmp;
        const sp = cell.sSpeed;
        const ph = cell.sPhase;
        const gust = Math.pow(0.5 + 0.5 * Math.sin(t * sp + ph - cell.r * 0.09), 2);
        const flutter = Math.sin(t * sp * 3.1 + cell.r * 0.35 + ph * 2) * 0.25;
        x += (wind.x * gust * 2.2 + flutter) * w * this.cellW;
        y += wind.y * gust * 2.2 * w * this.cellH * 0.55;
      }

      // Eyes: pupil gaze tracking + realistic blinking lid closure (kept compact inside iris)
      if (cell.eye && p >= 1) {
        const src =
          this.grid[cell.r - Math.round(this.gaze.y)]?.[cell.c - Math.round(this.gaze.x * 2)];
        if (src && src.eye && Math.abs(cell.eye.u) < 0.78 && Math.abs(cell.eye.v) < 0.78) {
          ch = src.ch;
          color = src.color;
        }
        const lidLine = -1 + 2.2 * blink;
        if (cell.eye.v < lidLine - 0.35) {
          ch = cell.eye.lid.ch;
          color = cell.eye.lid.color;
        } else if (cell.eye.v < lidLine + 0.35 && blink > 0.05) {
          ch = "-";
          color = dark ? "#2a2a2a" : "#111111";
        }
      }

      // Keep facial features stable under cursor/click waves while preserving luminous glow
      const waveDamp = cell.inFace ? 0.22 : 1;

      // Cursor water-like light ripples
      if (pres > 0.01) {
        const dx = x - mx;
        const dy = y - my;
        const d2 = dx * dx + dy * dy;
        if (d2 < R * R) {
          const d = Math.sqrt(d2) || 1;
          const f = Math.pow(1 - d2 / (R * R), 2) * pres;
          const wave = Math.sin(d * 0.09 - t * 6);
          const push = wave * f * 4.2 * motion * waveDamp;
          x += (dx / d) * push;
          y += (dy / d) * push;
          glow = Math.max(0, wave) * f * 0.58;
        }
      }

      // Click shockwave ripples
      for (let ri = 0; ri < rippleWorld.length; ri++) {
        const rp = rippleWorld[ri];
        const radius = rp.age * 420;
        const rdx = x - rp.x;
        const rdy = y - rp.y;
        const rd = Math.hypot(rdx, rdy);
        const band = 1 - Math.abs(rd - radius) / 52;
        if (band > 0) {
          const k = band * band * (1 - rp.age / 2.5);
          x += (rdx / (rd || 1)) * k * 9 * waveDamp;
          y += (rdy / (rd || 1)) * k * 9 * waveDamp;
          glow = Math.max(glow, k);
        }
      }

      // Subtle character shimmer
      if (p >= 1 && motion > 0.05 && hash(cell.c, cell.r, Math.floor(t * 4)) > 0.996) {
        glow = Math.max(glow, 0.6);
      }

      if (ch === " ") continue;
      if (color !== lastColor) {
        ctx.fillStyle = color;
        lastColor = color;
      }
      if (alpha !== lastAlpha) {
        ctx.globalAlpha = alpha;
        lastAlpha = alpha;
      }
      ctx.fillText(ch, x, y);
      if (glow > 0.03) {
        glowing.push(ch, x, y, glow * cell.fade);
      }
    }

    // Highlight overlay for glowing characters
    if (glowing.length) {
      ctx.fillStyle = dark ? "#ffffff" : "#000000";
      for (let i = 0; i < glowing.length; i += 4) {
        ctx.globalAlpha = Math.min(1, glowing[i + 3] * 0.8);
        ctx.fillText(glowing[i], glowing[i + 1], glowing[i + 2]);
      }
    }
    ctx.globalAlpha = 1;

    // Calibration / Debug landmark overlay
    if (this.debug || (this.calib && !this.calib.done)) {
      this._drawDebugOverlay(ctx);
    }

    ctx.restore();

    if (dark) this._drawBloom(W, H);
    this._drawLens(t, dark);
    ctx.restore();

    this.onRenderOverlay({
      offsetX: this.offsetX,
      offsetY: this.offsetY,
      width: this.cols * this.cellW,
      height: this.rows * this.cellH,
      fx,
      fy,
      zoom,
      driftX,
      driftY,
    });
  }

  _drawDebugOverlay(ctx) {
    ctx.save();
    ctx.globalAlpha = this.calib ? 0.55 : 0.35;
    this.drawFramedImage(
      ctx,
      this.offsetX,
      this.offsetY,
      this.cols * this.cellW,
      this.rows * this.cellH
    );
    ctx.globalAlpha = 1;
    ctx.strokeStyle = "#22c55e";
    ctx.lineWidth = 1.5;

    const f = this.settings.face || {};
    ctx.beginPath();
    ctx.ellipse(
      this.offsetX + f.x * this.cols * this.cellW,
      this.offsetY + f.y * this.rows * this.cellH,
      f.w * this.cols * this.cellW,
      f.h * this.rows * this.cellH,
      0,
      0,
      Math.PI * 2
    );
    for (const e of this.eyes) {
      ctx.moveTo(this.offsetX + (e.cx + e.rx) * this.cellW, this.offsetY + e.cy * this.cellH);
      ctx.ellipse(
        this.offsetX + e.cx * this.cellW,
        this.offsetY + e.cy * this.cellH,
        e.rx * this.cellW,
        e.ry * this.cellH,
        0,
        0,
        Math.PI * 2
      );
    }
    ctx.stroke();

    if (this.calib?.pts?.length) {
      ctx.fillStyle = "#22c55e";
      for (const [px, py] of this.calib.pts) {
        ctx.beginPath();
        ctx.arc(
          this.offsetX + px * this.cols * this.cellW,
          this.offsetY + py * this.rows * this.cellH,
          5,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
    }
    ctx.restore();
  }

  _drawAmbientWelcomeBackdrop(t, motion, dark) {
    const ctx = this.ctx;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const cellH = 20;
    const cellW = cellH * this.charAspect;
    const cols = Math.ceil(W / cellW);
    const rows = Math.ceil(H / cellH);
    const tm = t * motion;

    ctx.font = `${cellH * 0.9}px ${FONT}`;
    ctx.textBaseline = "top";
    ctx.fillStyle = dark ? "rgba(180, 200, 225, 0.3)" : "rgba(60, 65, 80, 0.22)";

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const n =
          Math.sin(c * 0.1 + tm * 0.32) +
          Math.sin(r * 0.16 - tm * 0.22 + c * 0.04) +
          Math.sin((c + r) * 0.06 + tm * 0.18);
        const v = (n + 3) / 6;
        const u = c / cols;
        const w = r / rows;
        const beam = Math.exp(-Math.pow((u - 0.2 - w * 0.5) * 3.8, 2)) * (1 - w * 0.45);
        const level = v * (0.3 + beam * 0.85);
        if (level < 0.3) continue;
        ctx.globalAlpha = clamp((level - 0.3) * 0.75, 0, 0.36);
        const ch = BG_RAMP[clamp(Math.floor(level * BG_RAMP.length), 1, BG_RAMP.length - 1)];
        ctx.fillText(ch, c * cellW, r * cellH);
      }
    }
    ctx.globalAlpha = 1;
    this._drawLens(t, dark);
  }

  _drawBackdrop(t, motion, dark) {
    const ctx = this.ctx;
    const S = this.stage;
    ctx.font = `${this.bg.h * 0.95}px ${FONT}`;
    ctx.textBaseline = "top";
    ctx.fillStyle = dark ? "rgb(200,205,215)" : "rgb(90,92,98)";
    const tm = t * motion;
    const fade = this.reducedMotion ? 1 : smooth(0, 1.5, t);

    for (let r = 0; r < this.bg.rows; r++) {
      for (let c = 0; c < this.bg.cols; c++) {
        if (this.bg.skip[r * this.bg.cols + c]) continue;
        const n =
          Math.sin(c * 0.09 + tm * 0.35) +
          Math.sin(r * 0.15 - tm * 0.25 + c * 0.03) +
          Math.sin((c + r) * 0.05 + tm * 0.2);
        const v = (n + 3) / 6;
        const u = c / this.bg.cols;
        const w = r / this.bg.rows;
        const beam = Math.exp(-Math.pow((u - 0.15 - w * 0.55) * 4.2, 2)) * (1 - w * 0.5);
        const level = v * (0.35 + beam * 0.9);
        if (level < 0.26) continue;
        ctx.globalAlpha = fade * clamp((level - 0.26) * (dark ? 0.9 : 0.6), 0, 0.45);
        ctx.fillText(
          BG_RAMP[clamp(Math.floor(level * BG_RAMP.length), 1, BG_RAMP.length - 1)],
          S.x + c * this.bg.w,
          S.y + r * this.bg.h
        );
      }
    }
    ctx.globalAlpha = 1;

    // Floating dust motes
    ctx.fillStyle = dark ? "rgba(255,255,255,0.35)" : "rgba(0,0,0,0.2)";
    for (const d of this.dust) {
      const x = S.x + ((d.x + t * 0.004 * d.s * motion) % 1) * S.w;
      const y =
        S.y +
        ((d.y - t * 0.006 * d.s * motion + 1) % 1) * S.h +
        Math.sin(t * 0.5 + d.p) * 8 * motion;
      ctx.fillRect(x, y, d.s * 1.8, d.s * 1.8);
    }
  }

  _drawBloom(W, H) {
    const bw = Math.max(1, Math.ceil(W / 3));
    const bh = Math.max(1, Math.ceil(H / 3));
    if (this.bloomCanvas.width !== bw || this.bloomCanvas.height !== bh) {
      this.bloomCanvas.width = bw;
      this.bloomCanvas.height = bh;
    }
    this.bloomCtx.clearRect(0, 0, bw, bh);
    this.bloomCtx.drawImage(this.canvas, 0, 0, bw, bh);

    this.ctx.save();
    this.ctx.globalCompositeOperation = "lighter";
    this.ctx.globalAlpha = 0.28;
    this.ctx.filter = "blur(3px)";
    this.ctx.drawImage(this.bloomCanvas, 0, 0, W, H);
    this.ctx.restore();
  }

  _drawLens(t, dark) {
    const ctx = this.ctx;
    const S = this.stage;
    const cx = S.x + S.w / 2;
    const cy = S.y + S.h / 2;

    const vig = ctx.createRadialGradient(cx, cy, S.h * 0.45, cx, cy, S.w * 0.68);
    vig.addColorStop(0, "rgba(0,0,0,0)");
    vig.addColorStop(1, dark ? "rgba(0,0,0,0.62)" : "rgba(0,0,0,0.22)");
    ctx.fillStyle = vig;
    ctx.fillRect(S.x, S.y, S.w, S.h);

    if (this.grain) {
      ctx.save();
      ctx.globalAlpha = dark ? 0.045 : 0.055;
      ctx.globalCompositeOperation = "overlay";
      ctx.translate(Math.random() * 160, Math.random() * 160);
      ctx.fillStyle = this.grain;
      ctx.fillRect(S.x - 160, S.y - 160, S.w + 160, S.h + 160);
      ctx.restore();
    }

    const fadeIn = this.reducedMotion ? 0 : 1 - smooth(0, 1.1, t);
    if (fadeIn > 0 && this.cells.length > 0) {
      ctx.fillStyle = `rgba(0,0,0,${fadeIn})`;
      ctx.fillRect(S.x, S.y, S.w, S.h);
    }
  }
}
