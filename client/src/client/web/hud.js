import { bindFlight } from "./cockpit/flight.js?v=p1";
import { survey } from "./cockpit/survey.js?v=p1";
import { clockText, duration, voyage } from "./cockpit/voyage.js?v=p1";
import { bindHelm } from "./cockpit/helm.js";
import { emergencyPanel } from "./cockpit/emergency.js";

const briefing = [
  "Welcome back, Navigator. Did you sleep well?\nI’m Alice-01, your onboard robot.",
  "We’re about to explore an uncharted star system.\nReady for your first photo survey?",
  "We jump every 90 seconds. Take a photo before each jump.\nApproach the pilot seat and press Enter to take the helm.",
  "Click the scene to explore. Use WASD to thrust and X to brake.\nPress F to photograph the view through either window.",
  "I’ll save your photos in the Exploration Journal.\nPress J to open it.",
];

export function createHud(canvas, renderer, signal) {
  const $ = (id) => document.getElementById(id);
  const overlay = $("survey");
  const comms = $("comms");
  const interact = $("interact");
  const alice = renderer.alice;
  const steps = $("steps");
  const toast = $("toast");
  const shutter = $("shutter");
  const journalButton = $("open-journal");
  const tools = $("tools");
  const helmControls = $("helm-controls");
  const options = new URLSearchParams(location.search);
  let preview = options.get("jump") === "preview";
  let trip = voyage({
    jumpPreview: preview,
    stormPreview: options.get("storm") === "preview",
  });
  const stations = renderer.stations;
  const helm = bindHelm(canvas, stations, signal);
  const emergency = emergencyPanel(stations, signal, deploy, leaveMonitor);
  const failure = $("failure");
  const seat = $("helm");
  let hudHidden = false;
  const log = survey(notify);
  let line = 0;
  let status = "PENDING";
  let toastTimeout, messageTimeout;

  function notify(text) {
    clearTimeout(toastTimeout);
    toast.textContent = text;
    toast.hidden = false;
    toastTimeout = setTimeout(() => (toast.hidden = true), 3000);
  }

  function dismiss() {
    clearTimeout(messageTimeout);
    comms.hidden = true;
    alice.speaking = false;
  }

  function transmit(message) {
    clearTimeout(messageTimeout);
    interact.hidden = true;
    comms.hidden = false;
    alice.speaking = true;
    $("speech").textContent = message;
    steps.hidden = line >= briefing.length;
    if (steps.hidden) {
      $("advance").textContent = "Dismiss";
      messageTimeout = setTimeout(dismiss, 5000);
    } else {
      steps.children[line].classList.add("lit");
      $("advance").textContent =
        line === briefing.length - 1 ? "Begin survey" : "Click or press Enter";
    }
  }

  function advance() {
    dismiss();
    if (line >= briefing.length) return;
    if (++line < briefing.length) return transmit(briefing[line]);
    overlay.hidden = tools.hidden = false;
    if (preview) {
      preview = false;
      renderer.flight.previewHelm();
      toggleSeat();
    }
    update();
  }

  const blocked = () =>
    line < briefing.length || stations.occupied || log.open || failure.open;
  const resume = bindFlight(
    canvas,
    renderer.flight,
    $("flight-hint"),
    signal,
    (event, locked) => {
      if (trip.storm.active) {
        if (!stations.ready || !stations.pick("shield", event, locked))
          return false;
        return deploy();
      }
      if (
        stations.nearby &&
        (stations.pick("seat", event, locked) ||
          stations.pick("stick", event, locked))
      ) {
        toggleSeat();
        return true;
      }
      if (interact.hidden || !renderer.pickAlice(event, locked)) return false;
      remind();
      return true;
    },
    blocked,
  );

  function release() {
    renderer.flight.keys.clear();
    helm.enable(false);
    if (document.pointerLockElement === canvas) document.exitPointerLock();
  }

  function toggleSeat() {
    if (
      trip.storm.active ||
      log.open ||
      stations.moving ||
      (!stations.seated && (trip.drive.active || !stations.nearby))
    )
      return;
    release();
    stations.toggleSeat();
    if (stations.seated) {
      canvas.focus({ preventScroll: true });
      notify("Drag the stick or use WASD · Local steering");
    } else resume();
  }

  function deploy() {
    // Sample the clock at the actual input, even between animation frames.
    update();
    if (!stations.deploy(trip.storm)) return false;
    release();
    canvas.focus({ preventScroll: true });
    update();
    return true;
  }

  function leaveMonitor() {
    stations.release();
    resume();
  }

  function restart() {
    failure.close();
    trip = voyage();
    log.restart();
    renderer.flight.reset();
    renderer.updateEffects(trip);
    line = 0;
    hudHidden = false;
    for (const step of steps.children) step.classList.remove("lit");
    transmit(briefing[0]);
  }

  function remind() {
    if (log.open || overlay.hidden || !comms.hidden || !alice.promptPosition())
      return;
    transmit(
      "Navigator, remember to take at least one photo\nin each sector before we move on.",
    );
  }

  function updatePrompt() {
    const showHelm =
      !trip.storm.active &&
      (stations.seated || (!trip.drive.active && stations.nearby));
    show(helmControls, showHelm);
    if (seat.disabled !== stations.moving) seat.disabled = stations.moving;
    label("drive", stations.seated ? "MANUAL HELM" : "ZERO GRAVITY");
    label("helm-action", stations.seated ? "Leave helm" : "Take the helm");
    show($("signal"), stations.seated && !trip.drive.active);
    show($("hints"), !showHelm && !trip.drive.active);
    const position =
      !showHelm &&
      !trip.drive.active &&
      !blocked() &&
      !overlay.hidden &&
      comms.hidden &&
      alice.promptPosition();
    show(interact, !!position);
    if (!position) return;
    interact.style.left = `clamp(92px, ${(1 + position.x) * 50}%, 100% - 92px)`;
    interact.style.top = `clamp(21%, ${(1 - position.y) * 50}%, 100% - 142px)`;
  }

  function photo() {
    if (log.open || line < briefing.length || failure.open) return;
    update();
    if (trip.drive.active || stations.moving || failure.open) return;
    if (status !== "STREAMING") return notify("Waiting for the exterior view…");
    // Render the current pose without advancing flight. Read the canvas in
    // this same task so the browser hasn't cleared its presentation texture.
    renderer.draw(0);
    const viewpoint = renderer.viewpoint();
    if (!viewpoint)
      return notify("Face the bridge window or the lounge porthole.");
    log.capture(canvas, trip.current, viewpoint);
  }

  function journal() {
    if (trip.storm.active) return;
    if (!log.open) release();
    log.toggle();
  }

  function handleKey(event) {
    if (
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.isComposing ||
      event.target.closest?.("input, textarea, [contenteditable]")
    )
      return;
    if (failure.open) return;
    if (
      event.key === "Enter" &&
      !log.open &&
      !event.target.closest?.("summary, button, a")
    ) {
      event.preventDefault();
      if (!event.repeat) {
        if (stations.seated) toggleSeat();
        else if (!comms.hidden) advance();
        else if (trip.storm.active) deploy();
        else if (stations.nearby) toggleSeat();
        else if (!interact.hidden) remind();
      }
      return;
    }
    if (line < briefing.length || event.repeat) return;
    if (
      stations.monitor &&
      ["Escape", "KeyW", "KeyA", "KeyS", "KeyD"].includes(event.code)
    ) {
      leaveMonitor();
      return;
    }
    if (event.code === "KeyJ") journal();
    else if (log.open) return;
    else if (event.code === "KeyF") photo();
    else if (event.code === "KeyH" && !trip.storm.active) {
      hudHidden = !hudHidden;
      overlay.hidden = hudHidden;
      if (overlay.hidden) dismiss();
      updatePrompt();
    } else if (stations.seated) helm.press(event.code);
  }

  function label(id, text) {
    const el = $(id);
    if (el.textContent !== text) el.textContent = text;
  }

  function show(element, visible) {
    if (element.hidden !== !visible) element.hidden = !visible;
  }

  function update() {
    if (line < briefing.length) return;
    const running = status === "STREAMING" && !document.hidden;
    const event = trip.update(performance.now(), running);
    const sector = trip.current;
    const { drive, storm } = trip;
    if (
      event === "warning" ||
      event === "failed" ||
      (event === "impact" && !storm.shielded)
    ) {
      if (log.open) log.toggle();
      dismiss();
      toast.hidden = true;
      stations.release();
      if (event === "failed") {
        release();
        renderer.flight.velocity.set(0, 0, 0);
        failure.showModal();
      } else resume();
    } else if (event === "clear") {
      if (stations.monitor) leaveMonitor();
      if (!hudHidden)
        transmit("The shields held, Navigator.\nWe can resume the survey.");
    } else if (event === "jump") {
      dismiss();
      toast.hidden = true;
    } else if (event === "next") {
      dismiss();
      const previous = trip.departure;
      const result = previous.photos
        ? "photographed"
        : previous.saving
          ? "saving photo…"
          : "missed";
      if (!hudHidden)
        notify(`Entering ${sector.name} · ${previous.name} ${result}`);
    } else if (!overlay.hidden && event === "remind") {
      transmit(
        "Fifteen seconds left, Navigator.\nWe still need a photo of this sector.",
      );
    } else if (!overlay.hidden && event === "countdown") {
      transmit("Jump in five seconds. Hold steady.");
    }
    show(overlay, !hudHidden && !storm.active);
    show(tools, !failure.open);
    if (journalButton.disabled !== storm.active)
      journalButton.disabled = storm.active;
    const unavailable =
      status !== "STREAMING" || drive.active || stations.moving;
    if (shutter.disabled !== unavailable) shutter.disabled = unavailable;
    helm.enable(
      stations.seated &&
        !stations.moving &&
        !log.open &&
        running &&
        !drive.active,
    );
    emergency(storm, running);
    renderer.updateEffects(trip);
    updatePrompt();
    const time = drive.active ? "JUMP" : clockText(sector.remaining);
    const phase = !running
      ? "ON HOLD"
      : drive.active
        ? "IN TRANSIT"
        : "NEXT JUMP";
    label("zone", renderer.compartment);
    label("sector", `SECTOR ${String(sector.number).padStart(2, "0")}`);
    label("world", sector.name);
    label(
      "quota",
      drive.active
        ? "Destination"
        : sector.photos
          ? `✓ ${sector.photos} ${sector.photos === 1 ? "photo" : "photos"} saved`
          : sector.saving
            ? "Saving photo…"
            : "Take 1 photo",
    );
    $("quota").classList.toggle("done", sector.photos > 0);
    label("phase", phase);
    label("clock", time);
    label("book-clock", `${phase}  ${time}`);
    $("timer").classList.toggle(
      "urgent",
      !drive.active && sector.remaining <= 15,
    );
    $("track").firstElementChild.style.transform =
      `scaleX(${drive.active ? drive.progress : sector.remaining / duration})`;
  }

  for (const _ of briefing) steps.append(document.createElement("i"));
  transmit(briefing[0]);
  // In drag-to-look mode, blurring the canvas would release held thrust keys.
  for (const button of [interact, comms]) {
    button.addEventListener(
      "mousedown",
      (event) => {
        if (document.activeElement === canvas) event.preventDefault();
      },
      { signal },
    );
  }
  comms.addEventListener("click", advance, { signal });
  interact.addEventListener("click", remind, { signal });
  canvas.addEventListener(
    "click",
    () => {
      if (line < briefing.length) advance();
    },
    { signal },
  );
  seat.addEventListener("click", toggleSeat, { signal });
  failure.addEventListener("cancel", (e) => e.preventDefault(), { signal });
  $("restart").addEventListener("click", restart, { signal });
  shutter.addEventListener("click", photo, { signal });
  journalButton.addEventListener("click", journal, { signal });
  window.addEventListener("keydown", handleKey, { signal });
  document.addEventListener("visibilitychange", update, { signal });
  signal.addEventListener(
    "abort",
    () => {
      dismiss();
      helm.enable(false);
      failure.close();
      $("alarm").hidden = true;
      clearTimeout(toastTimeout);
      overlay.hidden = tools.hidden = toast.hidden = true;
    },
    { once: true },
  );
  return {
    update,
    setStatus(next) {
      status = next;
      label("sky", status);
      $("sky").dataset.live = String(status === "STREAMING");
      shutter.disabled = status !== "STREAMING";
      update();
    },
  };
}
