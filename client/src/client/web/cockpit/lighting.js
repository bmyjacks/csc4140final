import * as T from "three/webgpu";
import { pmremTexture, positionWorld, smoothstep, uniform } from "three/tsl";
import { lightMeter } from "./exterior.js";

// Prefilter the fixtures and window masks once. Changing sky color then
// costs only a uniform update, with roughness still handled by Three.js.
function probe(windows) {
  const width = 512,
    height = 256;
  const pixels = new Uint16Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const el = Math.PI * ((y + 0.5) / height - 0.5);
    for (let x = 0; x < width; x++) {
      const az = 2 * Math.PI * ((x + 0.5) / width - 0.5);
      const bridge =
        Math.abs(az + Math.PI / 2) < 0.58 && Math.abs(el - 0.11) < 0.31;
      const lounge = az * az + el * el < 0.22 ** 2;
      const diffuser =
        el > 0.45 && el < 1.28 && Math.abs(Math.sin(az * 4)) < 0.21;
      const shoulder =
        el > 0.1 && el < 0.67 && Math.abs(Math.cos(az * 3)) < 0.085;
      const base = el < 0 ? 0.043 : 0.13;
      const rgb = windows
        ? [Number(bridge), Number(lounge), 0]
        : diffuser
          ? [4.2, 4.56, 5]
          : shoulder
            ? [1.06, 1.31, 1.6]
            : [base, base * 1.14, base * 1.32];
      const i = (y * width + x) * 4;
      for (let k = 0; k < 3; k++)
        pixels[i + k] = T.DataUtils.toHalfFloat(rgb[k]);
      pixels[i + 3] = T.DataUtils.toHalfFloat(1);
    }
  }
  const texture = new T.DataTexture(
    pixels,
    width,
    height,
    T.RGBAFormat,
    T.HalfFloatType,
  );
  texture.mapping = T.EquirectangularReflectionMapping;
  texture.minFilter = texture.magFilter = T.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function lighting(scene, bridge, lounge) {
  const sky = uniform(new T.Color(1.72, 2.68, 4.2));
  const masks = pmremTexture(probe(true));
  const front = smoothstep(0, 5.81, positionWorld.z).oneMinus();
  const side = smoothstep(2.44, 7, positionWorld.x).mul(
    smoothstep(6, 10, positionWorld.z),
  );
  const windows = masks.r.mul(front).add(masks.g.mul(side));
  scene.environmentNode = pmremTexture(probe(false)).rgb.add(sky.mul(windows));
  scene.environmentIntensity = 0.39;
  scene.add(new T.HemisphereLight(0xcadff4, 0x788597, 0.12));
  // Broad, low-level practical fill. The soft key and its shadows are baked.
  const fill = new T.DirectionalLight(0xe9f2ff, 0.27);
  fill.position.set(0, 4, 2.7);
  scene.add(fill);
  const rim = new T.DirectionalLight(0xb2dcff, 0.94);
  rim.position.set(-2.8, 5.3, -10);
  scene.add(rim);
  for (const s of [-1, 1]) {
    const lamp = new T.PointLight(0xd8eaff, 3.25, 5);
    lamp.position.set(s * 3.28, 3.44, -2.11);
    scene.add(lamp);
  }

  const measure = lightMeter();
  const forward = new T.PointLight(0, 7, 7);
  const aft = new T.PointLight(0, 2.4, 4);
  bridge.getWorldPosition(forward.position);
  lounge.getWorldPosition(aft.position);
  forward.position.z -= 0.7;
  aft.position.x += 0.4;
  scene.add(forward, aft);

  let exposure = 1;
  function reflect() {
    sky.value.copy(forward.color).multiplyScalar(7 * exposure);
  }
  return {
    illuminate(frame) {
      const rgb = measure(frame, performance.now());
      if (!rgb) return;
      forward.color.setRGB(...rgb);
      aft.color.copy(forward.color);
      reflect();
    },
    setExposure(value) {
      if (value === exposure) return;
      exposure = value;
      forward.intensity = 7 * exposure;
      aft.intensity = 2.4 * exposure;
      reflect();
    },
  };
}
