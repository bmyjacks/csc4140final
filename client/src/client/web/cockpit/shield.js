import * as T from "three/webgpu";
import { uniform, Fn, If, vec2, vec3, float, mix, sin } from "three/tsl";
import { warningDuration } from "./storm.js";

export function novaUniforms() {
  const u = uniform;
  return {
    radius: u(0),
    strength: u(0),
    shock: u(0),
    flash: u(0),
    blackout: u(0),
    time: u(0),
    star: u(0),
  };
}

// Measure distance to each face of the nearest cell on two staggered lattices.
// Window-local coordinates keep the shield attached to the pressure seals.
export function shieldGlass(view, glass, ray, fx) {
  return Fn(() => {
    const result = view.toVar();
    if (ray)
      If(fx.star.greaterThan(0), () => {
        const d = ray.xy.div(ray.z.negate().max(0.01)).sub(vec2(0.155, 0.072));
        const r = d.length();
        const flare = r
          .mul(28)
          .add(1)
          .pow(-2)
          .mul(4)
          .add(d.y.abs().mul(630).add(1).pow(-2).mul(d.x.abs().mul(-6).exp()));
        const shell = r
          .sub(fx.shock.mul(0.84))
          .abs()
          .mul(-28)
          .exp()
          .mul(fx.shock)
          .mul(3);
        result.addAssign(
          vec3(1, 0.57, 0.23).mul(flare.add(shell)).mul(fx.star),
        );
      });
    result.assign(mix(result, vec3(1), fx.flash));
    If(fx.strength.greaterThan(0), () => {
      const dist = glass.length();
      const q = glass.mul(dist.mul(dist).mul(0.025).add(1)).mul(3.92);
      const cell = vec2(1, 1.7320508);
      const local = (v) => v.div(cell).add(0.5).fract().sub(0.5).mul(cell);
      const a = local(q),
        b = local(q.sub(cell.mul(0.5)));
      const delta = a.dot(a).lessThan(b.dot(b)).select(a, b);
      const id = q.sub(delta);
      const coord = delta.abs();
      const edge = float(0.5)
        .sub(coord.x.max(coord.dot(vec2(0.5, 0.8660254))))
        .max(0);
      const line = edge.smoothstep(0.006, 0.023).oneMinus();
      const haze = edge.mul(-11).exp();
      const phase = sin(id.dot(vec2(41.4, 17.3))).mul(241.17);
      const charge = sin(phase.add(fx.time.mul(1.6)))
        .mul(0.5)
        .add(0.5);
      const front = fx.radius.sub(id.length().mul(0.255));
      const reveal = front.smoothstep(0, 0.28).mul(fx.strength);
      const pulse = dist
        .sub(fx.shock.mul(4.5))
        .abs()
        .mul(-4)
        .exp()
        .mul(fx.shock)
        .mul(2);
      const glow = front.abs().mul(-3).exp().add(pulse);
      const fill = vec3(0.008, 0.19, 0.46)
        .mul(charge.mul(0.54).add(0.19).add(glow))
        .add(vec3(0.005, 0.55, 1).mul(haze).mul(0.6))
        .add(vec3(0.7, 0.98, 1).mul(line))
        .add(vec3(0.65, 0.93, 1).mul(charge.pow(16)).mul(0.55));
      const field = result.mul(0.68).add(fill);
      result.assign(mix(result, field, reveal));
    });
    return result.mul(fx.blackout.oneMinus());
  })();
}

const ramp = (v, a, b) => T.MathUtils.smoothstep(v, a, b);
export function updateNova(fx, event, quiet) {
  const active = event.active;
  const t = event.age - warningDuration;
  const blast = active && event.state !== "failed" && t >= 0;
  const flash =
    blast && !quiet ? ramp(t, 0.06, 0.47) * (1 - ramp(t, 0.72, 1.62)) : 0;
  const shield = active && event.shielded;
  fx.radius.value = shield
    ? ramp(event.fieldAge, 0, quiet ? 0.35 : 1.3) * 4.85
    : 0;
  fx.strength.value = shield ? 1 - ramp(t, 2.6, 4.8) : 0;
  fx.shock.value = blast && !quiet ? ramp(t, 0, 1.29) : 0;
  fx.time.value = quiet ? 0 : event.age;
  fx.star.value =
    active && event.state !== "failed" && !quiet
      ? (0.18 + 0.83 * ramp(t, -18, 0) + 6 * ramp(t, -0.7, 0.4)) *
        (1 - ramp(t, 0.7, 2.55))
      : 0;
  fx.flash.value = flash;
  fx.blackout.value =
    event.state === "failed" ? 1 : active && !shield ? ramp(t, 0.67, 1.35) : 0;
  return {
    flash,
    alarm:
      event.state === "warning" && !shield
        ? quiet
          ? 0.42
          : 0.5 - 0.5 * Math.cos(event.age * Math.PI)
        : 0,
  };
}

// Independent display material. Other rack monitors keep their normal feed.
export function shieldConsole() {
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = 432;
  const c = canvas.getContext("2d");
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const material = new T.MeshBasicMaterial({ map });
  let last;
  function draw(state) {
    if (state === last) return;
    last = state;
    const ready = state === "ready";
    const ink = ready ? "#ffb070" : "#79ecff";
    c.fillStyle = ready ? "#280e06" : "#031a2c";
    c.fillRect(0, 0, 768, 432);
    c.strokeStyle = ink;
    c.lineWidth = 5;
    c.strokeRect(12, 12, 744, 408);
    c.textAlign = "center";
    c.fillStyle = ink;
    c.font = "32px monospace";
    c.fillText("DEFENSE  /  FIELD CONTROL", 384, 67);
    c.beginPath();
    c.moveTo(384, 96);
    c.lineTo(465, 122);
    c.quadraticCurveTo(463, 220, 384, 254);
    c.quadraticCurveTo(305, 220, 303, 122);
    c.closePath();
    c.shadowColor = ink;
    c.shadowBlur = 18;
    c.stroke();
    c.shadowBlur = 0;
    c.font = "bold 52px monospace";
    c.fillText(
      ready
        ? "DEPLOY SHIELDS"
        : state === "online"
          ? "SHIELDS ONLINE"
          : "STANDBY",
      384,
      333,
    );
    c.fillRect(75, 367, 618, 6);
    map.needsUpdate = true;
  }
  draw("standby");
  return { material, draw };
}
