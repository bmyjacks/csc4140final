import { createRenderer } from "./renderer.js";

const canvas = document.querySelector("#scene");
const sceneStatus = document.querySelector("#scene-status");
const hudStatus = document.querySelector("#hud-status");
const accessibleState = document.querySelector("#player-state");

function showSceneStatus(message) {
  sceneStatus.textContent = message;
  sceneStatus.hidden = !message;
}

function connectFeed(path, receive, offline, signal) {
  const url = new URL(path, location.href);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  let socket;
  let watchdog;
  let reconnect;
  let delay = 500;

  function connect() {
    const current = new WebSocket(url);
    socket = current;
    current.binaryType = "arraybuffer";
    const active = () =>
      current.readyState === WebSocket.OPEN && !signal.aborted;
    const startWatchdog = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => current.close(), 5000);
    };

    startWatchdog();
    current.addEventListener("message", ({ data }) => {
      receive(data, active, () => {
        if (!active()) return;
        delay = 500;
        startWatchdog();
      });
    });
    current.addEventListener("close", () => {
      clearTimeout(watchdog);
      if (signal.aborted) return;
      offline();
      reconnect = setTimeout(connect, delay);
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

async function start() {
  const renderer = await createRenderer(canvas);
  const feeds = new AbortController();
  let animationFrame;
  let state = null;
  let hasFrame = false;
  let sceneOnline = false;
  let pendingFrame;
  let decoding = false;

  function scheduleDraw() {
    if (animationFrame !== undefined) return;
    animationFrame = requestAnimationFrame(() => {
      animationFrame = undefined;
      renderer.draw();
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

  async function decodeFrames() {
    decoding = true;
    while (pendingFrame) {
      const { data, active, healthy } = pendingFrame;
      pendingFrame = undefined;
      if (!active()) continue;
      let frame;
      try {
        frame = await createImageBitmap(
          new Blob([data], { type: "image/webp" }),
        );
      } catch {
        // A corrupt image should not interrupt playback of subsequent frames.
        continue;
      }
      try {
        if (!active() || !renderer.uploadFrame(frame)) continue;
        healthy();
        hasFrame = true;
        if (!sceneOnline) {
          sceneOnline = true;
          showSceneStatus("");
        }
        scheduleDraw();
      } finally {
        frame.close();
      }
    }
    decoding = false;
  }

  const resize = new ResizeObserver(scheduleDraw);
  resize.observe(canvas);
  window.addEventListener("resize", scheduleDraw);
  renderer.lost.then(() => {
    feeds.abort();
    resize.disconnect();
    window.removeEventListener("resize", scheduleDraw);
    cancelAnimationFrame(animationFrame);
    showSceneStatus("WebGPU device lost. Reload the page to reconnect.");
  });

  showSceneStatus("Waiting for Scene Frames…");
  updateHud(null, "waiting");
  connectFeed(
    "/player-state",
    (data, active, healthy) => {
      const snapshot = readPlayerState(data);
      if (!snapshot || !active()) return;
      healthy();
      updateHud(snapshot, "live");
    },
    () => updateHud(state, "offline"),
    feeds.signal,
  );

  connectFeed(
    "/frames",
    (data, active, healthy) => {
      if (!(data instanceof ArrayBuffer) || data.byteLength > 8 * 1024 * 1024)
        return;
      // Keep one pending image when decoding falls behind; WebP frames are independent.
      pendingFrame = { data, active, healthy };
      if (!decoding) void decodeFrames();
    },
    () => {
      sceneOnline = false;
      showSceneStatus(
        hasFrame
          ? "Scene offline · showing last frame"
          : "Scene offline · reconnecting…",
      );
    },
    feeds.signal,
  );
}

start().catch((error) => showSceneStatus(error.message));
