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

// This is a local control signal. No camera actions or video transforms are
// inferred from it by the viewer.
export function bindHelm(canvas, stations, signal) {
  const keys = new Set();
  const command = document.querySelector("#command");
  const axis = document.querySelector("#axis");
  let drag,
    active = false;
  function send(x, y) {
    const input = steering(x, y);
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
    if (drag && canvas.hasPointerCapture(drag.pointerId))
      canvas.releasePointerCapture(drag.pointerId);
    drag = null;
    canvas.style.cursor = "";
    send(0, 0);
  }
  function keyboard() {
    if (!drag)
      send(
        Number(keys.has("KeyD")) - Number(keys.has("KeyA")),
        Number(keys.has("KeyW")) - Number(keys.has("KeyS")),
      );
  }
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (!active || drag || e.button !== 0 || !stations.pick("stick", e))
        return;
      canvas.setPointerCapture(e.pointerId);
      drag = e;
      canvas.style.cursor = "grabbing";
      send(0, 0);
    },
    { signal },
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (!active) return;
      if (!drag) {
        canvas.style.cursor = stations.pick("stick", e) ? "grab" : "";
      } else if (drag.pointerId === e.pointerId) {
        const span = Math.max(52, canvas.clientHeight * 0.14);
        send(
          (e.clientX - drag.clientX) / span,
          (drag.clientY - e.clientY) / span,
        );
      }
    },
    { signal },
  );
  function release(e) {
    if (e.pointerId !== drag?.pointerId) return;
    drag = null;
    canvas.style.cursor = "";
    keyboard();
  }
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
    canvas.addEventListener(type, release, { signal });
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
