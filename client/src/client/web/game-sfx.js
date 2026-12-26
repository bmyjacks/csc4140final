// Prepare clips before their deadlines. Never play a late reply as a new event.
const cues = ["jump", "warning", "impact", "shield"];

function backupImpact(context) {
  const rate = context.sampleRate;
  const buffer = context.createBuffer(1, Math.ceil(rate * 1.4), rate);
  const samples = buffer.getChannelData(0);
  let phase = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    // Falling bass with a higher harmonic for small speakers.
    phase += (2 * Math.PI * (54 + 110 * Math.exp(-18 * t))) / rate;
    const boom = 0.55 * Math.sin(phase) + 0.18 * Math.sin(2 * phase);
    const rattle =
      0.12 * (Math.sin(2700 * t) + Math.sin(4520 * t)) * Math.sin(53 * t) ** 2;
    const crack = 0.25 * (2 * Math.random() - 1) * Math.exp(-30 * t);
    samples[i] = boom * Math.exp(-4 * t) + rattle * Math.exp(-6 * t) + crack;
  }
  return buffer;
}

export function gameSounds(toggle, setPreparing) {
  const clips = new Map();
  let context, send, pending, timer, playing;
  let queue = [];
  // Manual requests use increasing IDs starting at one.
  let id = 0xffffffff;

  function next() {
    clearTimeout(timer);
    pending = undefined;
    if (!send || !context || !toggle.checked || !queue.length) {
      setPreparing(false);
      return;
    }
    const event = queue.shift();
    pending = { event, id: id-- };
    setPreparing(true);
    if (!send(JSON.stringify({ type: "sfx", ...pending }))) {
      disconnect();
      return;
    }
    timer = setTimeout(next, 200_000);
  }

  function unlock(gesture) {
    if (!toggle.checked || gesture?.target.closest?.(".debug-panel")) return;
    try {
      context ??= new AudioContext();
      if (context.state !== "running") void context.resume().catch(() => {});
      if (send && !pending && queue.length) next();
    } catch {
      toggle.checked = false;
    }
  }

  // The mission can start before the relay handshake or without model support.
  if (typeof AudioContext !== "undefined") {
    toggle.parentElement.hidden = false;
    window.addEventListener("keydown", unlock);
    window.addEventListener("click", unlock);
  }

  function connect(sender) {
    send = sender;
    queue = missing();
    if (context) next();
  }

  function missing() {
    return cues.filter(
      (name) => !clips.has(name) && (pending?.event !== name || pending.stale),
    );
  }

  function restart() {
    stop();
    clips.delete("impact");
    // Let the relay finish the previous mission's request before sending another.
    if (pending?.event === "impact") pending.stale = true;
    queue = missing();
    if (!pending) next();
  }

  function stop() {
    playing?.stop();
    playing = undefined;
  }

  function disconnect(dispose = false) {
    send = undefined;
    next();
    if (dispose) {
      window.removeEventListener("keydown", unlock);
      window.removeEventListener("click", unlock);
      toggle.parentElement.hidden = true;
      stop();
      clips.clear();
      void context?.close().catch(() => {});
    }
  }

  toggle.addEventListener("change", () => {
    if (!toggle.checked) stop();
    else {
      queue = missing();
      unlock();
    }
  });

  function receive(message) {
    if (!pending || message?.type !== "sfx-error" || message.id !== pending.id)
      return false;
    next();
    return true;
  }

  function receivePacket(data) {
    if (!pending || data.byteLength < 5) return false;
    const header = new DataView(data);
    if (header.getUint8(0) !== 3 || header.getUint32(1, true) !== pending.id)
      return false;
    const request = pending;
    if (data.byteLength > 5 && data.byteLength <= 5 + 128 * 1024) {
      void context
        .decodeAudioData(data.slice(5))
        .then((clip) => {
          if (pending !== request || request.stale) return;
          // A decoded model response can still start with silence.
          if (request.event === "impact") {
            const onset = clip
              .getChannelData(0)
              .subarray(0, clip.sampleRate * 0.15);
            if (!onset.some((sample) => Math.abs(sample) >= 0.05)) return;
          }
          clips.set(request.event, clip);
        })
        .catch(() => {})
        .finally(() => {
          if (pending === request) next();
        });
    } else next();
    return true;
  }

  function play(event) {
    if (!toggle.checked || document.hidden || context?.state !== "running")
      return;
    let clip = clips.get(event);
    if (!clip && event === "impact") clip = backupImpact(context);
    if (!clip) return;
    stop();
    const source = context.createBufferSource();
    source.buffer = clip;
    const gain = context.createGain();
    gain.gain.value = 0.5;
    source.connect(gain);
    gain.connect(context.destination);
    source.onended = () => {
      if (playing === source) playing = undefined;
    };
    playing = source;
    source.start();
  }

  return { connect, disconnect, receive, receivePacket, play, stop, restart };
}
