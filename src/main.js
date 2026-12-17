import { AsciiPortraitEngine } from "./engine/asciiEngine.js";
import { estimatePortraitLandmarks } from "./engine/faceEstimator.js";
import { createDemoPortrait } from "./engine/demoPortrait.js";
import { setupUploader } from "./ui/uploader.js";
import { setupControls } from "./ui/controls.js";

const canvas = document.getElementById("portrait");
const welcomeEl = document.getElementById("welcome");
const dropzoneEl = document.getElementById("dropzone");
const fileInputEl = document.getElementById("file-input");
const demoBtnEl = document.getElementById("demo-btn");
const uploadErrorEl = document.getElementById("upload-error");
const dragOverlayEl = document.getElementById("drag-overlay");

const hudBannerEl = document.getElementById("hud-banner");
const hudTextEl = document.getElementById("hud-text");
const hudCancelEl = document.getElementById("hud-cancel");

let hudTimer = null;

function showHud(html, { timeoutMs = 0, showCancel = false } = {}) {
  clearTimeout(hudTimer);
  hudTextEl.innerHTML = html;
  hudCancelEl.hidden = !showCancel;
  hudBannerEl.hidden = false;
  if (timeoutMs > 0) {
    hudTimer = setTimeout(() => {
      hudBannerEl.hidden = true;
    }, timeoutMs);
  }
}

function hideHud() {
  clearTimeout(hudTimer);
  hudBannerEl.hidden = true;
  hudCancelEl.hidden = true;
}

function readSavedTheme() {
  try {
    return localStorage.getItem("ascii-theme") === "paper" ? "paper" : "dark";
  } catch {
    return "dark";
  }
}

const CALIB_PROMPTS = [
  "Set-up <b>1/3</b>: Click the centre of the <b>left eye</b> on screen",
  "Set-up <b>2/3</b>: Click the centre of the <b>right eye</b> on screen",
  "Set-up <b>3/3</b>: Click the <b>bottom of the chin</b>",
];

let controlsApi = null;

const engine = new AsciiPortraitEngine(canvas, {
  theme: readSavedTheme(),
  density: 88,
  intensity: 1.0,
  portraitFocus: 0.65,
  faceDetail: "high",
  contrast: 1.1,
  brightness: 1.08,
  wind: { x: 1, y: -0.2 },
  onCalibrationUpdate(state) {
    if (state.active) {
      showHud(CALIB_PROMPTS[state.step - 1], { showCancel: true });
    } else if (state.completed) {
      showHud(
        "Eye tracking &amp; blinking calibrated! Move your cursor or click to create ripples.",
        { timeoutMs: 4500 }
      );
    } else {
      hideHud();
    }
  },
  onStatsUpdate(stats) {
    controlsApi?.updateStats(stats);
  },
  onRenderOverlay(info) {
    controlsApi?.renderCompareOverlay(info);
  },
});

document.body.dataset.theme = engine.theme;

hudCancelEl.addEventListener("click", () => {
  engine.cancelCalibration();
  hideHud();
});

const uploader = setupUploader({
  fileInput: fileInputEl,
  dropzone: dropzoneEl,
  dragOverlay: dragOverlayEl,
  onError(message) {
    if (!welcomeEl.hidden) {
      uploadErrorEl.textContent = message;
      uploadErrorEl.hidden = false;
    } else {
      showHud(`<b>Upload error:</b> ${message}`, { timeoutMs: 5000 });
    }
  },
  onImageLoaded(img) {
    uploadErrorEl.hidden = true;
    welcomeEl.hidden = true;
    const estimated = estimatePortraitLandmarks(img);
    engine.setImage(img, {
      ...estimated,
      wind: engine.wind,
    });
    controlsApi.showDock();
    showHud(
      "Portrait loaded locally. Click <b>Calibrate</b> (or press <b>C</b>) anytime to fine-tune eyes &amp; chin.",
      { timeoutMs: 6500 }
    );
  },
});

controlsApi = setupControls({
  engine,
  uploader,
  showHud,
  hideHud,
});

// Keep reduced motion indicator synced if system setting changes live
engine.reducedMotionQuery.addEventListener("change", (e) => {
  controlsApi.syncReducedMotion(e.matches);
});

demoBtnEl.addEventListener("click", () => {
  uploadErrorEl.hidden = true;
  welcomeEl.hidden = true;
  const demo = createDemoPortrait();
  engine.setImage(demo.image, demo.settings);
  controlsApi.showDock();
  showHud(
    "Studio demo active — move cursor to guide gaze, click for ripples, or drop your own photo anytime.",
    { timeoutMs: 6000 }
  );
});
