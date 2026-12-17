// ---------- Settings ----------

const MPH_PER_MPS = 2.23694; // GPS gives meters per second
const FEET_PER_METER = 3.28084;
const ROAD_TOLERANCE = 35; // meters from the middle of the road that still count as "on it"
const MAX_HEADING_DIFFERENCE = 50; // degrees between my direction and the road's direction
const POOR_ACCURACY = 100; // meters; worse than this and we can't tell which road we're on
const GPS_LOST_AFTER = 6000; // milliseconds without a new position
const HERE_RADIUS = 120; // meters; keep showing the camera this long after its point
const MAX_BELIEVABLE_SPEED = 120 / MPH_PER_MPS; // faster than 120 mph means the GPS glitched

// ---------- Math helpers ----------

// Turn a [lat, lng] into meters east (x) and north (y) of an origin point
function toMeters(point, origin) {
  return {
    x: (point[1] - origin[1]) * 111320 * Math.cos((origin[0] * Math.PI) / 180),
    y: (point[0] - origin[0]) * 110900,
  };
}

function distanceBetween(a, b) {
  const p = toMeters(b, a);
  return Math.hypot(p.x, p.y);
}

// Compass direction from a to b: 0 = north, 90 = east
function headingBetween(a, b) {
  const p = toMeters(b, a);
  return ((Math.atan2(p.x, p.y) * 180) / Math.PI + 360) % 360;
}

function headingDifference(a, b) {
  return Math.abs(((a - b + 540) % 360) - 180);
}

// ---------- Finding the next camera ----------

// "approach" is a list of points along the road that ends at the camera.
// If I'm on that road and driving toward the camera, this returns the meters
// left to drive. Otherwise it returns null.
function distanceAlongApproach(approach, position, heading, tolerance) {
  let best = null;
  let metersAfter = 0; // road between the end of this piece and the camera

  // Walk backward from the camera, one straight piece of road at a time
  for (let i = approach.length - 2; i >= 0; i--) {
    const a = toMeters(approach[i], position);
    const b = toMeters(approach[i + 1], position);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (length === 0) continue;

    // How far along this piece I am: 0 = its start, 1 = its end
    const raw = -(a.x * dx + a.y * dy) / (length * length);
    const t = Math.max(0, Math.min(1, raw));
    const offRoad = Math.hypot(a.x + t * dx, a.y + t * dy);
    const passedCamera = i === approach.length - 2 && raw > 1;
    const pieceHeading = headingBetween(approach[i], approach[i + 1]);

    if (
      !passedCamera &&
      offRoad <= tolerance &&
      headingDifference(heading, pieceHeading) <= MAX_HEADING_DIFFERENCE &&
      (best === null || offRoad < best.offRoad)
    ) {
      best = { offRoad, meters: metersAfter + (1 - t) * length };
    }
    metersAfter += length;
  }
  return best && best.meters;
}

// The closest camera ahead of me on the road I'm on, or null
function findNextCamera(cameras, approaches, position, heading, accuracy) {
  // Allow a bit more room when the GPS is less sure where we are
  const tolerance = ROAD_TOLERANCE + Math.min(accuracy, 25);
  let next = null;

  for (const camera of cameras) {
    if (distanceBetween(position, [camera.lat, camera.lng]) > 2000) continue;
    for (const approach of approaches[camera.id]) {
      const meters = distanceAlongApproach(approach, position, heading, tolerance);
      if (meters !== null && (next === null || meters < next.meters)) {
        next = { camera, meters };
      }
    }
  }
  return next;
}

// ---------- The drive ----------

const el = (id) => document.getElementById(id);

let cameras = [];
let approaches = {};
let trip = null; // everything about the current drive; null when not driving

// Some phones leave out speed or heading, so work them out from movement if needed
function readMotion(coords, time) {
  const position = [coords.latitude, coords.longitude];
  let speed = Number.isFinite(coords.speed) && coords.speed >= 0 ? coords.speed : null;
  const gpsHeading = Number.isFinite(coords.heading) && coords.heading >= 0 ? coords.heading : null;

  // The phone itself reported an impossible speed: ignore it and start measuring again
  if (speed !== null && speed > MAX_BELIEVABLE_SPEED) {
    speed = null;
    trip.anchor = null;
  }

  if (trip.anchor === null) {
    trip.anchor = { position, time };
  } else {
    const seconds = (time - trip.anchor.time) / 1000;
    const moved = distanceBetween(trip.anchor.position, position);
    const movedEnough = moved >= Math.max(10, coords.accuracy / 2);

    if (seconds >= 1 && (movedEnough || seconds >= 3) && moved / seconds > MAX_BELIEVABLE_SPEED) {
      // The position jumped, which no car can do. Ignore it and start measuring again from here.
      trip.anchor = { position, time };
    } else if (seconds >= 1 && (movedEnough || seconds >= 3)) {
      trip.computedSpeed = movedEnough ? moved / seconds : 0;
      if (movedEnough && gpsHeading === null) {
        trip.heading = headingBetween(trip.anchor.position, position);
      }
      trip.anchor = { position, time };
    }
  }

  if (speed === null) speed = trip.computedSpeed;
  // Heading is unreliable when barely moving, so keep the last good one
  if (gpsHeading !== null && speed !== null && speed >= 2) trip.heading = gpsHeading;
  return { position, speed };
}

function onPosition(event) {
  if (trip === null) return;
  const { coords } = event;
  trip.lastFix = Date.now();

  if (coords.accuracy > POOR_ACCURACY) {
    trip.anchor = null;
    trip.computedSpeed = null;
    showNoReading("Weak GPS signal");
    return;
  }

  const { position, speed } = readMotion(coords, event.timestamp);
  const speedMph = speed === null ? null : Math.round(speed * MPH_PER_MPS);

  let next = null;
  if (trip.heading !== null) {
    next = findNextCamera(trip.cameras, approaches, position, trip.heading, coords.accuracy);
  }

  // LADOT gives one point per camera pair, and the real camera can be a little
  // past it. So after reaching the point, keep showing the camera for a moment.
  if (trip.here && distanceBetween(position, [trip.here.lat, trip.here.lng]) > HERE_RADIUS) {
    // Fully past it, so a return trip should get fresh warnings
    trip.alertsGiven.delete(trip.here.id);
    trip.here = null;
  }
  const previous = trip.next;
  if (previous && previous.meters < 60 && next?.camera.id !== previous.camera.id) {
    trip.here = previous.camera;
  }
  trip.next = next;

  forgetFarAlerts(position);
  if (next && speed !== null) alertIfNeeded(next, speed, trip.alertsGiven);

  if (trip.here) next = { camera: trip.here, meters: 0 };
  showDrive(speedMph, next);
}

// Cameras more than a mile behind can warn again if I come back later
function forgetFarAlerts(position) {
  for (const camera of trip.cameras) {
    if (!trip.alertsGiven.has(camera.id)) continue;
    if (distanceBetween(position, [camera.lat, camera.lng]) > 2000) trip.alertsGiven.delete(camera.id);
  }
}

function onPositionError(error) {
  if (trip === null) return;
  if (error.code === error.PERMISSION_DENIED) {
    endDrive();
    el("start-message").textContent =
      "Location is blocked. Allow location for this site in your browser settings, then try again.";
  } else {
    showNoReading("Waiting for GPS...");
  }
}

// ---------- Drawing the numbers ----------

// Under 1,000 feet: feet, rounded to 50. Farther: miles, with one decimal.
function formatDistance(meters) {
  const feet = Math.round((meters * FEET_PER_METER) / 50) * 50;
  if (feet === 0) return ["HERE", ""];
  if (feet <= 1000) return [feet.toLocaleString("en-US"), "feet"];
  return [(feet / 5280).toFixed(1), "miles"];
}

function showDrive(speedMph, next) {
  const limit = next ? next.camera.speedLimit : null;
  const planned = next?.camera.status === "planned";
  const [distance, unit] = next ? formatDistance(next.meters) : ["--", ""];

  el("my-speed").textContent = speedMph ?? "--";
  el("my-speed").classList.toggle("over", !planned && limit !== null && speedMph !== null && speedMph > limit);
  el("camera-limit").textContent = limit ?? "--";
  document.querySelector(".sign").classList.toggle("empty", limit === null);
  el("camera-distance").textContent = distance;
  el("camera-unit").textContent = unit;

  if (next) el("drive-status").textContent = next.camera.street + (planned ? " (under construction)" : "");
  else if (trip.heading === null) el("drive-status").textContent = "Start moving to find cameras";
  else el("drive-status").textContent = "No camera ahead within 1 mile";
}

// Old numbers are worse than no numbers, so blank them when the GPS drops out
function showNoReading(message) {
  trip.next = null;
  showDrive(null, null);
  el("drive-status").textContent = message;
}

// ---------- Keeping the screen on ----------

async function keepScreenOn() {
  if (!("wakeLock" in navigator)) return;
  const thisTrip = trip;
  try {
    const lock = await navigator.wakeLock.request("screen");
    // The drive may have ended while we were waiting for the lock
    if (trip === thisTrip && trip !== null) trip.wakeLock = lock;
    else lock.release();
  } catch (error) {
    console.warn("Could not keep the screen on:", error);
  }
}

// Phones drop the lock when you switch apps, so ask again when you come back
document.addEventListener("visibilitychange", () => {
  if (trip !== null && document.visibilityState === "visible") {
    keepScreenOn();
    wakeAudio();
  }
});

// ---------- Setting: cameras under construction ----------

// "skip" leaves them out of the drive; "announce" says one calm notice for each.
// The choice is remembered on this device.
const PLANNED_KEY = "speed-camera-planned";

try {
  if (localStorage.getItem(PLANNED_KEY) === "announce") el("planned-mode").value = "announce";
} catch {
  // Saving is blocked (private window, for example), so just use the default
}

el("planned-mode").addEventListener("change", () => {
  try {
    localStorage.setItem(PLANNED_KEY, el("planned-mode").value);
  } catch {
    console.warn("Could not save the setting.");
  }
});

// ---------- Start and end ----------

// "gps" is the phone's real GPS, or the fake one from simulate.js
function startDrive(gps) {
  el("start-message").textContent = "";
  if (!gps || (gps !== fakeGps && !window.isSecureContext)) {
    el("start-message").textContent = "GPS only works when this site is opened at an https:// address.";
    return;
  }

  const skipPlanned = el("planned-mode").value === "skip";
  trip = {
    gps,
    cameras: skipPlanned ? cameras.filter((camera) => camera.status !== "planned") : cameras,
    lastFix: Date.now(),
    anchor: null,
    computedSpeed: null,
    heading: null,
    next: null,
    here: null,
    alertsGiven: new Map(), // camera id -> last warning given
    wakeLock: null,
  };
  el("simulation-controls").hidden = gps !== fakeGps;
  el("drive").hidden = false;
  showNoReading("Waiting for GPS...");
  keepScreenOn();
  unlockSound();

  trip.watchId = gps.watchPosition(onPosition, onPositionError, {
    enableHighAccuracy: true,
    maximumAge: 0,
    timeout: 15000,
  });
  trip.timer = setInterval(() => {
    if (Date.now() - trip.lastFix > GPS_LOST_AFTER) showNoReading("Waiting for GPS...");
  }, 1000);
}

function endDrive() {
  trip.gps.clearWatch(trip.watchId);
  clearInterval(trip.timer);
  trip.wakeLock?.release();
  stopTalking();
  trip = null;
  el("drive").hidden = true;
}

el("start-drive").addEventListener("click", () => startDrive(navigator.geolocation));
el("end-drive").addEventListener("click", endDrive);

// The button works once the cameras and their roads have loaded
async function prepareDrive() {
  try {
    const data = await camerasReady;
    if (data === null) return; // app.js already showed a message
    cameras = data.cameras;

    if (TEST_MODE) {
      // The practice file has its own roads, and the simulated route has none of its cameras
      approaches = data.approaches;
      el("start-simulation").hidden = true;
    } else {
      const response = await fetch("approaches.json");
      if (!response.ok) throw new Error(`approaches.json: ${response.status}`);
      approaches = await response.json();
    }
    el("start-drive").disabled = false;
    el("start-simulation").disabled = false;
  } catch (error) {
    console.error(error);
    el("start-message").textContent = "Could not load the road data. Refresh to try again.";
  }
}

prepareDrive();
