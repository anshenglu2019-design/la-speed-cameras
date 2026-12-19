// ===================== MAP KEY =====================
// The MapTiler API key. Visitors can see it, which is normal: MapTiler only
// accepts it from the addresses allowed in its key settings.
const MAPTILER_KEY = "ASFyuZzV7IAyYcJoGt3Q";
// ===================================================

// Add ?test to the end of the address to load the practice cameras in
// test-cameras.json instead of the real ones
const TEST_MODE = new URLSearchParams(location.search).has("test");

// Latitude and longitude of downtown Los Angeles
const LA_CENTER = [34.0522, -118.2437];

// One color per camera status (the legend in style.css uses the same colors)
const STATUS_COLORS = { active: "#d62828", planned: "#f4a100" };
const STATUS_TEXT = {
  active: "Active (in or past its 60-day warning period)",
  planned: "Under construction",
};

// Create the map inside the <div id="map"> and zoom to LA (higher number = closer)
const map = L.map("map").setView(LA_CENTER, 11);

// Credits shown in the corner of the map (the map makers require them)
const OSM_CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const LADOT_CREDIT = 'Cameras: <a href="https://ladot.lacity.gov/speed-safety-system">LADOT</a>';
const MAPTILER_CREDIT = '<a href="https://www.maptiler.com/copyright/">&copy; MapTiler</a>';

// Load the map images ("tiles"): from MapTiler once a key is set, otherwise from OpenStreetMap
let tiles;
if (MAPTILER_KEY === "PASTE_YOUR_MAPTILER_KEY_HERE") {
  tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: `${OSM_CREDIT} | ${LADOT_CREDIT}`,
  });
} else {
  // MapTiler's images are 512 pixels wide, twice the usual size, hence the two extra settings
  const key = encodeURIComponent(MAPTILER_KEY);
  tiles = L.tileLayer(`https://api.maptiler.com/maps/streets-v2/{z}/{x}/{y}.png?key=${key}`, {
    tileSize: 512,
    zoomOffset: -1,
    maxZoom: 19,
    attribution: `${MAPTILER_CREDIT} ${OSM_CREDIT} | ${LADOT_CREDIT}`,
  });
  // A wrong key, or a page address the key isn't allowed on, shows up here
  tiles.once("tileerror", () => {
    document.getElementById("start-message").textContent =
      "Map images didn't load. Check the MapTiler key in app.js and its allowed addresses.";
  });
}
tiles.addTo(map);

// Build the little information box that opens when you click a pin
function cameraPopup(camera) {
  const box = document.createElement("div");

  function addLine(text, tag = "div") {
    const line = document.createElement(tag);
    line.textContent = text;
    box.appendChild(line);
  }

  addLine(camera.street, "strong");
  addLine(`${camera.from} to ${camera.to}`);
  addLine(`Speed limit: ${camera.speedLimit} mph`);
  addLine(`Directions: ${camera.cameras.map((c) => c.direction).join(", ")}`);
  addLine(STATUS_TEXT[camera.status]);
  if (camera.estimated) addLine("Location is an estimate");
  if (camera.note) addLine(camera.note, "small");
  addLine(`Camera ID ${camera.id}`, "small");
  return box;
}

// Draw one camera as a round pin. Estimated locations get a dashed black outline.
function addCameraPin(camera) {
  L.circleMarker([camera.lat, camera.lng], {
    radius: 8,
    fillColor: STATUS_COLORS[camera.status],
    fillOpacity: 0.9,
    color: camera.estimated ? "#000000" : "#ffffff",
    weight: 2,
    dashArray: camera.estimated ? "3 3" : null,
  })
    .addTo(map)
    .bindPopup(cameraPopup(camera));
}

// Read cameras.json, draw every camera, and zoom so they all fit on screen.
// Gives back the loaded file so drive.js can use it too (null if loading failed).
async function loadCameras() {
  const summary = document.getElementById("summary");
  try {
    const file = TEST_MODE ? "test-cameras.json" : "cameras.json";
    const response = await fetch(file);
    if (!response.ok) throw new Error(`${file}: ${response.status}`);
    const data = await response.json();

    data.cameras.forEach(addCameraPin);
    if (data.cameras.length > 0) {
      map.fitBounds(data.cameras.map((c) => [c.lat, c.lng]), { padding: [20, 20], maxZoom: 15 });
    }
    summary.textContent = TEST_MODE
      ? `TEST MODE: ${data.cameras.length} practice camera${data.cameras.length === 1 ? "" : "s"} (not real)`
      : `${data.cameras.length} cameras, LADOT list as of ${data.asOf}`;
    return data;
  } catch (error) {
    console.error(error);
    summary.textContent = "Could not load the camera list.";
    return null;
  }
}

const camerasReady = loadCameras();
