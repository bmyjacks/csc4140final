// Send only a resized still, without its original bytes, EXIF or journal
// metadata. The endpoint is a dedicated SSH forward, never the frames URL.
async function thumbnail(image) {
  const bitmap = await createImageBitmap(image);
  const canvas = document.createElement("canvas");
  try {
    const scale = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas
      .getContext("2d")
      .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error("Cannot resize photo")),
      "image/jpeg",
      0.9,
    );
  });
}

async function describe(image, signal) {
  const response = await fetch("http://127.0.0.1:8766/captions", {
    method: "POST",
    body: await thumbnail(image),
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.any([signal, AbortSignal.timeout(48000)]),
  });
  if (!response.ok) throw new Error("Analysis unavailable");
  const { caption } = await response.json();
  if (typeof caption !== "string" || !caption.trim() || caption.length > 200)
    throw new Error("Invalid caption");
  return caption;
}

// New captures and manual retries share one queue. Keep only photo IDs and
// identity fields while waiting, so bursts don't retain full-size images.
export function photoAnalysis(db, refresh, announce, request = describe) {
  const states = new Map();
  let controller = new AbortController();
  let tail = Promise.resolve();
  return {
    reset() {
      controller.abort();
      controller = new AbortController();
      states.clear();
      tail = Promise.resolve();
    },
    state(id) {
      return states.get(id);
    },
    analyze({ id, flight, sequence }) {
      if (states.get(id)?.busy) return;
      const { signal } = controller;
      const state = { busy: true, label: "Queued…" };
      states.set(id, state);
      refresh();
      tail = tail.then(async () => {
        if (signal.aborted) return;
        state.label = "Analyzing…";
        refresh();
        let caption;
        try {
          const [record] = await db.read([id]);
          if (
            !record ||
            record.flight !== flight ||
            record.sequence !== sequence
          )
            throw new Error("Photo changed");
          if (signal.aborted) return;
          caption = await request(record.image, signal);
          if (signal.aborted) return;
          await db.caption(record, caption);
          if (signal.aborted) return;
          states.delete(id);
          announce(record, caption);
        } catch {
          if (signal.aborted) return;
          states.set(id, {
            busy: false,
            label: "Retry",
            error: caption
              ? "Could not save caption."
              : "Analysis unavailable.",
          });
        }
        refresh(id, states.has(id) ? null : caption);
      });
      return tail;
    },
  };
}
