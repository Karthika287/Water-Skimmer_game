'use strict';

const canvas = document.getElementById('gameCanvas');
const ctx = canvas ? canvas.getContext('2d') : null;
const scoreDisplay = document.getElementById('scoreDisplay');
const timerDisplay = document.getElementById('timerDisplay');

const GAME_WIDTH = 960;
const GAME_HEIGHT = 540;
const TOP_BANK_BASE = 54;
const BOTTOM_BANK_BASE = GAME_HEIGHT - 54;

const environment = {
  time: 0,
  lastTimestamp: 0,
  waterGradient: null,
  topGrassGradient: null,
  bottomGrassGradient: null,
  currentStreaks: [],
  sparkles: [],
  pebbles: [],
  reeds: [],
  rippleSpots: [],
  waveBands: [
    { yRatio: 0.25, amplitude: 5, wavelength: 0.015, speed: 24, alpha: 0.09, width: 1.5 },
    { yRatio: 0.42, amplitude: 7, wavelength: 0.012, speed: 32, alpha: 0.12, width: 2 },
    { yRatio: 0.58, amplitude: 6, wavelength: 0.014, speed: 28, alpha: 0.1, width: 1.8 },
    { yRatio: 0.76, amplitude: 5, wavelength: 0.017, speed: 21, alpha: 0.08, width: 1.5 },
  ],
};

/**
 * Deterministic pseudo-random helper so shoreline details stay consistent.
 */
function seededValue(seed) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Computes the organic y-coordinate of the top or bottom riverbank at x.
 */
function getBankY(x, isTop) {
  const primary = Math.sin(x * 0.0085 + (isTop ? 0 : 1.7)) * 10;
  const secondary = Math.cos(x * 0.021 + (isTop ? 0.9 : 2.4)) * 4;
  return (isTop ? TOP_BANK_BASE : BOTTOM_BANK_BASE) + primary + secondary;
}

/**
 * Pre-computes gradients and static/pooled river details for lightweight rendering.
 */
function setupEnvironment() {
  const waterGradient = ctx.createLinearGradient(0, TOP_BANK_BASE, 0, BOTTOM_BANK_BASE);
  waterGradient.addColorStop(0, '#2a86a8');
  waterGradient.addColorStop(0.14, '#1b6b91');
  waterGradient.addColorStop(0.5, '#114d73');
  waterGradient.addColorStop(0.86, '#1b6b91');
  waterGradient.addColorStop(1, '#2882a3');
  environment.waterGradient = waterGradient;

  const topGrass = ctx.createLinearGradient(0, 0, 0, TOP_BANK_BASE + 16);
  topGrass.addColorStop(0, '#1e4631');
  topGrass.addColorStop(1, '#316b47');
  environment.topGrassGradient = topGrass;

  const bottomGrass = ctx.createLinearGradient(0, BOTTOM_BANK_BASE - 16, 0, GAME_HEIGHT);
  bottomGrass.addColorStop(0, '#316b47');
  bottomGrass.addColorStop(1, '#1b3f2c');
  environment.bottomGrassGradient = bottomGrass;

  environment.currentStreaks = [];
  for (let i = 0; i < 22; i += 1) {
    const r1 = seededValue(i + 1);
    const r2 = seededValue(i + 31);
    const r3 = seededValue(i + 61);
    environment.currentStreaks.push({
      x: r1 * GAME_WIDTH,
      y: TOP_BANK_BASE + 36 + r2 * (BOTTOM_BANK_BASE - TOP_BANK_BASE - 72),
      length: 36 + r3 * 68,
      speed: 22 + r1 * 24,
      alpha: 0.08 + r2 * 0.1,
    });
  }

  environment.sparkles = [];
  for (let i = 0; i < 20; i += 1) {
    const r1 = seededValue(i + 101);
    const r2 = seededValue(i + 141);
    const r3 = seededValue(i + 181);
    environment.sparkles.push({
      x: r1 * GAME_WIDTH,
      y: TOP_BANK_BASE + 28 + r2 * (BOTTOM_BANK_BASE - TOP_BANK_BASE - 56),
      radius: 1.2 + r3 * 1.6,
      speed: 14 + r1 * 18,
      phase: r2 * Math.PI * 2,
    });
  }

  environment.pebbles = [];
  for (let i = 0; i < 34; i += 1) {
    const isTop = i % 2 === 0;
    const r1 = seededValue(i + 211);
    const r2 = seededValue(i + 251);
    const r3 = seededValue(i + 291);
    const x = 18 + r1 * (GAME_WIDTH - 36);
    const bankY = getBankY(x, isTop);
    const offset = isTop ? -(6 + r2 * 12) : 6 + r2 * 12;
    environment.pebbles.push({
      x,
      y: bankY + offset,
      rx: 4 + r3 * 5,
      ry: 2.5 + r2 * 3,
      angle: (r1 - 0.5) * 0.8,
      shade: r3 > 0.5 ? '#8f836c' : '#736855',
    });
  }

  environment.reeds = [];
  for (let i = 0; i < 16; i += 1) {
    const isTop = i % 2 === 0;
    const r1 = seededValue(i + 331);
    const r2 = seededValue(i + 371);
    const x = 30 + r1 * (GAME_WIDTH - 60);
    const bankY = getBankY(x, isTop);
    environment.reeds.push({
      x,
      y: bankY + (isTop ? -12 : 12),
      isTop,
      blades: 3 + Math.floor(r2 * 3),
      height: 12 + r2 * 10,
      phase: r1 * Math.PI * 2,
    });
  }

  environment.rippleSpots = [
    { x: 165, y: getBankY(165, true) + 18, rx: 14, ry: 7, phase: 0.2 },
    { x: 540, y: getBankY(540, false) - 16, rx: 16, ry: 8, phase: 2.1 },
    { x: 810, y: getBankY(810, true) + 16, rx: 13, ry: 6.5, phase: 4.0 },
  ];
}

/**
 * Renders the main river water body and soft sunlight reflection along the channel.
 */
function drawRiverWater() {
  ctx.fillStyle = environment.waterGradient;
  ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

  // Subtle brighter shimmer down the center current
  ctx.fillStyle = 'rgba(130, 224, 245, 0.055)';
  ctx.fillRect(0, GAME_HEIGHT * 0.36, GAME_WIDTH, GAME_HEIGHT * 0.28);
}

/**
 * Renders subtle sine-wave bands drifting across the river surface.
 */
function drawWavePatterns(time) {
  const step = 40;
  ctx.lineCap = 'round';

  for (let i = 0; i < environment.waveBands.length; i += 1) {
    const band = environment.waveBands[i];
    const baseY = GAME_HEIGHT * band.yRatio;
    const phaseShift = time * band.speed * band.wavelength;

    ctx.strokeStyle = `rgba(199, 245, 255, ${band.alpha})`;
    ctx.lineWidth = band.width;
    ctx.beginPath();

    for (let x = 0; x <= GAME_WIDTH; x += step) {
      const y = baseY + Math.sin(x * band.wavelength - phaseShift) * band.amplitude;
      if (x === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }

    ctx.stroke();
  }
}

/**
 * Renders soft current streaks and light glints moving downstream.
 */
function drawCurrentDetails(time) {
  ctx.lineCap = 'round';
  ctx.lineWidth = 1.6;

  for (let i = 0; i < environment.currentStreaks.length; i += 1) {
    const streak = environment.currentStreaks[i];
    ctx.strokeStyle = `rgba(212, 249, 255, ${streak.alpha})`;
    ctx.beginPath();
    ctx.moveTo(streak.x, streak.y);
    ctx.lineTo(streak.x + streak.length, streak.y);
    ctx.stroke();
  }

  for (let i = 0; i < environment.sparkles.length; i += 1) {
    const glint = environment.sparkles[i];
    const pulse = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(time * 2.2 + glint.phase));
    ctx.fillStyle = `rgba(225, 252, 255, ${pulse.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(glint.x, glint.y, glint.radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Traces a single riverbank polygon (top or bottom) with an optional y-offset.
 */
function traceBankPath(isTop, yOffset) {
  const step = 24;
  ctx.beginPath();

  if (isTop) {
    ctx.moveTo(0, 0);
    ctx.lineTo(GAME_WIDTH, 0);
    for (let x = GAME_WIDTH; x >= 0; x -= step) {
      ctx.lineTo(x, getBankY(x, true) + yOffset);
    }
  } else {
    ctx.moveTo(0, GAME_HEIGHT);
    ctx.lineTo(GAME_WIDTH, GAME_HEIGHT);
    for (let x = GAME_WIDTH; x >= 0; x -= step) {
      ctx.lineTo(x, getBankY(x, false) + yOffset);
    }
  }

  ctx.closePath();
}

/**
 * Renders the shallow water transition, sandy shoreline, grassy banks, pebbles, and reeds.
 */
function drawRiverBanks(time) {
  // Shallow turquoise foam/sand glow hugging both shorelines
  ctx.fillStyle = 'rgba(116, 221, 232, 0.18)';
  traceBankPath(true, 16);
  ctx.fill();
  traceBankPath(false, -16);
  ctx.fill();

  // Warm sandy/pebbly shoreline edge
  ctx.fillStyle = '#9c8a6b';
  traceBankPath(true, 5);
  ctx.fill();
  traceBankPath(false, -5);
  ctx.fill();

  // Soft water-edge highlight line
  ctx.strokeStyle = 'rgba(218, 250, 255, 0.32)';
  ctx.lineWidth = 2;
  for (let side = 0; side < 2; side += 1) {
    const isTop = side === 0;
    const offset = isTop ? 6 : -6;
    ctx.beginPath();
    for (let x = 0; x <= GAME_WIDTH; x += 24) {
      const y = getBankY(x, isTop) + offset;
      if (x === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  }

  // Lush grassy riverbank cap
  ctx.fillStyle = environment.topGrassGradient;
  traceBankPath(true, -6);
  ctx.fill();

  ctx.fillStyle = environment.bottomGrassGradient;
  traceBankPath(false, 6);
  ctx.fill();

  // Smooth shoreline pebbles
  for (let i = 0; i < environment.pebbles.length; i += 1) {
    const pebble = environment.pebbles[i];
    ctx.save();
    ctx.translate(pebble.x, pebble.y);
    ctx.rotate(pebble.angle);
    ctx.fillStyle = pebble.shade;
    ctx.beginPath();
    ctx.ellipse(0, 0, pebble.rx, pebble.ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Half-submerged bank stones with gentle expanding water rings
  for (let i = 0; i < environment.rippleSpots.length; i += 1) {
    const spot = environment.rippleSpots[i];
    const cycle = (time * 0.45 + spot.phase) % 1;
    const ringAlpha = (1 - cycle) * 0.28;

    ctx.strokeStyle = `rgba(218, 250, 255, ${ringAlpha.toFixed(3)})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(
      spot.x,
      spot.y,
      spot.rx + cycle * 16,
      spot.ry + cycle * 8,
      0,
      0,
      Math.PI * 2
    );
    ctx.stroke();

    ctx.fillStyle = '#5f6f73';
    ctx.beginPath();
    ctx.ellipse(spot.x, spot.y, spot.rx * 0.65, spot.ry * 0.65, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Gentle swaying reed clusters along the banks
  ctx.strokeStyle = '#3f8a58';
  ctx.lineWidth = 1.8;
  ctx.lineCap = 'round';
  for (let i = 0; i < environment.reeds.length; i += 1) {
    const reed = environment.reeds[i];
    const sway = Math.sin(time * 1.6 + reed.phase) * 2.5;
    const dir = reed.isTop ? 1 : -1;

    for (let b = 0; b < reed.blades; b += 1) {
      const spread = (b - (reed.blades - 1) / 2) * 4;
      ctx.beginPath();
      ctx.moveTo(reed.x + spread, reed.y);
      ctx.quadraticCurveTo(
        reed.x + spread * 1.4 + sway * 0.6,
        reed.y + dir * reed.height * 0.55,
        reed.x + spread * 1.8 + sway,
        reed.y + dir * reed.height
      );
      ctx.stroke();
    }
  }
}

/**
 * Advances lightweight ambient water animations.
 */
function updateEnvironment(dt) {
  environment.time += dt;

  for (let i = 0; i < environment.currentStreaks.length; i += 1) {
    const streak = environment.currentStreaks[i];
    streak.x += streak.speed * dt;
    if (streak.x > GAME_WIDTH + 20) {
      streak.x = -streak.length - 20;
    }
  }

  for (let i = 0; i < environment.sparkles.length; i += 1) {
    const glint = environment.sparkles[i];
    glint.x += glint.speed * dt;
    if (glint.x > GAME_WIDTH + 10) {
      glint.x = -10;
    }
  }
}

/**
 * Draws all layers of the river environment in back-to-front order.
 */
function renderEnvironment() {
  drawRiverWater();
  drawWavePatterns(environment.time);
  drawCurrentDetails(environment.time);
  drawRiverBanks(environment.time);
}

/**
 * Lightweight animation loop for the water environment.
 */
function animateEnvironment(timestamp) {
  if (!environment.lastTimestamp) {
    environment.lastTimestamp = timestamp;
  }

  const dt = Math.min((timestamp - environment.lastTimestamp) / 1000, 0.05);
  environment.lastTimestamp = timestamp;

  updateEnvironment(dt);
  renderEnvironment();

  window.requestAnimationFrame(animateEnvironment);
}

/**
 * Configures the canvas, resets HUD text, and starts the river backdrop loop.
 */
function initCanvas() {
  if (!canvas || !ctx) {
    console.error('Failed to initialize 2D canvas context.');
    return;
  }

  canvas.width = GAME_WIDTH;
  canvas.height = GAME_HEIGHT;

  if (scoreDisplay) {
    scoreDisplay.textContent = '0';
  }
  if (timerDisplay) {
    timerDisplay.textContent = '00:00';
  }

  setupEnvironment();
  renderEnvironment();
  window.requestAnimationFrame(animateEnvironment);
}

initCanvas();
