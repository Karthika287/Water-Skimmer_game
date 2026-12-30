'use strict';

const canvas = document.getElementById('gameCanvas');
const ctx = canvas ? canvas.getContext('2d') : null;

const GAME_WIDTH = 960;
const GAME_HEIGHT = 540;

/**
 * Configures the canvas logical dimensions and clears it for rendering.
 */
function initCanvas() {
  if (!canvas || !ctx) {
    console.error('Failed to initialize 2D canvas context.');
    return;
  }

  canvas.width = GAME_WIDTH;
  canvas.height = GAME_HEIGHT;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

initCanvas();
