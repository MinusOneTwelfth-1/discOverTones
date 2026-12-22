// Inject an oscilloscope into a div in the Pitch Meter at https://www.onlinemictest.com/tuners/pitch-detector/
window.scopeDiv=document.getElementsByClassName("breadcrumbs")[0]
let YGain = 1.5;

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
  window.myTrack=stream.getAudioTracks()[0]
  console.log(myTrack.getSettings());
  return stream;


};



function attachScope(targetDiv, stream = window.myMicAudio) {
  if (!targetDiv) {
    console.error('Target div not found.');
    return;
  }
  if (!stream) {
    console.error('No MediaStream found. Start the mic first or pass a stream.');
    return;
  }

  // Clean up any previously attached scope on this div
  if (targetDiv._stopScope) {
    targetDiv._stopScope();
  }

  // Replace welcome text with the oscilloscope canvas
  targetDiv.innerHTML = '';
  const canvas = document.createElement('canvas');
  canvas.width = targetDiv.clientWidth || 600;
  canvas.height = 120;
  Object.assign(canvas.style, {
    width: '100%',
    height: '120px',
    display: 'block',
    background: '#111',
    borderRadius: '6px'
  });
  targetDiv.appendChild(canvas);

  // Set up Web Audio analysis
  const audioCtx = new AudioContext();
  const source = audioCtx.createMediaStreamSource(stream);
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 1024;
  source.connect(analyser);

  const samples = new Float32Array(analyser.fftSize);
  const g = canvas.getContext('2d');
  let running = true;

  // Store cleanup handler directly on the element
  targetDiv._stopScope = () => {
    running = false;
    source.disconnect();
    audioCtx.close();
  };

  function draw() {
    if (!running) return;
    analyser.getFloatTimeDomainData(samples);

    // Calculate Peak & RMS dBFS
    let peak = 0;
    let sumSq = 0;
    for (let i = 0; i < samples.length; i++) {
      const abs = Math.abs(samples[i]);
      if (abs > peak) peak = abs;
      sumSq += samples[i] * samples[i];
    }
    const rms = Math.sqrt(sumSq / samples.length);
    const peakDb = (20 * Math.log10(peak || 1e-10)).toFixed(1);
    const rmsDb = (20 * Math.log10(rms || 1e-10)).toFixed(1);

    // Clear background & draw center zero-line
    g.fillStyle = '#111';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.strokeStyle = '#333';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(0, canvas.height / 2);
    g.lineTo(canvas.width, canvas.height / 2);
    g.stroke();

    // Draw live waveform
    g.strokeStyle = '#00ff66';
    g.lineWidth = 2;
    g.beginPath();
    const midY = canvas.height / 2;
    for (let i = 0; i < samples.length; i++) {
      const x = (i / samples.length) * canvas.width;
      const y = midY - samples[i] * midY * YGain;
      i === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
    }
    g.stroke();

    // Draw dBFS overlay text
    g.fillStyle = '#fff';
    g.font = '12px monospace';
    g.fillText(`Peak: ${peakDb} dBFS  |  RMS: ${rmsDb} dBFS`, 10, 18);

    requestAnimationFrame(draw);
  }

  draw();
  return targetDiv._stopScope;
}

