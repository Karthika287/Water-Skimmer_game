'use strict';

const canvas = document.getElementById('gameCanvas');
const ctx = canvas ? canvas.getContext('2d') : null;
const scoreDisplay = document.getElementById('scoreDisplay');
const timerDisplay = document.getElementById('timerDisplay');

const GAME_WIDTH = 960;
const GAME_HEIGHT = 540;

/**
 * Draws the static water-themed backdrop onto the canvas.
 */
function drawWaterBackdrop() {
  const waterGradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
  waterGradient.addColorStop(0, '#1e78a3');
  waterGradient.addColorStop(0.55, '#115175');
  waterGradient.addColorStop(1, '#092f4a');

  ctx.fillStyle = waterGradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle horizontal ripple lines to establish the water surface feel
  ctx.strokeStyle = 'rgba(199, 245, 255, 0.12)';
  ctx.lineWidth = 2;

  for (let y = 90; y < canvas.height; y += 90) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(
      canvas.width * 0.25,
      y - 10,
      canvas.width * 0.75,
      y + 10,
      canvas.width,
      y
    );
    ctx.stroke();
  }
}

/**
 * Configures the canvas logical dimensions, resets HUD text, and renders the backdrop.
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

  drawWaterBackdrop();
}

initCanvas();
