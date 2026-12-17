/**
 * Generates a synthetic studio portrait image purely via HTML5 Canvas 2D vectors & gradients.
 * Zero external assets or personal photos are bundled or fetched.
 * Returns { image: HTMLCanvasElement, settings }.
 */
export function createDemoPortrait() {
  const W = 720;
  const H = 900;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  // Clean bright studio backdrop so the background remover & flyaway detector shine
  ctx.fillStyle = "#f7f7f7";
  ctx.fillRect(0, 0, W, H);

  // Back hair volume (luminous indigo-slate with rim highlights so hair is bright and visible on dark canvas)
  const hairGrad = ctx.createRadialGradient(360, 230, 40, 360, 360, 290);
  hairGrad.addColorStop(0, "#4b5b88");
  hairGrad.addColorStop(0.55, "#364166");
  hairGrad.addColorStop(1, "#262d47");
  ctx.fillStyle = hairGrad;

  ctx.beginPath();
  ctx.moveTo(210, 420);
  ctx.bezierCurveTo(165, 250, 215, 115, 360, 110);
  ctx.bezierCurveTo(505, 115, 555, 250, 515, 430);
  ctx.bezierCurveTo(555, 570, 585, 690, 540, 780);
  ctx.lineTo(185, 780);
  ctx.bezierCurveTo(155, 680, 185, 560, 210, 420);
  ctx.closePath();
  ctx.fill();

  // Flowing hair locks & flyaway strands over the white backdrop
  ctx.lineCap = "round";
  const strands = [
    [220, 210, 145, 310, 125, 440, 2.2, "#4b5d8a"],
    [210, 250, 140, 380, 150, 520, 1.8, "#6078ad"],
    [500, 195, 575, 290, 610, 430, 2.4, "#4b5d8a"],
    [510, 240, 590, 350, 635, 510, 2.0, "#6882bd"],
    [495, 290, 580, 420, 620, 590, 1.7, "#4f6291"],
    [340, 115, 290, 82, 230, 96, 1.7, "#6882bd"],
    [380, 112, 445, 78, 510, 102, 1.7, "#6882bd"],
    [525, 380, 600, 495, 645, 635, 1.5, "#5a6fa3"],
    [195, 360, 145, 470, 132, 600, 1.5, "#5a6fa3"],
  ];
  for (const [x0, y0, cx1, cy1, x1, y1, lw, col] of strands) {
    ctx.strokeStyle = col;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx1, cy1, x1, y1);
    ctx.stroke();
  }

  // Shoulders & sculpted jacket/collar
  const coatGrad = ctx.createLinearGradient(120, 650, 600, 900);
  coatGrad.addColorStop(0, "#243b55");
  coatGrad.addColorStop(0.5, "#1b2c40");
  coatGrad.addColorStop(1, "#101a28");
  ctx.fillStyle = coatGrad;
  ctx.beginPath();
  ctx.moveTo(70, 900);
  ctx.quadraticCurveTo(100, 690, 250, 655);
  ctx.lineTo(470, 655);
  ctx.quadraticCurveTo(620, 690, 650, 900);
  ctx.closePath();
  ctx.fill();

  // Warm collar highlight for breathing contrast
  ctx.strokeStyle = "#4d7ea8";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(265, 665);
  ctx.lineTo(360, 775);
  ctx.lineTo(455, 665);
  ctx.stroke();

  // Neck with soft ambient shadow
  const neckGrad = ctx.createLinearGradient(300, 520, 420, 680);
  neckGrad.addColorStop(0, "#c6896b");
  neckGrad.addColorStop(0.5, "#de9f80");
  neckGrad.addColorStop(1, "#b87658");
  ctx.fillStyle = neckGrad;
  ctx.beginPath();
  ctx.moveTo(306, 520);
  ctx.lineTo(414, 520);
  ctx.lineTo(432, 685);
  ctx.quadraticCurveTo(360, 725, 288, 685);
  ctx.closePath();
  ctx.fill();

  // Jaw shadow
  ctx.fillStyle = "rgba(95, 42, 28, 0.42)";
  ctx.beginPath();
  ctx.ellipse(360, 560, 62, 34, 0, 0, Math.PI);
  ctx.fill();

  // Face silhouette with three-dimensional studio lighting
  const faceGrad = ctx.createRadialGradient(335, 340, 24, 360, 385, 195);
  faceGrad.addColorStop(0, "#ffd8be");
  faceGrad.addColorStop(0.55, "#efb28e");
  faceGrad.addColorStop(0.88, "#d48865");
  faceGrad.addColorStop(1, "#aa6244");
  ctx.fillStyle = faceGrad;
  ctx.beginPath();
  ctx.moveTo(245, 315);
  ctx.bezierCurveTo(240, 215, 285, 175, 360, 175);
  ctx.bezierCurveTo(435, 175, 480, 215, 475, 315);
  ctx.bezierCurveTo(474, 425, 435, 535, 360, 548);
  ctx.bezierCurveTo(285, 535, 246, 425, 245, 315);
  ctx.closePath();
  ctx.fill();

  // Cheek warmth & cheekbone highlights
  for (const [cx, cy] of [
    [292, 398],
    [428, 398],
  ]) {
    const blush = ctx.createRadialGradient(cx, cy, 4, cx, cy, 42);
    blush.addColorStop(0, "rgba(225, 110, 96, 0.34)");
    blush.addColorStop(1, "rgba(225, 110, 96, 0)");
    ctx.fillStyle = blush;
    ctx.beginPath();
    ctx.arc(cx, cy, 42, 0, Math.PI * 2);
    ctx.fill();
  }

  // Front hair bangs & framing curls
  ctx.fillStyle = "#39466b";
  ctx.beginPath();
  ctx.moveTo(238, 310);
  ctx.bezierCurveTo(236, 195, 295, 145, 372, 150);
  ctx.bezierCurveTo(445, 155, 482, 210, 482, 310);
  ctx.bezierCurveTo(465, 238, 420, 200, 365, 212);
  ctx.bezierCurveTo(300, 200, 255, 240, 238, 310);
  ctx.closePath();
  ctx.fill();

  // Eyebrows
  ctx.strokeStyle = "#221d24";
  ctx.lineWidth = 8;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(270, 296);
  ctx.quadraticCurveTo(305, 276, 336, 290);
  ctx.moveTo(384, 290);
  ctx.quadraticCurveTo(415, 276, 450, 296);
  ctx.stroke();

  // Eyes (sclera, vivid iris, dark pupil, bright studio catchlight)
  const drawEye = (ex, ey) => {
    // Subtle eye socket shadow
    const sock = ctx.createRadialGradient(ex, ey, 6, ex, ey, 30);
    sock.addColorStop(0, "rgba(135, 74, 54, 0.18)");
    sock.addColorStop(1, "rgba(135, 74, 54, 0)");
    ctx.fillStyle = sock;
    ctx.beginPath();
    ctx.ellipse(ex, ey, 34, 22, 0, 0, Math.PI * 2);
    ctx.fill();

    // Sclera
    ctx.fillStyle = "#f9f6f3";
    ctx.beginPath();
    ctx.ellipse(ex, ey, 23, 12, 0, 0, Math.PI * 2);
    ctx.fill();

    // Iris
    const iris = ctx.createRadialGradient(ex, ey, 2, ex, ey, 11);
    iris.addColorStop(0, "#1d3557");
    iris.addColorStop(0.6, "#3a7ca5");
    iris.addColorStop(1, "#14213d");
    ctx.fillStyle = iris;
    ctx.beginPath();
    ctx.arc(ex, ey, 11, 0, Math.PI * 2);
    ctx.fill();

    // Pupil
    ctx.fillStyle = "#08090c";
    ctx.beginPath();
    ctx.arc(ex, ey, 5, 0, Math.PI * 2);
    ctx.fill();

    // Catchlight
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(ex - 3.5, ey - 3.5, 2.5, 0, Math.PI * 2);
    ctx.fill();

    // Upper lash line
    ctx.strokeStyle = "#18141a";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(ex - 24, ey + 1);
    ctx.quadraticCurveTo(ex, ey - 15, ex + 24, ey + 1);
    ctx.stroke();
  };

  drawEye(302, 326);
  drawEye(418, 326);

  // Nose bridge highlight & nostrils shadow
  const bridge = ctx.createLinearGradient(346, 330, 374, 422);
  bridge.addColorStop(0, "rgba(255, 236, 222, 0.55)");
  bridge.addColorStop(1, "rgba(255, 224, 204, 0.15)");
  ctx.fillStyle = bridge;
  ctx.beginPath();
  ctx.moveTo(355, 328);
  ctx.lineTo(366, 328);
  ctx.lineTo(372, 416);
  ctx.lineTo(348, 416);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "rgba(122, 62, 44, 0.55)";
  ctx.beginPath();
  ctx.ellipse(346, 426, 8, 4.5, -0.25, 0, Math.PI * 2);
  ctx.ellipse(374, 426, 8, 4.5, 0.25, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "rgba(130, 68, 48, 0.5)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(360, 424, 15, 0.2 * Math.PI, 0.8 * Math.PI);
  ctx.stroke();

  // Expressive lips
  ctx.fillStyle = "#b84a4c";
  ctx.beginPath();
  ctx.moveTo(318, 472);
  ctx.quadraticCurveTo(342, 456, 360, 463);
  ctx.quadraticCurveTo(378, 456, 402, 472);
  ctx.quadraticCurveTo(360, 480, 318, 472);
  ctx.closePath();
  ctx.fill();

  const lowerLip = ctx.createLinearGradient(320, 472, 400, 496);
  lowerLip.addColorStop(0, "#cf5c5e");
  lowerLip.addColorStop(0.6, "#e07270");
  lowerLip.addColorStop(1, "#a64044");
  ctx.fillStyle = lowerLip;
  ctx.beginPath();
  ctx.moveTo(320, 472);
  ctx.quadraticCurveTo(360, 478, 400, 472);
  ctx.quadraticCurveTo(385, 498, 360, 498);
  ctx.quadraticCurveTo(335, 498, 320, 472);
  ctx.closePath();
  ctx.fill();

  // Lip parting line
  ctx.strokeStyle = "#6c2327";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(318, 472);
  ctx.quadraticCurveTo(360, 477, 402, 472);
  ctx.stroke();

  return {
    image: canvas,
    settings: {
      eyes: [
        { x: 302 / W, y: 326 / H, w: 0.085, h: 0.036 },
        { x: 418 / W, y: 326 / H, w: 0.085, h: 0.036 },
      ],
      face: { x: 360 / W, y: 368 / H, w: 0.175, h: 0.22 },
      wind: { x: 1, y: -0.2 },
      body: [
        [
          [0.08, 0.72],
          [0.92, 0.72],
          [0.96, 1.0],
          [0.04, 1.0],
        ],
      ],
      estimated: false,
    },
  };
}
