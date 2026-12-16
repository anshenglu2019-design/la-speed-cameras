// ---------- Voice menu ----------
//
// Lists the English voices built into this phone or computer, and remembers
// the one you pick (on this device only).

const VOICE_KEY = "speed-camera-voice";
const PREVIEW_TEXT = "Speed camera in 900 feet, limit 35.";

let chosenVoice = null; // null means "use the device's default voice"

// Saving can be blocked (private windows, for example). The menu still works then.
function readSavedVoice() {
  try {
    return localStorage.getItem(VOICE_KEY);
  } catch {
    return null;
  }
}

function saveVoice(id) {
  try {
    localStorage.setItem(VOICE_KEY, id);
  } catch {
    console.warn("Could not save the voice choice.");
  }
}

function englishVoices() {
  const isAmerican = (voice) => /^en[-_]US/i.test(voice.lang);
  return window.speechSynthesis
    .getVoices()
    .filter((voice) => /^en\b|^en_/i.test(voice.lang))
    .sort((a, b) => isAmerican(b) - isAmerican(a) || a.name.localeCompare(b.name));
}

// "Microsoft Ava Online (Natural) - English (United States)" becomes "Ava"
function shortName(voice) {
  return voice.name
    .replace(/^Microsoft /, "")
    .replace(/ Online \(Natural\)/, "")
    .replace(/ - English.*$/, "");
}

function fillVoiceMenu() {
  const voices = englishVoices();
  const menu = document.getElementById("voice-menu");
  const wanted = chosenVoice?.voiceURI ?? readSavedVoice();

  menu.replaceChildren(new Option("Default voice", ""));
  for (const voice of voices) {
    const note = voice.localService ? "" : ", needs internet";
    menu.add(new Option(`${shortName(voice)} (${voice.lang}${note})`, voice.voiceURI));
  }

  chosenVoice = voices.find((voice) => voice.voiceURI === wanted) ?? null;
  menu.value = chosenVoice?.voiceURI ?? "";
}

if ("speechSynthesis" in window) {
  const menu = document.getElementById("voice-menu");

  fillVoiceMenu();
  // Many browsers load their voices a moment after the page opens
  window.speechSynthesis.onvoiceschanged = fillVoiceMenu;

  menu.addEventListener("change", () => {
    chosenVoice = englishVoices().find((voice) => voice.voiceURI === menu.value) ?? null;
    saveVoice(menu.value);
  });

  document.getElementById("preview-voice").addEventListener("click", () => {
    // If it is already talking, stop and start over. Otherwise speak right away,
    // because iPhones want the first sound to come straight from a tap.
    if (window.speechSynthesis.speaking) say(PREVIEW_TEXT);
    else speakNow(PREVIEW_TEXT);
  });
} else {
  document.getElementById("voice-picker").hidden = true;
}
