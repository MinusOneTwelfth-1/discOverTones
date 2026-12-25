const rootNoteSelect = document.querySelector("#root-note");
const rootOctaveSelect = document.querySelector("#root-octave");
const rootSharpSelect = document.querySelector("#root-sharp");
const rootFlatSelect = document.querySelector("#root-flat");
const targetDegreeSelect = document.querySelector("#target-degree");
const targetOctaveSelect = document.querySelector("#target-octave");
const justTuning = document.querySelector("#just-tuning");
const coarsePitch = document.querySelector("#coarse-pitch");
const coarseValue = document.querySelector("#coarse-value");
const finePitch = document.querySelector("#fine-pitch");
const fineValue = document.querySelector("#fine-value");
const autoCoarse = document.querySelector("#auto-coarse");
const autoFine = document.querySelector("#auto-fine");
const showMarkers = document.querySelector("#show-markers");
const randomWalk = document.querySelector("#random-walk");
const randomWalkOffsetValue = document.querySelector("#random-walk-offset");
const coarseMarker = document.querySelector("#coarse-marker");
const fineMarker = document.querySelector(".fine-marker");
const selectedNote = document.querySelector("#selected-note");
const pitchError = document.querySelector("#pitch-error");
const playToneButton = document.querySelector("#play-tone");
const audioStatus = document.querySelector("#audio-status");
const volumeSlider = document.querySelector("#volume");
const volumeValue = document.querySelector("#volume-value");
const pitchNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const justRatios = [1, 16 / 15, 9 / 8, 6 / 5, 5 / 4, 4 / 3, 45 / 32, 3 / 2, 8 / 5, 5 / 3, 9 / 5, 15 / 8];
const swaraNames = ["Sa", "Komal Re", "Re", "Komal Ga", "Ga", "Ma", "Tivra Ma", "Pa", "Komal Dha", "Dha", "Komal Ni", "Ni"];
const nashvilleNumbers = ["1", "b2", "2", "b3", "3", "4", "#4", "5", "b6", "6", "b7", "7"];
let audioContext = null;
let oscillator = null;
let gainNode = null;
let envelopeGainNode = null;
let toneActive = false;
let toneStarting = false;
let toneRequest = 0;
let ctrlHeld = false;
let randomWalkTimer = null;
let randomWalkTargetCents = 0;
let randomWalkOffsetCents = 0;
let randomWalkLastUpdate = 0;
const randomWalkRate = 12;
const randomWalkLimit = 100;
const randomWalkFilterSeconds = 0.65;

function midiForNote(noteSelect, octaveSelect, sharpSelect, flatSelect) {
  const noteIndex = ["C", "D", "E", "F", "G", "A", "B"].indexOf(noteSelect.value);
  const semitone = [0, 2, 4, 5, 7, 9, 11][noteIndex];
  const accidental = sharpSelect.checked ? 1 : flatSelect.checked ? -1 : 0;
  return (Number(octaveSelect.value) + 1) * 12 + semitone + accidental;
}

function midiForRootNote() {
  return midiForNote(rootNoteSelect, rootOctaveSelect, rootSharpSelect, rootFlatSelect);
}

function midiForTargetNote() {
  return midiForRootNote() + Number(targetDegreeSelect.value) + 12 * Number(targetOctaveSelect.value);
}

function updateTargetOctaveOptions() {
  const rootMidi = midiForRootNote();
  const degree = Number(targetDegreeSelect.value);
  const targetBaseMidi = rootMidi + degree;
  const minMidi = Number(coarsePitch.min);
  const maxMidi = Number(coarsePitch.max);
  const minOctave = Math.ceil((minMidi - targetBaseMidi) / 12);
  const maxOctave = Math.floor((maxMidi - targetBaseMidi) / 12);
  const previousOctave = Number(targetOctaveSelect.value);
  targetOctaveSelect.options.length = 0;

  for (let octave = minOctave; octave <= maxOctave; octave += 1) {
    const option = document.createElement("option");
    option.value = String(octave);
    option.textContent = octave > 0 ? `+${octave}` : String(octave);
    targetOctaveSelect.append(option);
  }

  targetOctaveSelect.value = String(Math.max(minOctave, Math.min(maxOctave, previousOctave)));
}

function pitchNameForMidi(midi) {
  return `${pitchNames[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

function updateCoarseValue() {
  coarseValue.textContent = pitchNameForMidi(Number(coarsePitch.value));
  updateAudioFrequency();
  updateMarkerVisibility();
}

function updateFineValue() {
  const cents = Number(finePitch.value);
  fineValue.textContent = `${cents > 0 ? "+" : ""}${cents} cents`;
  updateAudioFrequency();
}

function midiFrequency(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function frequencyForMidi(midi) {
  if (!justTuning.checked) {
    return midiFrequency(midi);
  }

  const tonicMidi = midiForRootNote();
  const semitoneOffset = midi - tonicMidi;
  const octaveOffset = Math.floor(semitoneOffset / 12);
  const scaleDegree = ((semitoneOffset % 12) + 12) % 12;
  const justMidi = tonicMidi + 12 * octaveOffset;
  return midiFrequency(justMidi) * justRatios[scaleDegree];
}

function currentPitchFrequency() {
  const coarseMidi = Number(coarsePitch.value);
  const cents = Number(finePitch.value) + randomWalkOffsetCents;
  return frequencyForMidi(coarseMidi) * Math.pow(2, cents / 1200);
}

function updateAudioFrequency() {
  updateMarkerVisibility();
  if (!oscillator || !audioContext) {
    return;
  }
  oscillator.frequency.setTargetAtTime(currentPitchFrequency(), audioContext.currentTime, 0.015);
}

function updateVolume() {
  const volume = Number(volumeSlider.value);
  volumeValue.textContent = `${volume}%`;
  if (gainNode && audioContext) {
    gainNode.gain.setTargetAtTime(volume / 100, audioContext.currentTime, 0.02);
  }
}

function updateMarkerVisibility() {
  const visible = showMarkers.checked;
  const targetMidi = midiForTargetNote();
  const coarseMidi = Number(coarsePitch.value);
  const minMidi = Number(coarsePitch.min);
  const maxMidi = Number(coarsePitch.max);
  const minCents = Number(finePitch.min);
  const maxCents = Number(finePitch.max);
  const targetFrequency = frequencyForMidi(targetMidi);
  const coarseFrequency = frequencyForMidi(coarseMidi);
  const errorCents = 1200 * Math.log2(targetFrequency / coarseFrequency);
  const requiredFineCents = errorCents - randomWalkOffsetCents;
  const totalErrorCents = 1200 * Math.log2(
    (coarseFrequency * Math.pow(2, (Number(finePitch.value) + randomWalkOffsetCents) / 1200)) / targetFrequency
  );
  const useFineMarker = Math.abs(requiredFineCents) <= 175;
  const boundedMidi = Math.max(minMidi, Math.min(maxMidi, targetMidi));
  const boundedCents = Math.max(minCents, Math.min(maxCents, requiredFineCents));

  coarseMarker.style.setProperty("--target-position", `${((boundedMidi - minMidi) / (maxMidi - minMidi)) * 100}%`);
  fineMarker.style.setProperty("--target-position", `${((boundedCents - minCents) / (maxCents - minCents)) * 100}%`);
  coarseMarker.hidden = !visible || useFineMarker;
  fineMarker.hidden = !visible || !useFineMarker;
  coarseValue.hidden = !visible;
  fineValue.hidden = !visible;
  const roundedError = Math.round(totalErrorCents);
  pitchError.textContent = `${roundedError > 0 ? "+" : ""}${roundedError} cents`;
  pitchError.hidden = !visible;
}

function updateRandomWalk() {
  const now = performance.now();
  const elapsedSeconds = Math.min((now - randomWalkLastUpdate) / 1000, 0.2);
  randomWalkLastUpdate = now;
  randomWalkTargetCents += (Math.random() * 2 - 1) * Math.sqrt(3) * randomWalkRate * Math.sqrt(elapsedSeconds);
  randomWalkTargetCents = Math.max(-randomWalkLimit, Math.min(randomWalkLimit, randomWalkTargetCents));
  const smoothing = 1 - Math.exp(-elapsedSeconds / randomWalkFilterSeconds);
  randomWalkOffsetCents += (randomWalkTargetCents - randomWalkOffsetCents) * smoothing;
  const roundedOffset = Math.round(randomWalkOffsetCents);
  randomWalkOffsetValue.textContent = `${roundedOffset > 0 ? "+" : ""}${roundedOffset} cents`;
  updateAudioFrequency();
}

function handleRandomWalkChange() {
  if (randomWalkTimer !== null) {
    window.clearInterval(randomWalkTimer);
    randomWalkTimer = null;
  }

  randomWalkTargetCents = 0;
  randomWalkOffsetCents = 0;
  randomWalkLastUpdate = performance.now();
  randomWalkOffsetValue.textContent = "0 cents";
  if (randomWalk.checked) {
    randomWalkTimer = window.setInterval(updateRandomWalk, 50);
  } else {
    updateAudioFrequency();
  }
}

function updateSelectedNote() {
  const degree = Number(targetDegreeSelect.value);
  const octave = Number(targetOctaveSelect.value);
  const targetMidi = midiForTargetNote();
  selectedNote.textContent = `${swaraNames[degree]} / ${nashvilleNumbers[degree]} (${octave > 0 ? "+" : ""}${octave})`;

  if (autoCoarse.checked) {
    coarsePitch.value = String(Math.max(Number(coarsePitch.min), Math.min(Number(coarsePitch.max), targetMidi)));
    updateCoarseValue();
  }
  if (autoFine.checked) {
    finePitch.value = "0";
    updateFineValue();
  }
  updateMarkerVisibility();
}

function startAtFivePercent(slider) {
  const min = Number(slider.min);
  const max = Number(slider.max);
  const step = Number(slider.step) || 1;
  return String(min + Math.round(((max - min) * 0.05) / step) * step);
}

function handleTargetNoteChange() {
  autoCoarse.checked = false;
  autoFine.checked = false;
  coarsePitch.disabled = false;
  finePitch.disabled = false;
  coarsePitch.value = startAtFivePercent(coarsePitch);
  finePitch.value = startAtFivePercent(finePitch);
  updateCoarseValue();
  updateFineValue();
  updateSelectedNote();
}

targetDegreeSelect.addEventListener("change", () => {
  updateTargetOctaveOptions();
  handleTargetNoteChange();
});

targetOctaveSelect.addEventListener("change", handleTargetNoteChange);

function handleRootChange() {
  updateTargetOctaveOptions();
  updateSelectedNote();
  updateAudioFrequency();
}

rootNoteSelect.addEventListener("change", handleRootChange);
rootOctaveSelect.addEventListener("change", handleRootChange);
rootSharpSelect.addEventListener("change", () => {
  if (rootSharpSelect.checked) {
    rootFlatSelect.checked = false;
  }
  handleRootChange();
});
rootFlatSelect.addEventListener("change", () => {
  if (rootFlatSelect.checked) {
    rootSharpSelect.checked = false;
  }
  handleRootChange();
});
coarsePitch.addEventListener("input", updateCoarseValue);
finePitch.addEventListener("input", updateFineValue);
volumeSlider.addEventListener("input", updateVolume);
justTuning.addEventListener("change", () => {
  updateAudioFrequency();
  updateMarkerVisibility();
});
autoCoarse.addEventListener("change", () => {
  coarsePitch.disabled = autoCoarse.checked;
  updateSelectedNote();
});
autoFine.addEventListener("change", () => {
  finePitch.disabled = autoFine.checked;
  updateSelectedNote();
});
showMarkers.addEventListener("change", updateMarkerVisibility);
randomWalk.addEventListener("change", handleRandomWalkChange);

async function startTone(withAttack = false) {
  if (toneActive || toneStarting) {
    return;
  }
  if (!window.AudioContext) {
    audioStatus.textContent = "Web Audio is not supported in this browser.";
    return;
  }

  const request = ++toneRequest;
  toneStarting = true;
  playToneButton.disabled = true;
  try {
    audioContext = audioContext || new window.AudioContext();
    await audioContext.resume();
    if (request !== toneRequest) {
      return;
    }

    const now = audioContext.currentTime;
    if (!oscillator) {
      const real = new Float32Array(6);
      const imaginary = new Float32Array(6);
      for (let harmonic = 1; harmonic <= 5; harmonic += 1) {
        imaginary[harmonic] = 1 / harmonic;
      }

      const periodicWave = audioContext.createPeriodicWave(real, imaginary);
      oscillator = audioContext.createOscillator();
      gainNode = audioContext.createGain();
      envelopeGainNode = audioContext.createGain();
      oscillator.setPeriodicWave(periodicWave);
      oscillator.frequency.setValueAtTime(currentPitchFrequency(), now);
      envelopeGainNode.gain.setValueAtTime(0, now);
      gainNode.gain.setValueAtTime(Number(volumeSlider.value) / 100, now);
      oscillator.connect(envelopeGainNode);
      envelopeGainNode.connect(gainNode);
      gainNode.connect(audioContext.destination);
      oscillator.start();
    }

    if (typeof envelopeGainNode.gain.cancelAndHoldAtTime === "function") {
      envelopeGainNode.gain.cancelAndHoldAtTime(now);
    } else {
      envelopeGainNode.gain.cancelScheduledValues(now);
      envelopeGainNode.gain.setValueAtTime(envelopeGainNode.gain.value, now);
    }
    if (withAttack) {
      envelopeGainNode.gain.linearRampToValueAtTime(1, now + 0.2);
    } else {
      envelopeGainNode.gain.setValueAtTime(1, now);
    }
    toneActive = true;
    playToneButton.textContent = "Stop tone";
    playToneButton.setAttribute("aria-pressed", "true");
    audioStatus.textContent = "Playing. Adjust the pitch to match your reference note.";
  } catch (error) {
    if (request === toneRequest) {
      audioStatus.textContent = `Could not start audio: ${error instanceof Error ? error.message : String(error)}`;
      console.error("Audio playback failed", error);
    }
  } finally {
    toneStarting = false;
    playToneButton.disabled = false;
  }
}

function stopTone(decaySeconds = 0.06) {
  toneRequest += 1;
  if (toneActive && audioContext && envelopeGainNode) {
    const now = audioContext.currentTime;
    if (typeof envelopeGainNode.gain.cancelAndHoldAtTime === "function") {
      envelopeGainNode.gain.cancelAndHoldAtTime(now);
    } else {
      envelopeGainNode.gain.cancelScheduledValues(now);
      envelopeGainNode.gain.setValueAtTime(envelopeGainNode.gain.value, now);
    }
    envelopeGainNode.gain.linearRampToValueAtTime(0, now + decaySeconds);
  }
  toneActive = false;
  playToneButton.textContent = "Play tone";
  playToneButton.setAttribute("aria-pressed", "false");
  audioStatus.textContent = decaySeconds > 0.06 ? "Tone fading out." : "Tone stopped.";
}

playToneButton.addEventListener("click", () => {
  if (toneActive || toneStarting) {
    stopTone();
  } else {
    startTone();
  }
});

document.addEventListener("keydown", (event) => {
  const activeElement = document.activeElement;
  const sliderFocused = activeElement instanceof HTMLInputElement && activeElement.type === "range";
  if (event.key !== "Control" || event.repeat || ctrlHeld || !sliderFocused) {
    return;
  }
  event.preventDefault();
  ctrlHeld = true;
  if (!toneActive && !toneStarting) {
    startTone(true);
  }
});

document.addEventListener("keyup", (event) => {
  if (event.key !== "Control" || !ctrlHeld) {
    return;
  }
  event.preventDefault();
  ctrlHeld = false;
  stopTone(2.5);
});

window.addEventListener("blur", () => {
  if (ctrlHeld) {
    ctrlHeld = false;
    stopTone(2.5);
  }
});

coarsePitch.disabled = autoCoarse.checked;
finePitch.disabled = autoFine.checked;
updateTargetOctaveOptions();
updateSelectedNote();
updateCoarseValue();
updateFineValue();
updateVolume();