# Acoustic dB Meter

A self-contained, real-time online decibel meter web application built with the Web Audio API, HTML5 Canvas, and Tailwind CSS.

**Live app:** https://rayala144.github.io/acoustic-db-meter/

GitHub Pages deploys the site automatically whenever changes are pushed to `master`.

## Features

- **Raw Microphone Capture:** Disables browser `echoCancellation`, `noiseSuppression`, and `autoGainControl` so dynamic range is preserved without automatic compression.
- **IEC 61672-1 Frequency Weighting:** Real-time bilinear-transform second-order section (SOS) IIR filter cascades for **A-weighting (`dBA`)**, **C-weighting (`dBC`)**, and **Z-weighting (`dBZ`)**, normalized to `0.00 dB` at `1 kHz`.
- **Time Weighting:** Exponential RMS integration supporting **Fast (`125 ms`)**, **Slow (`1.0 s`)**, and **Impulse (`35 ms` rise / `1.5 s` decay)**.
- **Real-Time Graph Visualization Stream:** 60fps scrolling time-series stream (`30s`, `60s`, `2m` windows) with NIOSH `85 dB` reference line, running `Leq` overlay, and hover crosshair inspection.
- **Instantaneous Level Bar & Peak Hold:** Segmented `20–130 dB` level bar with color-coded safety zones and decaying peak-hold marker.
- **Frequency Spectrum:** Live logarithmic `20 Hz – 20 kHz` energy distribution display.
- **Real-Life Equivalents & NIOSH Limits:** Dynamic context labels (e.g., *Quiet like a library*, *Normal conversation*, *City traffic*) and safe exposure duration based on the NIOSH `85 dBA` / `8-hour` (`3 dB` exchange rate) standard.
- **Calibration & Export:** Adjustable `0 dBFS` calibration offset (default `+94.0 dB` for `1 Pa`), **Simulate** mode for testing without a microphone, and **Export CSV** for session logs.

## Code Layout

- `index.html` contains the page structure and controls.
- `styles.css` contains the page-level and range-slider styles.
- `js/app.js` initializes the app, handles controls, and processes measurement frames.
- `js/dsp.js` implements the IEC frequency-weighting filters.
- `js/charts.js` draws the time-series graph and frequency spectrum.
- `js/data.js` contains the sound-level reference bands.

The app module imports the data, DSP, and chart modules; each measurement frame updates the readout and charts.

## Getting Started

1. Clone this repository.
2. Serve `index.html` over `HTTPS` or `localhost` (required by browsers for `navigator.mediaDevices.getUserMedia` microphone access):
   ```bash
   python3 -m http.server 8000
   ```
3. Open `http://localhost:8000` in your browser and click **Start Mic** (or **Simulate** to preview without a microphone).

## Calibration Note

Web browsers report digital full-scale levels (`dBFS`) and do not have access to your physical microphone's hardware sensitivity. The default `+94.0 dB` offset assumes `0 dBFS = 1 Pa (94 dB SPL)`. For absolute SPL accuracy, calibrate the offset slider against a `94 dB` acoustic calibrator or a dedicated Class 1/2 sound level meter.

## References

- [IEC 61672-1 Frequency Weighting](https://www.third-octave.com/a-weighting-formula/)
- [CDC / NIOSH Noise & Hearing Loss Prevention](https://archive.cdc.gov/www_cdc_gov/healthyschools/noise/signs.htm)
- [American Academy of Audiology — Levels of Noise in Decibels](https://www.audiology.org/wp-content/uploads/2023/09/PR23-Poster-NoiseChart-16x20-1.pdf)
