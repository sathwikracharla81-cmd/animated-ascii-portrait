import test from "node:test";
import assert from "node:assert/strict";
import {
  clamp,
  smooth,
  easeOut,
  hash,
  pointInPoly,
  mapDensityToGridParams,
  windFromAngle,
  computeCalibrationGeometry,
  validateImageFile,
  getFaceDetailConfig,
  applyToneAdjust,
  pickContourGlyph,
  MAX_IMAGE_BYTES,
} from "../src/engine/mathUtils.js";

test("clamp bounds values accurately", () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-3, 0, 10), 0);
  assert.equal(clamp(42, 0, 10), 10);
});

test("smooth and easeOut interpolate within [0, 1]", () => {
  assert.equal(smooth(0, 10, -5), 0);
  assert.equal(smooth(0, 10, 5), 0.5);
  assert.equal(smooth(0, 10, 15), 1);
  assert.equal(easeOut(0), 0);
  assert.equal(easeOut(1), 1);
  assert.ok(easeOut(0.5) > 0.5);
});

test("hash is deterministic and bounded in [0, 1)", () => {
  const h1 = hash(12, 34, 7);
  const h2 = hash(12, 34, 7);
  const h3 = hash(13, 34, 7);
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
  assert.ok(h1 >= 0 && h1 < 1);
});

test("pointInPoly detects points inside and outside polygons", () => {
  const square = [
    [0.2, 0.2],
    [0.8, 0.2],
    [0.8, 0.8],
    [0.2, 0.8],
  ];
  assert.equal(pointInPoly(0.5, 0.5, square), true);
  assert.equal(pointInPoly(0.1, 0.5, square), false);
});

test("mapDensityToGridParams decreases cell size and increases maxRows as density rises", () => {
  const low = mapDensityToGridParams(15);
  const high = mapDensityToGridParams(95);
  assert.ok(high.charSize < low.charSize);
  assert.ok(high.maxRows > low.maxRows);
});

test("windFromAngle produces expected directional vectors", () => {
  const right = windFromAngle(0, 1);
  assert.equal(right.x, 1);
  assert.equal(right.y, 0);

  const left = windFromAngle(180, 1);
  assert.equal(left.x, -1);
  assert.ok(Math.abs(left.y) < 1e-3);
});

test("computeCalibrationGeometry orders swapped eyes and bounds face oval", () => {
  const geom = computeCalibrationGeometry([0.6, 0.35], [0.4, 0.35], [0.5, 0.7], 0.8);
  assert.ok(geom.eyes[0].x < geom.eyes[1].x);
  assert.equal(geom.face.x, 0.5);
  assert.ok(geom.face.y > 0.35 && geom.face.y < 0.7);
  assert.ok(geom.eyes[0].w > 0 && geom.eyes[0].h > 0);
});

test("validateImageFile accepts JPG, JPEG, PNG, WEBP and rejects invalid inputs", () => {
  assert.equal(validateImageFile({ name: "a.jpg", type: "image/jpeg", size: 1024 }).valid, true);
  assert.equal(validateImageFile({ name: "b.JPEG", type: "image/jpeg", size: 1024 }).valid, true);
  assert.equal(validateImageFile({ name: "c.png", type: "image/png", size: 2048 }).valid, true);
  assert.equal(validateImageFile({ name: "d.webp", type: "image/webp", size: 4096 }).valid, true);

  assert.equal(validateImageFile(null).valid, false);
  assert.equal(validateImageFile({ name: "doc.pdf", type: "application/pdf", size: 1024 }).valid, false);
  assert.equal(validateImageFile({ name: "empty.png", type: "image/png", size: 0 }).valid, false);
  assert.equal(
    validateImageFile({ name: "huge.png", type: "image/png", size: MAX_IMAGE_BYTES + 1 }).valid,
    false
  );
});

test("getFaceDetailConfig returns ordered presets from low to ultra", () => {
  const low = getFaceDetailConfig("low");
  const ultra = getFaceDetailConfig("ultra");
  assert.ok(ultra.detailGain > low.detailGain);
  assert.ok(ultra.edgeWeight > low.edgeWeight);
  assert.equal(getFaceDetailConfig("unknown").label, "High");
});

test("applyToneAdjust adjusts brightness and contrast within [0, 1]", () => {
  assert.equal(applyToneAdjust(0.5, 1.0, 1.0), 0.5);
  assert.ok(applyToneAdjust(0.5, 1.4, 1.0) > 0.5);
  assert.ok(applyToneAdjust(0.2, 1.0, 1.6) < 0.2);
  assert.ok(applyToneAdjust(0.8, 1.0, 1.6) > 0.8);
  assert.equal(applyToneAdjust(0.9, 2.0, 2.0), 1);
});

test("pickContourGlyph classifies horizontal, vertical, and diagonal edges", () => {
  assert.equal(pickContourGlyph(0.01, 0.01, 0.15), null);
  assert.equal(pickContourGlyph(0, 0.4, 0.15), "-");
  assert.equal(pickContourGlyph(0.4, 0, 0.15), "|");
  assert.equal(pickContourGlyph(0.3, 0.3, 0.15), "/");
  assert.equal(pickContourGlyph(-0.3, 0.3, 0.15), "\\");
});
