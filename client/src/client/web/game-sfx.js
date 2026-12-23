// Prepare clips before their deadlines. Never play a late reply as a new event.
const cues = ["jump", "warning", "shield", "impact"];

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
    if (!send || !toggle.checked || gesture?.target.closest?.(".debug-panel"))
      return;
    try {
      context ??= new AudioContext();
      if (context.state !== "running") void context.resume().catch(() => {});
      if (!pending && queue.length) next();
    } catch {
      toggle.checked = false;
    }
  }

  function connect(sender) {
    if (typeof AudioContext === "undefined") return;
    send = sender;
    toggle.parentElement.hidden = false;
    queue = missing();
    if (context) next();
    window.addEventListener("keydown", unlock);
    window.addEventListener("click", unlock);
  }

  function missing() {
    return cues.filter((name) => !clips.has(name) && pending?.event !== name);
  }

  function stop() {
    playing?.stop();
    playing = undefined;
  }

  function disconnect(dispose = false) {
    window.removeEventListener("keydown", unlock);
    window.removeEventListener("click", unlock);
    toggle.parentElement.hidden = true;
    send = undefined;
    next();
    stop();
    if (dispose) {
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
          if (pending === request) clips.set(request.event, clip);
        })
        .catch(() => {})
        .finally(() => {
          if (pending === request) next();
        });
    } else next();
    return true;
  }

  function play(event) {
    const clip = clips.get(event);
    if (
      !clip ||
      !send ||
      !toggle.checked ||
      document.hidden ||
      context.state !== "running"
    )
      return;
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

  return { connect, disconnect, receive, receivePacket, play, stop };
}
