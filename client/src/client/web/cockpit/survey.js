import { archive } from "../journal/archive.js?v=p4";
import { createBook } from "../journal/book.js?v=p4";

export function exposure(sector, viewpoint, flight, sequence) {
  return {
    flight,
    sequence,
    capturedAt: Date.now(),
    sector: sector.number,
    name: sector.name,
    remaining: Math.ceil(sector.remaining),
    viewpoint,
  };
}

function encode(copy) {
  return new Promise((resolve, reject) => {
    copy.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error("Image encoding failed")),
      "image/webp",
      0.94,
    );
  });
}

// Commit in shutter order, even when consecutive frames have different sizes.
export function captureQueue(save, done, fail) {
  let tail = Promise.resolve(),
    count = 0;
  return {
    get count() {
      return count;
    },
    enqueue(shot, encodePhoto) {
      count++;
      shot.sector.saving++;
      tail = tail.then(async () => {
        try {
          const image = await encodePhoto();
          shot.record.id = await save({ ...shot.record, image });
        } catch (error) {
          fail(error);
          return;
        } finally {
          count--;
          shot.sector.saving--;
        }
        shot.sector.photos++;
        done(shot.record);
      });
      return tail;
    },
  };
}

export function survey(notify, announce) {
  const db = archive();
  const book = createBook(db, (record, caption) => {
    if (record.flight === flight) announce(record, caption);
  });
  db.start().catch(() => book.error("Could not start a fresh journal."));
  const flightId = () =>
    crypto.randomUUID?.() ??
    crypto.getRandomValues(new Uint32Array(4)).join("-");
  let flight = flightId();
  let sequence = 0;
  function fail(error) {
    const text =
      error?.name === "QuotaExceededError"
        ? "Storage full. Free up space and try again."
        : "Photo not saved. Check browser storage and try again.";
    book.error(text);
    notify(text);
  }
  const queue = captureQueue(
    db.save,
    (record) => {
      notify(`Photo saved · ${record.name}`);
      book.saved(record);
    },
    fail,
  );
  return {
    get open() {
      return book.open;
    },
    toggle: book.toggle,
    finish: book.finish,
    async restart() {
      if (!(await book.reset())) return false;
      flight = flightId();
      sequence = 0;
      return true;
    },
    // Copy immediately after render(), before WebGPU presents the canvas.
    capture(canvas, sector, viewpoint) {
      if (queue.count >= 4)
        return notify("Saving photos. Try again in a moment.");
      try {
        const copy = document.createElement("canvas");
        copy.width = canvas.width;
        copy.height = canvas.height;
        copy.getContext("2d").drawImage(canvas, 0, 0);
        const record = exposure(sector, viewpoint, flight, ++sequence);
        queue.enqueue({ sector, record }, () => encode(copy));
      } catch (error) {
        fail(error);
      }
    },
  };
}
