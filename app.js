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

// Load the map images ("tiles") from OpenStreetMap
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution:
    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors | ' +
    'Cameras: <a href="https://ladot.lacity.gov/speed-safety-system">LADOT</a>',
}).addTo(map);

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
// Gives back the camera list so drive.js can use it too (null if loading failed).
async function loadCameras() {
  const summary = document.getElementById("summary");
  try {
    const response = await fetch("cameras.json");
    if (!response.ok) throw new Error(`cameras.json: ${response.status}`);
    const data = await response.json();

    data.cameras.forEach(addCameraPin);
    map.fitBounds(data.cameras.map((c) => [c.lat, c.lng]), { padding: [20, 20] });
    summary.textContent = `${data.cameras.length} cameras, LADOT list as of ${data.asOf}`;
    return data.cameras;
  } catch (error) {
    console.error(error);
    summary.textContent = "Could not load the camera list.";
    return null;
  }
}

const camerasReady = loadCameras();
