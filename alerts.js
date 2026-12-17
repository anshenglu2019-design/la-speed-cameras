// ---------- When to warn ----------
//
// Each warning distance has two parts added together:
//   1. Time: how far I travel while I hear the message and react.
//   2. Braking: the road needed to slow from my speed down to the limit.
// Both grow with speed, so faster driving means earlier warnings.

// First warning: 12 seconds of warning, plus easing off gently
const EARLY_SECONDS = 12;
const EARLY_BRAKING = 1.5; // meters per second, per second

// Second warning: 5 seconds (beep, "slow down", react), plus normal braking
const CLOSE_SECONDS = 5;
const CLOSE_BRAKING = 2.5;

// Cameras marked "estimated" could be closer than we think, so warn sooner
const ESTIMATED_EXTRA = 100; // meters

// All speeds here are in meters per second, and the result is in meters
function warningDistance(speed, limit, seconds, braking) {
  return speed * seconds + (speed * speed - limit * limit) / (2 * braking);
}

// Decide which warning is due: "early", "close" or null for silence
function chooseAlert(next, speed) {
  const limitMph = next.camera.speedLimit;
  // Compare the same rounded number the screen shows
  if (Math.round(speed * MPH_PER_MPS) <= limitMph) return null;

  const limit = limitMph / MPH_PER_MPS;
  const extra = next.camera.estimated ? ESTIMATED_EXTRA : 0;
  if (next.meters <= warningDistance(speed, limit, CLOSE_SECONDS, CLOSE_BRAKING) + extra) return "close";
  if (next.meters <= warningDistance(speed, limit, EARLY_SECONDS, EARLY_BRAKING) + extra) return "early";
  return null;
}

// Cameras under construction can't give tickets yet. When the "Announce once"
// setting is on, they get one calm notice and no beep, at about 1,000 feet.
const PLANNED_NOTICE_DISTANCE = 300; // meters

// "given" remembers which warnings each camera already had, so none repeat
function alertIfNeeded(next, speed, given) {
  if (next.camera.status === "planned") {
    if (next.meters <= PLANNED_NOTICE_DISTANCE && !given.has(next.camera.id)) {
      given.set(next.camera.id, "planned");
      say("Camera under construction ahead.");
    }
    return;
  }

  const alert = chooseAlert(next, speed);
  if (alert === null) return;

  const before = given.get(next.camera.id);
  if (before === alert || before === "close") return;
  given.set(next.camera.id, alert);

  const limit = next.camera.speedLimit;
  if (alert === "close") {
    beep();
    say(`Slow down. Speed camera. Limit ${limit}.`, 500); // wait for the beep to finish
  } else {
    const feet = Math.max(100, Math.round((next.meters * FEET_PER_METER) / 100) * 100);
    say(`Speed camera in ${feet} feet, limit ${limit}.`);
  }
}

// ---------- Making sound ----------

let audio = null; // makes the beep
let sentence = null; // kept here so the browser doesn't throw it away mid-sentence
let speechTimer = null;

// Must be called from a tap: phones block sound until the user touches something
function unlockSound() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (AudioContext && audio === null) audio = new AudioContext();
  wakeAudio();
  // Say it right now, with no delay, so it counts as part of the tap
  speakNow("Drive started.");
}

// Phones pause audio after a call or when you switch apps
function wakeAudio() {
  if (audio !== null && audio.state !== "running") {
    audio.resume().catch((error) => console.warn("Could not start audio:", error));
  }
}

// Uses the voice picked in the menu (voice.js), or the device's default
function speakNow(text, voice = chosenVoice) {
  if (!("speechSynthesis" in window)) return;
  sentence = new SpeechSynthesisUtterance(text);
  sentence.lang = voice?.lang ?? "en-US";
  if (voice) {
    sentence.voice = voice;
    // Some voices need internet. If this one fails, say it with the default voice.
    sentence.onerror = (event) => {
      if (event.error !== "canceled" && event.error !== "interrupted") speakNow(text, null);
    };
  }
  window.speechSynthesis.speak(sentence);
}

// Stop whatever is being said, then say this. Some browsers drop a sentence
// that comes right after a stop, so there is always a tiny wait.
function say(text, wait = 100) {
  stopTalking();
  speechTimer = setTimeout(() => speakNow(text), wait);
}

function stopTalking() {
  clearTimeout(speechTimer);
  window.speechSynthesis?.cancel();
}

// Two short, high beeps
function beep() {
  if (audio === null) return;
  wakeAudio();
  for (const start of [0, 0.22]) {
    const begin = audio.currentTime + start;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.type = "square";
    tone.frequency.value = 1000;
    // Fade in and out quickly so the beep doesn't click
    volume.gain.setValueAtTime(0, begin);
    volume.gain.linearRampToValueAtTime(0.4, begin + 0.01);
    volume.gain.setValueAtTime(0.4, begin + 0.14);
    volume.gain.linearRampToValueAtTime(0, begin + 0.16);
    tone.connect(volume).connect(audio.destination);
    tone.start(begin);
    tone.stop(begin + 0.17);
  }
}
