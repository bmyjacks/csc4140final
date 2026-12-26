import { bindFlight } from "./cockpit/flight.js?v=p4";
import { survey } from "./cockpit/survey.js?v=p4";
import { clockText, duration, voyage } from "./cockpit/voyage.js?v=p8";
import { bindHelm, canSteer } from "./cockpit/helm.js?v=p6";
import { navigation } from "./cockpit/navigation.js";
import { emergencyPanel } from "./cockpit/emergency.js";
import { guideVoice } from "./guide-voice.js";

const briefing = [
  "Welcome back, Navigator. Did you sleep well?\nI’m Alice-01, your onboard robot.",
  "We’re about to explore an uncharted star system.\nReady for your first photo survey?",
  `Two jumps, three sectors. Save a photo in each sector to succeed.\nYou have ${duration} seconds per sector. Miss one and the survey ends.`,
  "Approach the pilot seat and press Enter to take the helm.\nIn Sector 2, listen for the supernova alarm and deploy the shields.",
  "Click the scene to explore. Use WASD to walk and the mouse to look around.\nPress F to photograph the view through either window.",
  "I’ll send a resized copy of each photo to Qwen4 on EC2 for a caption.\nPress J to see your photos and captions in the Exploration Journal.",
];

export function createHud(canvas, renderer, signal, sky, sounds) {
  const $ = (id) => document.getElementById(id);
  const overlay = $("survey");
  const comms = $("comms");
  const voiceToggle = $("guide-voice");
  const voice = guideVoice(voiceToggle, signal);
  voiceToggle.parentElement.hidden = false;
  function voiceHint() {
    $("voice-hint").hidden = !voiceToggle.checked;
  }
  voiceHint();
  voiceToggle.addEventListener("change", voiceHint, { signal });
  const interact = $("interact");
  const alice = renderer.alice;
  const steps = $("steps");
  const toast = $("toast");
  const shutter = $("shutter");
  const pause = $("pause");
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
  const nav = navigation(() => trip, label);
  const helm = bindHelm(stations, signal, nav.steer);
  const emergency = emergencyPanel(stations, signal, deploy, leaveMonitor);
  const seat = $("helm");
  let hudHidden = false;
  let analysis;
  const log = survey(notify, (record, caption) => {
    if (record.sector === trip.current.number && !trip.storm.active)
      analysis = { sector: trip.current, caption };
  });
  let line = 0;
  let status = "PENDING";
  let toastTimeout, messageTimeout;

  function notify(text, isAnalysis = false) {
    clearTimeout(toastTimeout);
    toast.classList.toggle("analysis", isAnalysis);
    toast.textContent = text;
    toast.hidden = false;
    toastTimeout = setTimeout(
      () => (toast.hidden = true),
      isAnalysis ? 6500 : 3000,
    );
  }

  function updateAnalysis() {
    if (
      trip.storm.active ||
      trip.drive.active ||
      analysis?.sector !== trip.current
    )
      analysis = null;
    if (log.open || hudHidden || !comms.hidden || document.hidden) {
      if (toast.classList.contains("analysis")) toast.hidden = true;
    } else if (analysis && toast.hidden) {
      notify(`Qwen4 · ${analysis.caption}`, true);
      analysis = null;
    }
  }

  function dismiss() {
    clearTimeout(messageTimeout);
    voice.dismiss();
    comms.hidden = true;
    alice.speaking = false;
  }

  function transmit(message) {
    clearTimeout(messageTimeout);
    interact.hidden = true;
    comms.hidden = false;
    alice.speaking = true;
    $("speech").textContent = message;
    if (!log.open) voice.read(message);
    steps.hidden = line >= briefing.length;
    if (steps.hidden) {
      $("advance").textContent = "Dismiss";
      messageTimeout = setTimeout(() => {
        if (voice.speaking) messageTimeout = setTimeout(advance, 3500);
        else advance();
      }, 5000);
    } else {
      steps.children[line].classList.add("lit");
      $("advance").textContent =
        line === briefing.length - 1 ? "Begin survey" : "Click or press Enter";
    }
  }

  function advance() {
    const open = !comms.hidden;
    dismiss();
    if (line >= briefing.length) {
      if (open && !log.open && !trip.result && !trip.storm.active) resume();
      updatePrompt();
      return;
    }
    if (++line < briefing.length) return transmit(briefing[line]);
    overlay.hidden = tools.hidden = false;
    if (preview) {
      preview = false;
      renderer.flight.previewHelm();
      toggleSeat();
    }
    update();
    resume();
    updatePrompt();
  }

  const blocked = () =>
    line < briefing.length || stations.occupied || log.open || !!trip.result;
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
      if (stations.nearby && stations.pick("seat", event, locked)) {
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
      updateHelm();
      canvas.focus({ preventScroll: true });
      if (!sky.paused)
        notify(
          nav.connected ? "WASD · Steer the ship" : "WASD · Local steering",
        );
    } else resume();
  }

  function deploy() {
    // Sample the clock at the actual input, even between animation frames.
    update();
    if (!stations.deploy(trip.storm)) return false;
    sounds.play("shield");
    release();
    canvas.focus({ preventScroll: true });
    update();
    return true;
  }

  function leaveMonitor() {
    stations.release();
    resume();
  }

  async function restart() {
    if (!trip.result || !(await log.restart())) return;
    sounds.restart();
    analysis = null;
    trip = voyage();
    nav.restart();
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

  function updateHelm() {
    helm.enable(
      canSteer(stations, nav, sky, status) &&
        !document.hidden &&
        !log.open &&
        !trip.drive.active,
    );
  }

  function updatePrompt() {
    const showHelm =
      !trip.storm.active &&
      (stations.seated || (!trip.drive.active && stations.nearby));
    show(helmControls, showHelm);
    if (seat.disabled !== stations.moving) seat.disabled = stations.moving;
    show($("drive"), stations.seated);
    label("helm-action", stations.seated ? "Leave helm" : "Take the helm");
    show($("signal"), stations.seated && !trip.drive.active && sky.live);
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
    if (log.open || line < briefing.length || trip.result) return;
    update();
    if (
      trip.drive.active ||
      stations.moving ||
      trip.result ||
      trip.settling ||
      trip.storm.active
    )
      return;
    if (sky.paused) return notify("Resume the exterior to take a photo.");
    if (!sky.live || status !== "STREAMING" || nav.waiting)
      return notify("Waiting for the exterior view…");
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
    if (!log.open) {
      release();
      dismiss();
    }
    log.toggle();
  }

  function togglePause() {
    if (line < briefing.length || log.open || trip.result) return;
    // Check the deadline at the keypress, including a warning that began
    // after the last draw. The emergency cannot be paused manually.
    const now = performance.now();
    update(now);
    if (
      trip.result ||
      trip.settling ||
      trip.storm.active ||
      (!sky.paused &&
        !trip.drive.active &&
        (status !== "STREAMING" || !sky.live))
    )
      return;
    sky.toggle();
    helm.enable(false);
    if (document.pointerLockElement !== canvas) resume();
    pause.classList.toggle("paused", sky.paused);
    const action = sky.paused ? "Resume" : "Pause";
    label("pause-action", action);
    pause.title = `${action} exterior`;
    update(now);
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
    if (trip.result) return;
    if (event.code === "KeyV" && !event.repeat && !comms.hidden && !log.open) {
      voice.replay();
      return;
    }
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
    else if (event.code === "KeyP") togglePause();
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

  function update(now = performance.now()) {
    if (line < briefing.length || trip.result) return;
    const animate = !sky.paused && !document.hidden;
    const running =
      animate &&
      status === "STREAMING" &&
      sky.live &&
      !nav.waiting &&
      (comms.hidden || trip.storm.active);
    // A slow frame can cross the entire impact phase before the next draw.
    const beforeImpact = trip.storm.remaining > 0;
    const event = trip.update(now, running, animate);
    if (beforeImpact && trip.storm.remaining === 0) sounds.play("impact");
    if (trip.result) {
      release();
      stations.release();
      renderer.flight.velocity.set(0, 0, 0);
      dismiss();
      overlay.hidden = tools.hidden = toast.hidden = interact.hidden = true;
      helmControls.hidden = $("alarm").hidden = true;
      if (trip.result !== "supernova") sounds.stop();
      log.finish(trip);
      return;
    }
    nav.update();
    if (event && event !== "impact") sounds.play(event);
    const sector = trip.current;
    const { drive, storm } = trip;
    if (event === "warning" || (event === "impact" && !storm.shielded)) {
      if (log.open) log.toggle();
      dismiss();
      toast.hidden = true;
      stations.release();
      resume();
    } else if (event === "clear") {
      if (stations.monitor) leaveMonitor();
      if (!hudHidden)
        transmit(
          sector.photos || sector.saving
            ? "The shields held, Navigator.\nWe can resume the survey."
            : "The shields held, Navigator.\nYou have 15 seconds to photograph this sector.",
        );
    } else if (event === "jump") {
      dismiss();
      toast.hidden = true;
    } else if (event === "next") {
      dismiss();
      if (!hudHidden)
        notify(`Entering ${sector.name} · ${trip.departure.name} photographed`);
    } else if (!overlay.hidden && !log.open && event === "remind") {
      transmit(
        "Fifteen seconds left, Navigator.\nWe still need a photo of this sector.",
      );
    } else if (!overlay.hidden && !log.open && event === "countdown") {
      transmit(
        trip.finalSector
          ? "Mission ends in five seconds."
          : "Jump in five seconds. Hold steady.",
      );
    }
    show(overlay, !hudHidden && !storm.active);
    show(tools, true);
    updateAnalysis();
    const locked =
      trip.settling ||
      storm.active ||
      (!sky.paused && !drive.active && !running);
    if (pause.disabled !== locked) pause.disabled = locked;
    if (journalButton.disabled !== storm.active)
      journalButton.disabled = storm.active;
    const unavailable =
      !running ||
      drive.active ||
      stations.moving ||
      trip.settling ||
      storm.active;
    if (shutter.disabled !== unavailable) shutter.disabled = unavailable;
    updateHelm();
    emergency(storm, running);
    renderer.updateEffects(trip);
    updatePrompt();
    const time = drive.active ? "JUMP" : clockText(sector.remaining);
    const phase = trip.settling
      ? "SAVING PHOTOS"
      : sky.paused
        ? "PAUSED"
        : drive.active
          ? "IN TRANSIT"
          : !running
            ? "ON HOLD"
            : trip.finalSector
              ? "MISSION ENDS IN"
              : "NEXT JUMP";
    label("zone", renderer.compartment);
    label("sector", `SECTOR ${sector.number}/${trip.visits.length}`);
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
  // In drag-to-look mode, blurring the canvas would release movement keys.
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
  $("restart").addEventListener("click", restart, { signal });
  shutter.addEventListener("click", photo, { signal });
  pause.addEventListener("click", togglePause, { signal });
  journalButton.addEventListener("click", journal, { signal });
  window.addEventListener("keydown", handleKey, { signal });
  document.addEventListener("visibilitychange", () => update(), { signal });
  signal.addEventListener(
    "abort",
    () => {
      dismiss();
      voiceToggle.parentElement.hidden = true;
      helm.enable(false);
      $("alarm").hidden = true;
      clearTimeout(toastTimeout);
      overlay.hidden = tools.hidden = toast.hidden = true;
    },
    { once: true },
  );
  return {
    navigation: nav,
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
