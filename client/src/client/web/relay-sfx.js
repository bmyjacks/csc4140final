const clipTag = 3;
const clipHeaderSize = 5;
const maxClipSize = 128 * 1024;
const requestTimeout = 200_000;

export function createRelaySfx(panel, setBackgroundMuted) {
  const form = panel.querySelector("form");
  const input = form.querySelector("input");
  const button = form.querySelector("button");
  const status = form.querySelector("[role=status]");
  const supported = typeof AudioContext !== "undefined";
  let sender;
  let pending;
  let nextId = 0;
  let preparing = false;

  function updateButton() {
    button.disabled = !supported || !sender || Boolean(pending) || preparing;
  }

  function finish(message) {
    const request = pending;
    pending = undefined;
    if (request) {
      clearTimeout(request.timer);
      if (request.playing) setBackgroundMuted(false);
      void request.context.close().catch(() => {});
    }
    updateButton();
    status.textContent = message;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!supported || !sender || pending || preparing) return;
    const prompt = input.value;
    if (!prompt.trim() || [...prompt].length > 1000) {
      status.textContent = "Enter a non-blank prompt up to 1,000 characters.";
      input.focus();
      return;
    }

    let request;
    try {
      request = { id: ++nextId, context: new AudioContext() };
      pending = request;
      updateButton();
      status.textContent = "Generating…";
      request.timer = setTimeout(
        () => finish("No sound received. Prompt kept."),
        requestTimeout,
      );
      await request.context.resume();
      if (pending !== request) return;
      if (!sender(JSON.stringify({ type: "sfx", id: request.id, prompt }))) {
        disconnect();
      }
    } catch {
      if (pending === request) finish("Could not start audio. Prompt kept.");
    }
  });

  async function playClip(request, audio) {
    try {
      const buffer = await request.context.decodeAudioData(audio);
      if (pending !== request) return;
      const source = request.context.createBufferSource();
      source.buffer = buffer;
      source.connect(request.context.destination);
      source.onended = () => {
        if (pending === request) finish("Sound played.");
      };
      request.playing = true;
      setBackgroundMuted(true);
      source.start();
      clearTimeout(request.timer);
      status.textContent = "Playing sound…";
    } catch {
      if (pending === request) finish("Could not play the sound. Prompt kept.");
    }
  }

  function connect(send) {
    sender = send;
    panel.hidden = false;
    updateButton();
    if (!pending) {
      status.textContent = supported
        ? "Describe a short sound."
        : "Audio playback is unavailable.";
    }
  }

  function receive(message) {
    if (!pending || pending.received) return false;
    if (message?.type !== "sfx-error" || message.id !== pending.id)
      return false;
    finish(
      typeof message.message === "string"
        ? message.message
        : "SFX request failed.",
    );
    return true;
  }

  function receivePacket(data) {
    const header = new DataView(data);
    if (!data.byteLength || header.getUint8(0) !== clipTag) return false;
    if (!pending || pending.received || data.byteLength < clipHeaderSize)
      return true;
    if (header.getUint32(1, true) !== pending.id) return true;

    const size = data.byteLength - clipHeaderSize;
    if (!size || size > maxClipSize) {
      finish("Invalid sound clip. Prompt kept.");
    } else {
      pending.received = true;
      void playClip(pending, data.slice(clipHeaderSize));
    }
    return true;
  }

  function disconnect(dispose = false) {
    sender = undefined;
    panel.hidden = true;
    if (pending?.received && !dispose) return;
    finish(
      pending ? "Relay disconnected. Prompt kept." : "Relay disconnected.",
    );
  }

  function setPreparing(value) {
    preparing = value;
    updateButton();
    if (!pending && sender)
      status.textContent = value
        ? "Preparing game sounds…"
        : "Describe a short sound.";
  }

  return { connect, receive, receivePacket, disconnect, setPreparing };
}
