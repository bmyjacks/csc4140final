const HUD_WIDTH = 280;
const HUD_HEIGHT = 128;
const HUD_SCALE = 2;

const shader = /* wgsl */ `
override bicubic: bool = true;

struct View {
  screen: vec2f,
  hudScale: f32,
  hudMargin: f32,
  crop: vec2f,
  hp: f32,
  stamina: f32,
}

@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var linearSampler: sampler;
@group(0) @binding(2) var scene: texture_2d<f32>;
@group(0) @binding(3) var hudText: texture_2d<f32>;

struct Vertex {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex fn vertex(@builtin(vertex_index) index: u32) -> Vertex {
  let uv = array(vec2f(0, 0), vec2f(2, 0), vec2f(0, 2))[index];
  return Vertex(vec4f(uv * vec2f(2, -2) + vec2f(-1, 1), 0, 1), uv);
}

fn meter(x: f32, fraction: f32, fill: vec3f) -> vec3f {
  if (x < 248.0 * fraction) {
    return fill;
  }
  return vec3f(0.20, 0.24, 0.30);
}

fn sampleBicubic(pixel: vec2f, size: vec2f) -> vec4f {
  let center = floor(pixel - 0.5) + 0.5;
  let t = pixel - center;
  let t2 = t * t;
  let t3 = t2 * t;
  let w0 = -0.5 * t + t2 - 0.5 * t3;
  let w1 = 1.0 - 2.5 * t2 + 1.5 * t3;
  let w2 = 0.5 * t + 2.0 * t2 - 1.5 * t3;
  let w3 = -0.5 * t2 + 0.5 * t3;

  // The middle Catmull–Rom weights are positive. Combine them with bilinear
  // sampling on each axis to evaluate the 4×4 neighborhood with nine samples.
  let middle = w1 + w2;
  let weights = array(w0, middle, w3);
  let coords = array(
    (center - 1.0) / size,
    (center + w2 / middle) / size,
    (center + 2.0) / size,
  );
  var color = vec4f(0.0);
  for (var y = 0; y < 3; y++) {
    for (var x = 0; x < 3; x++) {
      let uv = vec2f(coords[x].x, coords[y].y);
      let sample = textureSampleLevel(scene, linearSampler, uv, 0);
      color += sample * weights[x].x * weights[y].y;
    }
  }
  return clamp(color, vec4f(0.0), vec4f(1.0));
}

fn sampleScene(uv: vec2f) -> vec4f {
  if (bicubic) {
    let size = vec2f(textureDimensions(scene));
    let pixel = uv * size;
    // Measure source pixels per canvas pixel, including the aspect-ratio crop.
    let footprint = fwidth(pixel);
    if (all(footprint < vec2f(0.999)) && any(size > vec2f(1.0))) {
      return sampleBicubic(pixel, size);
    }
  }
  return textureSampleLevel(scene, linearSampler, uv, 0);
}

@fragment fn fragment(in: Vertex) -> @location(0) vec4f {
  let sceneUV = (in.uv - 0.5) * view.crop + 0.5;
  let sceneColor = sampleScene(sceneUV);
  var color = mix(vec3f(0.047, 0.063, 0.09), sceneColor.rgb, sceneColor.a);
  let p = (in.uv * view.screen - view.hudMargin) / view.hudScale;
  let hudSize = vec2f(${HUD_WIDTH}, ${HUD_HEIGHT});

  if (all(p >= vec2f(0)) && all(p < hudSize)) {
    color = mix(color, vec3f(0.047, 0.067, 0.10), 0.94);
    if (p.y < 2.0 || (p.y >= 38.0 && p.y < 39.0)) {
      color = vec3f(0.31, 0.39, 0.49);
    }
    if (p.x >= 16.0 && p.x < 264.0) {
      if (p.y >= 68.0 && p.y < 74.0) {
        color = meter(p.x - 16.0, view.hp, vec3f(0.99, 0.45, 0.44));
      }
      if (p.y >= 106.0 && p.y < 112.0) {
        color = meter(p.x - 16.0, view.stamina, vec3f(0.42, 0.85, 0.73));
      }
    }
    let text = textureSampleLevel(hudText, linearSampler, p / hudSize, 0);
    color = mix(color, text.rgb, text.a);
  }
  return vec4f(color, 1);
}
`;

export async function createRenderer(canvas, { bicubic = true } = {}) {
  if (!navigator.gpu) {
    throw new Error(
      "WebGPU is unavailable. Open the viewer in a WebGPU-capable browser on localhost or HTTPS.",
    );
  }
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter)
    throw new Error(
      "No WebGPU adapter found. Check that browser graphics acceleration is enabled.",
    );
  const device = await adapter.requestDevice();
  const context = canvas.getContext("webgpu");
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: "opaque" });

  const module = device.createShaderModule({ code: shader });
  const pipeline = await device.createRenderPipelineAsync({
    layout: "auto",
    vertex: { module, entryPoint: "vertex" },
    fragment: {
      module,
      entryPoint: "fragment",
      constants: { bicubic: Number(bicubic) },
      targets: [{ format }],
    },
  });
  const sampler = device.createSampler({
    minFilter: "linear",
    magFilter: "linear",
  });
  const uniforms = device.createBuffer({
    size: 8 * Float32Array.BYTES_PER_ELEMENT,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const maxSize = device.limits.maxTextureDimension2D;

  function imageTexture(width, height) {
    return device.createTexture({
      size: [width, height],
      format: "rgba8unorm",
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.RENDER_ATTACHMENT,
    });
  }

  // Canvas rasterizes glyphs only; WebGPU draws the bars and composites the HUD.
  const labels = document.createElement("canvas");
  labels.width = HUD_WIDTH * HUD_SCALE;
  labels.height = HUD_HEIGHT * HUD_SCALE;
  const text = labels.getContext("2d");
  text.scale(HUD_SCALE, HUD_SCALE);
  const hudTexture = imageTexture(labels.width, labels.height);
  let sceneTexture = imageTexture(1, 1);
  let bindings = bindTextures();
  let hp = 0;
  let stamina = 0;

  function bindTextures() {
    return device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniforms } },
        { binding: 1, resource: sampler },
        { binding: 2, resource: sceneTexture.createView() },
        { binding: 3, resource: hudTexture.createView() },
      ],
    });
  }

  function uploadFrame(frame) {
    const width = frame.displayWidth ?? frame.width;
    const height = frame.displayHeight ?? frame.height;
    if (width > maxSize || height > maxSize) return false;
    if (width !== sceneTexture.width || height !== sceneTexture.height) {
      sceneTexture.destroy();
      sceneTexture = imageTexture(width, height);
      bindings = bindTextures();
    }
    device.queue.copyExternalImageToTexture(
      { source: frame },
      { texture: sceneTexture },
      [width, height],
    );
    return { width, height };
  }

  function setHud(state, status) {
    hp = state ? state.hp / state.maxHp : 0;
    stamina = state ? state.stamina / state.maxStamina : 0;
    text.clearRect(0, 0, HUD_WIDTH, HUD_HEIGHT);
    text.font = "600 12px system-ui, sans-serif";
    text.fillStyle = status === "offline" ? "#ffcd8c" : "#b9c8d9";
    text.textAlign = "left";
    text.fillText(
      { waiting: "WAITING FOR HUD", live: "PLAYER", offline: "HUD OFFLINE" }[
        status
      ],
      16,
      25,
    );
    text.textAlign = "right";
    text.fillStyle = "#f3f5fa";
    text.fillText(`LEVEL ${state?.playerLevel ?? "—"}`, 264, 25, 106);

    for (const [label, y, value, max] of [
      ["HP", 61, state?.hp, state?.maxHp],
      ["STAMINA", 99, state?.stamina, state?.maxStamina],
    ]) {
      text.textAlign = "left";
      text.font = "600 12px system-ui, sans-serif";
      text.fillStyle = "#b9c8d9";
      text.fillText(label, 16, y);
      text.textAlign = "right";
      text.font = "13px ui-monospace, monospace";
      text.fillStyle = "#f3f5fa";
      text.fillText(state ? `${value} / ${max}` : "—", 264, y, 170);
    }
    device.queue.copyExternalImageToTexture(
      { source: labels },
      { texture: hudTexture },
      [labels.width, labels.height],
    );
  }

  function draw() {
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    const pixelRatio = Math.min(
      window.devicePixelRatio,
      maxSize / width,
      maxSize / height,
    );
    const pixelWidth = Math.max(1, Math.round(width * pixelRatio));
    const pixelHeight = Math.max(1, Math.round(height * pixelRatio));
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;

    const aspectRatio =
      width / height / (sceneTexture.width / sceneTexture.height);
    const margin = Math.min(24, width * 0.04, height * 0.04);
    const scale = Math.min(
      1,
      (width - 2 * margin) / HUD_WIDTH,
      (height - 2 * margin) / HUD_HEIGHT,
    );
    device.queue.writeBuffer(
      uniforms,
      0,
      new Float32Array([
        width,
        height,
        scale,
        margin,
        Math.min(1, aspectRatio),
        Math.min(1, 1 / aspectRatio),
        hp,
        stamina,
      ]),
    );

    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: context.getCurrentTexture().createView(),
          loadOp: "clear",
          storeOp: "store",
          clearValue: [0, 0, 0, 1],
        },
      ],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindings);
    pass.draw(3);
    pass.end();
    device.queue.submit([encoder.finish()]);
  }

  return { uploadFrame, setHud, draw, lost: device.lost };
}
