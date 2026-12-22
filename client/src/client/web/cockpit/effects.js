import { HemisphereLight, PointLight } from "three/webgpu";
import { lightMeter } from "./exterior.js";
import { particleField, transitOptics, tunnel } from "./hyperspace.js";
import { novaUniforms, shieldGlass, updateNova } from "./shield.js";

export function effects(scene, bridge, lounge, reduced) {
  const transit = transitOptics();
  const nova = novaUniforms();
  const particles = particleField(scene, bridge, lounge);
  const light = new HemisphereLight(0xffffff, 0xffffff, 0);
  const measure = lightMeter();
  const forward = new PointLight(0, 0, 7);
  const aft = new PointLight(0, 0, 4);
  bridge.getWorldPosition(forward.position);
  lounge.getWorldPosition(aft.position);
  forward.position.z -= 0.7;
  aft.position.x += 0.4;
  scene.add(light, forward, aft);
  return {
    illuminate(frame) {
      const rgb = measure(frame, performance.now());
      if (!rgb) return;
      forward.color.setRGB(...rgb);
      aft.color.copy(forward.color);
    },
    glass(view, offset, ray, small) {
      const sky = tunnel(view, ray, transit);
      return shieldGlass(sky, offset, small ? null : ray, nova);
    },
    update(camera, { drive, storm }) {
      const quiet = reduced.matches;
      transit.travel.value = drive.distance;
      transit.speed.value = drive.speed;
      transit.light.value = drive.light;
      transit.veil.value = drive.veil;
      transit.quiet.value = Number(quiet);
      particles(camera, drive, quiet);
      const { alarm, flash } = updateNova(nova, storm, quiet);
      const exposure = (1 - drive.veil) * (storm.active ? 0.2 : 1);
      forward.intensity = 5 * exposure;
      aft.intensity = 1.2 * exposure;
      const pulse = quiet ? drive.veil * 0.18 : drive.light;
      light.color.setRGB(
        0.38 * pulse + alarm * 1.7 + flash * 3,
        1.2 * pulse + alarm * 0.16 + flash * 2.6 + nova.strength.value * 0.32,
        2.8 * pulse + flash * 2.45 + nova.strength.value * 0.78,
      );
      light.groundColor.copy(light.color).multiplyScalar(0.42);
      light.intensity = drive.active || storm.active ? 1 : 0;
    },
  };
}
