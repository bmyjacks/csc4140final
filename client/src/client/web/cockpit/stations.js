import * as T from "three/webgpu";
import { flightStick } from "./stick.js";
import { nearHelm } from "./helm.js";
import { canDeploy, consolePosition, waypoint } from "./storm.js";
import { shieldConsole } from "./shield.js";

export function bindStations(ship, camera, flight, reduced) {
  const stick = flightStick();
  const panel = shieldConsole();
  const display = new T.Mesh(new T.PlaneGeometry(0.771, 0.433), panel.material);
  display.rotation.y = Math.PI / 2;
  display.position.copy(consolePosition);
  display.position.x += 0.003;
  ship.add(stick.base, display);
  const targets = {
    seat: ship.getObjectByName("seatCenter"),
    stick: stick.base,
    shield: display,
  };
  const ray = new T.Raycaster();
  const forward = new T.Vector3();
  const target = new T.Vector3();
  const saved = new T.Object3D();
  const pilot = new T.Object3D();
  pilot.position.set(0, 1.75, -2.32);
  let seated = false,
    progress = 0,
    monitor = false;
  function save() {
    flight.keys.clear();
    flight.velocity.set(0, 0, 0);
    saved.position.copy(camera.position);
    saved.quaternion.copy(camera.quaternion);
  }
  function restore() {
    seated = monitor = false;
    progress = 0;
    camera.position.copy(saved.position);
    camera.quaternion.copy(saved.quaternion);
  }
  return {
    stick,
    panel,
    get seated() {
      return seated;
    },
    get monitor() {
      return monitor;
    },
    get moving() {
      return progress !== (seated ? 1 : 0);
    },
    get occupied() {
      return seated || progress > 0 || monitor;
    },
    get nearby() {
      return nearHelm(camera.position);
    },
    get ready() {
      return canDeploy(camera.position, camera.getWorldDirection(forward));
    },
    deploy(storm) {
      if (!storm.deploy(camera.position, camera.getWorldDirection(forward)))
        return false;
      save();
      monitor = true;
      camera.position.set(0, 1.82, -0.83);
      camera.rotation.set(0.105, 0, 0, "YXZ");
      return true;
    },
    release() {
      if (this.occupied) restore();
    },
    toggleSeat() {
      if (this.moving || monitor || (!seated && !this.nearby)) return;
      if (!seated) save();
      seated = !seated;
    },
    tick(dt) {
      if (monitor) return;
      if (!this.occupied) return flight.tick(dt);
      const step = reduced.matches ? 1 : dt / 0.45;
      // Keep the grip within reach even on portrait displays.
      pilot.rotation.set(
        -0.095,
        -Math.max(0, 0.19 - camera.aspect * 0.26),
        0,
        "YXZ",
      );
      progress = T.MathUtils.clamp(progress + (seated ? step : -step), 0, 1);
      const t = T.MathUtils.smoothstep(progress, 0, 1);
      camera.position.lerpVectors(saved.position, pilot.position, t);
      // Rise over the back of the seat before settling into the harness.
      camera.position.y += 0.47 * Math.sin(Math.PI * t);
      camera.quaternion.slerpQuaternions(saved.quaternion, pilot.quaternion, t);
    },
    pick(kind, event, locked = false) {
      ray.setFromCamera(
        locked
          ? { x: 0, y: 0 }
          : {
              x: (2 * event.clientX) / innerWidth - 1,
              y: 1 - (2 * event.clientY) / innerHeight,
            },
        camera,
      );
      return ray.intersectObject(targets[kind], true).length > 0;
    },
    guide() {
      const [x, y, z, name] = waypoint(camera.position);
      target.set(x, y, z).sub(camera.position);
      const distance = target.length();
      target.applyQuaternion(camera.quaternion.clone().invert()).normalize();
      const turn =
        target.z > 0.65
          ? "Turn around"
          : Math.max(Math.abs(target.x), Math.abs(target.y)) < 0.2
            ? "Ahead"
            : Math.abs(target.y) > Math.abs(target.x)
              ? target.y > 0
                ? "Up"
                : "Down"
              : target.x > 0
                ? "Right"
                : "Left";
      return `${turn} / ${name} · ${Math.ceil(distance)} m`;
    },
  };
}
