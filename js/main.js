/**
 * js/main.js
 *
 * Orchestration layer — wires the UI controls to the visualizer.
 *
 * This file:
 *  1. Generates a random array.
 *  2. Creates a BubbleSortVisualizer and builds its timeline.
 *  3. Attaches event listeners for all control buttons.
 *  4. Keeps the UI (step counter, progress bar) in sync with the timeline.
 */

import { BubbleSortVisualizer } from './visualizers/bubbleSortVisualizer.js';

// ─── Config ──────────────────────────────────────────────────────────────────
const ARRAY_SIZE_DEFAULT = 8;
const VALUE_MIN          = 10;
const VALUE_MAX          = 100;

// ─── State ────────────────────────────────────────────────────────────────────
let currentArray = [];
let visualizer   = null;
let isPlaying    = false;
let rafId        = null;  // requestAnimationFrame id for sync loop

// ─── DOM refs ─────────────────────────────────────────────────────────────────
const svgEl          = document.getElementById('viz-svg');
const btnRandomize   = document.getElementById('btn-randomize');
const btnPlay        = document.getElementById('btn-play');
const btnPause       = document.getElementById('btn-pause');
const btnStepFwd     = document.getElementById('btn-step-fwd');
const btnStepBwd     = document.getElementById('btn-step-bwd');
const btnRestart     = document.getElementById('btn-restart');
const speedSlider    = document.getElementById('speed-slider');
const speedLabel     = document.getElementById('speed-label');
const arraySizeSlider= document.getElementById('array-size-slider');
const arraySizeLabel = document.getElementById('array-size-label');
const stepCounter    = document.getElementById('step-counter');
const progressBar    = document.getElementById('progress-bar');
const totalSteps     = document.getElementById('total-steps');
const statusBadge    = document.getElementById('status-badge');
const algorithmInfo  = document.getElementById('algorithm-info');
const btnApplyCustom   = document.getElementById('btn-apply-custom');
const inputCustomArray = document.getElementById('input-custom-array');
const customArrayError = document.getElementById('custom-array-error');

// ─── Utility ──────────────────────────────────────────────────────────────────
function randomArray(n) {
  return Array.from({ length: n }, () =>
    Math.floor(Math.random() * (VALUE_MAX - VALUE_MIN + 1)) + VALUE_MIN
  );
}

function formatSpeed(v) {
  return `${parseFloat(v).toFixed(1)}×`;
}

// ─── Sync loop — keeps UI in sync with timeline progress ─────────────────────
/**
 * This runs every animation frame while the timeline is playing.
 * It reads timeline.progress() and updates the step counter + progress bar.
 * When the timeline finishes, it stops itself and updates the status badge.
 */
function startSyncLoop() {
  cancelAnimationFrame(rafId);

  function tick() {
    if (!visualizer || !visualizer.timeline) return;

    visualizer.syncCurrentStep();
    const step  = visualizer.currentStep;
    const total = visualizer.stepMarkers.length - 1;
    const prog  = visualizer.timeline.progress();

    stepCounter.textContent = step;
    progressBar.style.width = `${prog * 100}%`;
    updateCodeHighlight();

    if (prog >= 1) {
      setStatus('done');
      setPlaying(false);
      return; // stop the loop
    }

    rafId = requestAnimationFrame(tick);
  }

  rafId = requestAnimationFrame(tick);
}

function stopSyncLoop() {
  cancelAnimationFrame(rafId);
  rafId = null;
}

// ─── Active code line highlight ──────────────────────────────────────────────
function updateCodeHighlight() {
  if (!visualizer || !visualizer.steps) return;
  const currentStepIdx = visualizer.currentStep;
  const step = visualizer.steps[currentStepIdx];
  const activeLine = step ? step.line : 0;

  // Clear previous highlights
  document.querySelectorAll('.code-line').forEach(el => {
    el.classList.remove('active-line');
  });

  if (activeLine > 0) {
    if (activeLine === 5) {
      // Highlight lines 5, 6, 7 for the swap block
      [5, 6, 7].forEach(l => {
        const lineEl = document.getElementById(`code-line-${l}`);
        if (lineEl) lineEl.classList.add('active-line');
      });
    } else {
      const lineEl = document.getElementById(`code-line-${activeLine}`);
      if (lineEl) lineEl.classList.add('active-line');
    }
  }
}

// ─── Status badge ─────────────────────────────────────────────────────────────
function setStatus(s) {
  const map = {
    idle:    { text: 'Ready',    cls: 'badge-idle'    },
    playing: { text: 'Playing',  cls: 'badge-playing' },
    paused:  { text: 'Paused',   cls: 'badge-paused'  },
    done:    { text: 'Done ✓',   cls: 'badge-done'    },
  };
  const { text, cls } = map[s] ?? map.idle;
  statusBadge.textContent = text;
  statusBadge.className   = `status-badge ${cls}`;
}

// ─── Play/Pause state helpers ─────────────────────────────────────────────────
function setPlaying(playing) {
  isPlaying = playing;
  btnPlay.classList.toggle('hidden', playing);
  btnPause.classList.toggle('hidden', !playing);
}

// ─── Core actions ─────────────────────────────────────────────────────────────
function initVisualizer(arr) {
  stopSyncLoop();

  if (!visualizer) {
    visualizer = new BubbleSortVisualizer('#viz-svg', {
      speed: parseFloat(speedSlider.value),
    });
  }

  visualizer.buildTimeline(arr);

  const total = visualizer.stepMarkers.length - 1;
  stepCounter.textContent = '0';
  totalSteps.textContent  = total;
  progressBar.style.width = '0%';

  setPlaying(false);
  setStatus('idle');
  updateCodeHighlight();

  // Update info panel with array size complexity hint
  updateAlgorithmInfo(arr.length);
}

function updateAlgorithmInfo(n) {
  const comparisons = Math.round(n * (n - 1) / 2);
  algorithmInfo.innerHTML = `
    <span class="info-chip">O(n²) time</span>
    <span class="info-chip">O(1) space</span>
    <span class="info-chip">n = ${n}</span>
    <span class="info-chip">~${comparisons} comparisons</span>
  `;
}

// ─── Event listeners ──────────────────────────────────────────────────────────
btnRandomize.addEventListener('click', () => {
  const size = parseInt(arraySizeSlider.value, 10);
  currentArray = randomArray(size);
  initVisualizer(currentArray);
});

btnPlay.addEventListener('click', () => {
  if (!visualizer) return;
  if (visualizer.isDone()) {
    // Auto-restart if already at the end
    visualizer.restart();
    visualizer.play();
  } else {
    visualizer.play();
  }
  setPlaying(true);
  setStatus('playing');
  startSyncLoop();
});

btnPause.addEventListener('click', () => {
  visualizer?.pause();
  setPlaying(false);
  setStatus('paused');
  stopSyncLoop();
});

btnStepFwd.addEventListener('click', () => {
  if (!visualizer) return;
  visualizer.stepForward();
  const step  = visualizer.currentStep;
  const total = visualizer.stepMarkers.length - 1;
  stepCounter.textContent = step;
  progressBar.style.width = `${(step / total) * 100}%`;
  updateCodeHighlight();
  setStatus('paused');
  setPlaying(false);
  stopSyncLoop();

  if (visualizer.isDone()) setStatus('done');
});

btnStepBwd.addEventListener('click', () => {
  if (!visualizer) return;
  visualizer.stepBackward();
  const step  = visualizer.currentStep;
  const total = visualizer.stepMarkers.length - 1;
  stepCounter.textContent = step;
  progressBar.style.width = `${(step / total) * 100}%`;
  updateCodeHighlight();
  setStatus('paused');
  setPlaying(false);
  stopSyncLoop();
});

btnRestart.addEventListener('click', () => {
  if (!visualizer) return;
  visualizer.restart();
  stepCounter.textContent = '0';
  progressBar.style.width = '0%';
  updateCodeHighlight();
  setPlaying(false);
  setStatus('idle');
  stopSyncLoop();
});

speedSlider.addEventListener('input', () => {
  const v = parseFloat(speedSlider.value);
  speedLabel.textContent = formatSpeed(v);
  visualizer?.setSpeed(v);
});

arraySizeSlider.addEventListener('input', () => {
  const n = parseInt(arraySizeSlider.value, 10);
  arraySizeLabel.textContent = n;
  // Live preview — only re-init if not currently playing
  if (!isPlaying) {
    currentArray = randomArray(n);
    initVisualizer(currentArray);
  }
});

btnApplyCustom.addEventListener('click', () => {
  const value = inputCustomArray.value.trim();
  if (!value) {
    showError("Please enter some numbers.");
    return;
  }

  // Parse comma-separated numbers
  const nums = value.split(',')
    .map(x => x.trim())
    .filter(x => x !== "")
    .map(Number);

  // Validation
  if (nums.some(isNaN)) {
    showError("Use commas to separate numbers.");
    return;
  }

  if (nums.length < 3) {
    showError("Min 3 elements required.");
    return;
  }

  if (nums.length > 10) {
    showError("Max 10 elements allowed.");
    return;
  }

  if (nums.some(n => n <= 0 || n > 100)) {
    showError("Values must be between 1 and 100.");
    return;
  }

  // Success
  customArrayError.classList.add('hidden');
  currentArray = nums;
  
  // Sync the slider value with the new length
  arraySizeSlider.value = nums.length;
  arraySizeLabel.textContent = nums.length;

  initVisualizer(nums);
});

function showError(msg) {
  customArrayError.textContent = msg;
  customArrayError.classList.remove('hidden');
}

// ─── Boot ─────────────────────────────────────────────────────────────────────
(function boot() {
  arraySizeLabel.textContent = arraySizeSlider.value;
  speedLabel.textContent = formatSpeed(speedSlider.value);
  currentArray = randomArray(parseInt(arraySizeSlider.value, 10));
  initVisualizer(currentArray);
})();
