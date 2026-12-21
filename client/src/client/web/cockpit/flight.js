import { Vector3 } from "three/webgpu";
import { bridgeHeading } from "./alice.js";
import { bindDoors, tickDoors } from "./layout.js";
import { advance } from "./motion.js";

const rollSpeed = Math.PI / 2;
const sensitivity = 0.002;

export function bridgePose(camera, heading = 0) {
  camera.position.set(0, 1.81, 3.12);
  camera.rotation.set(0.022, heading, 0, "YXZ");
}

export function createFlight(camera, ship) {
  const doors = bindDoors(ship);
  const keys = new Set();
  const direction = new Vector3();
  const velocity = new Vector3();
  const axis = (positive, negative) =>
    Number(keys.has(positive)) - Number(keys.has(negative));

  function look(dx, dy) {
    // Local rotations keep looking and strafing consistent even upside down.
    camera.rotateY(-dx * sensitivity);
    camera.rotateX(-dy * sensitivity);
    camera.quaternion.normalize();
  }

  function level() {
    camera.getWorldDirection(direction);
    let heading = Math.atan2(-direction.x, -direction.z);
    if (Math.hypot(direction.x, direction.z) < 1e-6) {
      // Looking vertically: recover heading from the local right axis.
      direction.set(1, 0, 0).applyQuaternion(camera.quaternion);
      heading = Math.atan2(-direction.z, direction.x);
    }
    camera.rotation.set(0, heading, 0);
  }

  function tick(seconds) {
    const dt = Math.min(seconds, 0.1);
    tickDoors(doors, camera.position, dt);
    const roll = axis("KeyQ", "KeyE");
    if (roll) camera.rotateZ(roll * rollSpeed * dt).quaternion.normalize();
    const down = keys.has("ShiftLeft") || keys.has("ShiftRight");
    direction.set(
      axis("KeyD", "KeyA"),
      Number(keys.has("Space")) - Number(down),
      axis("KeyS", "KeyW"),
    );
    // Only new thrust follows the camera. Existing momentum stays in ship space.
    direction.applyQuaternion(camera.quaternion);
    advance(camera.position, velocity, direction, keys.has("KeyX"), doors, dt);
  }

  function reset() {
    keys.clear();
    velocity.set(0, 0, 0);
    bridgePose(camera, bridgeHeading(camera.aspect));
  }

  function previewHelm() {
    reset();
    camera.position.set(0, 1.81, -1.38);
    camera.rotation.set(0, 0, 0);
  }
  return { keys, velocity, look, level, reset, tick, previewHelm };
}

const controls = new Set([
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "KeyQ",
  "KeyE",
  "Space",
  "ShiftLeft",
  "ShiftRight",
  "KeyX",
  "KeyR",
  "Home",
]);

export function bindFlight(canvas, flight, hint, signal, interact, blocked) {
  const locked = () => document.pointerLockElement === canvas;
  let dragMode = false;
  const active = () =>
    !blocked() && (locked() || (dragMode && document.activeElement === canvas));
  const instructions =
    "Click to explore. WASD applies thrust. Hold X to brake.";
  const help =
    "Space / Shift thrust up and down. Q / E roll. Hold X to brake. R levels. Home resets. Esc releases controls and keeps drift.";
  const release = () => {
    flight.keys.clear();
    dragMode = false;
    hint.textContent = instructions;
  };
  const enableDrag = () => {
    if (signal.aborted || locked() || document.activeElement !== canvas) return;
    dragMode = true;
    hint.textContent = `Drag to look. ${help}`;
  };
  hint.textContent = instructions;
  let dragged = false;
  canvas.addEventListener("mousedown", () => (dragged = false), { signal });
  canvas.addEventListener(
    "click",
    async (event) => {
      if (blocked()) return;
      if (!dragged && interact(event, locked())) return;
      if (active()) return;
      canvas.focus({ preventScroll: true });
      try {
        await canvas.requestPointerLock();
      } catch {
        enableDrag();
      }
    },
    { signal },
  );
  document.addEventListener("pointerlockerror", enableDrag, { signal });
  document.addEventListener(
    "pointerlockchange",
    () => {
      release();
      if (locked()) hint.textContent = help;
    },
    { signal },
  );
  document.addEventListener(
    "mousemove",
    (event) => {
      if (blocked()) return;
      if (event.buttons & 1 && (event.movementX || event.movementY))
        dragged = true;
      if (
        locked() ||
        (active() && event.target === canvas && event.buttons & 1)
      ) {
        flight.look(event.movementX, event.movementY);
      }
    },
    { signal },
  );
  window.addEventListener(
    "keydown",
    (event) => {
      if (dragMode && event.code === "Escape") canvas.blur();
      if (
        !active() ||
        !controls.has(event.code) ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.isComposing
      )
        return;
      if (
        event.target instanceof HTMLElement &&
        event.target.closest("input, textarea, [contenteditable]")
      )
        return;
      event.preventDefault();
      if (event.repeat) return;
      if (event.code === "Home") flight.reset();
      else if (event.code === "KeyR") flight.level();
      else flight.keys.add(event.code);
    },
    { signal },
  );
  window.addEventListener("keyup", (event) => flight.keys.delete(event.code), {
    signal,
  });
  window.addEventListener("blur", release, { signal });
  document.addEventListener("visibilitychange", release, { signal });
  canvas.addEventListener("blur", release, { signal });
  signal.addEventListener(
    "abort",
    () => {
      release();
      if (locked()) document.exitPointerLock();
    },
    { once: true },
  );
  return function resume() {
    canvas.focus({ preventScroll: true });
    if (!locked()) enableDrag();
  };
}
