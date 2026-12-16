// ---------- Simulated drive ----------
//
// This pretends to be the phone's GPS. It sends the driving screen the same kind
// of position updates a real phone would, so everything else (numbers, voice,
// beeps) runs exactly as it does on a real drive.

// North on S Figueroa St, past cameras 8-3, 8-9 and 9-4 (all 35 mph)
const SIMULATED_ROUTE = [
  [33.959, -118.28272],
  [33.96113, -118.28271],
  [33.96126, -118.28265],
  [33.96359, -118.28271],
  [33.96669, -118.28265],
  [33.96883, -118.28271],
  [33.97823, -118.28268],
  [33.986, -118.28268],
];
const SIMULATED_START_MPH = 45;
const SIMULATED_MAX_MPH = 80;

let simulatedMph = SIMULATED_START_MPH;

// Find the point this many meters along the route (null once past the end)
function pointOnRoute(route, meters) {
  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i];
    const b = route[i + 1];
    const length = distanceBetween(a, b);
    if (meters <= length) {
      const t = meters / length;
      return {
        position: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])],
        heading: headingBetween(a, b),
      };
    }
    meters -= length;
  }
  return null;
}

// Has the same two functions as navigator.geolocation that drive.js uses
const fakeGps = {
  watchPosition(onFix) {
    let traveled = 0;
    let lastTime = Date.now();

    return setInterval(() => {
      const now = Date.now();
      const speed = simulatedMph / MPH_PER_MPS;
      traveled += (speed * (now - lastTime)) / 1000;
      lastTime = now;

      const point = pointOnRoute(SIMULATED_ROUTE, traveled);
      if (point === null) {
        endDrive();
        el("start-message").textContent = "Simulated drive finished.";
        return;
      }
      onFix({
        timestamp: now,
        coords: {
          latitude: point.position[0],
          longitude: point.position[1],
          accuracy: 5,
          speed,
          heading: point.heading,
        },
      });
    }, 1000);
  },
  clearWatch(id) {
    clearInterval(id);
  },
};

// ---------- Buttons ----------

function setSimulatedSpeed(mph) {
  simulatedMph = Math.max(0, Math.min(SIMULATED_MAX_MPH, mph));
  el("simulated-speed").textContent = `${simulatedMph} mph`;
}

el("start-simulation").addEventListener("click", () => {
  setSimulatedSpeed(SIMULATED_START_MPH);
  startDrive(fakeGps);
});
el("slower").addEventListener("click", () => setSimulatedSpeed(simulatedMph - 5));
el("faster").addEventListener("click", () => setSimulatedSpeed(simulatedMph + 5));
