// Send only the selected still, without its original bytes, EXIF or journal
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

async function describe(image) {
  const response = await fetch("http://127.0.0.1:8766/captions", {
    method: "POST",
    body: await thumbnail(image),
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(48000),
  });
  if (!response.ok) throw new Error("Analysis unavailable");
  const { caption } = await response.json();
  if (typeof caption !== "string" || !caption.trim() || caption.length > 200)
    throw new Error("Invalid caption");
  return caption;
}

// Only explicit button presses enter this queue. Keep IDs rather than
// full-size images in memory when the player turns a page or closes the book.
export function photoAnalysis(db, refresh, announce, request = describe) {
  const states = new Map();
  let tail = Promise.resolve();
  return {
    state(id) {
      return states.get(id);
    },
    analyze({ id, flight, sequence }) {
      if (states.get(id)?.busy) return;
      const state = { busy: true, label: "Queued…" };
      states.set(id, state);
      refresh();
      tail = tail.then(async () => {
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
          caption = await request(record.image);
          await db.caption(record, caption);
          states.delete(id);
          announce(record, caption);
        } catch {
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
