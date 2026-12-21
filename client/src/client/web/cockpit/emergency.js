import { clockText } from "./voyage.js?v=p1";
import { warningDuration } from "./storm.js";

export function emergencyPanel(stations, signal, deploy, leave) {
  const panel = document.querySelector("#alarm");
  const button = panel.querySelector("#deploy");
  const back = panel.querySelector("#return");
  const route = panel.querySelector("#route");
  const bar = panel.querySelector("i");
  const danger = panel.querySelector("#danger");
  const timer = panel.querySelector("#deadline");
  const objective = panel.querySelector("#objective");
  button.addEventListener("click", deploy, { signal });
  back.addEventListener("click", leave, { signal });
  function label(node, value) {
    if (node.textContent !== value) node.textContent = value;
  }
  return (storm, running) => {
    if (!storm.active || storm.state === "failed") {
      if (!panel.hidden) panel.hidden = true;
      return;
    }
    if (panel.hidden) panel.hidden = false;
    const online = storm.shielded;
    const warning = storm.state === "warning";
    panel.classList.toggle("online", online);
    button.hidden = online || !warning || !stations.ready;
    back.hidden = !stations.monitor;
    label(danger, online ? "SHIELDS ONLINE" : "SUPERNOVA ALERT");
    label(
      timer,
      !running
        ? "ON HOLD"
        : warning
          ? clockText(storm.remaining)
          : storm.state === "recovery"
            ? "SAFE"
            : "IMPACT",
    );
    label(
      objective,
      online
        ? storm.state === "recovery"
          ? "Impact absorbed. The ship is safe."
          : "Shield deployed. Brace for impact."
        : warning
          ? "Activate the shields on the central column in the Equipment Room."
          : "Shield offline. Hull breach detected.",
    );
    label(
      route,
      !warning || !button.hidden || stations.monitor
        ? ""
        : online
          ? "Field stable"
          : stations.guide(),
    );
    bar.style.transform = `scaleX(${storm.remaining / warningDuration})`;
  };
}
