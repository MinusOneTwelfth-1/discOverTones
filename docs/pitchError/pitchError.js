"use strict";

const noteSelect = document.querySelector("#noteSelect");
const octaveSelect = document.querySelector("#octaveSelect");
const sharpCheck = document.querySelector("#sharpCheck");
const flatCheck = document.querySelector("#flatCheck");
const micButton = document.querySelector("#micButton");
const statusElement = document.querySelector("#status");
const targetName = document.querySelector("#targetName");
const targetFrequency = document.querySelector("#targetFrequency");
const errorValue = document.querySelector("#errorValue");
const errorMeter = document.querySelector("#errorMeter");
const meterIndicator = document.querySelector("#meterIndicator");
const timeScope = document.querySelector("#timeScope");
const lissajousScope = document.querySelector("#lissajousScope");
const tauSlider = document.querySelector("#tauSlider");
const tauValue = document.querySelector("#tauValue");
const tauDetail = document.querySelector("#tauDetail");
const productScope = document.querySelector("#productScope");
const productCaption = document.querySelector("#productCaption");
const yinScope = document.querySelector("#yinScope");
const yinCaption = document.querySelector("#yinCaption");

const noteOffsets = { C: 0, D: 2, E: 4, F: 5 };
const timeContext = timeScope.getContext("2d");
const lissajousContext = lissajousScope.getContext("2d");
const productContext = productScope.getContext("2d");
const yinContext = yinScope.getContext("2d");

let audioContext;
let analyser;
let micStream;
let micData;
let lastPitchCheck = 0;
let smoothedError = null;
let currentPitch = null;
let currentTargetFrequency = 329.63;
let scopePhase = 0;
let latestYinValues = null;

function getAccidental() {
  if (sharpCheck.checked) return 1;
  if (flatCheck.checked) return -1;
  return 0;
}

function getTargetDetails() {
  const note = noteSelect.value;
  const octave = Number(octaveSelect.value);
  const accidental = getAccidental();
  const midi = 12 * (octave + 1) + noteOffsets[note] + accidental;
  const frequency = 440 * 2 ** ((midi - 69) / 12);

  let accidentalName = "natural";
  if (accidental === 1) accidentalName = "sharp";
  if (accidental === -1) accidentalName = "flat";

  return {
    frequency,
    name: `${note}${octave} ${accidentalName}`,
  };
}

function updateTarget() {
  const target = getTargetDetails();
  currentTargetFrequency = target.frequency;
  targetName.textContent = target.name;
  targetFrequency.textContent = `${target.frequency.toFixed(2)} Hz`;
  smoothedError = null;
  currentPitch = null;
  updateError(null);
}

function updateError(cents) {
  if (cents === null || !Number.isFinite(cents)) {
    errorValue.textContent = "— cents";
    errorMeter.setAttribute("aria-valuenow", "0");
    meterIndicator.hidden = true;
    return;
  }

  const clamped = Math.max(-100, Math.min(100, cents));
  const sign = clamped > 0 ? "+" : "";
  errorValue.textContent = `${sign}${clamped.toFixed(1)} cents`;
  errorMeter.setAttribute("aria-valuenow", clamped.toFixed(1));
  meterIndicator.hidden = false;
  meterIndicator.style.left = `${(clamped + 100) / 2}%`;
}

function setStatus(message, state = "") {
  statusElement.textContent = message;
  statusElement.dataset.state = state;
}

function enforceExclusiveAccidental(changedCheckbox) {
  if (changedCheckbox.checked) {
    if (changedCheckbox === sharpCheck) flatCheck.checked = false;
    if (changedCheckbox === flatCheck) sharpCheck.checked = false;
  }
  updateTarget();
}

function getSampleRate() {
  return audioContext?.sampleRate ?? 44100;
}

function updateTauReadout() {
  const tau = Number(tauSlider.value);
  const sampleRate = getSampleRate();
  const milliseconds = (tau / sampleRate) * 1000;
  const frequency = sampleRate / tau;

  tauValue.textContent = `${tau} samples`;
  tauDetail.textContent = `${milliseconds.toFixed(2)} ms · ${frequency.toFixed(1)} Hz`;
  tauSlider.setAttribute(
    "aria-valuetext",
    `${tau} samples, ${milliseconds.toFixed(2)} milliseconds`,
  );
}

function detectPitch(buffer, sampleRate) {
  latestYinValues = null;
  const rms = Math.sqrt(
    buffer.reduce((sum, sample) => sum + sample * sample, 0) / buffer.length,
  );
  if (rms < 0.012) return null;

  const minTau = Math.floor(sampleRate / 1000);
  const maxTau = Math.floor(sampleRate / 50);
  const difference = new Float64Array(maxTau + 1);
  const normalized = new Float64Array(maxTau + 1);

  for (let tau = 1; tau <= maxTau; tau += 1) {
    let sum = 0;
    for (let index = 0; index < buffer.length - maxTau; index += 1) {
      const delta = buffer[index] - buffer[index + tau];
      sum += delta * delta;
    }
    difference[tau] = sum;
  }

  let runningSum = 0;
  normalized[0] = 1;
  for (let tau = 1; tau <= maxTau; tau += 1) {
    runningSum += difference[tau];
    normalized[tau] = runningSum === 0
      ? 1
      : (difference[tau] * tau) / runningSum;
  }

  let bestTau = -1;
  for (let tau = minTau; tau <= maxTau; tau += 1) {
    if (normalized[tau] < 0.16) {
      bestTau = tau;
      while (tau + 1 <= maxTau && normalized[tau + 1] < normalized[tau]) {
        tau += 1;
        bestTau = tau;
      }
      break;
    }
  }

  if (bestTau === -1) {
    let minimum = Infinity;
    for (let tau = minTau; tau <= maxTau; tau += 1) {
      if (normalized[tau] < minimum) {
        minimum = normalized[tau];
        bestTau = tau;
      }
    }
  }

  latestYinValues = normalized;

  const previous = normalized[bestTau - 1] ?? normalized[bestTau];
  const next = normalized[bestTau + 1] ?? normalized[bestTau];
  const offset = (next - previous) / (2 * (2 * normalized[bestTau] - previous - next));
  const refinedTau = bestTau + (Number.isFinite(offset) ? offset : 0);
  const frequency = sampleRate / refinedTau;

  return frequency >= 50 && frequency <= 1000 ? frequency : null;
}

function updatePitch() {
  if (!analyser || !micData) return;

  analyser.getFloatTimeDomainData(micData);
  const detected = detectPitch(micData, audioContext.sampleRate);
  currentPitch = detected;

  if (detected === null) {
    smoothedError = null;
    updateError(null);
    return;
  }

  const rawError = 1200 * Math.log2(detected / currentTargetFrequency);
  const clamped = Math.max(-100, Math.min(100, rawError));
  smoothedError = smoothedError === null
    ? clamped
    : smoothedError * 0.72 + clamped * 0.28;
  updateError(smoothedError);
}

function resizeCanvas(canvas, context) {
  const ratio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const pixelWidth = Math.round(width * ratio);
  const pixelHeight = Math.round(height * ratio);

  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }

  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { width, height };
}

function drawGrid(context, width, height) {
  context.fillStyle = "#050b14";
  context.fillRect(0, 0, width, height);

  context.strokeStyle = "#15243a";
  context.lineWidth = 1;
  context.beginPath();
  for (let column = 1; column < 10; column += 1) {
    const x = (width * column) / 10;
    context.moveTo(x, 0);
    context.lineTo(x, height);
  }
  for (let row = 1; row < 6; row += 1) {
    const y = (height * row) / 6;
    context.moveTo(0, y);
    context.lineTo(width, y);
  }
  context.stroke();

  context.strokeStyle = "#38516d";
  context.beginPath();
  context.moveTo(0, height / 2);
  context.lineTo(width, height / 2);
  context.stroke();
}

function drawTimeScope(context, width, height, now) {
  drawGrid(context, width, height);
  const middle = height / 2;
  const amplitude = height * 0.39;
  const span = 3 / currentTargetFrequency;
  const sampleCount = micData?.length ?? 0;
  const sampleRate = audioContext?.sampleRate ?? 44100;

  context.lineWidth = 2;
  context.lineJoin = "round";

  context.strokeStyle = "#43d9bd";
  context.beginPath();
  for (let x = 0; x <= width; x += 1) {
    const time = (x / width) * span;
    const sampleIndex = Math.min(
      sampleCount - 1,
      Math.max(0, Math.floor(time * sampleRate)),
    );
    const sample = sampleCount ? micData[sampleIndex] : 0;
    const y = middle - sample * amplitude;
    if (x === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.stroke();

  context.strokeStyle = "#ffb454";
  context.beginPath();
  for (let x = 0; x <= width; x += 1) {
    const time = (x / width) * span;
    const target = Math.sin(2 * Math.PI * currentTargetFrequency * time + scopePhase);
    const y = middle - target * amplitude;
    if (x === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.stroke();

  context.fillStyle = "#91a3b9";
  context.font = "11px system-ui";
  context.fillText(`${(span * 1000).toFixed(1)} ms`, 10, 18);
  context.fillText(`${currentTargetFrequency.toFixed(2)} Hz target`, 10, 34);

  if (currentPitch !== null) {
    context.fillStyle = "#43d9bd";
    context.fillText(`${currentPitch.toFixed(2)} Hz detected`, width - 120, 18);
  }

  scopePhase = (scopePhase + now * 0.0002) % (2 * Math.PI);
}

function drawLissajous(context, width, height) {
  drawGrid(context, width, height);
  const sampleCount = micData?.length ?? 0;
  const sampleRate = audioContext?.sampleRate ?? 44100;
  const span = 3 / currentTargetFrequency;
  const xScale = width * 0.42;
  const yScale = height * 0.39;

  context.strokeStyle = "#43d9bd";
  context.lineWidth = 1.8;
  context.beginPath();
  for (let index = 0; index <= 500; index += 1) {
    const time = (index / 500) * span;
    const sampleIndex = Math.min(
      sampleCount - 1,
      Math.max(0, Math.floor(time * sampleRate)),
    );
    const microphone = sampleCount ? micData[sampleIndex] : 0;
    const target = Math.sin(2 * Math.PI * currentTargetFrequency * time + scopePhase);
    const x = width / 2 + microphone * xScale;
    const y = height / 2 - target * yScale;
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.stroke();
}

function drawProductScope(context, width, height) {
  drawGrid(context, width, height);
  const middle = height / 2;
  const tau = Number(tauSlider.value);
  const sampleCount = micData?.length ?? 0;
  let productSum = 0;
  let maximum = 0;
  const products = [];

  if (sampleCount > tau) {
    for (let index = tau; index < sampleCount; index += 1) {
      const product = micData[index] * micData[index - tau];
      products.push(product);
      productSum += product;
      maximum = Math.max(maximum, Math.abs(product));
    }
  }

  const scale = maximum > 0 ? height * 0.39 / maximum : 1;
  const productMean = products.length > 0 ? productSum / products.length : 0;
  const integralY = middle - productMean * scale;

  context.strokeStyle = "#ffb454";
  context.lineWidth = 1.8;
  context.beginPath();

  for (let index = 0; index < products.length; index += 1) {
    const x = (index / Math.max(1, products.length - 1)) * width;
    const y = middle - products[index] * scale;
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }

  context.stroke();

  context.save();
  context.strokeStyle = "#86a8ff";
  context.lineWidth = 1.5;
  context.setLineDash([4, 5]);
  context.beginPath();
  context.moveTo(0, integralY);
  context.lineTo(width, integralY);
  context.stroke();
  context.restore();

  context.fillStyle = "#86a8ff";
  context.font = "11px system-ui";
  context.fillText("integral / N", width - 76, integralY - 6);

  context.fillStyle = "#91a3b9";
  context.font = "11px system-ui";
  context.fillText(`τ = ${tau} samples`, 10, 18);
  context.fillText("x[n] × x[n−τ]", 10, 34);
  productCaption.textContent =
    `x[n] × x[n−τ] · R(τ) = ${productSum.toFixed(3)} · mean = ${productMean.toFixed(4)}`;
}

function drawYinScope(context, width, height) {
  drawGrid(context, width, height);
  const tau = Number(tauSlider.value);
  const values = latestYinValues;
  const maxTau = values?.length ? values.length - 1 : 0;
  const plotTop = 24;
  const plotBottom = height - 18;
  const plotHeight = plotBottom - plotTop;
  const plotMaximum = 1.2;

  if (!values || maxTau === 0) {
    context.fillStyle = "#91a3b9";
    context.font = "12px system-ui";
    context.textAlign = "center";
    context.fillText("Start the microphone to calculate YIN", width / 2, height / 2);
    context.textAlign = "start";
    yinCaption.textContent =
      "YIN d′(τ) · threshold = 0.16 · selected τ = —";
    return;
  }

  const thresholdY = plotBottom - (0.16 / plotMaximum) * plotHeight;
  context.save();
  context.strokeStyle = "#f86f77";
  context.lineWidth = 1.5;
  context.setLineDash([5, 5]);
  context.beginPath();
  context.moveTo(0, thresholdY);
  context.lineTo(width, thresholdY);
  context.stroke();
  context.restore();

  context.strokeStyle = "#43d9bd";
  context.lineWidth = 2;
  context.beginPath();
  for (let index = 1; index <= maxTau; index += 1) {
    const x = (index / maxTau) * width;
    const value = Math.min(plotMaximum, values[index]);
    const y = plotBottom - (value / plotMaximum) * plotHeight;
    if (index === 1) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.stroke();

  const selectedTau = Math.min(tau, maxTau);
  const selectedX = (selectedTau / maxTau) * width;
  const selectedValue = values[selectedTau];
  const selectedY = plotBottom -
    (Math.min(plotMaximum, selectedValue) / plotMaximum) * plotHeight;

  context.save();
  context.strokeStyle = "#ffb454";
  context.lineWidth = 1.5;
  context.setLineDash([3, 4]);
  context.beginPath();
  context.moveTo(selectedX, plotTop);
  context.lineTo(selectedX, plotBottom);
  context.stroke();
  context.restore();

  context.fillStyle = "#ffb454";
  context.beginPath();
  context.arc(selectedX, selectedY, 4, 0, 2 * Math.PI);
  context.fill();

  context.fillStyle = "#91a3b9";
  context.font = "11px system-ui";
  context.fillText("YIN d′(τ)", 10, 18);
  context.fillText("threshold 0.16", width - 90, thresholdY - 6);
  context.fillText(`τ = ${selectedTau}`, selectedX + 7, plotTop + 12);

  yinCaption.textContent =
    `YIN d′(τ) · threshold = 0.16 · selected τ = ${selectedTau} · d′ = ${selectedValue.toFixed(3)}`;
}

function drawScopes(now) {
  const timeSize = resizeCanvas(timeScope, timeContext);
  const lissajousSize = resizeCanvas(lissajousScope, lissajousContext);
  const productSize = resizeCanvas(productScope, productContext);
  const yinSize = resizeCanvas(yinScope, yinContext);

  drawTimeScope(timeContext, timeSize.width, timeSize.height, now);
  drawLissajous(lissajousContext, lissajousSize.width, lissajousSize.height);
  drawProductScope(productContext, productSize.width, productSize.height);
  drawYinScope(yinContext, yinSize.width, yinSize.height);

  if (analyser && now - lastPitchCheck >= 120) {
    updatePitch();
    lastPitchCheck = now;
  }

  requestAnimationFrame(drawScopes);
}

async function startMicrophone() {
  try {
    setStatus("Requesting microphone access…");
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });

    audioContext = new AudioContext();
    await audioContext.resume();
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0;
    micData = new Float32Array(analyser.fftSize);
    const maxTau = Math.floor(audioContext.sampleRate / 50);
    tauSlider.max = String(maxTau);
    tauSlider.value = String(
      Math.min(maxTau, Math.max(1, Math.round(audioContext.sampleRate / currentTargetFrequency))),
    );
    updateTauReadout();

    const source = audioContext.createMediaStreamSource(micStream);
    source.connect(analyser);

    micButton.textContent = "Stop microphone";
    setStatus("Microphone active — sing or play the selected note.", "active");
  } catch (error) {
    setStatus(`Microphone unavailable: ${error.message}`, "error");
  }
}

function stopMicrophone() {
  micStream?.getTracks().forEach((track) => track.stop());
  micStream = null;
  analyser = null;
  micData = null;
  audioContext?.close();
  audioContext = null;
  currentPitch = null;
  smoothedError = null;
  latestYinValues = null;
  updateError(null);
  micButton.textContent = "Start microphone";
  setStatus("Microphone is off.");
}

async function toggleMicrophone() {
  if (micStream) stopMicrophone();
  else await startMicrophone();
}

noteSelect.addEventListener("change", updateTarget);
octaveSelect.addEventListener("change", updateTarget);
sharpCheck.addEventListener("change", () => enforceExclusiveAccidental(sharpCheck));
flatCheck.addEventListener("change", () => enforceExclusiveAccidental(flatCheck));
tauSlider.addEventListener("input", updateTauReadout);
micButton.addEventListener("click", toggleMicrophone);
window.addEventListener("beforeunload", stopMicrophone);

updateTarget();
updateTauReadout();
requestAnimationFrame(drawScopes);