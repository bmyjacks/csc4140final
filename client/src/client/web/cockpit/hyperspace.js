import * as T from "three/webgpu";
import * as tsl from "three/tsl";

function randomStream(seed) {
  return () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}

// Periodic density field. Filtered octaves give the gas large folds and
// fine wisps without evaluating a noise function at every ray step.
function clouds() {
  const size = 512,
    random = randomStream(9155);
  const density = new Float32Array(size * size);
  for (let n = 8, gain = 0.5; n <= size; n *= 2, gain *= 0.57) {
    const grid = Float32Array.from({ length: n * n }, () => random() - 0.5);
    for (let y = 0, i = 0; y < size; y++) {
      const v = (n * y) / size,
        a = Math.floor(v) * n,
        b = (a + n) % (n * n);
      let fy = v % 1;
      fy = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < size; x++, i++) {
        const u = (n * x) / size,
          c = Math.floor(u),
          d = (c + 1) % n;
        let fx = u % 1;
        fx = fx * fx * (3 - 2 * fx);
        density[i] +=
          gain *
          ((1 - fy) * (grid[a + c] * (1 - fx) + grid[a + d] * fx) +
            fy * (grid[b + c] * (1 - fx) + grid[b + d] * fx));
      }
    }
  }
  const pixels = new Uint8Array(size * size);
  for (let i = 0; i < pixels.length; i++)
    pixels[i] = Math.round(255 * T.MathUtils.clamp(0.5 + density[i], 0, 1));
  const tex = new T.DataTexture(pixels, size, size, T.RedFormat);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.magFilter = T.LinearFilter;
  tex.needsUpdate = tex.generateMipmaps = true;
  return tex;
}

export function transitOptics() {
  const u = tsl.uniform;
  return {
    gas: clouds(),
    veil: u(0),
    travel: u(0),
    light: u(0),
    speed: u(0),
    quiet: u(0),
  };
}

// This goes inside the glass's Fresnel blend. The cylindrical layers use
// ship-space rays, never the relay's UV transform or the screen centre.
export function tunnel(view, ray, fx) {
  const { Fn, If, vec2, vec3, texture, mix, atan } = tsl;
  return Fn(() => {
    const color = view.toVar();
    If(fx.veil.greaterThan(0), () => {
      If(fx.quiet.greaterThan(0.5), () => {
        // A stationary haze avoids optical flow and bright flashes.
        const haze = texture(fx.gas, ray.xy.mul(0.65)).r;
        const soft = vec3(0.003, 0.008, 0.024).add(
          vec3(0.038, 0.09, 0.24).mul(haze.pow(2)).mul(ray.z.negate()),
        );
        color.assign(mix(view, soft, fx.veil));
      }).Else(() => {
        const p = ray.xy.div(ray.z.negate().max(0.01));
        const r = p.length().max(0.0001);
        const a = atan(p.y, p.x).mul(1 / (2 * Math.PI));
        const inv = r.add(0.024).reciprocal();
        // As the ship advances z + travel is constant on a dust filament.
        const sample = (x, y) => texture(fx.gas, vec2(x, y)).r;
        const z = inv.mul(0.082).add(fx.travel.mul(0.0035));
        const curl = sample(a.mul(2), z.mul(0.47)).sub(0.5);
        const twist = a.add(inv.mul(0.005)).add(curl.mul(0.076));
        const fog = sample(twist.mul(3), z);
        const vein = sample(twist.mul(9).add(fog.mul(0.17)), z.mul(1.6));
        const fine = sample(twist.mul(37).add(vein.mul(0.24)), z.mul(2.7));
        const rays = sample(
          a.mul(91),
          inv.mul(0.034).add(fx.travel.mul(0.002)),
        );
        const vapor = fog
          .mul(0.56)
          .add(vein.mul(0.28))
          .add(fine.mul(0.16))
          .pow(4);
        const palette = mix(
          vec3(0.04, 0.51, 1.18),
          vec3(0.43, 0.14, 1.1),
          curl.add(0.15).mul(2.7).clamp(),
        );
        const band = r.sub(0.18).abs().mul(8).add(1).reciprocal();
        const stream = palette
          .mul(vapor.mul(2.6).add(rays.pow(7).mul(0.85)))
          .mul(band.add(0.32));
        const corona = vec3(0.022, 0.22, 0.66).mul(r.mul(10).add(1).pow(-1.65));
        const halo = vec3(0.24, 0.69, 1.35).mul(r.mul(32).add(1).pow(-2));
        const core = vec3(0.88, 1.04, 1.32).mul(
          r.mul(54).pow(2).negate().exp().mul(3),
        );
        const flare = p.y
          .abs()
          .mul(490)
          .add(1)
          .pow(-1.8)
          .mul(p.x.abs().mul(-4).exp());
        const shaft = vec3(0.26, 0.59, 1.25).mul(flare.mul(2.6));
        const power = fx.light.mul(0.79).add(fx.speed.mul(0.32)).add(0.15);
        const flash = fx.light.sub(0.7).max(0);
        const bloom = vec3(0.65, 0.86, 1.15)
          .mul(r.mul(-7).exp())
          .mul(flash.pow(2));
        const hdr = stream
          .add(corona)
          .add(halo)
          .add(core)
          .add(shaft)
          .mul(power)
          .add(bloom);
        const film = vec3(1).sub(hdr.negate().exp());
        color.assign(mix(view, film, fx.veil));
      });
    });
    return color;
  })();
}

// Project both ends of each particle's shutter interval onto the glazing.
// The aperture seals, consoles and crew occlude these additive ribbons with
// the same depth buffer as the window, including during head movements.
export function particleField(scene, bridge, loungeGlass) {
  const porthole = loungeGlass.position;
  const count = 3100;
  const random = randomStream(2003);
  const stars = Array.from({ length: count }, () => {
    const angle = 2 * Math.PI * random(),
      rho = 2 + random() ** 1.5 * 59;
    return {
      x: rho * Math.cos(angle),
      y: rho * Math.sin(angle) + 1.75,
      z: random() * 155,
      width: 0.018 + random() ** 3 * 0.145,
      exposure: 0.037 + random() ** 2 * 0.235,
      tint: random(),
      energy: 0.2 + 1.6 * random() ** 4,
    };
  });
  const geometry = new T.BufferGeometry();
  const positions = new T.BufferAttribute(
    new Float32Array(count * 12),
    3,
  ).setUsage(T.DynamicDrawUsage);
  const colors = new T.BufferAttribute(
    new Float32Array(count * 12),
    3,
  ).setUsage(T.DynamicDrawUsage);
  const coords = [],
    indices = [];
  for (let i = 0; i < count; i++) {
    const j = 4 * i;
    coords.push(0, 0, 0, 1, 1, 1, 1, 0);
    indices.push(j, j + 1, j + 2, j, j + 2, j + 3);
  }
  geometry.setIndex(indices);
  geometry.setAttribute("position", positions);
  const normals = new Float32Array(count * 12);
  for (let j = 2; j < normals.length; j += 3) normals[j] = 1;
  geometry.setAttribute("normal", new T.BufferAttribute(normals, 3));
  geometry.setAttribute("color", colors);
  geometry.setAttribute("uv", new T.Float32BufferAttribute(coords, 2));
  const { uv, attribute, vec3 } = tsl;
  const mat = new T.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
  });
  mat.forceSinglePass = true;
  // The lounge projects onto local Z=0. Mask long ribbons at the glass
  // edge so they cannot leak onto the wall, even at grazing angles.
  const local = tsl.positionLocal;
  mat.opacityNode = local.z
    .lessThan(-1)
    .select(tsl.float(1), local.xy.length().smoothstep(0.536, 0.54).oneMinus());
  const across = uv().y.sub(0.5).abs().mul(2);
  const length = uv().x;
  const focus = across
    .pow(2)
    .mul(-42)
    .exp()
    .add(across.pow(2).mul(-5).exp().mul(0.15));
  const falloff = length.pow(1.4).mul(length.smoothstep(0.94, 1).oneMinus());
  const head = length.sub(0.89).abs().mul(17).pow(2).negate().exp();
  const rgb = attribute("color", "vec3");
  mat.colorNode = rgb
    .add(vec3(0.26, 0.35, 0.45).mul(rgb.b).mul(head))
    .mul(focus)
    .mul(falloff);
  const mesh = new T.Mesh(geometry, mat);
  mesh.name = "Transit dust";
  mesh.frustumCulled = false;
  mesh.visible = false;
  scene.add(mesh);
  return (camera, drive, quiet) => {
    mesh.visible = !quiet && drive.active && drive.speed > 0;
    if (!mesh.visible) return;
    // Only one observation room can be seen at a time. Reuse the buffers,
    // the particle seed and shutter interval in either window's plane.
    const pos = camera.position;
    const lounge = pos.z > 5.81;
    if (lounge) {
      mesh.position.set(porthole.x - 0.002, porthole.y, porthole.z);
      mesh.rotation.y = -Math.PI / 2;
    } else {
      mesh.position.set(0, 0, 0);
      mesh.rotation.y = 0;
    }
    const glass = lounge ? 0 : bridge.position.z + 0.005;
    const x = lounge ? pos.z - porthole.z : pos.x;
    const y = lounge ? pos.y - porthole.y : pos.y;
    const gap = lounge ? porthole.x - pos.x : pos.z - glass;
    const speed = drive.speed;
    const offset = drive.distance % 155;
    const gain = speed * (0.36 + 0.74 * speed + 0.12 * drive.light);
    let i = 0;
    for (let j = 0; j < count; j++) {
      const s = stars[j];
      const depth = (s.z + 155 - offset) % 155;
      const dx = s.x - x,
        dy = s.y - (lounge ? 1.75 : 0) - y;
      const r = Math.max(0.001, Math.hypot(dx, dy));
      const near = gap + depth,
        far = near + speed * 92 * s.exposure + 0.11;
      const a = gap / far,
        b = gap / near;
      if (
        !lounge &&
        (Math.abs(x + dx * a) > 3.4 || Math.abs(y + dy * a - 2.47) > 2.2)
      )
        continue;
      const w = gap * Math.max(0.0043, (s.width * 1.24) / near);
      const wx = (w * dy) / r,
        wy = (-w * dx) / r;
      const back = Math.max(0, a - (w / r) * 0.55);
      positions.setXYZ(i, x + dx * back - wx, y + dy * back - wy, glass);
      positions.setXYZ(i + 1, x + dx * back + wx, y + dy * back + wy, glass);
      positions.setXYZ(i + 2, x + dx * b + wx, y + dy * b + wy, glass);
      positions.setXYZ(i + 3, x + dx * b - wx, y + dy * b - wy, glass);
      const alpha =
        gain *
        s.energy *
        0.84 *
        Math.min(1, depth / 7, (155 - depth) / 35) *
        Math.min(1, 54 / near);
      const warm = s.tint > 0.955;
      for (let k = i; k < i + 4; k++)
        colors.setXYZ(
          k,
          alpha * (warm ? 1 : 0.32 + s.tint * 0.34),
          alpha * (warm ? 0.54 : 0.68 + s.tint * 0.22),
          alpha * (warm ? 0.24 : 1),
        );
      i += 4;
    }
    geometry.setDrawRange(0, i * 1.5);
    positions.needsUpdate = colors.needsUpdate = true;
  };
}
