const opusConfig = { codec: "opus", sampleRate: 48000, numberOfChannels: 2 };
const audioTag = 2;
const headerSize = 9;
const packetDuration = 20000; // µs
const bufferAhead = 0.06; // seconds
const maxBufferAhead = 0.2;

export function createRelayAudio(panel) {
  const button = panel.querySelector("button");
  const status = panel.querySelector("[role=status]");
  const bitrate = panel.querySelector("#audio-bitrate");
  const supported =
    typeof AudioDecoder !== "undefined" && typeof AudioContext !== "undefined";
  let sender;
  let context;
  let stream;
  let nextId = 0;
  let backgroundMuted = false;

  function updatePlaybackStatus() {
    const message = backgroundMuted ? "Paused for SFX." : "Playing";
    if (status.textContent !== message) status.textContent = message;
  }

  function setBackgroundMuted(muted) {
    backgroundMuted = muted;
    if (!stream) return;
    stream.gain.gain.value = muted ? 0 : 1;
    if (stream.playAt) updatePlaybackStatus();
  }

  function updateButton() {
    button.disabled = !supported || (!sender && !context);
    button.textContent = context ? "Stop sound" : "Play sound";
  }

  function clearStream() {
    if (stream) {
      if (stream.decoder.state !== "closed") stream.decoder.close();
      stream.gain.disconnect();
      stream = undefined;
    }
    bitrate.textContent = "0.0 Kbps";
  }

  function stop(message) {
    if (stream) sender?.(JSON.stringify({ type: "audio", enabled: false }));
    clearStream();
    const current = context;
    context = undefined;
    if (current) void current.close().catch(() => {});
    updateButton();
    status.textContent = message;
  }

  function start() {
    if (!sender || context?.state !== "running" || stream) return;
    const audio = {
      id: ++nextId,
      gain: context.createGain(),
      playAt: 0,
      bytes: 0,
      lastPacketAt: performance.now(),
    };
    audio.gain.gain.value = backgroundMuted ? 0 : 1;
    audio.gain.connect(context.destination);
    audio.decoder = new AudioDecoder({
      output(samples) {
        try {
          if (stream !== audio) return;
          const now = context.currentTime;
          if (audio.playAt < now + 0.005) audio.playAt = now + bufferAhead;
          if (audio.playAt > now + maxBufferAhead) return;
          const buffer = context.createBuffer(
            samples.numberOfChannels,
            samples.numberOfFrames,
            samples.sampleRate,
          );
          for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
            samples.copyTo(buffer.getChannelData(channel), {
              planeIndex: channel,
              format: "f32-planar",
            });
          }
          const source = context.createBufferSource();
          source.buffer = buffer;
          source.connect(audio.gain);
          source.start(audio.playAt);
          audio.playAt += buffer.duration;
          updatePlaybackStatus();
        } finally {
          samples.close();
        }
      },
      error() {
        if (stream === audio) stop("Opus playback is unavailable.");
      },
    });
    stream = audio;
    try {
      audio.decoder.configure(opusConfig);
    } catch {
      stop("Opus playback is unavailable.");
      return;
    }
    if (
      sender(JSON.stringify({ type: "audio", id: audio.id, enabled: true }))
    ) {
      status.textContent = "Buffering…";
    } else {
      disconnect();
    }
  }

  button.addEventListener("click", async () => {
    if (context) {
      stop(sender ? "Sound off." : "Relay disconnected.");
      return;
    }
    let current;
    try {
      current = new AudioContext();
      context = current;
      updateButton();
      status.textContent = "Starting sound…";
      await current.resume();
      if (context === current) start();
    } catch {
      if (context === current) stop("Could not start audio playback.");
    }
  });

  function receive(data, send) {
    if (data === "clock-audio-v1") {
      sender = send;
      panel.hidden = false;
      updateButton();
      status.textContent = supported
        ? "Sound off."
        : "Opus playback is unavailable.";
      start();
      return true;
    }
    if (!stream) return false;
    let message;
    try {
      message = JSON.parse(data);
    } catch {
      return false;
    }
    if (message?.type !== "audio-error" || message.id !== stream.id)
      return false;
    stop("The relay could not encode Opus.");
    return true;
  }

  function receivePacket(data) {
    const header = new DataView(data);
    if (!data.byteLength || header.getUint8(0) !== audioTag) return false;
    if (
      stream &&
      data.byteLength > headerSize &&
      header.getUint32(1, true) === stream.id
    ) {
      stream.lastPacketAt = performance.now();
      stream.bytes += data.byteLength - headerSize;
      if (
        stream.decoder.state === "configured" &&
        stream.decoder.decodeQueueSize < 8
      ) {
        try {
          stream.decoder.decode(
            new EncodedAudioChunk({
              type: "key",
              timestamp: header.getUint32(5, true) * packetDuration,
              duration: packetDuration,
              data: new Uint8Array(data, headerSize),
            }),
          );
        } catch {
          stop("Opus playback failed.");
        }
      }
    }
    return true;
  }

  function sample(now, elapsed) {
    if (!stream) return;
    if (now - stream.lastPacketAt > 5000) {
      stop("No audio received from the relay.");
      return;
    }
    const value = `${((8 * stream.bytes) / elapsed).toFixed(1)} Kbps`;
    if (bitrate.textContent !== value) bitrate.textContent = value;
    stream.bytes = 0;
  }

  function disconnect(dispose = false) {
    sender = undefined;
    if (dispose) {
      stop("Sound unavailable.");
      return;
    }
    clearStream();
    updateButton();
    status.textContent = "Relay disconnected.";
  }

  return { receive, receivePacket, sample, disconnect, setBackgroundMuted };
}
