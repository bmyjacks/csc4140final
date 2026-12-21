import * as THREE from "three/webgpu";
import { Fn, If, texture, uniform, uv, vec2, vec4 } from "three/tsl";
import { loadCabin } from "./cabin.js";
import { createHud } from "./hud.js";

// Combine the two positive middle Catmull-Rom weights on each axis.
// Bilinear filtering then covers the 4 × 4 neighborhood in nine samples.
function sampleBicubic(map) {
  const size = vec2(map.size());
  const pixel = uv().mul(size);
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

export async function createRenderer(
  canvas,
  { bicubic = true, bridge = false } = {},
) {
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
  const glass = await loadCabin(scene);
  const camera = new THREE.PerspectiveCamera(54, 1, 0.1, 30);
  if (bridge) {
    camera.position.set(0, 1.81, 3.12);
    camera.rotation.x = 0.022;
  } else {
    camera.position.set(0, 1.96, -2.45);
    camera.lookAt(glass.getWorldPosition(new THREE.Vector3()));
  }
  const opening = projectOpening(camera, glass);
  const center = opening.getCenter(new THREE.Vector2());
  const size = opening.getSize(new THREE.Vector2());
  const minViewHeight = bridge
    ? 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    : size.y / 0.74;
  scene.add(camera);
  const hud = createHud();
  camera.add(hud.mesh);

  const image = new THREE.Texture();
  image.colorSpace = THREE.SRGBColorSpace;
  image.generateMipmaps = false;
  image.minFilter = THREE.LinearFilter;
  const map = texture(image);
  const enlarge = uniform(false);
  const material = new THREE.MeshBasicNodeMaterial();
  material.colorNode = Fn(() => {
    const color = vec4().toVar();
    If(enlarge, () => {
      color.assign(sampleBicubic(map));
    }).Else(() => {
      color.assign(map.sample(uv()).level(0));
    });
    return color;
  })();
  const world = new THREE.Mesh(new THREE.PlaneGeometry(), material);
  // Beyond the bulkhead in both views, with the frame and helm writing depth.
  const depth = 15;
  world.position.set(center.x * depth, center.y * depth, -depth);
  world.visible = false;
  camera.add(world);
  let sourceWidth = 0;
  let sourceHeight = 0;
  let metersPerTexel = 0;

  function uploadFrame(frame) {
    const width = frame.displayWidth;
    const height = frame.displayHeight;
    if (width > maxSize || height > maxSize) return false;
    if (width !== sourceWidth || height !== sourceHeight) {
      if (world.visible) image.dispose();
      sourceWidth = width;
      sourceHeight = height;
      metersPerTexel = Math.max(size.x / width, size.y / height);
      world.scale.set(
        width * metersPerTexel * depth,
        height * metersPerTexel * depth,
        1,
      );
    }
    image.image = frame;
    image.needsUpdate = true;
    // Submit the copy now: the decoder closes the VideoFrame on return.
    renderer.initTexture(image);
    world.visible = true;
    return { width, height };
  }

  function draw() {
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
    const viewHeight = Math.max(size.x / (camera.aspect * 0.8), minViewHeight);
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(viewHeight / 2));
    camera.updateProjectionMatrix();
    const metersPerPixel = viewHeight / height;
    hud.layout(width, height, metersPerPixel);
    enlarge.value = bicubic && metersPerTexel * ratio > metersPerPixel;
    renderer.render(scene, camera);
  }

  return { uploadFrame, setHud: hud.setHud, draw, lost: device.lost };
}
