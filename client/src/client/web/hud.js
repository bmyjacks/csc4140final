import { bindFlight } from "./cockpit/flight.js?v=alice";
import { survey } from "./cockpit/survey.js";
import { clockText, duration, voyage } from "./cockpit/voyage.js";

const briefing = [
  "Welcome back, Navigator. Did you sleep well?\nI’m Alice-01, your onboard robot.",
  "We’re about to explore an uncharted star system.\nReady for your first photo survey?",
  "Each sector lasts 90 seconds.\nTake at least one photo before time runs out.",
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
  const trip = voyage();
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
    canvas.removeEventListener("click", advance);
    bindFlight(
      canvas,
      renderer.flight,
      $("flight-hint"),
      signal,
      (event, locked) => {
        if (interact.hidden || !renderer.pickAlice(event, locked)) return false;
        remind();
        return true;
      },
    );
    overlay.hidden = $("tools").hidden = false;
    update();
  }

  function remind() {
    if (log.open || overlay.hidden || !comms.hidden || !alice.promptPosition())
      return;
    transmit(
      "Navigator, remember to take at least one photo\nin each sector before we move on.",
    );
  }

  function updatePrompt() {
    const position =
      !overlay.hidden && comms.hidden && !log.open && alice.promptPosition();
    if (!position) {
      if (!interact.hidden) interact.hidden = true;
      return;
    }
    if (interact.hidden) interact.hidden = false;
    interact.style.left = `clamp(92px, ${(1 + position.x) * 50}%, 100% - 92px)`;
    interact.style.top = `clamp(21%, ${(1 - position.y) * 50}%, 100% - 142px)`;
  }

  function photo() {
    if (log.open || line < briefing.length) return;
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
    if (!log.open) {
      renderer.flight.keys.clear();
      if (document.pointerLockElement === canvas) document.exitPointerLock();
    }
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
    if (
      event.key === "Enter" &&
      (!comms.hidden || !interact.hidden) &&
      !log.open &&
      !event.target.closest?.("summary, button, a")
    ) {
      event.preventDefault();
      if (!event.repeat) {
        if (comms.hidden) remind();
        else advance();
      }
      return;
    }
    if (line < briefing.length || event.repeat) return;
    if (event.code === "KeyJ") journal();
    else if (log.open) return;
    else if (event.code === "KeyF") photo();
    else if (event.code === "KeyH") {
      overlay.hidden = !overlay.hidden;
      if (overlay.hidden) dismiss();
      updatePrompt();
    }
  }

  function label(id, text) {
    const el = $(id);
    if (el.textContent !== text) el.textContent = text;
  }

  function update() {
    if (line < briefing.length) return;
    const running = status === "STREAMING" && !document.hidden;
    const event = trip.update(performance.now(), running);
    const sector = trip.current;
    if (event === "next") {
      dismiss();
      if (!overlay.hidden) notify(`Entering ${sector.name}`);
    } else if (!overlay.hidden && event === "remind") {
      transmit(
        "Fifteen seconds left, Navigator.\nWe still need a photo of this sector.",
      );
    } else if (!overlay.hidden && event === "countdown") {
      transmit("Five seconds until the next sector.");
    }
    updatePrompt();
    const time = clockText(sector.remaining);
    const phase = running ? "NEXT SECTOR" : "ON HOLD";
    label("zone", renderer.compartment);
    label("sector", `SECTOR ${String(sector.number).padStart(2, "0")}`);
    label("world", sector.name);
    label(
      "quota",
      sector.photos
        ? `✓ ${sector.photos} ${sector.photos === 1 ? "photo" : "photos"} saved`
        : sector.saving
          ? "Saving photo…"
          : "Take 1 photo",
    );
    $("quota").classList.toggle("done", sector.photos > 0);
    label("phase", phase);
    label("clock", time);
    label("book-clock", `${phase}  ${time}`);
    $("timer").classList.toggle("urgent", sector.remaining <= 15);
    $("track").firstElementChild.style.transform =
      `scaleX(${sector.remaining / duration})`;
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
  canvas.addEventListener("click", advance, { signal });
  shutter.addEventListener("click", photo, { signal });
  $("open-journal").addEventListener("click", journal, { signal });
  window.addEventListener("keydown", handleKey, { signal });
  document.addEventListener("visibilitychange", update, { signal });
  signal.addEventListener(
    "abort",
    () => {
      dismiss();
      clearTimeout(toastTimeout);
      overlay.hidden = $("tools").hidden = toast.hidden = true;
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
