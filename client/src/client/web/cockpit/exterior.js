// Transport keeps decoding throughout a pause. Resume only after the next
// successful upload, even if the connection changed while the image was held.
export function exterior() {
  let paused = false;
  let waiting = true;
  return {
    get paused() {
      return paused;
    },
    get live() {
      return !paused && !waiting;
    },
    toggle() {
      paused = !paused;
      waiting = true;
    },
    present(frame, receivedAt, upload) {
      if (paused) return true;
      if (!upload(frame, receivedAt)) return false;
      waiting = false;
      return true;
    },
  };
}

const linear = Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

// Adapted from the exploration worker's forward-cone meter. Cap the
// influence of isolated highlights without losing the color of a dim sky.
export function irradiance(pixels) {
  const rgb = [0, 0, 0];
  let lum = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const r = linear[pixels[i]],
      g = linear[pixels[i + 1]],
      b = linear[pixels[i + 2]];
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const weight = 1 / (1 + 3 * y);
    rgb[0] += r * weight;
    rgb[1] += g * weight;
    rgb[2] += b * weight;
    lum += y;
  }
  const peak = Math.max(0.0001, ...rgb);
  const intensity = Math.min(1.72, Math.sqrt(lum / (pixels.length / 4)) * 5.5);
  return rgb.map((v) => intensity * (0.085 + (0.915 * v) / peak));
}

export function lightMeter() {
  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 54;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  let last = -Infinity;
  const rgb = [0, 0, 0];
  return (frame, now) => {
    if (!ctx || now - last < 125) return;
    // Meter the borrowed source frame before it closes. Neither glass nor
    // the magenta coverage mask should contribute to cabin illumination.
    const w = frame.displayWidth,
      h = frame.displayHeight;
    const width = Math.min(w * 0.445, (h * 16) / 9);
    const height = (width * 9) / 16;
    ctx.drawImage(
      frame,
      (w - width) / 2,
      (h - height) / 2,
      width,
      height,
      0,
      0,
      96,
      54,
    );
    const target = irradiance(ctx.getImageData(0, 0, 96, 54).data);
    // Advance only on new samples, never integrate time spent paused.
    const gain = 1 - Math.exp(-Math.min(160, now - last) / 390);
    last = now;
    for (let i = 0; i < 3; i++) rgb[i] += (target[i] - rgb[i]) * gain;
    return rgb;
  };
}
