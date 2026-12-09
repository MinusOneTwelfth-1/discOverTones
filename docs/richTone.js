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

const harmonicSliders = [
  document.querySelector("#amp-fundamental"),
  document.querySelector("#amp-first"),
  document.querySelector("#amp-second"),
  document.querySelector("#amp-third")
];

let audioContext = null;
let masterGain = null;
let oscillator = null;
let pingBeatOscillator = null;
let pingBeatGain = null;
let pingTimer = null;
let gapTimer = null;
let edgeFadeTimer = null;
let pingBeatTimer = null;
let pingBeatGapTimer = null;
let pingIndex = -1;
let pingActive = false;
let pingSequenceIndex = 0;
let pingBeatsActive = false;
let pingBeatIndex = -1;
let pingBeatSequenceIndex = 0;

const pingToggle = document.querySelector("#ping-toggle");
const pingDuration = document.querySelector("#ping-duration");
const pingGap = document.querySelector("#ping-gap");
const pingStatus = document.querySelector("#ping-status");
const pingHarmonicCheckboxes = [...document.querySelectorAll(".ping-harmonic")];

const pingDelta = document.querySelector("#ping-delta");
const pingDeltaValue = document.querySelector("#ping-delta-value");
const pingBeatsToggle = document.querySelector("#ping-beats-toggle");
const pingBeatsDuration = document.querySelector("#ping-beats-duration");
const pingBeatsGap = document.querySelector("#ping-beats-gap");
const pingBeatsStatus = document.querySelector("#ping-beats-status");
const beatAmplitude = document.querySelector("#beat-amplitude");
const beatAmplitudeValue = document.querySelector("#beat-amplitude-value");
const beatFrequency = document.querySelector("#beat-frequency");
const beatFrequencyValue = document.querySelector("#beat-frequency-value");

const harmonicNames = ["Fundamental", "2nd", "3rd", "4th"];

function getHarmonicValues() {
  return harmonicSliders.map((slider, index) => {
    const amplitude = Number(slider.value);
    const deltaDb = Number(pingDelta.value);
    const multiplier = 10 ** (deltaDb / 20);
    return index === pingIndex ? amplitude * multiplier : amplitude;
  });
}

function createPeriodicWave() {
  const amplitudes = getHarmonicValues();
  const real = new Float32Array(amplitudes.length + 1);
  const imag = new Float32Array(amplitudes.length + 1);

  amplitudes.forEach((amplitude, index) => {
    imag[index + 1] = amplitude;
  });

  return audioContext.createPeriodicWave(real, imag, { disableNormalization: true });
}

function updatePeriodicWave() {
  if (oscillator && audioContext) {
    oscillator.setPeriodicWave(createPeriodicWave());
  }
}

function stopTone() {
  if (pingActive) stopPing();
  if (pingBeatsActive) stopPingBeats();

  if (oscillator) {
    oscillator.stop();
    oscillator.disconnect();
    oscillator = null;
  }

  if (pingBeatOscillator) {
    pingBeatOscillator.stop();
    pingBeatOscillator.disconnect();
    pingBeatOscillator = null;
  }

  if (pingBeatGain) {
    pingBeatGain.disconnect();
    pingBeatGain = null;
  }

  if (masterGain) {
    masterGain.disconnect();
    masterGain = null;
  }

  playStopButton.textContent = "Play";
  playStopButton.classList.remove("is-playing");
  playStopButton.setAttribute("aria-pressed", "false");
}

async function startTone() {
  audioContext ??= new (window.AudioContext || window.webkitAudioContext)();
  await audioContext.resume();

  masterGain = audioContext.createGain();
  masterGain.gain.value = Number(volumeSlider.value);
  masterGain.connect(audioContext.destination);

  oscillator = audioContext.createOscillator();
  oscillator.frequency.value = Number(frequencySlider.value);
  oscillator.setPeriodicWave(createPeriodicWave());
  oscillator.connect(masterGain);
  oscillator.start();

  pingBeatOscillator = audioContext.createOscillator();
  pingBeatGain = audioContext.createGain();
  pingBeatOscillator.frequency.value = Number(frequencySlider.value) + Number(beatFrequency.value);
  pingBeatGain.gain.value = 0;
  pingBeatOscillator.connect(pingBeatGain);
  pingBeatGain.connect(masterGain);
  pingBeatOscillator.start();

  playStopButton.textContent = "Stop";
  playStopButton.classList.add("is-playing");
  playStopButton.setAttribute("aria-pressed", "true");
}

function updateFrequency(value) {
  const frequency = Number(value);
  fineFrequency.value = frequency;
  frequencySlider.value = frequency;
  frequencyOutput.value = `${frequency} Hz`;

  if (oscillator) {
    oscillator.frequency.setTargetAtTime(frequency, audioContext.currentTime, 0.01);
  }

  updatePingBeatOscillator();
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

function stopPing() {
  if (masterGain && audioContext) {
    masterGain.gain.cancelScheduledValues(audioContext.currentTime);
    masterGain.gain.setValueAtTime(Number(volumeSlider.value), audioContext.currentTime);
  }

  if (pingTimer) {
    clearTimeout(pingTimer);
    pingTimer = null;
  }

  if (gapTimer) {
    clearTimeout(gapTimer);
    gapTimer = null;
  }

  if (edgeFadeTimer) {
    clearTimeout(edgeFadeTimer);
    edgeFadeTimer = null;
  }

  pingIndex = -1;
  pingActive = false;
  pingToggle.textContent = "Start Ping";
  pingToggle.classList.remove("is-pinging");
  pingStatus.value = "Ready";
  clearPingHighlight();
  updatePeriodicWave();
}

function stopPingBeats() {
  if (pingBeatTimer) {
    clearTimeout(pingBeatTimer);
    pingBeatTimer = null;
  }

  if (pingBeatGapTimer) {
    clearTimeout(pingBeatGapTimer);
    pingBeatGapTimer = null;
  }

  pingBeatIndex = -1;
  pingBeatsActive = false;
  pingBeatsToggle.textContent = "Start Ping";
  pingBeatsToggle.classList.remove("is-pinging");
  pingBeatsStatus.value = "Ready";
  clearPingBeatHighlight();

  if (pingBeatGain && audioContext) {
    pingBeatGain.gain.setTargetAtTime(0, audioContext.currentTime, 0.01);
  }
}

function updatePingBeatOscillator() {
  if (!pingBeatOscillator || !audioContext || pingBeatIndex < 0) return;

  const harmonicFrequency = Number(frequencySlider.value) * (pingBeatIndex + 1);
  const offsetFrequency = Number(beatFrequency.value);
  pingBeatOscillator.frequency.setTargetAtTime(
    harmonicFrequency + offsetFrequency,
    audioContext.currentTime,
    0.01
  );
}

function setPingBeatAmplitude(amplitude) {
  if (pingBeatGain && audioContext) {
    pingBeatGain.gain.setTargetAtTime(amplitude, audioContext.currentTime, 0.01);
  }
}

function getPingBeatAmplitude() {
  if (pingBeatIndex < 0) return 0;

  const harmonicAmplitude = Number(harmonicSliders[pingBeatIndex].value);
  const relativeAmplitude = Number(beatAmplitude.value) / 100;
  return harmonicAmplitude * relativeAmplitude;
}

function clearPingHighlight() {
  harmonicSliders.forEach((slider) => {
    slider.parentElement.classList.remove("ping-active");
  });
}

function clearPingBeatHighlight() {
  harmonicSliders.forEach((slider) => {
    slider.parentElement.classList.remove("ping-beat-active");
  });
}

function getSelectedPingIndices() {
  return pingHarmonicCheckboxes
    .filter((checkbox) => checkbox.checked)
    .map((checkbox) => Number(checkbox.value));
}

function runPingCycle() {
  const selectedIndices = getSelectedPingIndices();
  if (selectedIndices.length === 0) {
    stopPing();
    pingStatus.value = "Select a harmonic";
    return;
  }

  pingSequenceIndex %= selectedIndices.length;
  pingIndex = selectedIndices[pingSequenceIndex];
  pingSequenceIndex = (pingSequenceIndex + 1) % selectedIndices.length;
  clearPingHighlight();
  harmonicSliders[pingIndex].parentElement.classList.add("ping-active");
  pingStatus.value = `Pinging ${harmonicNames[pingIndex]}`;
  softenPingEdge(updatePeriodicWave);

  pingTimer = setTimeout(() => {
    pingTimer = null;
    pingIndex = -1;
    clearPingHighlight();
    pingStatus.value = "Gap";
    softenPingEdge(updatePeriodicWave);

    gapTimer = setTimeout(() => {
      gapTimer = null;
      clearPingHighlight();
      runPingCycle();
    }, Number(pingGap.value));
  }, Number(pingDuration.value));
}

function runPingBeatsCycle() {
  const selectedIndices = getSelectedPingIndices();
  if (selectedIndices.length === 0) {
    stopPingBeats();
    pingBeatsStatus.value = "Select a harmonic";
    return;
  }

  pingBeatSequenceIndex %= selectedIndices.length;
  pingBeatIndex = selectedIndices[pingBeatSequenceIndex];
  pingBeatSequenceIndex = (pingBeatSequenceIndex + 1) % selectedIndices.length;
  clearPingBeatHighlight();
  harmonicSliders[pingBeatIndex].parentElement.classList.add("ping-beat-active");
  updatePingBeatOscillator();
  setPingBeatAmplitude(getPingBeatAmplitude());
  pingBeatsStatus.value = `Beating ${harmonicNames[pingBeatIndex]}`;

  pingBeatTimer = setTimeout(() => {
    pingBeatTimer = null;
    pingBeatIndex = -1;
    clearPingBeatHighlight();
    setPingBeatAmplitude(0);
    pingBeatsStatus.value = "Gap";

    pingBeatGapTimer = setTimeout(() => {
      pingBeatGapTimer = null;
      runPingBeatsCycle();
    }, Number(pingBeatsGap.value));
  }, Number(pingBeatsDuration.value));
}

const pingEdgeFadeSeconds = 0.008;

function softenPingEdge(callback) {
  if (!masterGain || !audioContext) {
    callback();
    return;
  }

  const now = audioContext.currentTime;
  const targetVolume = Number(volumeSlider.value);

  masterGain.gain.cancelScheduledValues(now);
  masterGain.gain.setValueAtTime(masterGain.gain.value, now);
  masterGain.gain.linearRampToValueAtTime(0, now + pingEdgeFadeSeconds);

  setTimeout(() => {
    edgeFadeTimer = null;
    callback();

    const fadeStart = audioContext.currentTime;
    masterGain.gain.cancelScheduledValues(fadeStart);
    masterGain.gain.setValueAtTime(0, fadeStart);
    masterGain.gain.linearRampToValueAtTime(targetVolume, fadeStart + pingEdgeFadeSeconds);
  }, pingEdgeFadeSeconds * 1000);
}

frequencySlider.addEventListener("input", () => {
  updateFrequency(frequencySlider.value);
});

fineFrequency.addEventListener("input", () => {
  if (fineFrequency.value !== "") updateFrequency(fineFrequency.value);
});

playStopButton.addEventListener("click", async () => {
  if (oscillator) stopTone();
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
    updatePeriodicWave();
    if (pingBeatIndex === index) setPingBeatAmplitude(getPingBeatAmplitude());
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

octaveDropdown.addEventListener("change", () => {
  updateFromNote();
  updateFrequency(frequencySlider.value);
});

pingToggle.addEventListener("click", () => {
  if (pingActive) stopPing();
  else {
    pingActive = true;
    pingIndex = -1;
    pingSequenceIndex = 0;
    pingToggle.textContent = "Stop Ping";
    pingToggle.classList.add("is-pinging");
    runPingCycle();
  }
});

pingHarmonicCheckboxes.forEach((checkbox) => {
  checkbox.addEventListener("change", () => {
    pingSequenceIndex = 0;
    pingBeatSequenceIndex = 0;

    if (!pingHarmonicCheckboxes.some((item) => item.checked)) {
      if (pingActive) stopPing();
      if (pingBeatsActive) stopPingBeats();
      pingStatus.value = "Select a harmonic";
      pingBeatsStatus.value = "Select a harmonic";
      pingIndex = -1;
      clearPingHighlight();
      updatePeriodicWave();
    }
  });
});

pingDuration.addEventListener("input", () => {
  pingDuration.value = Number(pingDuration.value).toFixed(0);
});

pingGap.addEventListener("input", () => {
  pingGap.value = Number(pingGap.value).toFixed(0);
});

pingDelta.addEventListener("input", () => {
  const deltaDb = Number(pingDelta.value);
  pingDeltaValue.value = `+${deltaDb.toFixed(1)} dB`;
  updatePeriodicWave();
});

pingBeatsToggle.addEventListener("click", async () => {
  if (pingBeatsActive) {
    stopPingBeats();
    return;
  }

  if (!oscillator) await startTone();

  pingBeatsActive = true;
  pingBeatSequenceIndex = 0;
  pingBeatsToggle.textContent = "Stop Ping";
  pingBeatsToggle.classList.add("is-pinging");
  runPingBeatsCycle();
});

pingBeatsDuration.addEventListener("input", () => {
  pingBeatsDuration.value = Number(pingBeatsDuration.value).toFixed(0);
});

pingBeatsGap.addEventListener("input", () => {
  pingBeatsGap.value = Number(pingBeatsGap.value).toFixed(0);
});

beatAmplitude.addEventListener("input", () => {
  const amplitude = Number(beatAmplitude.value);
  beatAmplitudeValue.value = `${amplitude.toFixed(1)}%`;
  if (pingBeatIndex >= 0) setPingBeatAmplitude(getPingBeatAmplitude());
});

beatFrequency.addEventListener("input", () => {
  const frequency = Number(beatFrequency.value);
  beatFrequencyValue.value = `+${frequency.toFixed(1)} Hz`;
  updatePingBeatOscillator();
});
