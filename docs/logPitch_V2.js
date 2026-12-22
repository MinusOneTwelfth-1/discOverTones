// log the pitch variations displayed by onlinemictest.com pitch detector
// https://www.onlinemictest.com/tuners/pitch-detector/

/*
const origGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);

navigator.mediaDevices.getUserMedia = async function() {
  const stream = await origGetUserMedia({
    audio: {
      autoGainControl: false,
      echoCancellation: false,
      noiseSuppression: false
    }
  });

  window.myMicAudio = stream;
  console.log(stream.getAudioTracks()[0].getSettings());
  return stream;

};
*/

const myspan = document.getElementsByClassName('freq')[0];
const pitchLog = [];
let startTime = null;

function recordPitch() {
  
  const now = performance.now();
  
  // Set the baseline timestamp on the very first recorded value
  if (startTime === null) {
    startTime = now;
  }

  const elapsedMs = Math.round(now - startTime);
  const pitch = myspan.textContent.trim();
  document.title=""+pitch
  if(1.0*pitch > 200 && 1.0*pitch < 400){
  pitchLog.push({ elapsedMs, pitch });
  }
}

// Start observing
const observer = new MutationObserver(recordPitch);
observer.observe(myspan, { childList: true });

// Function to stop and download as CSV
function savePitchCSV(filename = 'pitches.csv') {
  observer.disconnect(); // Optional: stops recording when you export

  // 1. Create CSV header and rows (wrapping pitch in quotes handles commas safely)
  const header = 'Elapsed_ms,Pitch';
  const rows = pitchLog.map(entry => `${entry.elapsedMs},"${entry.pitch.replace(/"/g, '""')}"`);
  const csvContent = [header, ...rows].join('\n');

  // 2. Trigger download
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();

  URL.revokeObjectURL(url);
}
