import { clamp } from "../engine/mathUtils.js";

/**
 * Wires floating dock controls, quality/tune sliders, photo framing/zoom,
 * before/after compare split view, wind compass pad, and keyboard shortcuts.
 */
export function setupControls({ engine, uploader, showHud, hideHud }) {
  const controlsWrap = document.getElementById("controls-wrap");
  const tunePanel = document.getElementById("tune-panel");
  const tuneBtn = document.getElementById("tune-btn");
  const changePhotoBtn = document.getElementById("change-photo-btn");
  const compareBtn = document.getElementById("compare-btn");
  const replayBtn = document.getElementById("replay-btn");
  const themeBtn = document.getElementById("theme-btn");
  const themeLabel = document.getElementById("theme-label");
  const calibBtn = document.getElementById("calib-btn");
  const saveBtn = document.getElementById("save-btn");
  const hideUiBtn = document.getElementById("hide-ui-btn");
  const restoreUiBtn = document.getElementById("restore-ui-btn");

  const detailButtons = document.querySelectorAll("[data-detail]");
  const detailValue = document.getElementById("detail-value");
  const densitySlider = document.getElementById("density-slider");
  const densityValue = document.getElementById("density-value");
  const contrastSlider = document.getElementById("contrast-slider");
  const contrastValue = document.getElementById("contrast-value");
  const brightnessSlider = document.getElementById("brightness-slider");
  const brightnessValue = document.getElementById("brightness-value");
  const intensitySlider = document.getElementById("intensity-slider");
  const intensityValue = document.getElementById("intensity-value");
  const focusSlider = document.getElementById("focus-slider");
  const focusValue = document.getElementById("focus-value");
  const reducedMotionNote = document.getElementById("reduced-motion-note");
  const debugToggle = document.getElementById("debug-toggle");
  const gridStats = document.getElementById("grid-stats");

  const zoomSlider = document.getElementById("zoom-slider");
  const zoomValue = document.getElementById("zoom-value");
  const framePanBtn = document.getElementById("frame-pan-btn");
  const autoFrameBtn = document.getElementById("auto-frame-btn");
  const resetFrameBtn = document.getElementById("reset-frame-btn");

  const windPad = document.getElementById("wind-pad");
  const windVector = document.getElementById("wind-vector");
  const windKnob = document.getElementById("wind-knob");
  const windValue = document.getElementById("wind-value");
  const windPresets = document.querySelectorAll("[data-wind]");

  const compareLayer = document.getElementById("compare-layer");
  const compareCanvas = document.getElementById("compare-canvas");
  const compareCtx = compareCanvas.getContext("2d");
  const compareDivider = document.getElementById("compare-divider");
  const portraitCanvas = document.getElementById("portrait");

  let uiHidden = false;
  let compareActive = false;
  let compareSplit = 0.5;
  let panMode = false;

  function syncThemeUI(theme) {
    themeLabel.textContent = theme === "dark" ? "Light" : "Dark";
  }

  function toggleTheme() {
    const next = engine.theme === "dark" ? "paper" : "dark";
    engine.setTheme(next);
    try {
      localStorage.setItem("ascii-theme", next);
    } catch {
      // ignore storage errors in restricted contexts
    }
    syncThemeUI(next);
  }

  function syncFramingUI() {
    const { zoom } = engine.framing;
    zoomSlider.value = zoom.toFixed(2);
    zoomValue.textContent = `${zoom.toFixed(2)}×`;
  }

  function setPanMode(active) {
    panMode = Boolean(active);
    framePanBtn.setAttribute("aria-pressed", String(panMode));
    document.body.classList.toggle("is-panning", panMode);
    if (panMode) {
      showHud("Drag portrait to reposition · Scroll to zoom · Press <b>Esc</b> or click button when done.", {
        showCancel: false,
      });
    } else {
      hideHud();
    }
  }

  function setCompareMode(active) {
    compareActive = Boolean(active) && Boolean(engine.image);
    compareLayer.hidden = !compareActive;
    compareBtn.setAttribute("aria-pressed", String(compareActive));
    if (compareActive) {
      compareDivider.style.left = `${compareSplit * 100}%`;
      compareDivider.setAttribute("aria-valuenow", String(Math.round(compareSplit * 100)));
    }
  }

  function renderCompareOverlay(info) {
    if (!compareActive || !engine.image) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = window.innerWidth;
    const H = window.innerHeight;
    if (compareCanvas.width !== Math.round(W * dpr) || compareCanvas.height !== Math.round(H * dpr)) {
      compareCanvas.width = Math.round(W * dpr);
      compareCanvas.height = Math.round(H * dpr);
    }
    compareCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    compareCtx.clearRect(0, 0, W, H);

    const splitX = W * compareSplit;
    compareCtx.save();
    compareCtx.beginPath();
    compareCtx.rect(0, 0, splitX, H);
    compareCtx.clip();

    compareCtx.fillStyle = engine.theme === "dark" ? "#050506" : "#f3f2ee";
    compareCtx.fillRect(0, 0, splitX, H);

    compareCtx.translate(info.fx + info.driftX, info.fy + info.driftY);
    compareCtx.scale(info.zoom, info.zoom);
    compareCtx.translate(-info.fx, -info.fy);

    engine.drawFramedImage(compareCtx, info.offsetX, info.offsetY, info.width, info.height);
    compareCtx.restore();
  }

  function describeWind(wx, wy) {
    const mag = Math.hypot(wx, wy);
    if (mag < 0.08) return "Calm · 0.0×";
    const angle = (Math.atan2(wy, wx) * 180) / Math.PI;
    let dir = "Right";
    if (angle >= -45 && angle < 45) dir = "Right";
    else if (angle >= 45 && angle < 135) dir = "Down";
    else if (angle >= -135 && angle < -45) dir = "Up";
    else dir = "Left";
    return `${dir} · ${mag.toFixed(1)}×`;
  }

  function updateWindUI(wx, wy) {
    const maxMag = 1.6;
    const nx = clamp(wx / maxMag, -1, 1);
    const ny = clamp(wy / maxMag, -1, 1);
    const radius = 26;
    const px = nx * radius;
    const py = ny * radius;
    const len = Math.hypot(px, py);
    const ang = (Math.atan2(py, px) * 180) / Math.PI;

    windKnob.style.transform = `translate(calc(-50% + ${px.toFixed(1)}px), calc(-50% + ${py.toFixed(1)}px))`;
    windVector.style.width = `${len.toFixed(1)}px`;
    windVector.style.transform = `translateY(-50%) rotate(${ang.toFixed(1)}deg)`;
    windValue.textContent = describeWind(wx, wy);
    windPad.setAttribute("aria-valuetext", windValue.textContent);
  }

  function setWindVector(wx, wy) {
    const clampedX = Math.round(clamp(wx, -1.6, 1.6) * 100) / 100;
    const clampedY = Math.round(clamp(wy, -1.6, 1.6) * 100) / 100;
    engine.setWind({ x: clampedX, y: clampedY });
    updateWindUI(clampedX, clampedY);
  }

  function exportPortraitPNG() {
    const url = engine.exportPNG();
    if (!url) return;
    const link = document.createElement("a");
    link.download = `ascii-portrait-${Date.now()}.png`;
    link.href = url;
    link.click();
    showHud("Pure ASCII portrait saved as PNG.", { timeoutMs: 3200 });
  }

  function setUiHidden(hidden) {
    uiHidden = hidden;
    controlsWrap.hidden = hidden;
    restoreUiBtn.hidden = !hidden;
    if (hidden) {
      tunePanel.hidden = true;
      tuneBtn.setAttribute("aria-expanded", "false");
    }
  }

  function syncFaceDetailUI(level) {
    detailButtons.forEach((btn) => {
      const active = btn.dataset.detail === level;
      btn.classList.toggle("is-active", active);
    });
    const labels = { low: "Low", medium: "Medium", high: "High", ultra: "Ultra" };
    detailValue.textContent = labels[level] || "High";
  }

  // Initialize UI values from engine state
  syncThemeUI(engine.theme);
  syncFaceDetailUI(engine.faceDetail);
  densitySlider.value = String(engine.density);
  densityValue.textContent = `${engine.density}%`;
  contrastSlider.value = String(Math.round(engine.contrast * 100));
  contrastValue.textContent = `${Math.round(engine.contrast * 100)}%`;
  brightnessSlider.value = String(Math.round(engine.brightness * 100));
  brightnessValue.textContent = `${Math.round(engine.brightness * 100)}%`;
  const initialIntensityPct = Math.round(engine.intensity * 100);
  intensitySlider.value = String(initialIntensityPct);
  intensityValue.textContent = `${initialIntensityPct}%`;
  const initialFocusPct = Math.round(engine.portraitFocus * 100);
  focusSlider.value = String(initialFocusPct);
  focusValue.textContent = `${initialFocusPct}%`;
  syncFramingUI();
  reducedMotionNote.hidden = !engine.reducedMotion;
  updateWindUI(engine.wind.x, engine.wind.y);

  // Dock events
  changePhotoBtn.addEventListener("click", () => uploader.openPicker());
  compareBtn.addEventListener("click", () => setCompareMode(!compareActive));
  replayBtn.addEventListener("click", () => engine.replay());
  themeBtn.addEventListener("click", toggleTheme);
  calibBtn.addEventListener("click", () => {
    setCompareMode(false);
    setPanMode(false);
    tunePanel.hidden = true;
    tuneBtn.setAttribute("aria-expanded", "false");
    engine.startCalibration();
  });
  saveBtn.addEventListener("click", exportPortraitPNG);
  hideUiBtn.addEventListener("click", () => setUiHidden(true));
  restoreUiBtn.addEventListener("click", () => setUiHidden(false));

  tuneBtn.addEventListener("click", () => {
    const opening = tunePanel.hidden;
    tunePanel.hidden = !opening;
    tuneBtn.setAttribute("aria-expanded", String(opening));
  });

  // Quality sliders & Face Detail selector
  detailButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const level = btn.dataset.detail;
      syncFaceDetailUI(level);
      engine.setFaceDetail(level);
    });
  });

  densitySlider.addEventListener("input", () => {
    const val = Number(densitySlider.value);
    densityValue.textContent = `${val}%`;
    engine.setDensity(val);
  });

  contrastSlider.addEventListener("input", () => {
    const pct = Number(contrastSlider.value);
    contrastValue.textContent = `${pct}%`;
    engine.setContrast(pct / 100);
  });

  brightnessSlider.addEventListener("input", () => {
    const pct = Number(brightnessSlider.value);
    brightnessValue.textContent = `${pct}%`;
    engine.setBrightness(pct / 100);
  });

  intensitySlider.addEventListener("input", () => {
    const pct = Number(intensitySlider.value);
    intensityValue.textContent = `${pct}%`;
    engine.setIntensity(pct / 100);
  });

  focusSlider.addEventListener("input", () => {
    const pct = Number(focusSlider.value);
    focusValue.textContent = `${pct}%`;
    engine.setPortraitFocus(pct / 100);
  });

  debugToggle.addEventListener("change", () => {
    engine.setDebug(debugToggle.checked);
  });

  // Photo framing & zoom controls
  zoomSlider.addEventListener("input", () => {
    const z = Number(zoomSlider.value);
    zoomValue.textContent = `${z.toFixed(2)}×`;
    engine.setFraming({ zoom: z });
  });

  framePanBtn.addEventListener("click", () => {
    setPanMode(!panMode);
  });

  autoFrameBtn.addEventListener("click", () => {
    engine.autoCenterFace();
    syncFramingUI();
  });

  resetFrameBtn.addEventListener("click", () => {
    engine.setFraming({ zoom: 1, panX: 0, panY: 0 });
    syncFramingUI();
  });

  // Drag-to-reposition & scroll-to-zoom on portrait canvas when panMode is enabled
  let panDrag = null;
  let panFrameQueued = false;
  portraitCanvas.addEventListener("pointerdown", (e) => {
    if (!panMode || !engine.image) return;
    e.stopPropagation();
    panDrag = {
      startX: e.clientX,
      startY: e.clientY,
      origPanX: engine.framing.panX,
      origPanY: engine.framing.panY,
    };
    document.body.classList.add("is-dragging");
    portraitCanvas.setPointerCapture(e.pointerId);
  });

  portraitCanvas.addEventListener("pointermove", (e) => {
    if (!panDrag) return;
    const dx = (e.clientX - panDrag.startX) / Math.max(1, engine.cols * engine.cellW);
    const dy = (e.clientY - panDrag.startY) / Math.max(1, engine.rows * engine.cellH);
    const nextPanX = panDrag.origPanX + dx;
    const nextPanY = panDrag.origPanY + dy;
    if (!panFrameQueued) {
      panFrameQueued = true;
      requestAnimationFrame(() => {
        panFrameQueued = false;
        engine.setFraming({ panX: nextPanX, panY: nextPanY });
      });
    }
  });

  const endPanDrag = () => {
    if (!panDrag) return;
    panDrag = null;
    document.body.classList.remove("is-dragging");
  };
  portraitCanvas.addEventListener("pointerup", endPanDrag);
  portraitCanvas.addEventListener("pointercancel", endPanDrag);

  portraitCanvas.addEventListener(
    "wheel",
    (e) => {
      if (!panMode || !engine.image) return;
      e.preventDefault();
      const delta = -Math.sign(e.deltaY) * 0.1;
      engine.setFraming({ zoom: engine.framing.zoom + delta });
      syncFramingUI();
    },
    { passive: false }
  );

  // Compare divider dragging
  let draggingCompare = false;
  function updateCompareFromX(clientX) {
    compareSplit = clamp(clientX / Math.max(1, window.innerWidth), 0.05, 0.95);
    compareDivider.style.left = `${compareSplit * 100}%`;
    compareDivider.setAttribute("aria-valuenow", String(Math.round(compareSplit * 100)));
  }

  compareDivider.addEventListener("pointerdown", (e) => {
    draggingCompare = true;
    compareDivider.setPointerCapture(e.pointerId);
    updateCompareFromX(e.clientX);
  });
  compareDivider.addEventListener("pointermove", (e) => {
    if (!draggingCompare) return;
    updateCompareFromX(e.clientX);
  });
  compareDivider.addEventListener("pointerup", () => {
    draggingCompare = false;
  });
  compareDivider.addEventListener("pointercancel", () => {
    draggingCompare = false;
  });
  compareDivider.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") updateCompareFromX((compareSplit - 0.04) * window.innerWidth);
    else if (e.key === "ArrowRight") updateCompareFromX((compareSplit + 0.04) * window.innerWidth);
    else return;
    e.preventDefault();
  });

  // Wind compass pointer interaction
  let draggingWind = false;
  function updateWindFromPointer(clientX, clientY) {
    const rect = windPad.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width / 2 - 4;
    let dx = (clientX - cx) / maxR;
    let dy = (clientY - cy) / maxR;
    const mag = Math.hypot(dx, dy);
    if (mag > 1) {
      dx /= mag;
      dy /= mag;
    }
    setWindVector(dx * 1.5, dy * 1.5);
  }

  windPad.addEventListener("pointerdown", (e) => {
    draggingWind = true;
    windPad.setPointerCapture(e.pointerId);
    updateWindFromPointer(e.clientX, e.clientY);
  });
  windPad.addEventListener("pointermove", (e) => {
    if (!draggingWind) return;
    updateWindFromPointer(e.clientX, e.clientY);
  });
  windPad.addEventListener("pointerup", () => {
    draggingWind = false;
  });
  windPad.addEventListener("pointercancel", () => {
    draggingWind = false;
  });
  windPad.addEventListener("keydown", (e) => {
    const step = 0.25;
    if (e.key === "ArrowRight") setWindVector(engine.wind.x + step, engine.wind.y);
    else if (e.key === "ArrowLeft") setWindVector(engine.wind.x - step, engine.wind.y);
    else if (e.key === "ArrowUp") setWindVector(engine.wind.x, engine.wind.y - step);
    else if (e.key === "ArrowDown") setWindVector(engine.wind.x, engine.wind.y + step);
    else return;
    e.preventDefault();
  });

  windPresets.forEach((btn) => {
    btn.addEventListener("click", () => {
      const [wx, wy] = btn.dataset.wind.split(",").map(Number);
      setWindVector(wx, wy);
    });
  });

  // Global keyboard shortcuts
  window.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== "range") {
      return;
    }
    const key = e.key.toLowerCase();

    if (key === "t") {
      toggleTheme();
    } else if (key === "b" && engine.image) {
      setCompareMode(!compareActive);
    } else if (key === "r" && engine.image) {
      engine.replay();
    } else if (key === "s" && engine.image) {
      exportPortraitPNG();
    } else if (key === "c" && engine.image) {
      setCompareMode(false);
      setPanMode(false);
      engine.startCalibration();
    } else if (key === "d" && engine.image) {
      debugToggle.checked = !engine.debug;
      engine.setDebug(debugToggle.checked);
    } else if (key === "h" && engine.image) {
      setUiHidden(!uiHidden);
    } else if (key === "escape") {
      if (panMode) {
        setPanMode(false);
      } else if (compareActive) {
        setCompareMode(false);
      } else if (engine.calib) {
        engine.cancelCalibration();
        hideHud();
      } else if (!tunePanel.hidden) {
        tunePanel.hidden = true;
        tuneBtn.setAttribute("aria-expanded", "false");
      }
    }
  });

  return {
    showDock() {
      setUiHidden(false);
      syncFramingUI();
      setCompareMode(false);
      setPanMode(false);
    },
    updateStats({ cols, rows }) {
      gridStats.textContent = `${cols}×${rows}`;
    },
    syncReducedMotion(isReduced) {
      reducedMotionNote.hidden = !isReduced;
    },
    renderCompareOverlay,
  };
}
