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
