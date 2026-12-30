'use strict';

const canvas = document.getElementById('gameCanvas');
const ctx = canvas ? canvas.getContext('2d') : null;
const scoreDisplay = document.getElementById('scoreDisplay');
const scoreDelta = document.getElementById('scoreDelta');
const collectedDisplay = document.getElementById('collectedDisplay');
const timerDisplay = document.getElementById('timerDisplay');
const startScreen = document.getElementById('startScreen');
const startGameBtn = document.getElementById('startGameBtn');
const gameOverScreen = document.getElementById('gameOverScreen');
const completionMessage = document.getElementById('completionMessage');
const finalScoreValue = document.getElementById('finalScoreValue');
const finalCollectedValue = document.getElementById('finalCollectedValue');
const finalHitsValue = document.getElementById('finalHitsValue');
const wasteBreakdownList = document.getElementById('wasteBreakdownList');
const restartGameBtn = document.getElementById('restartGameBtn');
const hudRestartBtn = document.getElementById('hudRestartBtn');

const GAME_WIDTH = 960;
const GAME_HEIGHT = 540;
const TOP_BANK_BASE = 54;
const BOTTOM_BANK_BASE = GAME_HEIGHT - 54;
const GAME_DURATION_SECONDS = 60;

const skimmerBoat = {
  x: 220,
  y: GAME_HEIGHT / 2,
  vx: 0,
  vy: 0,
  maxSpeed: 300,
  accelRate: 12.5,
  dragRate: 7.5,
  length: 88,
  beam: 46,
  marginLeft: 56,
  marginRight: 68,
  marginBank: 38,
  angle: 0,
  collectFlash: 0,
  hitCooldown: 0,
  hitFlash: 0,
  hitSlowTimer: 0,
};

const OBSTACLE_HIT_PENALTY = 15;

const WASTE_CATALOG = {
  can: { label: 'Can', points: 10, radius: 15, color: '#ff858d' },
  cup: { label: 'Cup', points: 15, radius: 15, color: '#f7c59f' },
  bottle: { label: 'Bottle', points: 20, radius: 15, color: '#7fe3ff' },
  carton: { label: 'Carton', points: 25, radius: 16, color: '#ffe07d' },
  bag: { label: 'Bag', points: 30, radius: 18, color: '#b8f7c4' },
};

const WASTE_TYPES = Object.keys(WASTE_CATALOG);

const DIFFICULTY_CONFIG = {
  rampTauSeconds: 65,
  scoreSecondsEquivalent: 1.2,
  maxWasteSpeedBoost: 1.2, // Up to 2.2x base waste drift speed
  maxObstacleSpeedBoost: 1.4, // Up to 2.4x base moving obstacle speed
  baseWasteSpawnInterval: 1.35,
  minWasteSpawnInterval: 0.65,
};

const gameState = {
  score: 0,
  collectedCount: 0,
  hitCount: 0,
  elapsedTime: 0,
  remainingTime: GAME_DURATION_SECONDS,
  lastDisplayedTime: '',
  hasStarted: false,
  isGameOver: false,
  wasteSpeedMultiplier: 1,
  obstacleSpeedMultiplier: 1,
  collectedByType: {
    can: 0,
    cup: 0,
    bottle: 0,
    carton: 0,
    bag: 0,
  },
  scoreFlashTimerId: null,
  screenShake: 0,
  collectionEffects: [],
};

const pressedKeys = new Set();

const DIRECTION_KEYS = {
  up: ['ArrowUp', 'KeyW', 'w'],
  down: ['ArrowDown', 'KeyS', 's'],
  left: ['ArrowLeft', 'KeyA', 'a'],
  right: ['ArrowRight', 'KeyD', 'd'],
};

const ALL_CONTROL_KEYS = new Set([
  ...DIRECTION_KEYS.up,
  ...DIRECTION_KEYS.down,
  ...DIRECTION_KEYS.left,
  ...DIRECTION_KEYS.right,
]);

const wasteState = {
  items: [],
  initialCount: 15,
  targetCount: 15,
  spawnTimer: 0,
};

const OBSTACLE_CATALOG = {
  log: { label: 'Floating Log', radius: 24, hitRadius: 10, stationary: false },
  rock: { label: 'River Rock', radius: 24, hitRadius: 21, stationary: true },
  buoy: { label: 'Hazard Buoy', radius: 19, hitRadius: 17, stationary: false },
  tire: { label: 'Heavy Tire', radius: 21, hitRadius: 19, stationary: false },
};

const OBSTACLE_TYPES = Object.keys(OBSTACLE_CATALOG);

const obstacleState = {
  items: [],
  initialCount: 8,
};

const environment = {
  time: 0,
  lastTimestamp: 0,
  rafId: null,
  waterGradient: null,
  shimmerGradient: null,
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

  const shimmerGradient = ctx.createLinearGradient(0, GAME_HEIGHT * 0.24, 0, GAME_HEIGHT * 0.76);
  shimmerGradient.addColorStop(0, 'rgba(130, 224, 245, 0)');
  shimmerGradient.addColorStop(0.5, 'rgba(148, 232, 250, 0.085)');
  shimmerGradient.addColorStop(1, 'rgba(130, 224, 245, 0)');
  environment.shimmerGradient = shimmerGradient;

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

  // Smooth sunlit shimmer blended softly across the center channel
  ctx.fillStyle = environment.shimmerGradient;
  ctx.fillRect(0, GAME_HEIGHT * 0.24, GAME_WIDTH, GAME_HEIGHT * 0.52);
}

/**
 * Renders subtle sine-wave bands drifting across the river surface.
 */
function drawWavePatterns(time) {
  const step = 28;
  const flowBoost = 1 + (gameState.wasteSpeedMultiplier - 1) * 0.35;
  ctx.lineCap = 'round';

  for (let i = 0; i < environment.waveBands.length; i += 1) {
    const band = environment.waveBands[i];
    const baseY = GAME_HEIGHT * band.yRatio;
    const phaseShift = time * band.speed * flowBoost * band.wavelength;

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

  // Soft water-edge highlight line gently lapping along both shores
  const shoreLap = Math.sin(time * 2.1) * 1.4;
  ctx.strokeStyle = 'rgba(218, 250, 255, 0.36)';
  ctx.lineWidth = 2;
  for (let side = 0; side < 2; side += 1) {
    const isTop = side === 0;
    const offset = (isTop ? 6 : -6) + (isTop ? shoreLap : -shoreLap);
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
  const currentBoost = 1 + (gameState.wasteSpeedMultiplier - 1) * 0.4;

  for (let i = 0; i < environment.currentStreaks.length; i += 1) {
    const streak = environment.currentStreaks[i];
    streak.x += streak.speed * currentBoost * dt;
    if (streak.x > GAME_WIDTH + 20) {
      streak.x = -streak.length - 20;
    }
  }

  for (let i = 0; i < environment.sparkles.length; i += 1) {
    const glint = environment.sparkles[i];
    glint.x += glint.speed * currentBoost * dt;
    if (glint.x > GAME_WIDTH + 10) {
      glint.x = -10;
    }
  }
}

/**
 * Draws the subtle wake ripples, hull contact ring, thruster bubbles, and water shadow.
 */
function drawBoatWake(time, bobY, speedRatio) {
  const pulse = Math.sin(time * (4.5 + speedRatio * 4)) * (2.2 + speedRatio * 1.5);
  const wakeReach = speedRatio * 16;
  const rippleCycle = (time * 0.85) % 1;

  // Expanding hull contact ripple synced with water buoyancy
  const contactAlpha = (1 - rippleCycle) * (0.24 + speedRatio * 0.14);
  ctx.strokeStyle = `rgba(218, 250, 255, ${contactAlpha.toFixed(3)})`;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.ellipse(
    4,
    0,
    46 + rippleCycle * 12,
    22 + rippleCycle * 8,
    0,
    0,
    Math.PI * 2
  );
  ctx.stroke();

  // Soft water shadow beneath the hull (shifts subtly with vertical float height)
  ctx.fillStyle = 'rgba(4, 22, 38, 0.34)';
  ctx.beginPath();
  ctx.ellipse(2, 5 - bobY * 0.35, 48, 24, 0, 0, Math.PI * 2);
  ctx.fill();

  // Gentle V-shaped bow wake lines
  ctx.strokeStyle = `rgba(224, 251, 255, ${(0.36 + speedRatio * 0.24).toFixed(2)})`;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';

  for (let side = -1; side <= 1; side += 2) {
    ctx.beginPath();
    ctx.moveTo(32, side * 12);
    ctx.quadraticCurveTo(
      4,
      side * (25 + pulse * 0.4),
      -48 - wakeReach - pulse,
      side * (32 + speedRatio * 6 + pulse)
    );
    ctx.stroke();
  }

  // Subtle stern foam trail and tiny trailing bubbles behind the twin thrusters
  ctx.strokeStyle = `rgba(224, 251, 255, ${(0.25 + speedRatio * 0.35).toFixed(2)})`;
  ctx.lineWidth = 2.5 + speedRatio * 0.8;
  for (let side = -1; side <= 1; side += 2) {
    ctx.beginPath();
    ctx.moveTo(-44, side * 10);
    ctx.lineTo(-62 - wakeReach * 1.2 - pulse * 1.4, side * (11 + pulse * 0.2));
    ctx.stroke();

    for (let b = 0; b < 3; b += 1) {
      const bubblePhase = (time * (1.8 + speedRatio * 1.4) + b * 0.33 + (side > 0 ? 0.15 : 0)) % 1;
      const bx = -48 - bubblePhase * (22 + wakeReach);
      const by = side * (10 + Math.sin(bubblePhase * Math.PI * 2) * 2.2);
      const br = (1 - bubblePhase * 0.55) * (1.6 + speedRatio * 0.9);
      ctx.fillStyle = `rgba(224, 251, 255, ${((1 - bubblePhase) * (0.35 + speedRatio * 0.3)).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/**
 * Draws the front skimmer collection arms, intake scoop, and net basket.
 */
function drawCollectionMechanism(time, speedRatio) {
  const netFlex = Math.sin(time * (4.2 + speedRatio * 3.5)) * (1 + speedRatio * 1.2);
  const flash = skimmerBoat.collectFlash;

  // Translucent collection net pouch spanning between the front arms
  ctx.fillStyle = `rgba(92, 225, 230, ${(0.24 + flash * 0.32).toFixed(3)})`;
  ctx.beginPath();
  ctx.moveTo(28, -16);
  ctx.lineTo(54, -22);
  ctx.quadraticCurveTo(60 + netFlex, 0, 54, 22);
  ctx.lineTo(28, 16);
  ctx.closePath();
  ctx.fill();

  // Net mesh lines for a recognizable skimmer basket appearance
  ctx.strokeStyle = 'rgba(224, 251, 255, 0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let y = -12; y <= 12; y += 6) {
    ctx.moveTo(31, y);
    ctx.lineTo(55 + netFlex * 0.4, y * 1.15);
  }
  for (let x = 36; x <= 50; x += 7) {
    ctx.moveTo(x, -17);
    ctx.lineTo(x, 17);
  }
  ctx.stroke();

  // Curved front intake bar
  ctx.strokeStyle = flash > 0.1 ? '#b8fbff' : '#5ce1e6';
  ctx.lineWidth = 3 + flash * 1.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(54, -22);
  ctx.quadraticCurveTo(60 + netFlex * 0.5, 0, 54, 22);
  ctx.stroke();

  // Twin articulated metallic skimmer arms extending from the bow
  ctx.strokeStyle = '#d8e9f2';
  ctx.lineWidth = 4;
  for (let side = -1; side <= 1; side += 2) {
    ctx.beginPath();
    ctx.moveTo(24, side * 15);
    ctx.lineTo(54, side * 22);
    ctx.stroke();

    // High-visibility joint/bumper caps
    ctx.fillStyle = '#ff9f43';
    ctx.strokeStyle = '#0b253a';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(54, side * 22, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#d8e9f2';
    ctx.lineWidth = 4;
  }
}

/**
 * Draws the main Water Skimmer boat hull, collection hopper, cabin, and thrusters.
 */
function drawBoatHull(time) {
  // Twin rear propulsion thrusters
  for (let side = -1; side <= 1; side += 2) {
    ctx.fillStyle = '#2d485c';
    ctx.strokeStyle = '#0b253a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(-45, side * 10 - 4.5, 11, 9, 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#9ec0d4';
    ctx.fillRect(-47, side * 10 - 2.5, 3, 5);
  }

  // Outer boat hull in high-contrast safety orange/coral
  ctx.fillStyle = '#f26419';
  ctx.strokeStyle = '#0b253a';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(34, 0);
  ctx.quadraticCurveTo(32, -19, 10, -21);
  ctx.lineTo(-34, -19);
  ctx.quadraticCurveTo(-40, -19, -40, -13);
  ctx.lineTo(-40, 13);
  ctx.quadraticCurveTo(-40, 19, -34, 19);
  ctx.lineTo(10, 21);
  ctx.quadraticCurveTo(32, 19, 34, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Cream-white inner deck trim
  ctx.fillStyle = '#eff8fc';
  ctx.strokeStyle = '#c2dce8';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(26, 0);
  ctx.quadraticCurveTo(24, -14, 7, -15.5);
  ctx.lineTo(-32, -14);
  ctx.lineTo(-32, 14);
  ctx.lineTo(7, 15.5);
  ctx.quadraticCurveTo(24, 14, 26, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Mid-forward collection hopper bay on deck (brightens briefly on collection)
  const flash = skimmerBoat.collectFlash;
  ctx.fillStyle = flash > 0.05 ? '#1f6e94' : '#154d6e';
  ctx.strokeStyle = flash > 0.05 ? '#7feef5' : '#409dc2';
  ctx.lineWidth = 1.5 + flash * 0.8;
  ctx.beginPath();
  ctx.roundRect(4, -10.5, 17, 21, 3);
  ctx.fill();
  ctx.stroke();

  // Hopper grate bars
  ctx.strokeStyle = 'rgba(199, 245, 255, 0.5)';
  ctx.lineWidth = 1.2;
  for (let y = -6; y <= 6; y += 6) {
    ctx.beginPath();
    ctx.moveTo(6, y);
    ctx.lineTo(19, y);
    ctx.stroke();
  }

  // Operator cabin / helm canopy
  ctx.fillStyle = '#12364f';
  ctx.strokeStyle = '#0b253a';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(-24, -11, 22, 22, 5);
  ctx.fill();
  ctx.stroke();

  // Cabin windshield highlight
  ctx.fillStyle = '#7de2f2';
  ctx.beginPath();
  ctx.roundRect(-9, -8.5, 5, 17, 2);
  ctx.fill();

  // White cabin roof panel and softly pulsing amber status beacon
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.roundRect(-21, -7.5, 11, 15, 3);
  ctx.fill();

  const beaconGlow = 0.72 + 0.28 * Math.sin(time * 3.5);
  ctx.fillStyle = `rgba(255, 190, 61, ${beaconGlow.toFixed(3)})`;
  ctx.strokeStyle = '#0b253a';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(-15.5, 0, 2.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

/**
 * Renders the main Water Skimmer boat with subtle floating, rocking, and impact feedback.
 */
function drawSkimmerBoat(time) {
  const speed = Math.hypot(skimmerBoat.vx, skimmerBoat.vy);
  const speedRatio = Math.min(speed / skimmerBoat.maxSpeed, 1);

  // Two-harmonic buoyancy float & gentle rocking independent of player input state
  const floatDamping = 1 - speedRatio * 0.25;
  const bobY = (Math.sin(time * 2.4) * 2.6 + Math.cos(time * 4.1) * 0.7) * floatDamping;
  const surgeX = Math.cos(time * 1.7) * 1.1 * floatDamping;
  const rockAngle = Math.sin(time * 1.9) * 0.032 + Math.sin(time * 3.3) * 0.012;
  const buoyancyScale = 1 + Math.sin(time * 2.4 + 0.5) * 0.012;

  ctx.save();
  ctx.translate(skimmerBoat.x + surgeX, skimmerBoat.y + bobY);
  ctx.rotate(skimmerBoat.angle + rockAngle);
  ctx.scale(buoyancyScale, 2 - buoyancyScale);

  // Brief visibility pulse while recovering from an obstacle hit
  if (skimmerBoat.hitCooldown > 0) {
    const blink = Math.sin(time * 28) > 0 ? 0.58 : 1;
    ctx.globalAlpha = blink;
  }

  drawBoatWake(time, bobY, speedRatio);
  drawCollectionMechanism(time, speedRatio);
  drawBoatHull(time);

  // Brief red warning overlay on impact
  if (skimmerBoat.hitFlash > 0) {
    ctx.fillStyle = `rgba(255, 72, 72, ${(skimmerBoat.hitFlash * 0.55).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(-2, 0, 40, 21, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Picks a safe y-coordinate inside the river channel at x.
 */
function getRandomRiverY(x, margin) {
  const minY = getBankY(x, true) + margin;
  const maxY = getBankY(x, false) - margin;
  return minY + Math.random() * Math.max(20, maxY - minY);
}

/**
 * Creates a floating waste item positioned inside the river channel with varied drift.
 */
function createWasteItem(xPosition) {
  const type = WASTE_TYPES[Math.floor(Math.random() * WASTE_TYPES.length)];
  const spec = WASTE_CATALOG[type];
  const radius = spec.radius;
  const edgeMargin = radius + 12;
  const x = typeof xPosition === 'number'
    ? xPosition
    : edgeMargin + Math.random() * (GAME_WIDTH - edgeMargin * 2);
  const y = getRandomRiverY(x, radius + 14);

  const speed = 18 + Math.random() * 20;
  const driftAngle = Math.random() * Math.PI * 2;

  return {
    type,
    x,
    y,
    radius,
    variant: Math.floor(Math.random() * 3),
    rotation: (Math.random() - 0.5) * Math.PI * 1.4,
    spinSpeed: (Math.random() - 0.5) * 0.4,
    vx: Math.cos(driftAngle) * speed,
    vy: Math.sin(driftAngle) * speed * 0.75,
    swayFreq: 0.7 + Math.random() * 0.8,
    swayAmp: 3 + Math.random() * 4,
    swayPhase: Math.random() * Math.PI * 2,
    bobPhase: Math.random() * Math.PI * 2,
    bobAmp: 1.6 + Math.random() * 1.4,
  };
}

/**
 * Creates a non-collectible river obstacle positioned safely within the waterway.
 */
function createObstacle(forcedType) {
  const type = forcedType || OBSTACLE_TYPES[Math.floor(Math.random() * OBSTACLE_TYPES.length)];
  const spec = OBSTACLE_CATALOG[type];
  const radius = spec.radius;
  const edgeMargin = radius + 24;
  const x = edgeMargin + Math.random() * (GAME_WIDTH - edgeMargin * 2);
  const y = getRandomRiverY(x, radius + 24);

  const speed = spec.stationary ? 0 : 7 + Math.random() * 8;
  const driftAngle = Math.random() * Math.PI * 2;

  return {
    type,
    x,
    y,
    radius,
    stationary: spec.stationary,
    variant: Math.floor(Math.random() * 3),
    rotation: type === 'buoy' ? 0 : (Math.random() - 0.5) * Math.PI * 0.9,
    spinSpeed: spec.stationary || type === 'buoy' ? 0 : (Math.random() - 0.5) * 0.14,
    vx: Math.cos(driftAngle) * speed,
    vy: Math.sin(driftAngle) * speed * 0.65,
    bobPhase: Math.random() * Math.PI * 2,
    bobAmp: spec.stationary ? 0 : 1.1 + Math.random() * 0.9,
  };
}

/**
 * Generates well-spaced floating logs, rocks, buoys, and tires across the river.
 */
function setupObstacles() {
  obstacleState.items = [];
  const minSpacing = 115;

  // Ensure every obstacle category is represented at least once
  const initialTypes = ['log', 'rock', 'buoy', 'tire'];

  for (let i = 0; i < obstacleState.initialCount; i += 1) {
    const forcedType = i < initialTypes.length ? initialTypes[i] : null;
    let candidate = createObstacle(forcedType);

    for (let attempt = 0; attempt < 25; attempt += 1) {
      const clearOfBoat = Math.hypot(candidate.x - skimmerBoat.x, candidate.y - skimmerBoat.y) >= 140;
      const clearOfOthers = obstacleState.items.every(
        (other) => Math.hypot(candidate.x - other.x, candidate.y - other.y) >= minSpacing
      );

      if (clearOfBoat && clearOfOthers) {
        break;
      }
      candidate = createObstacle(forcedType);
    }

    obstacleState.items.push(candidate);
  }
}

/**
 * Formats seconds into MM:SS display text.
 */
function formatTime(seconds) {
  const wholeSeconds = Math.ceil(Math.max(0, seconds));
  const mins = Math.floor(wholeSeconds / 60);
  const secs = wholeSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Updates the countdown timer display in the HUD when the visible second changes.
 */
function updateTimerDisplay() {
  if (!timerDisplay) {
    return;
  }

  const formatted = formatTime(gameState.remainingTime);
  if (formatted !== gameState.lastDisplayedTime) {
    gameState.lastDisplayedTime = formatted;
    timerDisplay.textContent = formatted;
  }

  timerDisplay.classList.toggle(
    'is-low-time',
    !gameState.isGameOver && gameState.remainingTime > 0 && gameState.remainingTime <= 10
  );
  timerDisplay.classList.toggle('is-ended', gameState.isGameOver);
}

/**
 * Returns an encouraging completion message based on round performance.
 */
function getCompletionMessage() {
  if (gameState.score >= 350 || gameState.collectedCount >= 18) {
    return 'Outstanding skimming! The river is sparkling clean thanks to your quick steering.';
  }
  if (gameState.score >= 180 || gameState.collectedCount >= 9) {
    return 'Great effort! You cleared plenty of river waste while navigating the hazards.';
  }
  if (gameState.collectedCount > 0) {
    return 'Good start! Scoop higher-value bottles and bags while dodging obstacles to boost your score.';
  }
  return 'Shift complete! Steer the skimmer net into floating waste to clean up the waterway.';
}

/**
 * Populates and displays the game-over screen overlay when time runs out.
 */
function showGameOverScreen() {
  if (finalScoreValue) {
    finalScoreValue.textContent = String(gameState.score);
  }
  if (finalCollectedValue) {
    finalCollectedValue.textContent = String(gameState.collectedCount);
  }
  if (finalHitsValue) {
    finalHitsValue.textContent = String(gameState.hitCount);
  }
  if (completionMessage) {
    completionMessage.textContent = getCompletionMessage();
  }

  if (wasteBreakdownList) {
    wasteBreakdownList.textContent = '';
    for (let i = 0; i < WASTE_TYPES.length; i += 1) {
      const type = WASTE_TYPES[i];
      const spec = WASTE_CATALOG[type];
      const count = gameState.collectedByType[type] || 0;

      const li = document.createElement('li');
      li.className = 'breakdown-chip';

      const dotSpan = document.createElement('span');
      dotSpan.className = 'breakdown-dot';
      dotSpan.style.backgroundColor = spec.color;

      const nameSpan = document.createElement('span');
      nameSpan.textContent = spec.label;

      const countSpan = document.createElement('span');
      countSpan.className = 'breakdown-count';
      countSpan.textContent = String(count);

      li.appendChild(dotSpan);
      li.appendChild(nameSpan);
      li.appendChild(countSpan);
      wasteBreakdownList.appendChild(li);
    }
  }

  if (gameOverScreen) {
    gameOverScreen.classList.remove('is-hidden');
  }
}

/**
 * Advances the countdown timer and ends the game when time reaches zero.
 */
function updateTimer(dt) {
  if (gameState.isGameOver) {
    return;
  }

  gameState.remainingTime = Math.max(0, gameState.remainingTime - dt);
  if (gameState.remainingTime === 0) {
    gameState.isGameOver = true;
    skimmerBoat.vx = 0;
    skimmerBoat.vy = 0;
    pressedKeys.clear();
    updateTimerDisplay();
    showGameOverScreen();
    return;
  }

  updateTimerDisplay();
}

/**
 * Gradually scales waste and obstacle speed multipliers as gameplay progresses.
 */
function updateDifficulty(dt) {
  gameState.elapsedTime += dt;
  const effectiveProgress =
    gameState.elapsedTime + gameState.collectedCount * DIFFICULTY_CONFIG.scoreSecondsEquivalent;
  const curve = 1 - Math.exp(-effectiveProgress / DIFFICULTY_CONFIG.rampTauSeconds);

  gameState.wasteSpeedMultiplier = 1 + curve * DIFFICULTY_CONFIG.maxWasteSpeedBoost;
  gameState.obstacleSpeedMultiplier = 1 + curve * DIFFICULTY_CONFIG.maxObstacleSpeedBoost;
}

/**
 * Spawns a single non-overlapping waste item safely clear of the boat and obstacles.
 */
function spawnReplenishmentWaste() {
  const minSpacing = 48;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = createWasteItem();
    const clearOfBoat = Math.hypot(candidate.x - skimmerBoat.x, candidate.y - skimmerBoat.y) >= 120;
    const clearOfWaste = wasteState.items.every(
      (other) => Math.hypot(candidate.x - other.x, candidate.y - other.y) >= minSpacing
    );
    const clearOfObstacles = obstacleState.items.every(
      (obs) => Math.hypot(candidate.x - obs.x, candidate.y - obs.y) >= obs.radius + candidate.radius + 16
    );

    if (clearOfBoat && clearOfWaste && clearOfObstacles) {
      wasteState.items.push(candidate);
      return;
    }
  }
}

/**
 * Updates slow drift and river channel containment for non-stationary obstacles.
 */
function updateObstacles(dt) {
  const speedScale = gameState.obstacleSpeedMultiplier;

  for (let i = 0; i < obstacleState.items.length; i += 1) {
    const obstacle = obstacleState.items[i];
    if (obstacle.stationary) {
      continue;
    }

    obstacle.x += obstacle.vx * speedScale * dt;
    obstacle.y += obstacle.vy * speedScale * dt;
    obstacle.rotation += obstacle.spinSpeed * speedScale * dt;

    const minX = obstacle.radius + 18;
    const maxX = GAME_WIDTH - obstacle.radius - 18;
    if (obstacle.x <= minX) {
      obstacle.x = minX;
      obstacle.vx = Math.abs(obstacle.vx);
    } else if (obstacle.x >= maxX) {
      obstacle.x = maxX;
      obstacle.vx = -Math.abs(obstacle.vx);
    }

    const bankMargin = obstacle.radius + 20;
    const minY = getBankY(obstacle.x, true) + bankMargin;
    const maxY = getBankY(obstacle.x, false) - bankMargin;
    if (obstacle.y <= minY) {
      obstacle.y = minY;
      obstacle.vy = Math.abs(obstacle.vy);
    } else if (obstacle.y >= maxY) {
      obstacle.y = maxY;
      obstacle.vy = -Math.abs(obstacle.vy);
    }
  }
}

/**
 * Generates an initial set of non-overlapping floating waste objects across the river.
 */
function setupWasteItems() {
  wasteState.items = [];
  wasteState.spawnTimer = 0;
  const minSpacing = 48;

  for (let i = 0; i < wasteState.initialCount; i += 1) {
    let candidate = createWasteItem();

    for (let attempt = 0; attempt < 20; attempt += 1) {
      const overlapsBoat = Math.hypot(candidate.x - skimmerBoat.x, candidate.y - skimmerBoat.y) < 95;
      const overlapsOther = wasteState.items.some(
        (other) => Math.hypot(candidate.x - other.x, candidate.y - other.y) < minSpacing
      );
      const overlapsObstacle = obstacleState.items.some(
        (obs) => Math.hypot(candidate.x - obs.x, candidate.y - obs.y) < obs.radius + candidate.radius + 14
      );

      if (!overlapsBoat && !overlapsOther && !overlapsObstacle) {
        break;
      }
      candidate = createWasteItem();
    }

    wasteState.items.push(candidate);
  }
}

/**
 * Updates floating waste drift, gentle eddy sway, rotation, and playable river bounds.
 */
function updateWasteItems(dt) {
  const time = environment.time;
  const speedScale = gameState.wasteSpeedMultiplier;

  for (let i = 0; i < wasteState.items.length; i += 1) {
    const item = wasteState.items[i];
    const eddySway = Math.sin(time * item.swayFreq + item.swayPhase) * item.swayAmp;

    item.x += (item.vx * speedScale + eddySway * 0.35) * dt;
    item.y += (item.vy * speedScale + eddySway) * dt;
    item.rotation += item.spinSpeed * speedScale * dt;

    // Keep items smoothly inside the horizontal canvas boundaries
    const minX = item.radius + 10;
    const maxX = GAME_WIDTH - item.radius - 10;
    if (item.x <= minX) {
      item.x = minX;
      item.vx = Math.abs(item.vx);
    } else if (item.x >= maxX) {
      item.x = maxX;
      item.vx = -Math.abs(item.vx);
    }

    // Keep items smoothly inside the curved top and bottom riverbanks
    const bankMargin = item.radius + 14;
    const minY = getBankY(item.x, true) + bankMargin;
    const maxY = getBankY(item.x, false) - bankMargin;
    if (item.y <= minY) {
      item.y = minY;
      item.vy = Math.abs(item.vy);
    } else if (item.y >= maxY) {
      item.y = maxY;
      item.vy = -Math.abs(item.vy);
    }
  }

  // Gently replenish collected waste items so progressive gameplay continues smoothly
  if (wasteState.items.length < wasteState.targetCount) {
    wasteState.spawnTimer += dt;
    const spawnRatio =
      (speedScale - 1) / DIFFICULTY_CONFIG.maxWasteSpeedBoost;
    const interval =
      DIFFICULTY_CONFIG.baseWasteSpawnInterval -
      spawnRatio *
        (DIFFICULTY_CONFIG.baseWasteSpawnInterval - DIFFICULTY_CONFIG.minWasteSpawnInterval);

    if (wasteState.spawnTimer >= interval) {
      wasteState.spawnTimer = 0;
      spawnReplenishmentWaste();
    }
  } else {
    wasteState.spawnTimer = 0;
  }
}

/**
 * Draws a subtle submerged shadow and water ripple ring beneath a floating item.
 */
function drawWasteWaterContact(item, time, bobY) {
  const ripplePulse = (time * 0.65 + item.bobPhase * 0.2) % 1;
  const ringAlpha = (1 - ripplePulse) * 0.26;

  ctx.strokeStyle = `rgba(218, 250, 255, ${ringAlpha.toFixed(3)})`;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.ellipse(
    0,
    1,
    item.radius * (0.75 + ripplePulse * 0.45),
    item.radius * (0.45 + ripplePulse * 0.3),
    0,
    0,
    Math.PI * 2
  );
  ctx.stroke();

  ctx.fillStyle = 'rgba(4, 22, 38, 0.26)';
  ctx.beginPath();
  ctx.ellipse(1, 3 - bobY * 0.3, item.radius * 0.72, item.radius * 0.42, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawPlasticBottle(variant) {
  const labelColors = ['#2aa8e0', '#38b87c', '#ff9f43'];
  const capColors = ['#e84a5f', '#268bd2', '#e84a5f'];

  // Translucent plastic body
  ctx.fillStyle = 'rgba(210, 245, 255, 0.86)';
  ctx.strokeStyle = '#0e354d';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(-12, -5.5, 19, 11, 3);
  ctx.fill();
  ctx.stroke();

  // Tapered bottle neck
  ctx.beginPath();
  ctx.moveTo(7, -4.5);
  ctx.lineTo(12, -2.5);
  ctx.lineTo(12, 2.5);
  ctx.lineTo(7, 4.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Colored wrap label
  ctx.fillStyle = labelColors[variant % labelColors.length];
  ctx.fillRect(-5, -5, 8, 10);

  // Screw cap
  ctx.fillStyle = capColors[variant % capColors.length];
  ctx.strokeStyle = '#0e354d';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.roundRect(11.5, -2.6, 3.5, 5.2, 1);
  ctx.fill();
  ctx.stroke();

  // Plastic specular highlight
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-9, -2.8);
  ctx.lineTo(5, -2.8);
  ctx.stroke();
}

function drawPlasticBag(variant) {
  const stripeColors = ['#5bc0eb', '#f4a261', '#6bcb77'];

  // Bag handles
  ctx.strokeStyle = 'rgba(245, 250, 255, 0.9)';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-9, -4);
  ctx.quadraticCurveTo(-16, -9, -12, -2);
  ctx.moveTo(-9, 4);
  ctx.quadraticCurveTo(-16, 9, -12, 2);
  ctx.stroke();

  // Billowing bag body
  ctx.fillStyle = 'rgba(244, 249, 255, 0.86)';
  ctx.strokeStyle = '#335870';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(-10, -7);
  ctx.quadraticCurveTo(0, -12, 11, -7);
  ctx.quadraticCurveTo(15, 0, 10, 8);
  ctx.quadraticCurveTo(0, 11, -10, 6);
  ctx.quadraticCurveTo(-13, 0, -10, -7);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Printed stripe and wrinkle crease
  ctx.strokeStyle = stripeColors[variant % stripeColors.length];
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-5, -3);
  ctx.quadraticCurveTo(2, -1, 8, -3.5);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(130, 170, 195, 0.6)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-4, 3);
  ctx.quadraticCurveTo(3, 5, 7, 2);
  ctx.stroke();
}

function drawSodaCan(variant) {
  const canColors = ['#e63946', '#2ec4b6', '#ff9f1c'];

  // Metallic cylinder body
  ctx.fillStyle = canColors[variant % canColors.length];
  ctx.strokeStyle = '#0e354d';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(-9, -6, 18, 12, 2.5);
  ctx.fill();
  ctx.stroke();

  // Silver top and bottom rims
  ctx.fillStyle = '#dfe7ed';
  ctx.fillRect(-9.5, -5.5, 2.5, 11);
  ctx.fillRect(7, -5.5, 2.5, 11);

  // Diagonal white stripe and specular sheen
  ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
  ctx.fillRect(-4, -4, 8, 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.fillRect(-5, 1.5, 10, 2);
}

function drawTakeoutCup(variant) {
  const sleeveColors = ['#c97b42', '#e05a47', '#3d9970'];

  // Tapered cup body
  ctx.fillStyle = '#f6ebd8';
  ctx.strokeStyle = '#0e354d';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(-9, -5);
  ctx.lineTo(7, -7);
  ctx.lineTo(7, 7);
  ctx.lineTo(-9, 5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Cardboard sleeve
  ctx.fillStyle = sleeveColors[variant % sleeveColors.length];
  ctx.fillRect(-4, -5.6, 6, 11.2);

  // Plastic lid + straw
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#0e354d';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(6.5, -8, 3.5, 16, 1.5);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#ff6b6b';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(10, -2);
  ctx.lineTo(15, -6);
  ctx.stroke();
}

function drawCartonBox(variant) {
  const cartonColors = ['#ffd166', '#90dbf4', '#d9b07e'];

  // Floating carton / crushed box
  ctx.fillStyle = cartonColors[variant % cartonColors.length];
  ctx.strokeStyle = '#0e354d';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(-11, -7.5, 20, 15, 2);
  ctx.fill();
  ctx.stroke();

  // Gable fold / seam line
  ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.fillRect(-10, -6.5, 18, 4);

  ctx.strokeStyle = '#0e354d';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(5, -7.5);
  ctx.lineTo(5, 7.5);
  ctx.stroke();
}

const WASTE_DRAWERS = {
  bottle: drawPlasticBottle,
  bag: drawPlasticBag,
  can: drawSodaCan,
  cup: drawTakeoutCup,
  carton: drawCartonBox,
};

/**
 * Renders all floating waste items in the river with gentle bobbing and water ripples.
 */
function drawWasteItems(time) {
  for (let i = 0; i < wasteState.items.length; i += 1) {
    const item = wasteState.items[i];
    const bobY = Math.sin(time * 2.3 + item.bobPhase) * item.bobAmp;
    const tilt = Math.sin(time * 1.7 + item.bobPhase) * 0.08;
    const drawer = WASTE_DRAWERS[item.type] || drawPlasticBottle;

    ctx.save();
    ctx.translate(item.x, item.y + bobY);
    drawWasteWaterContact(item, time, bobY);
    ctx.rotate(item.rotation + tilt);
    drawer(item.variant);
    ctx.restore();
  }
}

/**
 * Returns the catalog entry for a waste category.
 */
function getWasteSpec(type) {
  return WASTE_CATALOG[type] || WASTE_CATALOG.can;
}

/**
 * Updates the score and collected-item HUD elements immediately.
 */
function updateScoreDisplay(lastDelta) {
  if (scoreDisplay) {
    scoreDisplay.textContent = String(gameState.score);
    scoreDisplay.classList.remove('is-updated', 'is-penalty');
  }
  if (collectedDisplay) {
    collectedDisplay.textContent = String(gameState.collectedCount);
  }
  if (scoreDelta) {
    scoreDelta.classList.remove('is-visible', 'is-penalty');
  }

  if (typeof lastDelta === 'number' && lastDelta !== 0) {
    const isPenalty = lastDelta < 0;
    if (scoreDelta) {
      scoreDelta.textContent = isPenalty ? String(lastDelta) : `+${lastDelta}`;
      scoreDelta.classList.add('is-visible');
      if (isPenalty) {
        scoreDelta.classList.add('is-penalty');
      }
    }
    if (scoreDisplay) {
      scoreDisplay.classList.add(isPenalty ? 'is-penalty' : 'is-updated');
    }

    if (gameState.scoreFlashTimerId !== null) {
      window.clearTimeout(gameState.scoreFlashTimerId);
    }
    gameState.scoreFlashTimerId = window.setTimeout(() => {
      if (scoreDelta) {
        scoreDelta.classList.remove('is-visible', 'is-penalty');
      }
      if (scoreDisplay) {
        scoreDisplay.classList.remove('is-updated', 'is-penalty');
      }
      gameState.scoreFlashTimerId = null;
    }, 550);
  } else if (scoreDelta) {
    scoreDelta.textContent = '';
  }
}

/**
 * Transforms a world-space point into the boat's rotated local coordinate space.
 */
function toBoatLocal(worldX, worldY) {
  const dx = worldX - skimmerBoat.x;
  const dy = worldY - skimmerBoat.y;
  const cosA = Math.cos(-skimmerBoat.angle);
  const sinA = Math.sin(-skimmerBoat.angle);
  return {
    x: dx * cosA - dy * sinA,
    y: dx * sinA + dy * cosA,
  };
}

/**
 * Returns true if a circle in boat-local space overlaps an axis-aligned local box.
 */
function circleHitsLocalBox(localX, localY, radius, minX, maxX, minY, maxY) {
  const closestX = Math.max(minX, Math.min(maxX, localX));
  const closestY = Math.max(minY, Math.min(maxY, localY));
  const distX = localX - closestX;
  const distY = localY - closestY;
  return distX * distX + distY * distY <= radius * radius;
}

/**
 * Awards points for a collected waste item and triggers UI/canvas splash feedback.
 */
function awardPointsForWaste(item) {
  const spec = getWasteSpec(item.type);
  gameState.score += spec.points;
  gameState.collectedCount += 1;
  gameState.collectedByType[item.type] = (gameState.collectedByType[item.type] || 0) + 1;

  updateScoreDisplay(spec.points);

  skimmerBoat.collectFlash = 1;
  const particles = [];
  for (let i = 0; i < 7; i += 1) {
    const angle = (Math.PI * 2 * i) / 7 + (Math.random() - 0.5) * 0.35;
    particles.push({
      angle,
      speed: 28 + Math.random() * 26,
      size: 2 + Math.random() * 1.8,
    });
  }

  gameState.collectionEffects.push({
    kind: 'collect',
    x: item.x,
    y: item.y,
    text: `+${spec.points} ${spec.label}`,
    color: spec.color,
    particles,
    age: 0,
    duration: 0.78,
  });
}

/**
 * Checks if a floating waste item touches the boat's front skimmer collection area.
 */
function isInCollectionArea(item) {
  const local = toBoatLocal(item.x, item.y);
  // Front skimmer net/scoop region spans local x: [26, 58], y: [-21, 21]
  return circleHitsLocalBox(local.x, local.y, item.radius * 0.95, 26, 58, -21, 21);
}

/**
 * Detects waste contacts with the skimmer scoop, removes collected items, and awards points.
 */
function checkWasteCollections() {
  for (let i = wasteState.items.length - 1; i >= 0; i -= 1) {
    const item = wasteState.items[i];
    if (!isInCollectionArea(item)) {
      continue;
    }

    awardPointsForWaste(item);
    wasteState.items.splice(i, 1);
  }
}

/**
 * Checks whether an obstacle overlaps the boat's solid hull footprint.
 */
function doesObstacleHitBoat(obstacle) {
  const spec = OBSTACLE_CATALOG[obstacle.type] || OBSTACLE_CATALOG.rock;

  if (obstacle.type === 'log') {
    // Sample three circles along the rotated log spine for accurate elongated collision
    const cosR = Math.cos(obstacle.rotation);
    const sinR = Math.sin(obstacle.rotation);
    const offsets = [-17, 0, 17];
    for (let i = 0; i < offsets.length; i += 1) {
      const sampleX = obstacle.x + cosR * offsets[i];
      const sampleY = obstacle.y + sinR * offsets[i];
      const local = toBoatLocal(sampleX, sampleY);
      if (circleHitsLocalBox(local.x, local.y, spec.hitRadius, -38, 34, -17, 17)) {
        return true;
      }
    }
    return false;
  }

  const local = toBoatLocal(obstacle.x, obstacle.y);
  return circleHitsLocalBox(local.x, local.y, spec.hitRadius, -38, 34, -17, 17);
}

/**
 * Applies score penalty, knockback impulse, slowdown, and visual feedback on obstacle hit.
 */
function applyObstaclePenalty(obstacle) {
  const previousScore = gameState.score;
  gameState.score = Math.max(0, gameState.score - OBSTACLE_HIT_PENALTY);
  const actualLoss = gameState.score - previousScore;

  gameState.hitCount += 1;
  updateScoreDisplay(actualLoss);

  // Push the boat smoothly away from the obstacle center
  let dx = skimmerBoat.x - obstacle.x;
  let dy = skimmerBoat.y - obstacle.y;
  const dist = Math.hypot(dx, dy) || 1;
  dx /= dist;
  dy /= dist;

  skimmerBoat.vx = dx * 210;
  skimmerBoat.vy = dy * 210;
  skimmerBoat.x += dx * 8;
  skimmerBoat.y += dy * 8;
  clampBoatToRiver();

  skimmerBoat.hitCooldown = 1.1;
  skimmerBoat.hitFlash = 1;
  skimmerBoat.hitSlowTimer = 0.45;
  gameState.screenShake = 0.25;

  const impactX = (skimmerBoat.x + obstacle.x) * 0.5;
  const impactY = (skimmerBoat.y + obstacle.y) * 0.5;
  gameState.collectionEffects.push({
    kind: 'hit',
    x: impactX,
    y: impactY,
    text: actualLoss < 0 ? `${actualLoss} Impact!` : 'Impact!',
    color: '#ff6b6b',
    age: 0,
    duration: 0.8,
  });
}

/**
 * Detects boat collisions with river obstacles without affecting waste collection.
 */
function checkObstacleCollisions() {
  if (skimmerBoat.hitCooldown > 0) {
    return;
  }

  for (let i = 0; i < obstacleState.items.length; i += 1) {
    const obstacle = obstacleState.items[i];
    if (doesObstacleHitBoat(obstacle)) {
      applyObstaclePenalty(obstacle);
      break;
    }
  }
}

/**
 * Updates short-lived splash/impact popups and boat feedback timers.
 */
function updateCollectionEffects(dt) {
  if (skimmerBoat.collectFlash > 0) {
    skimmerBoat.collectFlash = Math.max(0, skimmerBoat.collectFlash - dt * 4);
  }
  if (skimmerBoat.hitCooldown > 0) {
    skimmerBoat.hitCooldown = Math.max(0, skimmerBoat.hitCooldown - dt);
  }
  if (skimmerBoat.hitFlash > 0) {
    skimmerBoat.hitFlash = Math.max(0, skimmerBoat.hitFlash - dt * 3.5);
  }
  if (skimmerBoat.hitSlowTimer > 0) {
    skimmerBoat.hitSlowTimer = Math.max(0, skimmerBoat.hitSlowTimer - dt);
  }
  if (gameState.screenShake > 0) {
    gameState.screenShake = Math.max(0, gameState.screenShake - dt);
  }

  for (let i = gameState.collectionEffects.length - 1; i >= 0; i -= 1) {
    const effect = gameState.collectionEffects[i];
    effect.age += dt;
    if (effect.age >= effect.duration) {
      gameState.collectionEffects.splice(i, 1);
    }
  }
}

/**
 * Renders splash rings, droplet bursts, and floating score popups.
 */
function drawCollectionEffects() {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 13px system-ui, -apple-system, sans-serif';

  for (let i = 0; i < gameState.collectionEffects.length; i += 1) {
    const effect = gameState.collectionEffects[i];
    const progress = effect.age / effect.duration;
    const alpha = Math.max(0, 1 - progress);
    const isHit = effect.kind === 'hit';

    // Outer water/impact ring
    ctx.strokeStyle = isHit
      ? `rgba(255, 107, 107, ${(alpha * 0.9).toFixed(3)})`
      : `rgba(184, 251, 255, ${(alpha * 0.85).toFixed(3)})`;
    ctx.lineWidth = isHit ? 2.6 : 2;
    ctx.beginPath();
    ctx.arc(effect.x, effect.y, (isHit ? 14 : 10) + progress * 24, 0, Math.PI * 2);
    ctx.stroke();

    if (!isHit) {
      // Secondary inner ripple and radial splash droplets on collection
      ctx.strokeStyle = `rgba(127, 227, 255, ${(alpha * 0.55).toFixed(3)})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(effect.x, effect.y, 4 + progress * 15, 0, Math.PI * 2);
      ctx.stroke();

      if (effect.particles) {
        ctx.fillStyle = `rgba(224, 252, 255, ${(alpha * 0.9).toFixed(3)})`;
        for (let p = 0; p < effect.particles.length; p += 1) {
          const drop = effect.particles[p];
          const dist = drop.speed * effect.age;
          const px = effect.x + Math.cos(drop.angle) * dist;
          const py = effect.y + Math.sin(drop.angle) * dist;
          ctx.beginPath();
          ctx.arc(px, py, drop.size * (1 - progress * 0.45), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    const labelY = effect.y - 12 - progress * 24;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(4, 21, 36, 0.72)';
    ctx.fillText(effect.text, effect.x + 1, labelY + 1.5);
    ctx.fillStyle = effect.color || '#ffe885';
    ctx.fillText(effect.text, effect.x, labelY);
    ctx.globalAlpha = 1;
  }

  ctx.restore();
}

/**
 * Draws water disturbance rings and shadows around river obstacles.
 */
function drawObstacleWaterContact(obstacle, time, bobY) {
  const pulse = (time * 0.5 + obstacle.bobPhase * 0.25) % 1;
  const ringAlpha = (1 - pulse) * 0.32;

  ctx.fillStyle = 'rgba(3, 18, 32, 0.36)';
  ctx.beginPath();
  ctx.ellipse(2, 4 - bobY * 0.25, obstacle.radius * 0.95, obstacle.radius * 0.65, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = `rgba(224, 251, 255, ${ringAlpha.toFixed(3)})`;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(
    0,
    1,
    obstacle.radius * (0.88 + pulse * 0.38),
    obstacle.radius * (0.62 + pulse * 0.28),
    0,
    0,
    Math.PI * 2
  );
  ctx.stroke();

  if (obstacle.stationary) {
    // Current-breaking white-water foam arc on the upstream side of stationary rocks
    ctx.strokeStyle = 'rgba(235, 252, 255, 0.48)';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, obstacle.radius * 0.95, Math.PI * 0.68, Math.PI * 1.32);
    ctx.stroke();
  }
}

function drawFloatingLog() {
  // Protruding branch stub
  ctx.fillStyle = '#5c3a1e';
  ctx.strokeStyle = '#081824';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(4, -8);
  ctx.lineTo(13, -17);
  ctx.lineTo(17, -14);
  ctx.lineTo(11, -7);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Main cylindrical log body
  ctx.fillStyle = '#6f4726';
  ctx.beginPath();
  ctx.roundRect(-27, -9, 54, 18, 6);
  ctx.fill();
  ctx.stroke();

  // Exposed lighter wood grain on the cut ends
  ctx.fillStyle = '#c49a6c';
  ctx.beginPath();
  ctx.ellipse(-25, 0, 3.2, 7.2, 0, 0, Math.PI * 2);
  ctx.ellipse(25, 0, 3.2, 7.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Bark grain grooves and moss patch
  ctx.strokeStyle = '#472b14';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-17, -4);
  ctx.lineTo(15, -4);
  ctx.moveTo(-12, 3);
  ctx.lineTo(18, 3);
  ctx.stroke();

  ctx.fillStyle = '#4d7c3f';
  ctx.beginPath();
  ctx.ellipse(-6, -5.5, 7, 2.5, 0.1, 0, Math.PI * 2);
  ctx.fill();
}

function drawRiverRock(variant) {
  const shadeShift = variant === 1 ? '#5b6b78' : '#4e5d6a';

  // Angular multi-faceted boulder silhouette
  ctx.fillStyle = shadeShift;
  ctx.strokeStyle = '#081824';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-22, -4);
  ctx.lineTo(-14, -18);
  ctx.lineTo(6, -21);
  ctx.lineTo(22, -9);
  ctx.lineTo(20, 11);
  ctx.lineTo(4, 20);
  ctx.lineTo(-16, 15);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Sunlit upper facet
  ctx.fillStyle = '#7b8d9c';
  ctx.beginPath();
  ctx.moveTo(-16, -4);
  ctx.lineTo(-11, -14);
  ctx.lineTo(4, -17);
  ctx.lineTo(13, -7);
  ctx.lineTo(2, -1);
  ctx.closePath();
  ctx.fill();

  // Deep shadow crack/facet
  ctx.fillStyle = '#333f4a';
  ctx.beginPath();
  ctx.moveTo(-12, 12);
  ctx.lineTo(3, 17);
  ctx.lineTo(17, 9);
  ctx.lineTo(8, 3);
  ctx.closePath();
  ctx.fill();
}

function drawHazardBuoy(time) {
  // Base float ring in hazard red and white stripes
  ctx.fillStyle = '#d62828';
  ctx.strokeStyle = '#081824';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 17, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8f9fa';
  for (let i = 0; i < 4; i += 1) {
    const startAngle = i * (Math.PI / 2) + 0.15;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 16, startAngle, startAngle + 0.55);
    ctx.closePath();
    ctx.fill();
  }

  // Dark steel tower collar
  ctx.fillStyle = '#243642';
  ctx.strokeStyle = '#081824';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Blinking hazard beacon on top
  const blink = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(time * 5));
  ctx.fillStyle = `rgba(255, 77, 77, ${blink.toFixed(3)})`;
  ctx.beginPath();
  ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
  ctx.fill();
}

function drawHeavyTire() {
  // Chunky dark rubber torus
  ctx.fillStyle = '#222830';
  ctx.strokeStyle = '#081824';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 19, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Inner water-filled tire hollow
  ctx.fillStyle = '#0d3f5e';
  ctx.beginPath();
  ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Subtle sidewall tread ridges
  ctx.strokeStyle = '#485461';
  ctx.lineWidth = 1.8;
  for (let i = 0; i < 6; i += 1) {
    const a = (i * Math.PI) / 3;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 11, Math.sin(a) * 11);
    ctx.lineTo(Math.cos(a) * 16.5, Math.sin(a) * 16.5);
    ctx.stroke();
  }
}

const OBSTACLE_DRAWERS = {
  log: (obs) => drawFloatingLog(obs.variant),
  rock: (obs) => drawRiverRock(obs.variant),
  buoy: (obs, time) => drawHazardBuoy(time),
  tire: (obs) => drawHeavyTire(obs.variant),
};

/**
 * Renders all non-collectible river obstacles.
 */
function drawObstacles(time) {
  for (let i = 0; i < obstacleState.items.length; i += 1) {
    const obstacle = obstacleState.items[i];
    const bobY = obstacle.stationary
      ? 0
      : Math.sin(time * 1.9 + obstacle.bobPhase) * obstacle.bobAmp;
    const tilt = obstacle.stationary
      ? 0
      : Math.sin(time * 1.4 + obstacle.bobPhase) * 0.04;
    const drawer = OBSTACLE_DRAWERS[obstacle.type] || drawRiverRock;

    ctx.save();
    ctx.translate(obstacle.x, obstacle.y + bobY);
    drawObstacleWaterContact(obstacle, time, bobY);
    ctx.rotate(obstacle.rotation + tilt);
    drawer(obstacle, time);
    ctx.restore();
  }
}

/**
 * Draws all layers of the river environment in back-to-front order.
 */
function renderEnvironment() {
  ctx.save();
  if (gameState.screenShake > 0) {
    const intensity = (gameState.screenShake / 0.25) * 4;
    const shakeX = (Math.random() - 0.5) * 2 * intensity;
    const shakeY = (Math.random() - 0.5) * 2 * intensity;
    ctx.translate(shakeX, shakeY);
  }

  drawRiverWater();
  drawWavePatterns(environment.time);
  drawCurrentDetails(environment.time);
  drawRiverBanks(environment.time);
  drawObstacles(environment.time);
  drawWasteItems(environment.time);
  drawSkimmerBoat(environment.time);
  drawCollectionEffects();
  ctx.restore();
}

/**
 * Resolves a keyboard event into a tracked control token, if mapped.
 */
function getControlToken(event) {
  if (ALL_CONTROL_KEYS.has(event.code)) {
    return event.code;
  }
  const lowerKey = event.key ? event.key.toLowerCase() : '';
  return ALL_CONTROL_KEYS.has(lowerKey) ? lowerKey : null;
}

/**
 * Returns true when any key mapped to the given direction is currently held.
 */
function isDirectionHeld(direction) {
  const keys = DIRECTION_KEYS[direction];
  for (let i = 0; i < keys.length; i += 1) {
    if (pressedKeys.has(keys[i])) {
      return true;
    }
  }
  return false;
}

let controlsInitialized = false;

/**
 * Registers keyboard listeners and clears held inputs on window blur.
 */
function setupControls() {
  if (controlsInitialized) {
    return;
  }
  controlsInitialized = true;
  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }

    const token = getControlToken(event);
    if (!token) {
      return;
    }

    if (event.code.startsWith('Arrow')) {
      event.preventDefault();
    }

    if (!gameState.hasStarted || gameState.isGameOver) {
      return;
    }

    pressedKeys.add(token);
  });

  window.addEventListener('keyup', (event) => {
    const token = getControlToken(event);
    if (token) {
      pressedKeys.delete(token);
    }
  });

  window.addEventListener('blur', () => {
    pressedKeys.clear();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      pressedKeys.clear();
    }
  });
}

/**
 * Clamps the boat inside both the canvas edges and the curved riverbanks.
 */
function clampBoatToRiver() {
  const minX = skimmerBoat.marginLeft;
  const maxX = GAME_WIDTH - skimmerBoat.marginRight;
  if (skimmerBoat.x <= minX) {
    skimmerBoat.x = minX;
    if (skimmerBoat.vx < 0) {
      skimmerBoat.vx = 0;
    }
  } else if (skimmerBoat.x >= maxX) {
    skimmerBoat.x = maxX;
    if (skimmerBoat.vx > 0) {
      skimmerBoat.vx = 0;
    }
  }

  const minY = Math.max(skimmerBoat.marginBank, getBankY(skimmerBoat.x, true) + skimmerBoat.marginBank);
  const maxY = Math.min(
    GAME_HEIGHT - skimmerBoat.marginBank,
    getBankY(skimmerBoat.x, false) - skimmerBoat.marginBank
  );
  if (skimmerBoat.y <= minY) {
    skimmerBoat.y = minY;
    if (skimmerBoat.vy < 0) {
      skimmerBoat.vy = 0;
    }
  } else if (skimmerBoat.y >= maxY) {
    skimmerBoat.y = maxY;
    if (skimmerBoat.vy > 0) {
      skimmerBoat.vy = 0;
    }
  }
}

/**
 * Updates skimmer boat velocity, position, tilt, and river boundary clamping.
 */
function updateSkimmerBoat(dt) {
  let inputX = 0;
  let inputY = 0;

  if (isDirectionHeld('left')) {
    inputX -= 1;
  }
  if (isDirectionHeld('right')) {
    inputX += 1;
  }
  if (isDirectionHeld('up')) {
    inputY -= 1;
  }
  if (isDirectionHeld('down')) {
    inputY += 1;
  }

  // Normalize diagonal input so diagonal speed matches cardinal speed
  if (inputX !== 0 && inputY !== 0) {
    const invSqrt2 = Math.SQRT1_2;
    inputX *= invSqrt2;
    inputY *= invSqrt2;
  }

  const effectiveMaxSpeed = skimmerBoat.hitSlowTimer > 0
    ? skimmerBoat.maxSpeed * 0.55
    : skimmerBoat.maxSpeed;
  const targetVx = inputX * effectiveMaxSpeed;
  const targetVy = inputY * effectiveMaxSpeed;

  const xRate = inputX !== 0 ? skimmerBoat.accelRate : skimmerBoat.dragRate;
  const yRate = inputY !== 0 ? skimmerBoat.accelRate : skimmerBoat.dragRate;
  const xBlend = 1 - Math.exp(-xRate * dt);
  const yBlend = 1 - Math.exp(-yRate * dt);

  skimmerBoat.vx += (targetVx - skimmerBoat.vx) * xBlend;
  skimmerBoat.vy += (targetVy - skimmerBoat.vy) * yBlend;

  if (Math.abs(skimmerBoat.vx) < 0.5 && inputX === 0) {
    skimmerBoat.vx = 0;
  }
  if (Math.abs(skimmerBoat.vy) < 0.5 && inputY === 0) {
    skimmerBoat.vy = 0;
  }

  skimmerBoat.x += skimmerBoat.vx * dt;
  skimmerBoat.y += skimmerBoat.vy * dt;

  clampBoatToRiver();

  // Smoothly bank the bow angle toward vertical steering velocity
  const targetAngle = (skimmerBoat.vy / skimmerBoat.maxSpeed) * 0.26;
  const angleBlend = 1 - Math.exp(-10 * dt);
  skimmerBoat.angle += (targetAngle - skimmerBoat.angle) * angleBlend;
}

/**
 * Resets round state so gameplay starts fresh from the start screen or replay.
 */
function resetRoundState() {
  gameState.score = 0;
  gameState.collectedCount = 0;
  gameState.hitCount = 0;
  gameState.elapsedTime = 0;
  gameState.remainingTime = GAME_DURATION_SECONDS;
  gameState.lastDisplayedTime = '';
  gameState.isGameOver = false;
  gameState.wasteSpeedMultiplier = 1;
  gameState.obstacleSpeedMultiplier = 1;
  gameState.screenShake = 0;
  gameState.collectionEffects = [];

  skimmerBoat.x = 220;
  skimmerBoat.y = GAME_HEIGHT / 2;
  skimmerBoat.vx = 0;
  skimmerBoat.vy = 0;
  skimmerBoat.angle = 0;
  skimmerBoat.collectFlash = 0;
  skimmerBoat.hitCooldown = 0;
  skimmerBoat.hitFlash = 0;
  skimmerBoat.hitSlowTimer = 0;

  for (let i = 0; i < WASTE_TYPES.length; i += 1) {
    gameState.collectedByType[WASTE_TYPES[i]] = 0;
  }
  if (gameState.scoreFlashTimerId !== null) {
    window.clearTimeout(gameState.scoreFlashTimerId);
    gameState.scoreFlashTimerId = null;
  }

  pressedKeys.clear();
  updateScoreDisplay();
  updateTimerDisplay();
  setupObstacles();
  setupWasteItems();
}

/**
 * Starts or restarts a fresh round of gameplay without refreshing the browser.
 */
function restartGame() {
  resetRoundState();
  gameState.hasStarted = true;
  environment.lastTimestamp = 0;

  if (startScreen) {
    startScreen.classList.add('is-hidden');
  }
  if (gameOverScreen) {
    gameOverScreen.classList.add('is-hidden');
  }
  if (hudRestartBtn) {
    hudRestartBtn.disabled = false;
    hudRestartBtn.blur();
  }
  if (startGameBtn) {
    startGameBtn.blur();
  }
  if (restartGameBtn) {
    restartGameBtn.blur();
  }

  renderEnvironment();

  if (environment.rafId === null) {
    environment.rafId = window.requestAnimationFrame(gameLoop);
  }
}

let startButtonBound = false;

/**
 * Wires up the Start Game and Restart Game button listeners once.
 */
function setupStartScreen() {
  if (startButtonBound) {
    return;
  }
  startButtonBound = true;
  if (startGameBtn) {
    startGameBtn.addEventListener('click', restartGame);
  }
  if (restartGameBtn) {
    restartGameBtn.addEventListener('click', restartGame);
  }
  if (hudRestartBtn) {
    hudRestartBtn.addEventListener('click', restartGame);
  }
}

/**
 * Main requestAnimationFrame loop driving consistent updates and rendering.
 */
function gameLoop(timestamp) {
  if (!environment.lastTimestamp) {
    environment.lastTimestamp = timestamp;
  }

  const dt = Math.min(Math.max((timestamp - environment.lastTimestamp) / 1000, 0), 0.05);
  environment.lastTimestamp = timestamp;

  updateEnvironment(dt);

  if (gameState.hasStarted && !gameState.isGameOver) {
    updateTimer(dt);
    if (!gameState.isGameOver) {
      updateDifficulty(dt);
      updateSkimmerBoat(dt);
      updateObstacles(dt);
      updateWasteItems(dt);
      checkWasteCollections();
      checkObstacleCollisions();
    }
  }

  updateCollectionEffects(dt);
  renderEnvironment();

  environment.rafId = window.requestAnimationFrame(gameLoop);
}

/**
 * Configures the canvas, shows the start screen, and starts the ambient render loop.
 */
function initCanvas() {
  if (!canvas || !ctx) {
    console.error('Failed to initialize 2D canvas context.');
    return;
  }

  if (environment.rafId !== null) {
    window.cancelAnimationFrame(environment.rafId);
    environment.rafId = null;
  }

  canvas.width = GAME_WIDTH;
  canvas.height = GAME_HEIGHT;

  gameState.hasStarted = false;
  if (startScreen) {
    startScreen.classList.remove('is-hidden');
  }
  if (gameOverScreen) {
    gameOverScreen.classList.add('is-hidden');
  }
  if (hudRestartBtn) {
    hudRestartBtn.disabled = true;
  }

  setupEnvironment();
  resetRoundState();
  setupControls();
  setupStartScreen();
  renderEnvironment();
  environment.lastTimestamp = 0;
  environment.rafId = window.requestAnimationFrame(gameLoop);
}

initCanvas();
