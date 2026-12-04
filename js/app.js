import { SOUND_BANDS } from './data.js';
import { createWeightingCascade, processCascade } from './dsp.js';
import { createCharts } from './charts.js';

'use strict';

// Application state
const state = {
  mode: 'idle', // 'idle' | 'mic' | 'sim'
  paused: false,
  fWeight: 'A', // 'A' | 'C' | 'Z'
  tWeight: 'F', // 'F' | 'S' | 'I'
  calOffset: 94.0,
  streamWindowSec: 30,

  audioCtx: null,
  micStream: null,
  analyser: null,
  timeBuf: null,
  freqBuf: null,
  filters: { A: [], C: [], Z: [] },

  // Exponential power state (in linear p^2)
  expPower: 1e-12,
  lastFrameTime: 0,

  // Current readings
  currentDb: null,
  currentDbfs: null,
  minDb: Infinity,
  maxDb: -Infinity,
  peakDb: -Infinity,
  peakHoldTime: 0,
  leqEnergySum: 0,
  leqCount: 0,

  // History for graph & CSV export
  history: [], // { t: ms, db: number, leq: number }
  csvLog: [],  // { iso: string, db: number, leq: number, weight: string }
  lastCsvTime: 0,

  // Simulation state
  simPhase: 0,
  simBaseDb: 48,
  simTargetDb: 48,
  simLastSwitch: 0,

  // UI / Hover
  rafId: null,
  hoverX: null
};

// DOM elements
const el = {
  btnMic: document.getElementById('btnMic'),
  btnMicLabel: document.getElementById('btnMicLabel'),
  btnSim: document.getElementById('btnSim'),
  btnSimLabel: document.getElementById('btnSimLabel'),
  btnPause: document.getElementById('btnPause'),
  btnPauseLabel: document.getElementById('btnPauseLabel'),
  btnReset: document.getElementById('btnReset'),
  btnExport: document.getElementById('btnExport'),

  statusBadge: document.getElementById('statusBadge'),
  statusDot: document.getElementById('statusDot'),
  statusText: document.getElementById('statusText'),
  alertBanner: document.getElementById('alertBanner'),
  alertMessage: document.getElementById('alertMessage'),
  btnCloseAlert: document.getElementById('btnCloseAlert'),

  metricTag: document.getElementById('metricTag'),
  zonePill: document.getElementById('zonePill'),
  sampleRateTag: document.getElementById('sampleRateTag'),
  dbValue: document.getElementById('dbValue'),
  dbUnit: document.getElementById('dbUnit'),
  dbfsValue: document.getElementById('dbfsValue'),
  calDisplay: document.getElementById('calDisplay'),

  contextIcon: document.getElementById('contextIcon'),
  contextTitle: document.getElementById('contextTitle'),
  contextDesc: document.getElementById('contextDesc'),
  exposureLimit: document.getElementById('exposureLimit'),

  levelBarFill: document.getElementById('levelBarFill'),
  peakHoldMarker: document.getElementById('peakHoldMarker'),
  peakHoldInline: document.getElementById('peakHoldInline'),

  statMin: document.getElementById('statMin'),
  statMax: document.getElementById('statMax'),
  statPeak: document.getElementById('statPeak'),
  statLeq: document.getElementById('statLeq'),

  streamCanvas: document.getElementById('streamCanvas'),
  streamTooltip: document.getElementById('streamTooltip'),
  spectrumCanvas: document.getElementById('spectrumCanvas'),

  fWeightDesc: document.getElementById('fWeightDesc'),
  tWeightDesc: document.getElementById('tWeightDesc'),
  calSlider: document.getElementById('calSlider'),
  calBadge: document.getElementById('calBadge'),
  btnCalDown: document.getElementById('btnCalDown'),
  btnCalUp: document.getElementById('btnCalUp'),
  btnCalReset: document.getElementById('btnCalReset'),

  referenceList: document.getElementById('referenceList')
};

const { drawStream, drawSpectrum } = createCharts(state, el);

// Reference list rendering
function renderReferenceList(activeBandIdx) {
  el.referenceList.innerHTML = SOUND_BANDS.map((b, idx) => {
    const isActive = idx === activeBandIdx;
    return `
      <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border transition ${
        isActive
          ? 'bg-sky-500/15 border-sky-500/50 text-white shadow-sm'
          : 'bg-slate-950/50 border-slate-800/70 text-slate-300'
      }">
        <div class="flex items-center gap-2.5 min-w-0">
          <span class="text-base shrink-0">${b.icon}</span>
          <div class="truncate">
            <span class="font-semibold ${isActive ? 'text-sky-200' : 'text-slate-200'}">${b.title}</span>
            <span class="text-slate-500 ml-1.5 hidden sm:inline">${b.zone}</span>
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0 mono text-[11px]">
          <span class="${isActive ? 'text-sky-300 font-bold' : 'text-slate-400'}">${b.range}</span>
        </div>
      </div>
    `;
  }).join('');
}
renderReferenceList(-1);

// Helpers and alerts
function showAlert(msg, type = 'error') {
  el.alertMessage.textContent = msg;
  el.alertBanner.className = `rounded-xl border px-4 py-3 text-sm flex items-start justify-between gap-3 ${
    type === 'error'
      ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
      : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
  }`;
  el.alertBanner.classList.remove('hidden');
}

function hideAlert() {
  el.alertBanner.classList.add('hidden');
}

function updateStatusUI() {
  if (state.mode === 'idle') {
    el.statusDot.className = 'w-2 h-2 rounded-full bg-slate-400';
    el.statusText.textContent = 'READY';
    el.statusBadge.className = 'inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700';
    el.btnMicLabel.textContent = 'Start Mic';
    el.btnSimLabel.textContent = 'Simulate';
    el.btnPause.disabled = true;
  } else if (state.paused) {
    el.statusDot.className = 'w-2 h-2 rounded-full bg-amber-400';
    el.statusText.textContent = 'PAUSED';
    el.statusBadge.className = 'inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30';
    el.btnPauseLabel.textContent = 'Resume';
    el.btnPause.disabled = false;
  } else if (state.mode === 'mic') {
    el.statusDot.className = 'w-2 h-2 rounded-full bg-emerald-400 animate-pulse';
    el.statusText.textContent = 'MIC LIVE';
    el.statusBadge.className = 'inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30';
    el.btnMicLabel.textContent = 'Stop Mic';
    el.btnSimLabel.textContent = 'Simulate';
    el.btnPauseLabel.textContent = 'Pause';
    el.btnPause.disabled = false;
  } else if (state.mode === 'sim') {
    el.statusDot.className = 'w-2 h-2 rounded-full bg-amber-400 animate-pulse';
    el.statusText.textContent = 'SIMULATED';
    el.statusBadge.className = 'inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30';
    el.btnMicLabel.textContent = 'Start Mic';
    el.btnSimLabel.textContent = 'Stop Sim';
    el.btnPauseLabel.textContent = 'Pause';
    el.btnPause.disabled = false;
  }
}

function nioshSafeTime(db) {
  if (db < 80) return 'No 8h limit';
  // NIOSH REL: 85 dBA = 8 hours, 3 dB exchange rate
  const hours = 8 / Math.pow(2, (db - 85) / 3);
  if (hours >= 24) return '24+ hrs';
  if (hours >= 1) return `${hours.toFixed(1)} hrs`;
  const mins = hours * 60;
  if (mins >= 1) return `${Math.round(mins)} min`;
  const secs = mins * 60;
  return `${Math.max(1, Math.round(secs))} sec`;
}

function getBandIndex(db) {
  for (let i = 0; i < SOUND_BANDS.length; i++) {
    if (db >= SOUND_BANDS[i].min && db < SOUND_BANDS[i].max) return i;
  }
  return 0;
}

// Audio engine controls (live microphone and simulation)
async function startMic() {
  stopAudio();
  hideAlert();
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Microphone API is unavailable in this browser context.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false
      }
    });

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') await ctx.resume();

    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 4096;
    analyser.smoothingTimeConstant = 0;
    src.connect(analyser);

    state.audioCtx = ctx;
    state.micStream = stream;
    state.analyser = analyser;
    state.timeBuf = new Float32Array(analyser.fftSize);
    state.freqBuf = new Uint8Array(analyser.frequencyBinCount);
    state.filters = {
      A: createWeightingCascade('A', ctx.sampleRate),
      C: createWeightingCascade('C', ctx.sampleRate),
      Z: []
    };
    el.sampleRateTag.textContent = `${ctx.sampleRate} Hz`;

    state.mode = 'mic';
    state.paused = false;
    state.lastFrameTime = performance.now();
    updateStatusUI();
    startLoop();
  } catch (err) {
    showAlert(`Could not access microphone (${err.message}). You can use the "Simulate" button to test the meter and visualizations.`, 'error');
    state.mode = 'idle';
    updateStatusUI();
  }
}

function startSimulation() {
  stopAudio();
  hideAlert();
  state.mode = 'sim';
  state.paused = false;
  state.lastFrameTime = performance.now();
  state.simLastSwitch = performance.now();
  state.simBaseDb = 42;
  state.simTargetDb = 42;
  el.sampleRateTag.textContent = '48000 Hz (Sim)';
  updateStatusUI();
  startLoop();
}

function stopAudio() {
  if (state.rafId) {
    cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }
  if (state.micStream) {
    state.micStream.getTracks().forEach(t => t.stop());
    state.micStream = null;
  }
  if (state.audioCtx) {
    state.audioCtx.close().catch(() => {});
    state.audioCtx = null;
  }
  state.analyser = null;
  state.mode = 'idle';
  state.paused = false;
  updateStatusUI();
}

function resetStats() {
  state.minDb = Infinity;
  state.maxDb = -Infinity;
  state.peakDb = -Infinity;
  state.leqEnergySum = 0;
  state.leqCount = 0;
  state.history = [];
  state.csvLog = [];
  el.statMin.textContent = '--.-';
  el.statMax.textContent = '--.-';
  el.statPeak.textContent = '--.-';
  el.statLeq.textContent = '--.-';
  el.peakHoldInline.textContent = '--.-';
  el.peakHoldMarker.style.opacity = '0';
  drawStream();
}

// Frame processing and acoustic math
let lastBandIdx = -1;

function processFrame(now) {
  if (state.mode === 'idle') return;
  state.rafId = requestAnimationFrame(processFrame);

  if (state.paused) {
    state.lastFrameTime = now;
    return;
  }

  const dt = Math.min(0.1, Math.max(0.001, (now - state.lastFrameTime) / 1000));
  state.lastFrameTime = now;

  let instPower = 1e-12;
  let spectrumBins = null;

  if (state.mode === 'mic' && state.analyser) {
    state.analyser.getFloatTimeDomainData(state.timeBuf);
    state.analyser.getByteFrequencyData(state.freqBuf);
    spectrumBins = state.freqBuf;

    const activeCascade = state.filters[state.fWeight];
    let sumSq = 0;
    const n = state.timeBuf.length;
    for (let i = 0; i < n; i++) {
      const wSample = activeCascade.length ? processCascade(activeCascade, state.timeBuf[i]) : state.timeBuf[i];
      sumSq += wSample * wSample;
    }
    instPower = Math.max(1e-12, sumSq / n);
  } else if (state.mode === 'sim') {
    // Cycle through realistic acoustic scenes every ~4.5 seconds
    if (now - state.simLastSwitch > 4500) {
      state.simLastSwitch = now;
      const scenes = [38, 58, 76, 89, 41, 64, 98, 43];
      state.simTargetDb = scenes[Math.floor(Math.random() * scenes.length)];
    }
    state.simBaseDb += (state.simTargetDb - state.simBaseDb) * 0.04;
    state.simPhase += dt * 5;
    const jitter = Math.sin(state.simPhase) * 1.4 + (Math.random() - 0.5) * 2.2;
    const simDb = Math.max(20, Math.min(125, state.simBaseDb + jitter));
    const simDbfs = simDb - state.calOffset;
    instPower = Math.pow(10, simDbfs / 10);

    // Synthetic spectrum for visual feedback
    spectrumBins = new Uint8Array(2048);
    const norm = Math.max(0, Math.min(1, (simDb - 20) / 100));
    for (let i = 0; i < spectrumBins.length; i++) {
      const rolloff = 1 / Math.pow(1 + i / 18, 0.72);
      const ripple = 0.75 + 0.25 * Math.sin(i * 0.2 + state.simPhase);
      spectrumBins[i] = Math.min(255, Math.floor(255 * norm * rolloff * ripple));
    }
  }

  // Apply IEC 61672-1 Time Weighting (Fast = 0.125s, Slow = 1.0s, Impulse = 0.035s rise / 1.5s fall)
  let tau = 0.125;
  if (state.tWeight === 'S') {
    tau = 1.0;
  } else if (state.tWeight === 'I') {
    tau = instPower > state.expPower ? 0.035 : 1.5;
  }
  const alpha = 1 - Math.exp(-dt / tau);
  state.expPower = state.expPower + alpha * (instPower - state.expPower);

  const rms = Math.sqrt(Math.max(1e-12, state.expPower));
  const dbfs = 20 * Math.log10(rms);
  const db = Math.max(0, dbfs + state.calOffset);

  state.currentDbfs = dbfs;
  state.currentDb = db;

  // Session Min, Max, Peak Hold, Leq
  if (db < state.minDb) state.minDb = db;
  if (db > state.maxDb) state.maxDb = db;
  if (db >= state.peakDb || (now - state.peakHoldTime > 2500)) {
    if (db >= state.peakDb) {
      state.peakDb = db;
      state.peakHoldTime = now;
    }
  }

  state.leqEnergySum += Math.pow(10, db / 10);
  state.leqCount += 1;
  const leq = 10 * Math.log10(state.leqEnergySum / state.leqCount);

  // Append history (prune > 125s)
  state.history.push({ t: now, db, leq });
  const cutoff = now - 125000;
  while (state.history.length && state.history[0].t < cutoff) {
    state.history.shift();
  }

  // CSV log at ~2 Hz
  if (now - state.lastCsvTime >= 500) {
    state.lastCsvTime = now;
    state.csvLog.push({
      iso: new Date().toISOString(),
      db: db.toFixed(2),
      leq: leq.toFixed(2),
      weight: `L${state.fWeight}${state.tWeight}`
    });
  }

  updateReadoutUI(db, dbfs, leq);
  drawStream(now);
  drawSpectrum(spectrumBins);
}

function startLoop() {
  if (state.rafId) cancelAnimationFrame(state.rafId);
  state.rafId = requestAnimationFrame(processFrame);
}

// Readout updates
function updateReadoutUI(db, dbfs, leq) {
  el.dbValue.textContent = db.toFixed(1);
  el.dbfsValue.textContent = `${dbfs.toFixed(1)} dBFS`;
  el.statMin.textContent = state.minDb.toFixed(1);
  el.statMax.textContent = state.maxDb.toFixed(1);
  el.statPeak.textContent = state.peakDb.toFixed(1);
  el.statLeq.textContent = leq.toFixed(1);
  el.peakHoldInline.textContent = state.peakDb.toFixed(1);

  // Bar fill (20 to 130 dB)
  const pct = Math.max(0, Math.min(100, ((db - 20) / 110) * 100));
  el.levelBarFill.style.width = `${pct.toFixed(2)}%`;

  const peakPct = Math.max(0, Math.min(100, ((state.peakDb - 20) / 110) * 100));
  el.peakHoldMarker.style.left = `${peakPct.toFixed(2)}%`;
  el.peakHoldMarker.style.opacity = '1';

  // Real-life context & NIOSH limit
  const bandIdx = getBandIndex(db);
  const band = SOUND_BANDS[bandIdx];
  el.contextIcon.textContent = band.icon;
  el.contextTitle.textContent = band.title;
  el.contextDesc.textContent = band.desc;
  el.zonePill.textContent = band.zone;
  el.zonePill.className = `text-xs font-semibold px-2.5 py-0.5 rounded-full border ${band.badgeClass}`;
  el.exposureLimit.textContent = nioshSafeTime(db);
  el.exposureLimit.className = `mono text-base sm:text-lg font-bold mt-0.5 ${
    db >= 100 ? 'text-rose-400' : db >= 85 ? 'text-orange-400' : db >= 75 ? 'text-amber-400' : 'text-emerald-400'
  }`;

  if (bandIdx !== lastBandIdx) {
    lastBandIdx = bandIdx;
    renderReferenceList(bandIdx);
  }
}

// Event listeners
el.btnMic.addEventListener('click', () => {
  if (state.mode === 'mic') stopAudio();
  else startMic();
});

el.btnSim.addEventListener('click', () => {
  if (state.mode === 'sim') stopAudio();
  else startSimulation();
});

el.btnPause.addEventListener('click', () => {
  if (state.mode === 'idle') return;
  state.paused = !state.paused;
  updateStatusUI();
});

el.btnReset.addEventListener('click', resetStats);
el.btnCloseAlert.addEventListener('click', hideAlert);

// Export CSV
el.btnExport.addEventListener('click', () => {
  if (!state.csvLog.length) {
    showAlert('No measurements logged yet. Start the microphone or simulation first.', 'warn');
    return;
  }
  const rows = ['timestamp_utc,level_db,leq_db,weighting'];
  state.csvLog.forEach(r => rows.push(`${r.iso},${r.db},${r.leq},${r.weight}`));
  const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `decibel-log-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
});

// Stream Window Buttons
document.querySelectorAll('.win-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    state.streamWindowSec = Number(btn.dataset.window);
    document.querySelectorAll('.win-btn').forEach(b => {
      b.className = b === btn
        ? 'win-btn px-2.5 py-1 rounded-md text-xs font-medium bg-sky-500/20 text-sky-300'
        : 'win-btn px-2.5 py-1 rounded-md text-xs font-medium text-slate-400 hover:text-slate-200';
    });
    drawStream();
  });
});

// Frequency Weighting Buttons
const fwDescriptions = {
  A: 'A-weighting models human ear sensitivity (40-phon); standard for environmental & NIOSH noise.',
  C: 'C-weighting is nearly flat across 31.5 Hz – 8 kHz; ideal for low-frequency bass & peak SPL.',
  Z: 'Z-weighting (Zero) is flat from 10 Hz to 20 kHz with no frequency attenuation.'
};
document.querySelectorAll('.fw-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    state.fWeight = btn.dataset.fweight;
    document.querySelectorAll('.fw-btn').forEach(b => {
      b.className = b === btn
        ? 'fw-btn py-2 rounded-lg text-xs font-semibold bg-sky-500 text-slate-950 transition'
        : 'fw-btn py-2 rounded-lg text-xs font-semibold text-slate-300 hover:bg-slate-800 transition';
    });
    el.fWeightDesc.textContent = fwDescriptions[state.fWeight];
    el.metricTag.textContent = `L${state.fWeight}${state.tWeight}`;
    el.dbUnit.textContent = `dB${state.fWeight}`;
  });
});

// Time Weighting Buttons
const twDescriptions = {
  F: 'Fast (125 ms) captures rapid sound fluctuations; standard for most live readings.',
  S: 'Slow (1.0 s) smooths unsteady or fluctuating noise for easier visual reading.',
  I: 'Impulse (35 ms rise, 1.5 s decay) catches sharp transient spikes like claps or impacts.'
};
document.querySelectorAll('.tw-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    state.tWeight = btn.dataset.tweight;
    document.querySelectorAll('.tw-btn').forEach(b => {
      b.className = b === btn
        ? 'tw-btn py-2 rounded-lg text-xs font-semibold bg-sky-500 text-slate-950 transition'
        : 'tw-btn py-2 rounded-lg text-xs font-semibold text-slate-300 hover:bg-slate-800 transition';
    });
    el.tWeightDesc.textContent = twDescriptions[state.tWeight];
    el.metricTag.textContent = `L${state.fWeight}${state.tWeight}`;
  });
});

// Calibration Controls
function setCalibration(val) {
  state.calOffset = Math.max(60, Math.min(130, Math.round(val * 2) / 2));
  el.calSlider.value = state.calOffset;
  const formatted = `+${state.calOffset.toFixed(1)} dB`;
  el.calBadge.textContent = formatted;
  el.calDisplay.textContent = formatted;
}
el.calSlider.addEventListener('input', (e) => setCalibration(Number(e.target.value)));
el.btnCalDown.addEventListener('click', () => setCalibration(state.calOffset - 0.5));
el.btnCalUp.addEventListener('click', () => setCalibration(state.calOffset + 0.5));
el.btnCalReset.addEventListener('click', () => setCalibration(94.0));

// Canvas hover
el.streamCanvas.addEventListener('mousemove', (e) => {
  const rect = el.streamCanvas.getBoundingClientRect();
  state.hoverX = e.clientX - rect.left;
  if (state.paused || state.mode === 'idle') drawStream();
});
el.streamCanvas.addEventListener('mouseleave', () => {
  state.hoverX = null;
  if (state.paused || state.mode === 'idle') drawStream();
});

// Initial canvas paint & resize handling
window.addEventListener('resize', () => {
  drawStream();
  drawSpectrum(null);
});
drawStream();
drawSpectrum(null);
