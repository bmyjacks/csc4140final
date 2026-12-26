import * as THREE from "three/webgpu";
import {
  Fn,
  If,
  cameraPosition,
  color,
  fwidth,
  max,
  min,
  positionView,
  positionWorld,
  smoothstep,
  texture,
  uniform,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { loadCabin, setBridgeGlass, setLoungeGlass } from "./cabin.js?v=p4";
import { bindAlice, bridgeHeading } from "./cockpit/alice.js";
import { bridgePose, createFlight } from "./cockpit/flight.js?v=p4";
import { bindStations } from "./cockpit/stations.js?v=p3";
import { effects } from "./cockpit/effects.js?v=p3";
import { compartmentAt } from "./cockpit/layout.js";

const sourceHorizontalFov = 90;
const cameraFov = 54;
// Aim the source above the helm, fixed in ship space even after the player
// moves. With a level source the center of the image sits behind the seat.
const sourcePitch = THREE.MathUtils.degToRad(10);

function bridgeRay(d) {
  const c = Math.cos(sourcePitch);
  const s = Math.sin(sourcePitch);
  return vec3(d.x, d.y.mul(c).add(d.z.mul(s)), d.z.mul(c).sub(d.y.mul(s)));
}

// Combine the two positive middle Catmull-Rom weights on each axis.
// Bilinear filtering then covers the 4 × 4 neighborhood in nine samples.
function sampleBicubic(map, coordsUV) {
  const size = vec2(map.size());
  const pixel = coordsUV.mul(size);
  const center = pixel.sub(0.5).floor().add(0.5);
  const t = pixel.sub(center);
  const t2 = t.mul(t);
  const t3 = t2.mul(t);
  const first = t2.sub(t.add(t3).mul(0.5));
  const last = t3.sub(t2).mul(0.5);
  const middle = first.add(last).oneMinus();
  const right = t.mul(0.5).add(t2.mul(2)).sub(t3.mul(1.5));
  const weights = [first, middle, last];
  const coords = [
    center.sub(1).div(size),
    center.add(right.div(middle)).div(size),
    center.add(2).div(size),
  ];
  const color = vec4(0).toVar();
  for (let y = 0; y < 3; y++) {
    for (let x = 0; x < 3; x++) {
      const sample = map.sample(vec2(coords[x].x, coords[y].y)).level(0);
      color.addAssign(sample.mul(weights[x].x).mul(weights[y].y));
    }
  }
  return color.clamp();
}

// Intersect the rays through the actual glass outline with the plane one
// meter ahead of the eye. This keeps the video square to the viewer even
// when the pilot looks up through the pane.
function projectOpening(camera, glass) {
  const opening = new THREE.Box2();
  const vertices = glass.geometry.attributes.position;
  const point = new THREE.Vector3();
  glass.updateWorldMatrix(true, false);
  camera.updateMatrixWorld();
  const toEye = new THREE.Matrix4().multiplyMatrices(
    camera.matrixWorldInverse,
    glass.matrixWorld,
  );
  for (let i = 0; i < vertices.count; i++) {
    point.fromBufferAttribute(vertices, i).applyMatrix4(toEye);
    opening.expandByPoint(
      new THREE.Vector2(point.x / -point.z, point.y / -point.z),
    );
  }
  return opening;
}

export async function createRenderer(canvas, { bicubic = true, view } = {}) {
  if (!navigator.gpu) {
    throw new Error(
      "WebGPU is unavailable. Open the viewer in a WebGPU-capable browser on localhost or HTTPS.",
    );
  }
  const renderer = new THREE.WebGPURenderer({
    canvas,
    antialias: true,
    alpha: false,
  });
  // r183 installs a fallback in its constructor. Fail initialization instead.
  renderer._getFallback = null;
  await renderer.init();
  if (!renderer.backend.isWebGPUBackend) {
    throw new Error(
      "No WebGPU adapter found. Check that browser graphics acceleration is enabled.",
    );
  }
  const device = renderer.backend.device;
  const maxSize = device.limits.maxTextureDimension2D;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0c1017);
  const { ship, bridge, lounge, lights } = await loadCabin(scene);
  const camera = new THREE.PerspectiveCamera(cameraFov, 1, 0.05, 40);
  const fixed = view === "pilot" || view === "bridge";
  camera.aspect =
    Math.max(1, canvas.clientWidth) / Math.max(1, canvas.clientHeight);
  bridgePose(camera, fixed ? 0 : bridgeHeading(camera.aspect));
  if (view === "pilot") {
    camera.position.set(0, 1.96, -2.45);
    camera.lookAt(bridge.getWorldPosition(new THREE.Vector3()));
  }
  const flight = fixed ? null : createFlight(camera, ship);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const alice = fixed ? null : bindAlice(ship, camera, reduced);
  const stations = fixed ? null : bindStations(ship, camera, flight, reduced);
  const fx = fixed ? null : effects(scene, bridge, lounge, reduced);
  function pickAlice(event, locked) {
    const pointer = new THREE.Vector2();
    if (!locked) {
      const rect = canvas.getBoundingClientRect();
      pointer.set(
        (2 * (event.clientX - rect.left)) / rect.width - 1,
        1 - (2 * (event.clientY - rect.top)) / rect.height,
      );
    }
    const ray = new THREE.Raycaster();
    ray.setFromCamera(pointer, camera);
    return alice.hit(ray);
  }
  const opening = fixed ? projectOpening(camera, bridge) : null;
  const size = opening?.getSize(new THREE.Vector2());
  const minViewHeight =
    view === "pilot"
      ? size.y / 0.74
      : 2 * Math.tan(THREE.MathUtils.degToRad(cameraFov / 2));
  scene.add(camera);

  function viewpoint() {
    if (stations?.seated) return "Helm";
    if (stations?.monitor) return "Bridge";
    const room = compartmentAt(camera.position);
    if (room !== "Bridge" && room !== "Crew Lounge") return null;
    // Project the actual pane center so framing works at any roll and aspect.
    const glass = room === "Bridge" ? bridge : lounge;
    const center = glass.getWorldPosition(new THREE.Vector3()).project(camera);
    if (
      Math.max(Math.abs(center.x), Math.abs(center.y), Math.abs(center.z)) <= 1
    )
      return room === "Bridge" ? "Bridge" : "Lounge";
    // Close to the wide bridge window, the player can aim through one side.
    if (room === "Bridge") {
      const ray = new THREE.Raycaster();
      ray.setFromCamera({ x: 0, y: 0 }, camera);
      if (ray.intersectObject(bridge, false).length) return "Bridge";
    }
    return null;
  }

  const image = new THREE.Texture();
  image.colorSpace = THREE.SRGBColorSpace;
  image.generateMipmaps = false;
  image.minFilter = THREE.LinearFilter;
  const map = texture(image);
  const ready = uniform(false);
  const focal = uniform(new THREE.Vector2());
  function project(ray, crop, small = false) {
    let slopes = ray.xy.div(max(ray.z.negate(), 0.0001));
    if (crop) slopes = slopes.sub(vec2(crop.getCenter(new THREE.Vector2())));
    const coords = slopes.mul(focal).add(0.5);
    // Square the linear-light gain so the visible fade eases into black.
    const edge = min(coords, coords.oneMinus());
    const fade = smoothstep(0, 0.1, edge.x).mul(smoothstep(0, 0.1, edge.y));
    const coverage = ray.z.lessThan(0).select(fade.mul(fade), 0);
    const video = Fn(() => {
      const sample = map.sample(coords).level(0);
      if (!bicubic) return sample;
      const footprint = fwidth(coords.mul(vec2(map.size())));
      const result = vec4().toVar();
      If(max(footprint.x, footprint.y).lessThan(1), () => {
        result.assign(sampleBicubic(map, coords));
      }).Else(() => {
        result.assign(sample);
      });
      return result;
    })();
    // Only the bridge video has the ten-degree upward tilt.
    const overlay =
      fx &&
      ((view, offset) =>
        fx.glass(view, offset, (small ? ray : d).normalize(), small));
    return {
      exterior: ready.select(video.rgb, color(0x0c1017)),
      coverage,
      overlay,
    };
  }

  // Both panes sample one texture. Looking out of the lounge, +X is forward
  // and +Z is right. The fixed camera presets only frame the bridge.
  const d = positionWorld.sub(cameraPosition);
  setBridgeGlass(bridge, project(fixed ? positionView : bridgeRay(d), opening));
  setLoungeGlass(lounge, project(vec3(d.z, d.y, d.x.negate()), null, true));
  // Warm up the aft materials before the first turn through the bridge hatch.
  if (flight) {
    scene.updateMatrixWorld(true);
    await renderer.compileAsync(scene, camera);
  }
  let sourceWidth = 0;
  let sourceHeight = 0;

  function uploadFrame(frame) {
    const width = frame.displayWidth;
    const height = frame.displayHeight;
    if (width > maxSize || height > maxSize) return false;
    if (width !== sourceWidth || height !== sourceHeight) {
      if (ready.value) image.dispose();
      sourceWidth = width;
      sourceHeight = height;
      const fx = fixed
        ? Math.min(width / size.x, height / size.y)
        : width /
          (2 * Math.tan(THREE.MathUtils.degToRad(sourceHorizontalFov / 2)));
      focal.value.set(fx / width, fx / height);
    }
    image.image = frame;
    image.needsUpdate = true;
    // Submit the copy now: the decoder closes the VideoFrame on return.
    renderer.initTexture(image);
    ready.value = true;
    lights.illuminate(frame);
    return { width, height };
  }

  function draw(dt) {
    stations?.tick(dt);
    alice?.update(dt, performance.now());
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    const ratio = Math.min(
      window.devicePixelRatio,
      maxSize / width,
      maxSize / height,
    );
    const pixelWidth = Math.max(1, Math.round(width * ratio));
    const pixelHeight = Math.max(1, Math.round(height * ratio));
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      renderer.setSize(pixelWidth, pixelHeight, false);
    }

    camera.aspect = width / height;
    const viewHeight = fixed
      ? Math.max(size.x / (camera.aspect * 0.8), minViewHeight)
      : minViewHeight;
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(viewHeight / 2));
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  }

  return {
    uploadFrame,
    draw,
    flight,
    stations,
    updateEffects(trip) {
      fx.update(camera, trip);
      const storm = trip.storm;
      lights.setExposure((1 - trip.drive.veil) * (storm.active ? 0.2 : 1));
      stations.panel.draw(
        storm.active && storm.shielded
          ? "online"
          : storm.state === "warning"
            ? "ready"
            : "standby",
      );
    },
    alice,
    pickAlice,
    lost: device.lost,
    viewpoint,
    get compartment() {
      return compartmentAt(camera.position);
    },
  };
}
