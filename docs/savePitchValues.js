// log the pitch variations displayed by onlinemictest.com pitch detector
// https://www.onlinemictest.com/tuners/pitch-detector/

const pitchLog=[];
// 1. Select the target span element
//const targetSpan = document.getElementById('my-span');
const myspan = document.getElementsByClassName("freq")[0]

// 2. Define what happens when a change occurs
// obs=new MutationObserver(() => {
//  console.log('New value:', myspan.textContent);
//})

if(!obs){obs = new MutationObserver(logPitch);
        }

  obs.observe(myspan, { childList: true });

function logPitch(e1,e2){
document.title=myspan.textContent
 pitchLog.push(myspan.textContent); 

  
}

const origGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);

navigator.mediaDevices.getUserMedia = async function(constraints) {
  const stream = await origGetUserMedia(constraints);
  window.myMicStream = stream;
  return stream;
};
