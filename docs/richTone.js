const frequencySlider = document.querySelector("#fundamental");
const fineFrequency = document.querySelector("#fine-frequency");
const frequencyOutput = document.querySelector("#fundamental-value");
const playStopButton = document.querySelector("#play-stop");
const volumeSlider = document.querySelector("#volume");
const volumeOutput = document.querySelector("#volume-value");
const noteDropdown = document.querySelector("#fundamental-note");
const sharpCheckbox = document.querySelector("#note-sharp");
const flatCheckbox = document.querySelector("#note-flat");
const octaveDropdown = document.querySelector("#fundamental-octave");
const pingToggle = document.querySelector("#ping-toggle");
const pingDuration = document.querySelector("#ping-duration");
const pingGap = document.querySelector("#ping-gap");
const pingDelta = document.querySelector("#ping-delta");
const pingDeltaValue = document.querySelector("#ping-delta-value");
const tremoloDb = document.querySelector("#tremolo-db");
const tremoloDbValue = document.querySelector("#tremolo-db-value");
const tremoloHz = document.querySelector("#tremolo-hz");
const tremoloHzValue = document.querySelector("#tremolo-hz-value");
const pingHarmonicCheckboxes = [...document.querySelectorAll(".ping-harmonic")];


const harmonicSliders = [
  document.querySelector("#amp-fundamental"),
  document.querySelector("#amp-first"),
  document.querySelector("#amp-second"),
  document.querySelector("#amp-third"),
  document.querySelector("#amp-fourth")
];

let audioContext = null;
let masterGain = null;
let oscillators = [];
let harmonicGains = [];
let pingTimer = null;
let highlightTimer = null;
let pingActive = false;
let pingSequenceIndex = 0;

const pingRiseSeconds = 0.2;

function updateFrequency(value) {
  const frequency = Number(value);
  if (!Number.isFinite(frequency)) return;

  fineFrequency.value = frequency;
  frequencySlider.value = frequency;
  frequencyOutput.value = `${frequency} Hz`;

  if (audioContext) {
    oscillators.forEach((oscillator, index) => {
      oscillator.frequency.setTargetAtTime(
        frequency * (index + 1),
        audioContext.currentTime,
        0.01
      );
    });
  }
}

function updateHarmonicGain(index) {
  if (!audioContext || !harmonicGains[index]) return;

  const now = audioContext.currentTime;
  const gain = harmonicGains[index].gain;
  gain.cancelScheduledValues(now);
  gain.setTargetAtTime(Number(harmonicSliders[index].value), now, 0.01);
}

function restoreHarmonicGains() {
  if (!audioContext) return;

  const now = audioContext.currentTime;
  harmonicGains.forEach((gain, index) => {
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(Number(harmonicSliders[index].value), now);
  });
}

function readBoundedInteger(input) {
  const minimum = Number(input.min);
  const maximum = Number(input.max);
  const enteredValue = Number(input.value);
  const value = Number.isFinite(enteredValue)
    ? Math.min(maximum, Math.max(minimum, enteredValue))
    : minimum;
  input.value = String(Math.round(value));
  return Number(input.value);
}

function getSelectedPingIndices() {
  return pingHarmonicCheckboxes
    .filter((checkbox) => checkbox.checked)
    .map((checkbox) => Number(checkbox.value));
}

function clearPingHighlight() {
  harmonicSliders.forEach((slider) => {
    slider.parentElement.classList.remove("ping-active");
  });
}

function createTremoloCurve(baseGain, boostedGain, durationSeconds, riseDuration, depthDb, rateHz) {
  const samplesPerSecond = Math.max(100, rateHz * 100);
  const sampleCount = Math.ceil(durationSeconds * samplesPerSecond) + 1;
  const curve = new Float32Array(sampleCount);
  const decayDuration = durationSeconds - riseDuration;

  for (let index = 0; index < sampleCount; index += 1) {
    const time = (index / (sampleCount - 1)) * durationSeconds;
    let pingGain;
    let depthEnvelope;

    if (time <= riseDuration) {
      const riseProgress = time / riseDuration;
      pingGain = baseGain + (boostedGain - baseGain) * riseProgress;
      depthEnvelope = depthDb;
    } else {
      const decayProgress = (time - riseDuration) / decayDuration;
      pingGain = boostedGain * (baseGain / boostedGain) ** decayProgress;
      depthEnvelope = depthDb * (pingGain - baseGain) / (boostedGain - baseGain);
    }

    const tremoloDb = depthEnvelope * Math.sin(2 * Math.PI * rateHz * time);
    curve[index] = pingGain * 10 ** (tremoloDb / 20);
  }

  curve[curve.length - 1] = baseGain;
  return curve;
}

function applyPing(index, durationSeconds) {
  const gain = harmonicGains[index].gain;
  const baseGain = Number(harmonicSliders[index].value);
  const boostedGain = baseGain * 10 ** (Number(pingDelta.value) / 20);
  const depthDb = Number(tremoloDb.value);
  const rateHz = Number(tremoloHz.value);
  const now = audioContext.currentTime;
  const riseDuration = Math.min(pingRiseSeconds, durationSeconds);
  const pingEnd = now + durationSeconds;

  gain.cancelScheduledValues(now);

  if (baseGain > 0) {
    if (depthDb > 0) {
      gain.setValueCurveAtTime(
        createTremoloCurve(baseGain, boostedGain, durationSeconds, riseDuration, depthDb, rateHz),
        now,
        durationSeconds
      );
      return;
    }

    gain.setValueAtTime(baseGain, now);
    gain.linearRampToValueAtTime(boostedGain, now + riseDuration);
    if (durationSeconds > riseDuration) {
      gain.exponentialRampToValueAtTime(baseGain, pingEnd);
    } else {
      gain.setValueAtTime(baseGain, pingEnd);
    }
  } else {
    gain.setValueAtTime(baseGain, now);
  }
}

function stopPing() {
  if (pingTimer !== null) {
    clearTimeout(pingTimer);
    pingTimer = null;
  }
  if (highlightTimer !== null) {
    clearTimeout(highlightTimer);
    highlightTimer = null;
  }

  pingActive = false;
  pingSequenceIndex = 0;
  pingToggle.textContent = "Start Ping";
  pingToggle.classList.remove("is-pinging");
  clearPingHighlight();
  restoreHarmonicGains();
}

function runPingCycle() {
  if (!pingActive) return;

  const selectedIndices = getSelectedPingIndices();
  if (selectedIndices.length === 0) {
    stopPing();
    return;
  }

  pingSequenceIndex %= selectedIndices.length;
  const index = selectedIndices[pingSequenceIndex];
  pingSequenceIndex = (pingSequenceIndex + 1) % selectedIndices.length;
  const durationMs = readBoundedInteger(pingDuration);
  const requestedGapMs = readBoundedInteger(pingGap);
  const minimumGapMs = -Math.floor(durationMs * 0.75);
  const gapMs = Math.max(minimumGapMs, requestedGapMs);
  const intervalMs = durationMs + gapMs;
  pingGap.value = String(gapMs);

  if (highlightTimer !== null) clearTimeout(highlightTimer);
  clearPingHighlight();
  harmonicSliders[index].parentElement.classList.add("ping-active");
  applyPing(index, durationMs / 1000);

  highlightTimer = setTimeout(() => {
    highlightTimer = null;
    if (pingActive) clearPingHighlight();
  }, durationMs);

  pingTimer = setTimeout(() => {
    pingTimer = null;
    runPingCycle();
  }, intervalMs);
}

function stopTone() {
  if (pingActive) stopPing();

  oscillators.forEach((oscillator) => {
    oscillator.stop();
    oscillator.disconnect();
  });
  harmonicGains.forEach((gain) => gain.disconnect());
  oscillators = [];
  harmonicGains = [];

  if (masterGain) {
    masterGain.disconnect();
    masterGain = null;
  }

  playStopButton.textContent = "Play";
  playStopButton.classList.remove("is-playing");
  playStopButton.setAttribute("aria-pressed", "false");
}

async function startTone() {
  if (!audioContext) {
    const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextConstructor) {
      throw new Error("Web Audio API is not supported in this browser.");
    }
    audioContext = new AudioContextConstructor();
  }
  await audioContext.resume();

  masterGain = audioContext.createGain();
  masterGain.gain.value = Number(volumeSlider.value);
  masterGain.connect(audioContext.destination);

  const frequency = Number(frequencySlider.value);
  harmonicSliders.forEach((slider, index) => {
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();

    oscillator.type = "sine";
    oscillator.frequency.value = frequency * (index + 1);
    gain.gain.value = Number(slider.value);
    oscillator.connect(gain);
    gain.connect(masterGain);
    oscillator.start();

    oscillators.push(oscillator);
    harmonicGains.push(gain);
  });

  playStopButton.textContent = "Stop";
  playStopButton.classList.add("is-playing");
  playStopButton.setAttribute("aria-pressed", "true");
}

function updateFromNote() {
  const semitoneOffsets = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  let semitone = semitoneOffsets[noteDropdown.value];

  if (sharpCheckbox.checked) semitone += 1;
  if (flatCheckbox.checked) semitone -= 1;

  const octave = Number(octaveDropdown.value);
  const midi = (octave + 1) * 12 + semitone;
  const frequency = 440 * 2 ** ((midi - 69) / 12);
  updateFrequency(Number(frequency.toFixed(1)));
}

frequencySlider.addEventListener("input", () => {
  updateFrequency(frequencySlider.value);
});

fineFrequency.addEventListener("input", () => {
  if (fineFrequency.value !== "") updateFrequency(fineFrequency.value);
});

playStopButton.addEventListener("click", async () => {
  if (oscillators.length > 0) stopTone();
  else await startTone();
});

volumeSlider.addEventListener("input", () => {
  const volume = Number(volumeSlider.value);
  volumeOutput.value = volume.toFixed(2);

  if (masterGain) {
    masterGain.gain.setTargetAtTime(volume, audioContext.currentTime, 0.01);
  }
});

harmonicSliders.forEach((slider, index) => {
  const output = slider.parentElement.querySelector("output");

  slider.addEventListener("input", () => {
    output.value = Number(slider.value).toFixed(2);
    updateHarmonicGain(index);
  });
});

noteDropdown.addEventListener("change", updateFromNote);

sharpCheckbox.addEventListener("change", () => {
  if (sharpCheckbox.checked) flatCheckbox.checked = false;
  updateFromNote();
});

flatCheckbox.addEventListener("change", () => {
  if (flatCheckbox.checked) sharpCheckbox.checked = false;
  updateFromNote();
});

octaveDropdown.addEventListener("change", updateFromNote);

pingToggle.addEventListener("click", () => {
  if (pingActive) {
    stopPing();
    return;
  }

  if (oscillators.length === 0) {
    return;
  }

  if (getSelectedPingIndices().length === 0) {
    return;
  }

  pingActive = true;
  pingSequenceIndex = 0;
  pingToggle.textContent = "Stop Ping";
  pingToggle.classList.add("is-pinging");
  runPingCycle();
});

pingHarmonicCheckboxes.forEach((checkbox) => {
  checkbox.addEventListener("change", () => {
    pingSequenceIndex = 0;

    if (getSelectedPingIndices().length === 0 && pingActive) {
      stopPing();
    }
  });
});

pingDelta.addEventListener("input", () => {
  const deltaDb = Number(pingDelta.value);
  pingDeltaValue.value = `+${deltaDb.toFixed(1)} dB`;
});

tremoloDb.addEventListener("input", () => {
  const depthDb = Number(tremoloDb.value);
  tremoloDbValue.value = `${depthDb.toFixed(1)} dB`;
});

tremoloHz.addEventListener("input", () => {
  const rateHz = Number(tremoloHz.value);
  tremoloHzValue.value = `${rateHz.toFixed(1)} Hz`;
});
