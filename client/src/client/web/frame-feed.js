import { connectFeed } from "./feed.js";

const videoConfig = {
  codec: "av01.0.04M.08",
  codedWidth: 832,
  codedHeight: 480,
  optimizeForLatency: true,
};
const headerSize = 9;
const maxPendingFrames = 8;

function validTimeout(ms) {
  return Number.isInteger(ms) && ms > 0 && ms <= 0x7fffffff;
}

function validHeader(message) {
  return (
    message?.type === "av1-v2" &&
    typeof message.source === "string" &&
    message.source.trim().length > 0 &&
    Array.isArray(message.features) &&
    message.features.every((feature) => typeof feature === "string") &&
    validTimeout(message.firstFrameTimeoutMs) &&
    validTimeout(message.frameTimeoutMs)
  );
}

// onFrame consumes a borrowed VideoFrame synchronously. Returning false
// rejects it without extending the stream's watchdog.
export async function connectFrames(
  url,
  { signal, channels, onSource, onStatus, onFrame, onBytes, onGeneration },
) {
  const supported =
    typeof VideoDecoder !== "undefined" &&
    (await VideoDecoder.isConfigSupported(videoConfig).catch(() => null))
      ?.supported;
  if (signal.aborted) return;
  if (!supported) {
    onStatus("DISCONNECTED", "The relay requires AV1 WebCodecs support.");
    return;
  }

  let decoder;
  let awaitingKeyframe;
  let firstFrameTimeoutMs;
  let pending = false;
  let retrying = false;
  let hasFrame = false;
  let streaming = false;
  let enabled = [];
  const receiveTimes = new Map();

  function disconnect(dispose = false) {
    onGeneration?.(null);
    if (decoder && decoder.state !== "closed") decoder.close();
    decoder = undefined;
    receiveTimes.clear();
    streaming = pending = false;
    for (const channel of dispose ? Object.values(channels) : enabled)
      channel.disconnect(dispose);
    enabled = [];
  }

  function showPending() {
    if (!pending || receiveTimes.size) return;
    streaming = false;
    onStatus(
      "PENDING",
      hasFrame
        ? "Waiting for frames. Showing the last frame."
        : "Waiting for the first frame.",
    );
  }

  function start(header, active, healthy, send, fail) {
    firstFrameTimeoutMs = header.firstFrameTimeoutMs;
    healthy(firstFrameTimeoutMs, false);
    awaitingKeyframe = true;
    decoder = new VideoDecoder({
      output(frame) {
        try {
          if (!active()) return;
          const receivedAt = receiveTimes.get(frame.timestamp);
          receiveTimes.delete(frame.timestamp);
          if (receivedAt !== undefined && onFrame(frame, receivedAt)) {
            healthy(header.frameTimeoutMs);
            hasFrame = true;
            retrying = false;
            if (!streaming) onStatus("STREAMING");
            streaming = true;
          }
          showPending();
        } finally {
          frame.close();
        }
      },
      error: () => fail("AV1 decoding failed."),
    });
    decoder.configure(videoConfig);
    onSource(header.source);
    for (const [name, channel] of Object.entries(channels)) {
      if (header.features.includes(name)) {
        enabled.push(channel);
        channel.connect(send, header);
      }
    }
    pending = true;
    showPending();
  }

  function decode(data, fail) {
    if (data.byteLength <= headerSize) {
      fail("The relay sent an invalid AV1 chunk size.");
      return;
    }
    const header = new DataView(data);
    const key = header.getUint8(0);
    const timestamp = Number(header.getBigUint64(1, true));
    if (key > 1 || !Number.isSafeInteger(timestamp)) {
      fail("The relay sent an invalid AV1 chunk header.");
      return;
    }
    if (awaitingKeyframe && !key) return;
    if (receiveTimes.size >= maxPendingFrames) {
      // Reconnect for a fresh keyframe instead of dropping dependent deltas.
      fail("AV1 playback fell behind.");
      return;
    }
    pending = false;
    awaitingKeyframe = false;
    receiveTimes.set(timestamp, performance.now());
    onBytes(data.byteLength);
    try {
      decoder.decode(
        new EncodedVideoChunk({
          type: key ? "key" : "delta",
          timestamp,
          data: new Uint8Array(data, headerSize),
        }),
      );
    } catch {
      fail("AV1 decoding failed.");
    }
  }

  function receive(data, active, healthy, send, fail) {
    if (typeof data !== "string") {
      if (!decoder) return fail("Missing AV1 stream header.");
      if (!(data instanceof ArrayBuffer) || data.byteLength > 8 * 1024 * 1024)
        return fail("Invalid binary relay message.");
      if (!enabled.some((channel) => channel.receivePacket?.(data)))
        decode(data, fail);
      return;
    }
    let message;
    try {
      message = JSON.parse(data);
    } catch {
      return fail("Expected a JSON relay message. Check the relay version.");
    }
    if (!decoder) {
      if (!validHeader(message)) return fail("Invalid AV1 stream header.");
      start(message, active, healthy, send, fail);
    } else if (message?.type === "av1-v2") {
      fail("The relay sent a second AV1 stream header.");
    } else if (message?.type === "chunk-stats") {
      const ms = message.generationMs;
      if (Number.isFinite(ms) && ms >= 0) onGeneration?.(ms);
    } else if (
      message?.type === "sector-loading" &&
      enabled.includes(channels.navigation)
    ) {
      // Drop outstanding old-scene callbacks, retaining the AV1 reference frames.
      onGeneration?.(null);
      receiveTimes.clear();
      pending = true;
      healthy(firstFrameTimeoutMs, false);
      showPending();
      channels.navigation.receive(message);
    } else if (message?.type === "pending") {
      pending = true;
      showPending();
    } else {
      for (const channel of enabled) channel.receive?.(message);
    }
  }

  function offline({ code, reason }, failure) {
    disconnect();
    const detail = failure || `Retrying relay (WebSocket ${code}).`;
    const lastFrame = hasFrame ? " Showing the last frame." : "";
    onStatus(
      "DISCONNECTED",
      `${detail}${lastFrame}${reason ? ` ${reason}` : ""}`,
    );
    const immediate = !retrying;
    retrying = true;
    return immediate;
  }

  signal.addEventListener("abort", () => disconnect(true), { once: true });
  connectFeed(url, receive, offline, signal, 60000);
}
