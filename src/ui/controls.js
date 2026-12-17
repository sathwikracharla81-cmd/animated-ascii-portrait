import { clamp } from "../engine/mathUtils.js";

/**
 * Wires floating dock controls, tune popover, wind compass pad, and keyboard shortcuts.
 */
export function setupControls({ engine, uploader, showHud, hideHud }) {
  const controlsWrap = document.getElementById("controls-wrap");
  const tunePanel = document.getElementById("tune-panel");
  const tuneBtn = document.getElementById("tune-btn");
  const changePhotoBtn = document.getElementById("change-photo-btn");
  const replayBtn = document.getElementById("replay-btn");
  const themeBtn = document.getElementById("theme-btn");
  const themeLabel = document.getElementById("theme-label");
  const calibBtn = document.getElementById("calib-btn");
  const saveBtn = document.getElementById("save-btn");
  const hideUiBtn = document.getElementById("hide-ui-btn");
  const restoreUiBtn = document.getElementById("restore-ui-btn");

  const densitySlider = document.getElementById("density-slider");
  const densityValue = document.getElementById("density-value");
  const intensitySlider = document.getElementById("intensity-slider");
  const intensityValue = document.getElementById("intensity-value");
  const focusSlider = document.getElementById("focus-slider");
  const focusValue = document.getElementById("focus-value");
  const reducedMotionNote = document.getElementById("reduced-motion-note");
  const debugToggle = document.getElementById("debug-toggle");
  const gridStats = document.getElementById("grid-stats");

  const windPad = document.getElementById("wind-pad");
  const windVector = document.getElementById("wind-vector");
  const windKnob = document.getElementById("wind-knob");
  const windValue = document.getElementById("wind-value");
  const windPresets = document.querySelectorAll("[data-wind]");

  let uiHidden = false;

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
    showHud("Portrait saved as high-resolution PNG.", { timeoutMs: 3200 });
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

  // Initialize UI values from engine state
  syncThemeUI(engine.theme);
  densitySlider.value = String(engine.density);
  densityValue.textContent = `${engine.density}%`;
  const initialIntensityPct = Math.round(engine.intensity * 100);
  intensitySlider.value = String(initialIntensityPct);
  intensityValue.textContent = `${initialIntensityPct}%`;
  const initialFocusPct = Math.round(engine.portraitFocus * 100);
  focusSlider.value = String(initialFocusPct);
  focusValue.textContent = `${initialFocusPct}%`;
  reducedMotionNote.hidden = !engine.reducedMotion;
  updateWindUI(engine.wind.x, engine.wind.y);

  // Event listeners
  changePhotoBtn.addEventListener("click", () => uploader.openPicker());
  replayBtn.addEventListener("click", () => engine.replay());
  themeBtn.addEventListener("click", toggleTheme);
  calibBtn.addEventListener("click", () => {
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

  densitySlider.addEventListener("input", () => {
    const val = Number(densitySlider.value);
    densityValue.textContent = `${val}%`;
    engine.setDensity(val);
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

  // Global keyboard shortcuts (skip when Cmd/Ctrl/Alt modifiers are pressed)
  window.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== "range") {
      return;
    }
    const key = e.key.toLowerCase();

    if (key === "t") {
      toggleTheme();
    } else if (key === "r" && engine.image) {
      engine.replay();
    } else if (key === "s" && engine.image) {
      exportPortraitPNG();
    } else if (key === "c" && engine.image) {
      engine.startCalibration();
    } else if (key === "d" && engine.image) {
      debugToggle.checked = !engine.debug;
      engine.setDebug(debugToggle.checked);
    } else if (key === "h" && engine.image) {
      setUiHidden(!uiHidden);
    } else if (key === "escape") {
      if (engine.calib) {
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
    },
    updateStats({ cols, rows }) {
      gridStats.textContent = `${cols}×${rows}`;
    },
    syncReducedMotion(isReduced) {
      reducedMotionNote.hidden = !isReduced;
    },
  };
}
