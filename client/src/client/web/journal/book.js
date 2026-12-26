import { photoAnalysis } from "./analysis.js?v=2";

const pad = (n) => String(n).padStart(2, "0");
const date = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
});
const time = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});
function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function spreadStart(index, count) {
  const last = Math.max(0, count - 1);
  return Math.floor(Math.min(last, Math.max(0, index)) / 2) * 2;
}

export function createBook(db, announce, requestCaption) {
  const book = document.querySelector("#journal");
  const zoom = document.querySelector("#enlarged");
  const pages = book.querySelector("#spread");
  const prev = book.querySelector("#prev"),
    next = book.querySelector("#next");
  const count = book.querySelector("#photo-count"),
    status = book.querySelector("#page-status");
  const error = book.querySelector("#book-error");
  const result = book.querySelector("#mission-report");
  const replay = book.querySelector("#restart");
  let finished = false;
  const urls = [];
  const visible = new Map();
  const analysis = photoAnalysis(
    db,
    (id, caption) => {
      if (id !== undefined) visible.get(id)?.(caption);
      else for (const render of visible.values()) render();
    },
    announce,
    requestCaption,
  );
  let ids = [],
    page = 0,
    revision = 0,
    follow = true,
    refreshOnClose = false;
  function release() {
    visible.clear();
    for (const url of urls) URL.revokeObjectURL(url);
    urls.length = 0;
    pages.replaceChildren();
  }
  function enlarge(url, title, id) {
    const photo = zoom.querySelector("img");
    photo.alt = title;
    photo.src = url;
    zoom.querySelector("span").textContent = title;
    const download = zoom.querySelector("a");
    download.href = url;
    download.download = "Survey-" + pad(id) + ".webp";
    zoom.showModal();
  }
  function leaf(record, number) {
    const figure = element("figure");
    if (!record) {
      figure.setAttribute("aria-hidden", "true");
      return figure;
    }
    const url = URL.createObjectURL(record.image);
    urls.push(url);
    const top = element("div", null, "folio");
    top.append(
      element("span", "Entry " + pad(number)),
      element(
        "time",
        date.format(record.capturedAt) + "  " + time.format(record.capturedAt),
      ),
    );
    const print = element("button", null, "print");
    const title = record.name + " · Photo " + pad(number);
    print.setAttribute("aria-label", "Enlarge " + title);
    const photo = new Image();
    photo.src = url;
    photo.alt = record.name + " from the " + record.viewpoint.toLowerCase();
    print.append(photo);
    print.onclick = () => enlarge(url, title, record.id);
    const caption = element("figcaption");
    const detail =
      record.remaining === null
        ? "Preview"
        : "Sector " +
          pad(record.sector) +
          " · " +
          pad(Math.floor(record.remaining / 60)) +
          ":" +
          pad(record.remaining % 60) +
          " left";
    const meta = element("p", null, "view-detail");
    meta.append(element("span", record.viewpoint + " view"), detail);
    const text = element("p", record.caption, "observation");
    text.setAttribute("aria-live", "polite");
    const controls = element("div", null, "analysis-controls");
    const action = element("button");
    const hint = element("span");
    hint.id = `notice-${record.id}`;
    hint.setAttribute("role", "status");
    action.setAttribute("aria-describedby", hint.id);
    action.onclick = () => analysis.analyze(record);
    controls.append(action, hint);
    function render(result) {
      if (result) text.textContent = result;
      text.hidden = !text.textContent;
      const state = analysis.state(record.id);
      action.disabled = !!state?.busy;
      action.textContent =
        state?.label ?? (text.hidden ? "Analyze with Qwen4" : "Analyze again");
      hint.textContent = state?.error
        ? `${state.error} Retry sends a copy to EC2.`
        : state?.busy
          ? "Qwen4 · EC2"
          : "";
    }
    visible.set(record.id, render);
    render();
    caption.append(element("h2", record.name), meta, text, controls);
    const folio = element("div", pad(number), "page-number");
    figure.append(top, print, caption, folio);
    return figure;
  }
  function report(text) {
    error.hidden = !text;
    error.textContent = text;
  }
  async function show(index, refresh = false) {
    const token = ++revision;
    report("");
    try {
      const keys = refresh ? await db.keys() : ids;
      if (token !== revision || !book.open) return;
      const start = spreadStart(index, keys.length);
      const photos = await db.read(keys.slice(start, start + 2));
      if (token !== revision || !book.open) return;
      release();
      ids = keys;
      page = start;
      count.textContent =
        ids.length + (ids.length === 1 ? " entry" : " entries");
      prev.disabled = page === 0;
      next.disabled = page + 2 >= ids.length;
      if (!ids.length) {
        status.textContent = finished ? "No photos" : "No photos yet";
        const guide = element("div", null, "empty-journal");
        guide.append(
          element(
            "h2",
            finished ? "No photos saved" : "Your first observation",
          ),
          element(
            "p",
            finished
              ? "Save at least one photo in each sector to complete the survey."
              : "Face the bridge window or lounge porthole and press F to take a photo.",
          ),
        );
        pages.append(guide, leaf(null));
      } else {
        status.textContent =
          "Spread " +
          pad(page / 2 + 1) +
          " / " +
          pad(Math.ceil(ids.length / 2));
        pages.append(leaf(photos[0], page + 1), leaf(photos[1], page + 2));
      }
    } catch {
      if (token !== revision || !book.open) return;
      status.textContent = "Journal unavailable";
      report(
        "Could not load photos. Check browser storage and reopen the journal.",
      );
    }
  }
  book.querySelector("#close").onclick = () => book.close();
  book.oncancel = (event) => {
    if (finished) event.preventDefault();
  };
  book.onclose = () => {
    if (book.open) return;
    revision++;
    release();
  };
  zoom.querySelector("button").onclick = () => zoom.close();
  zoom.onclick = (e) => {
    if (e.target === zoom || e.target.tagName === "IMG") zoom.close();
  };
  zoom.onclose = () => {
    zoom.querySelector("img").removeAttribute("src");
    zoom.querySelector("a").removeAttribute("href");
    if (refreshOnClose && book.open) show(page, true);
    refreshOnClose = false;
  };
  prev.onclick = () => {
    follow = false;
    show(page - 2);
  };
  next.onclick = () => {
    follow = page + 4 >= ids.length;
    show(page + 2);
  };
  book.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") prev.click();
    if (e.key === "ArrowRight") next.click();
  });
  return {
    get open() {
      return book.open;
    },
    error: report,
    finish({ result: outcome, visits, current }) {
      finished = true;
      if (zoom.open) zoom.close();
      book.classList.add("finished");
      result.hidden = replay.hidden = false;
      result.classList.toggle("failed", outcome !== "success");
      result.querySelector("#outcome").textContent = {
        success: "Mission Successful",
        photos: "Mission Failed — Not Enough Photos",
        supernova: "Mission Failed — Supernova Impact",
      }[outcome];
      result.querySelector("#sector-results").replaceChildren(
        ...visits.map(({ number, name, photos }) => {
          const sector = element("span", name);
          const detail =
            number > current.number
              ? "Not visited"
              : photos
                ? `✓ ${photos} ${photos === 1 ? "photo" : "photos"}`
                : "No photos";
          sector.append(element("small", detail));
          return sector;
        }),
      );
      if (!book.open) book.showModal();
      book.focus();
      follow = true;
      show(Infinity, true);
    },
    async reset() {
      replay.disabled = true;
      try {
        await db.clear();
      } catch {
        report("Could not clear the journal. Try Play Again.");
        return false;
      } finally {
        replay.disabled = false;
      }
      finished = false;
      analysis.reset();
      book.close();
      book.classList.remove("finished");
      result.hidden = replay.hidden = true;
      return true;
    },
    saved(record) {
      analysis.analyze(record);
      if (zoom.open) refreshOnClose = true;
      else if (book.open) show(follow ? Infinity : page, true);
    },
    toggle() {
      if (finished) return;
      if (zoom.open) zoom.close();
      if (book.open) return book.close();
      follow = true;
      count.textContent = "";
      status.textContent = "Loading photos…";
      prev.disabled = next.disabled = true;
      book.showModal();
      show(Infinity, true);
    },
  };
}
