import { createRelayAudio } from "./relay-audio.js?v=2";
import { createRelaySfx } from "./relay-sfx.js?v=1";
import { createRelayText } from "./relay-text.js?v=1";

const videoConfig = {
  codec: "av01.0.04M.08",
  codedWidth: 832,
  codedHeight: 480,
  optimizeForLatency: true,
};
const videoHeaderSize = 9;
const maxPendingVideoFrames = 8;
const generationTimeout = 60000;
const coldStartTimeout = 10 * 60 * 1000;

const canvas = document.querySelector("#scene");
const sceneStatus = document.querySelector("#frame-status");
const localClock = document.querySelector("#local-clock");
const frameEndpoint = document.querySelector("#frame-endpoint");
const frameFps = document.querySelector("#frame-fps");
const frameBitrate = document.querySelector("#frame-bitrate");
const frameSize = document.querySelector("#frame-size");
const frameDelay = document.querySelector("#frame-delay");
const frameAge = document.querySelector("#frame-age");
const frameDetail = document.querySelector("#frame-detail");
const localKeys = document.querySelector("#local-keys");
const inputRelayStatus = document.querySelector("#input-relay-status");
const hudStatus = document.querySelector("#hud-status");
const accessibleState = document.querySelector("#player-state");
const relayAudio = createRelayAudio(document.querySelector("#relay-audio"));
const relaySfx = createRelaySfx(
  document.querySelector("#relay-sfx"),
  relayAudio.setBackgroundMuted,
);
const relayText = createRelayText(document.querySelector("#relay-text-form"));
const keyHistory = [];
let sendClockInput;

function setClockInput(send) {
  sendClockInput = send;
  inputRelayStatus.textContent = send ? "Ready" : "Unavailable";
}

function recordKey(event) {
  if (
    event.target instanceof HTMLTextAreaElement ||
    event.target instanceof HTMLInputElement
  )
    return;
  if (event.repeat || event.isComposing) return;
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  const key = event.key.toUpperCase();
  if (!["W", "A", "S", "D"].includes(key)) return;

  if (keyHistory.length === 5) keyHistory.shift();
  keyHistory.push(key);
  localKeys.textContent = keyHistory.join(" ");
  sendClockInput?.(JSON.stringify({ type: "key", key }));
}

function updateLocalClock() {
  localClock.textContent = new Date().toISOString().slice(11, 23);
  requestAnimationFrame(updateLocalClock);
}

function showSceneStatus(
  live,
  detail = "",
  status = live ? "LIVE FRAMES" : "NO FRAMES",
) {
  if (sceneStatus.textContent !== status) sceneStatus.textContent = status;
  sceneStatus.dataset.live = String(live);
  frameDetail.textContent = detail;
  frameDetail.hidden = !detail;
}

function socketURL(path) {
  const url = new URL(path, location.href);
  if (url.protocol === "http:") url.protocol = "ws:";
  if (url.protocol === "https:") url.protocol = "wss:";
  if (!["ws:", "wss:"].includes(url.protocol) || url.hash) {
    throw new Error("Invalid WebSocket URL");
  }
  return url;
}

function framesURL() {
  const override = new URLSearchParams(location.search).get("frames");
  if (override) return socketURL(override);
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(
    location.hostname,
  );
  if (loopback && location.protocol === "http:") {
    return socketURL("ws://127.0.0.1:8765/frames");
  }
  return socketURL("/frames");
}

function connectFeed(url, receive, offline, signal, timeout = 5000) {
  let socket;
  let watchdog;
  let reconnect;
  let delay = 500;

  function connect() {
    const current = new WebSocket(url);
    socket = current;
    current.binaryType = "arraybuffer";
    let idleTimeout = timeout;
    let failure;
    const active = () =>
      current.readyState === WebSocket.OPEN && !signal.aborted;
    const startWatchdog = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => current.close(), idleTimeout);
    };

    startWatchdog();
    current.addEventListener("message", ({ data }) => {
      if (!active()) return;
      receive(
        data,
        active,
        (nextTimeout = idleTimeout) => {
          if (!active()) return;
          idleTimeout = nextTimeout;
          delay = 500;
          startWatchdog();
        },
        (message) => {
          if (!active()) return false;
          current.send(message);
          return true;
        },
        (message, retry = true) => {
          if (!active()) return;
          failure = { message, retry };
          current.close();
        },
      );
    });
    current.addEventListener("close", (event) => {
      clearTimeout(watchdog);
      if (signal.aborted) return;
      const immediate = offline(event, failure?.message);
      if (failure?.retry === false) return;
      reconnect = setTimeout(connect, immediate ? 0 : delay);
      delay = Math.min(delay * 2, 5000);
    });
  }

  signal.addEventListener(
    "abort",
    () => {
      clearTimeout(reconnect);
      clearTimeout(watchdog);
      socket.close();
    },
    { once: true },
  );
  connect();
}

function readPlayerState(data) {
  if (typeof data !== "string" || data.length > 4096) return null;
  let state;
  try {
    state = JSON.parse(data);
  } catch {
    return null;
  }
  if (!state || typeof state !== "object") return null;
  const { hp, maxHp, stamina, maxStamina, playerLevel } = state;
  if (![hp, maxHp, stamina, maxStamina].every(Number.isFinite)) return null;
  if (maxHp <= 0 || hp < 0 || hp > maxHp) return null;
  if (maxStamina <= 0 || stamina < 0 || stamina > maxStamina) return null;
  if (!Number.isSafeInteger(playerLevel) || playerLevel < 1) return null;
  return { hp, maxHp, stamina, maxStamina, playerLevel };
}

function flightStats(velocity) {
  const panel = document.querySelector("#input-debug");
  const speed = document.querySelector("#flight-speed");
  const axes = ["x", "y", "z"].map((axis) => [
    axis,
    document.querySelector(`#velocity-${axis}`),
  ]);
  document.querySelector("#flight-stats").hidden = false;
  let nextUpdate = 0;
  function display(field, value) {
    const text = `${(Math.abs(value) < 0.005 ? 0 : value).toFixed(2)} m/s`;
    if (field.textContent !== text) field.textContent = text;
  }
  return (now) => {
    if (!panel.open || now < nextUpdate) return;
    nextUpdate = now + 100;
    display(speed, velocity.length());
    for (const [axis, field] of axes) display(field, velocity[axis]);
  };
}

async function start() {
  showSceneStatus(false, "Loading spaceship…");
  const { createRenderer } = await import("./renderer.js?v=flight");
  const frameStream = framesURL();
  frameEndpoint.replaceChildren(
    frameStream.origin,
    document.createElement("wbr"),
    frameStream.pathname,
  );
  const params = new URLSearchParams(location.search);
  const renderer = await createRenderer(canvas, {
    bicubic: params.get("upscale") !== "bilinear",
    view: params.get("view"),
  });
  const feeds = new AbortController();
  let updateFlightStats;
  if (renderer.flight) {
    const { bindFlight } = await import("./cockpit/flight.js");
    const hint = document.querySelector("#flight-hint");
    hint.hidden = false;
    bindFlight(canvas, renderer.flight, hint, feeds.signal);
    updateFlightStats = flightStats(renderer.flight.velocity);
  }
  let animationFrame;
  let previousDraw;
  let state = null;
  let uploadedFrame;
  let lastDrawnAt;
  let drawnFrames = 0;
  let receivedBytes = 0;
  let sampledAt = performance.now();
  let sceneOnline = false;
  let lingbot = false;
  let retrying = false;
  let pending = false;
  let videoDecoder;
  let awaitingKeyframe;
  const videoReceiveTimes = new Map();

  const statsTimer = setInterval(() => {
    const now = performance.now();
    const elapsed = now - sampledAt;
    relayAudio.sample(now, elapsed);
    const fps = ((1000 * drawnFrames) / elapsed).toFixed(1);
    const bitrate = `${((8 * receivedBytes) / elapsed).toFixed(1)} Kbps`;
    if (frameFps.textContent !== fps) frameFps.textContent = fps;
    if (frameBitrate.textContent !== bitrate)
      frameBitrate.textContent = bitrate;
    if (lastDrawnAt !== undefined) {
      frameAge.textContent = `${((now - lastDrawnAt) / 1000).toFixed(1)} s`;
    }
    drawnFrames = 0;
    receivedBytes = 0;
    sampledAt = now;
  }, 1000);

  function scheduleDraw() {
    if (animationFrame !== undefined) return;
    animationFrame = requestAnimationFrame((now) => {
      animationFrame = undefined;
      const dt = previousDraw === undefined ? 0 : (now - previousDraw) / 1000;
      previousDraw = now;
      renderer.draw(dt);
      updateFlightStats?.(now);
      if (renderer.flight) scheduleDraw();
      if (!uploadedFrame) return;
      const { receivedAt, dimensions } = uploadedFrame;
      uploadedFrame = undefined;
      lastDrawnAt = performance.now();
      if (frameAge.textContent === "—") frameAge.textContent = "0.0 s";
      frameDelay.textContent = `${(lastDrawnAt - receivedAt).toFixed(1)} ms`;
      if (frameSize.textContent !== dimensions)
        frameSize.textContent = dimensions;
      if (sceneOnline) drawnFrames++;
    });
  }

  function updateHud(nextState, status) {
    state = nextState;
    const message = {
      waiting: "Waiting for HUD",
      live: "HUD online",
      offline: "HUD offline",
    }[status];
    if (hudStatus.textContent !== message) hudStatus.textContent = message;
    if (state) {
      accessibleState.textContent =
        `HP ${state.hp} of ${state.maxHp}. ` +
        `Stamina ${state.stamina} of ${state.maxStamina}. Player Level ${state.playerLevel}.`;
    }
    renderer.setHud(state, status);
    scheduleDraw();
  }

  function presentFrame(frame, receivedAt, active, healthy) {
    if (!active()) return;
    const size = renderer.uploadFrame(frame);
    if (!size) return;
    healthy();
    uploadedFrame = {
      receivedAt,
      dimensions: `${size.width} × ${size.height}`,
    };
    if (!sceneOnline) {
      retrying = false;
      sceneOnline = true;
      showSceneStatus(true, "", lingbot ? "STREAMING" : undefined);
    }
    scheduleDraw();
  }

  function showPending() {
    if (pending && !videoReceiveTimes.size) {
      sceneOnline = false;
      showSceneStatus(false, "", "PENDING");
    }
  }

  function closeVideoDecoder() {
    if (videoDecoder && videoDecoder.state !== "closed") videoDecoder.close();
    videoDecoder = undefined;
    videoReceiveTimes.clear();
  }

  function startVideoDecoder(active, healthy, fail) {
    if (!videoSupported) {
      fail("The relay requires a browser with AV1 WebCodecs support.", false);
      return;
    }
    if (videoDecoder) {
      fail("The relay sent a second AV1 stream header.");
      return;
    }
    awaitingKeyframe = true;
    const frameHealthy = () => healthy(lingbot ? generationTimeout : 5000);
    videoDecoder = new VideoDecoder({
      output(frame) {
        try {
          if (!active()) return;
          const receivedAt = videoReceiveTimes.get(frame.timestamp);
          videoReceiveTimes.delete(frame.timestamp);
          if (receivedAt !== undefined)
            presentFrame(frame, receivedAt, active, frameHealthy);
          showPending();
        } finally {
          frame.close();
        }
      },
      error: () => fail("AV1 decoding failed."),
    });
    videoDecoder.configure(videoConfig);
  }

  function decodeVideoChunk(data, receivedAt, fail) {
    if (data.byteLength <= videoHeaderSize) {
      fail("The relay sent an incomplete AV1 chunk.");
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
    if (videoReceiveTimes.size >= maxPendingVideoFrames) {
      // A new connection starts with a keyframe. Dropping one delta would
      // invalidate later deltas on this connection.
      fail("AV1 playback fell behind.");
      return;
    }
    awaitingKeyframe = false;
    videoReceiveTimes.set(timestamp, receivedAt);
    try {
      videoDecoder.decode(
        new EncodedVideoChunk({
          type: key ? "key" : "delta",
          timestamp,
          data: new Uint8Array(data, videoHeaderSize),
        }),
      );
    } catch {
      fail("AV1 decoding failed.");
    }
  }

  const resize = new ResizeObserver(scheduleDraw);
  resize.observe(canvas);
  window.addEventListener("resize", scheduleDraw);
  renderer.lost.then(() => {
    feeds.abort();
    closeVideoDecoder();
    setClockInput(undefined);
    relayText.disconnect();
    relaySfx.disconnect(true);
    relayAudio.disconnect(true);
    resize.disconnect();
    window.removeEventListener("resize", scheduleDraw);
    cancelAnimationFrame(animationFrame);
    clearInterval(statsTimer);
    frameFps.textContent = "0.0";
    frameBitrate.textContent = "0.0 Kbps";
    showSceneStatus(false, "WebGPU device lost. Reload the page to reconnect.");
  });

  updateHud(null, "waiting");
  connectFeed(
    socketURL("/player-state"),
    (data, active, healthy) => {
      const snapshot = readPlayerState(data);
      if (!snapshot || !active()) return;
      healthy();
      updateHud(snapshot, "live");
    },
    () => updateHud(state, "offline"),
    feeds.signal,
  );

  showSceneStatus(false, "Waiting for relay frames…");
  frameStream.searchParams.set("clock-input", "1");
  frameStream.searchParams.set("clock-text", "1");
  frameStream.searchParams.set("clock-audio", "1");
  frameStream.searchParams.set("sfx", "1");
  const videoSupported =
    typeof VideoDecoder !== "undefined" &&
    (await VideoDecoder.isConfigSupported(videoConfig).catch(() => null))
      ?.supported;
  if (feeds.signal.aborted) return;
  connectFeed(
    frameStream,
    (data, active, healthy, send, fail) => {
      if (data === "clock-input-v1") {
        setClockInput(send);
        return;
      }
      if (data === "clock-av1-v1" || data === "lingbot-av1-v1") {
        lingbot = data === "lingbot-av1-v1";
        pending = lingbot;
        if (lingbot) {
          healthy(coldStartTimeout);
          showPending();
        }
        startVideoDecoder(active, healthy, fail);
        return;
      }
      if (lingbot && data === "lingbot-batch-end") {
        pending = true;
        showPending();
        return;
      }
      if (typeof data === "string") {
        if (!relaySfx.receive(data, send) && !relayAudio.receive(data, send)) {
          relayText.receive(data, send);
        }
        return;
      }
      if (!(data instanceof ArrayBuffer) || data.byteLength > 8 * 1024 * 1024)
        return;
      if (relaySfx.receivePacket(data) || relayAudio.receivePacket(data))
        return;
      receivedBytes += data.byteLength;
      const receivedAt = performance.now();
      if (videoDecoder) {
        pending = false;
        decodeVideoChunk(data, receivedAt, fail);
      }
    },
    ({ code, reason }, failure) => {
      closeVideoDecoder();
      setClockInput(undefined);
      relayText.disconnect();
      relaySfx.disconnect();
      relayAudio.disconnect();
      sceneOnline = false;
      drawnFrames = 0;
      receivedBytes = 0;
      frameFps.textContent = "0.0";
      frameBitrate.textContent = "0.0 Kbps";
      const retry = `Retrying relay (WebSocket ${code}).`;
      const lastFrame =
        lastDrawnAt !== undefined || uploadedFrame
          ? " Showing last frame."
          : "";
      // Retry a lost stream immediately, then back off if the service stays down.
      const immediate = lingbot && !retrying;
      retrying = lingbot;
      pending = false;
      showSceneStatus(
        false,
        `${failure || retry}${lastFrame}${reason ? ` ${reason}` : ""}`,
        lingbot ? "DISCONNECTED" : undefined,
      );
      return immediate;
    },
    feeds.signal,
    generationTimeout,
  );
}

window.addEventListener("keydown", recordKey);
updateLocalClock();
start().catch((error) => showSceneStatus(false, error.message));
