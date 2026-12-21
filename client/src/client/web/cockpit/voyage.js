const sectors = ["Pelagos", "Lumen Shoal", "Ember Rift"];
export const duration = 90;

function visit(number) {
  return {
    number,
    name: sectors[(number - 1) % sectors.length],
    remaining: duration,
    photos: 0,
    saving: 0,
  };
}

export function voyage() {
  let sector = visit(1);
  let previous;
  return {
    get current() {
      return sector;
    },
    // Sample on visibility and streaming transitions as well as draws. Only
    // charge time between samples for which the clock was running.
    update(now, running) {
      const seconds =
        previous === undefined ? 0 : Math.max(0, now - previous) / 1000;
      previous = running ? now : undefined;
      const before = sector.remaining;
      sector.remaining -= seconds;
      if (sector.remaining <= 0) {
        const overrun = -sector.remaining;
        sector = visit(sector.number + 1 + Math.floor(overrun / duration));
        sector.remaining -= overrun % duration;
        return "next";
      }
      if (before > 5 && sector.remaining <= 5) return "countdown";
      if (
        before > 15 &&
        sector.remaining <= 15 &&
        !sector.photos &&
        !sector.saving
      )
        return "remind";
    },
  };
}

export function clockText(seconds) {
  const s = Math.ceil(seconds);
  return (
    String(Math.floor(s / 60)).padStart(2, "0") +
    ":" +
    String(s % 60).padStart(2, "0")
  );
}
