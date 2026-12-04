// IEC 61672-1 bilinear-transform biquad cascade filter designer
function designBiquad(b2, b1, b0, a2, a1, a0, fs) {
  const K = 2 * fs;
  const K2 = K * K;
  const B0 = b2 * K2 + b1 * K + b0;
  const B1 = -2 * b2 * K2 + 2 * b0;
  const B2 = b2 * K2 - b1 * K + b0;
  const A0 = a2 * K2 + a1 * K + a0;
  const A1 = -2 * a2 * K2 + 2 * a0;
  const A2 = a2 * K2 - a1 * K + a0;
  return {
    b0: B0 / A0, b1: B1 / A0, b2: B2 / A0,
    a1: A1 / A0, a2: A2 / A0,
    x1: 0, x2: 0, y1: 0, y2: 0
  };
}

function sectionMagAtFreq(sec, f, fs) {
  const w = (2 * Math.PI * f) / fs;
  const cos1 = Math.cos(w), sin1 = Math.sin(w);
  const cos2 = Math.cos(2 * w), sin2 = Math.sin(2 * w);
  const numR = sec.b0 + sec.b1 * cos1 + sec.b2 * cos2;
  const numI = -sec.b1 * sin1 - sec.b2 * sin2;
  const denR = 1 + sec.a1 * cos1 + sec.a2 * cos2;
  const denI = -sec.a1 * sin1 - sec.a2 * sin2;
  const numM = Math.hypot(numR, numI);
  const denM = Math.hypot(denR, denI);
  return numM / (denM || 1e-12);
}

function prewarp(fc, fs) {
  const clamped = Math.min(fc, fs * 0.48);
  return 2 * fs * Math.tan((Math.PI * clamped) / fs);
}

export function createWeightingCascade(type, fs) {
  if (type === 'Z') return [];
  const w1 = prewarp(20.598997, fs);
  const w4 = prewarp(12194.217, fs);

  const sections = [];
  // Section 1: High-pass s^2 / (s + w1)^2
  sections.push(designBiquad(1, 0, 0, 1, 2 * w1, w1 * w1, fs));

  if (type === 'A') {
    const w2 = prewarp(107.65265, fs);
    const w3 = prewarp(737.86223, fs);
    // Section 2: s^2 / ((s + w2)(s + w3))
    sections.push(designBiquad(1, 0, 0, 1, w2 + w3, w2 * w3, fs));
  }

  // Section 3: Low-pass w4^2 / (s + w4)^2
  sections.push(designBiquad(0, 0, w4 * w4, 1, 2 * w4, w4 * w4, fs));

  // Exact 0.00 dB normalization at 1000 Hz
  let gainAt1k = 1;
  for (const s of sections) {
    gainAt1k *= sectionMagAtFreq(s, 1000, fs);
  }
  if (gainAt1k > 0) {
    const inv = 1 / gainAt1k;
    sections[0].b0 *= inv;
    sections[0].b1 *= inv;
    sections[0].b2 *= inv;
  }
  return sections;
}

export function processCascade(sections, sample) {
  let x = sample;
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i];
    const y = s.b0 * x + s.b1 * s.x1 + s.b2 * s.x2 - s.a1 * s.y1 - s.a2 * s.y2;
    s.x2 = s.x1; s.x1 = x;
    s.y2 = s.y1; s.y1 = y;
    x = y;
  }
  return x;
}

