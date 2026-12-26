export function canSteer(stations, nav, sky, status) {
  if (!stations.seated || nav.waiting || sky.paused) return false;
  // LingBot samples the next action before playback resumes after a gap.
  if (nav.connected && status === "PENDING") return true;
  return status === "STREAMING" && sky.live;
}

export function nearHelm({ x, y, z }) {
  return Math.hypot(x, y - 1.45, z + 2.49) <= 1.65;
}

export function steering(x, y) {
  const length = Math.hypot(x, y);
  const scale = Math.max(1, length);
  x /= scale;
  y /= scale;
  const actions = [];
  if (Math.abs(y) > 0.15) actions.push(y > 0 ? "W" : "S");
  if (Math.abs(x) > 0.15) actions.push(x > 0 ? "D" : "A");
  return { x, y, actions, magnitude: Math.min(1, length) };
}

export function bindHelm(stations, signal, steer) {
  const keys = new Set();
  const command = document.querySelector("#command");
  const axis = document.querySelector("#axis");
  let active = false;
  function send(x, y) {
    const input = steering(x, y);
    steer(active, input.actions);
    stations.stick.update(input);
    axis.style.transform = `translate(${input.x * 11}px, ${-input.y * 11}px)`;
    command.textContent = input.actions.length
      ? `${input.actions.join(" + ")}  ${Math.round(input.magnitude * 100)}%`
      : "Neutral";
    window.dispatchEvent(
      new CustomEvent("helm-input", { detail: { active, ...input } }),
    );
  }
  function neutral() {
    keys.clear();
    send(0, 0);
  }
  function keyboard() {
    send(
      Number(keys.has("KeyD")) - Number(keys.has("KeyA")),
      Number(keys.has("KeyW")) - Number(keys.has("KeyS")),
    );
  }
  window.addEventListener(
    "keyup",
    (e) => {
      if (keys.delete(e.code)) keyboard();
    },
    { signal },
  );
  window.addEventListener(
    "blur",
    () => {
      if (active) neutral();
    },
    { signal },
  );
  return {
    enable(value) {
      if (active === value) return;
      active = value;
      neutral();
    },
    press(code) {
      if (!active || !["KeyW", "KeyA", "KeyS", "KeyD"].includes(code)) return;
      keys.add(code);
      keyboard();
    },
  };
}
