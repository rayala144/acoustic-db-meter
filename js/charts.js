export function createCharts(state, el) {
  // Time-series graph
  function sizeCanvasToDisplay(canvas) {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(100, Math.floor(rect.width));
    const h = Math.max(100, Math.floor(rect.height));
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  function drawStream(now = performance.now()) {
    const { ctx, w, h } = sizeCanvasToDisplay(el.streamCanvas);
    const padL = 38, padR = 12, padT = 14, padB = 24;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const minY = 20, maxY = 130;

    ctx.clearRect(0, 0, w, h);

    const yForDb = (db) => {
      const clamped = Math.max(minY, Math.min(maxY, db));
      return padT + plotH * (1 - (clamped - minY) / (maxY - minY));
    };

    // Gridlines
    ctx.lineWidth = 1;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    [20, 40, 60, 70, 85, 100, 120].forEach((val) => {
      const y = Math.round(yForDb(val)) + 0.5;
      ctx.beginPath();
      if (val === 85) {
        ctx.strokeStyle = 'rgba(249, 115, 22, 0.45)';
        ctx.setLineDash([4, 4]);
      } else if (val === 70) {
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.25)';
        ctx.setLineDash([3, 5]);
      } else {
        ctx.strokeStyle = 'rgba(51, 65, 85, 0.45)';
        ctx.setLineDash([]);
      }
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = val === 85 ? '#fb923c' : '#64748b';
      ctx.fillText(`${val}`, padL - 6, y);
    });

    // NIOSH 85 dB label
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(251, 146, 60, 0.85)';
    ctx.fillText('NIOSH 85 dB', padL + 6, yForDb(85) - 8);

    // X-axis time labels
    const winMs = state.streamWindowSec * 1000;
    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const ticks = 4;
    for (let i = 0; i <= ticks; i++) {
      const frac = i / ticks;
      const x = padL + frac * plotW;
      const secAgo = Math.round((1 - frac) * state.streamWindowSec);
      ctx.fillText(secAgo === 0 ? 'Now' : `-${secAgo}s`, x, h - padB + 6);
    }

    if (state.history.length < 2) return;

    const tEnd = state.history[state.history.length - 1].t;
    const tStart = tEnd - winMs;
    const visible = state.history.filter(p => p.t >= tStart);
    if (visible.length < 2) return;

    const xForT = (t) => padL + ((t - tStart) / winMs) * plotW;

    // Area gradient under curve
    const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
    grad.addColorStop(0, 'rgba(56, 189, 248, 0.32)');
    grad.addColorStop(1, 'rgba(56, 189, 248, 0.01)');

    ctx.beginPath();
    ctx.moveTo(xForT(visible[0].t), padT + plotH);
    for (let i = 0; i < visible.length; i++) {
      ctx.lineTo(xForT(visible[i].t), yForDb(visible[i].db));
    }
    ctx.lineTo(xForT(visible[visible.length - 1].t), padT + plotH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Main dB line
    ctx.beginPath();
    for (let i = 0; i < visible.length; i++) {
      const x = xForT(visible[i].t);
      const y = yForDb(visible[i].db);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Leq dashed overlay
    ctx.beginPath();
    ctx.setLineDash([5, 4]);
    for (let i = 0; i < visible.length; i++) {
      const x = xForT(visible[i].t);
      const y = yForDb(visible[i].leq);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.8)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.setLineDash([]);

    // Interactive hover crosshair
    if (state.hoverX !== null && state.hoverX >= padL && state.hoverX <= w - padR) {
      const hoverT = tStart + ((state.hoverX - padL) / plotW) * winMs;
      let nearest = visible[0];
      let minDiff = Infinity;
      for (let i = 0; i < visible.length; i++) {
        const diff = Math.abs(visible[i].t - hoverT);
        if (diff < minDiff) { minDiff = diff; nearest = visible[i]; }
      }
      const nx = xForT(nearest.t);
      const ny = yForDb(nearest.db);

      ctx.beginPath();
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
      ctx.lineWidth = 1;
      ctx.moveTo(nx, padT);
      ctx.lineTo(nx, padT + plotH);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(nx, ny, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      const secAgo = Math.max(0, (tEnd - nearest.t) / 1000).toFixed(1);
      el.streamTooltip.textContent = `-${secAgo}s · ${nearest.db.toFixed(1)} dB (Leq ${nearest.leq.toFixed(1)})`;
      el.streamTooltip.classList.remove('hidden');
    } else {
      el.streamTooltip.classList.add('hidden');
    }
  }

  // Frequency spectrum (20 Hz - 20 kHz)
  function drawSpectrum(bins) {
    const { ctx, w, h } = sizeCanvasToDisplay(el.spectrumCanvas);
    const padL = 12, padR = 12, padT = 14, padB = 24;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    ctx.clearRect(0, 0, w, h);

    // Freq labels
    const fs = state.audioCtx ? state.audioCtx.sampleRate : 48000;
    const freqs = [31, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    const logMin = Math.log10(20), logMax = Math.log10(20000);
    freqs.forEach((f) => {
      const frac = (Math.log10(f) - logMin) / (logMax - logMin);
      const x = padL + frac * plotW;
      if (f === 63 || f === 250 || f === 1000 || f === 4000 || f === 16000) {
        ctx.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, x, h - padB + 6);
      }
    });

    if (!bins) return;

    const barCount = 36;
    const barGap = 3;
    const barW = Math.max(2, (plotW - barGap * (barCount - 1)) / barCount);

    for (let i = 0; i < barCount; i++) {
      const fStart = Math.pow(10, logMin + (i / barCount) * (logMax - logMin));
      const fEnd = Math.pow(10, logMin + ((i + 1) / barCount) * (logMax - logMin));
      const binStart = Math.max(1, Math.floor((fStart / (fs / 2)) * bins.length));
      const binEnd = Math.min(bins.length - 1, Math.max(binStart, Math.ceil((fEnd / (fs / 2)) * bins.length)));

      let peak = 0;
      for (let b = binStart; b <= binEnd; b++) {
        if (bins[b] > peak) peak = bins[b];
      }
      const norm = peak / 255;
      const bh = Math.max(2, norm * plotH);
      const x = padL + i * (barW + barGap);
      const y = padT + plotH - bh;

      ctx.fillStyle = norm > 0.8 ? '#fb7185' : norm > 0.55 ? '#fbbf24' : '#38bdf8';
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(x, y, barW, bh, 2) : ctx.rect(x, y, barW, bh);
      ctx.fill();
    }
  }
  return { drawStream, drawSpectrum };
}
