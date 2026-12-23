import { jumpDrive, jumpDuration } from "./jump.js";
import { supernova } from "./storm.js";

const sectors = ["Pelagos", "Lumen Shoal", "Ember Rift"];
export const duration = 90;

const route = ["pelagos", "lumen-shoal", "ember-rift"];

function visit(number, offset) {
  return {
    number,
    name: sectors[(offset + number - 1) % sectors.length],
    remaining: duration,
    photos: 0,
    saving: 0,
  };
}

export function voyage({ jumpPreview = false, stormPreview = false } = {}) {
  let offset = 0;
  let sector = visit(1, offset);
  const first = jumpPreview ? 8 : duration;
  sector.remaining = first;
  const storm = supernova(stormPreview ? 4 : 120);
  let previous,
    elapsed = 0;
  return {
    storm,
    drive: jumpDrive(-1),
    departure: null,
    startAt(scene) {
      offset = Math.max(0, route.indexOf(scene));
      sector.name = visit(sector.number, offset).name;
    },
    get current() {
      return sector;
    },
    // Sample on visibility and streaming transitions as well as draws. Only
    // charge time between samples for which the clock was running.
    update(now, running) {
      if (previous !== undefined) elapsed += Math.max(0, now - previous);
      previous = running ? now : undefined;
      const state = storm.state;
      const time = storm.surveyTimeMs(elapsed);
      const jumping = this.drive.active;
      const before = sector.remaining;
      // The destination has its own full 90 seconds after the optical fade.
      const afterFirst = time - first * 1000;
      const cycle = (duration + jumpDuration) * 1000;
      const leg = afterFirst < 0 ? 0 : 1 + Math.floor(afterFirst / cycle);
      const ageMs = leg ? afterFirst % cycle : -1;
      this.drive = jumpDrive(ageMs / 1000);
      const changed = sector.number !== leg + 1;
      if (changed) {
        this.departure = sector;
        sector = visit(leg + 1, offset);
      }
      sector.remaining = leg
        ? Math.min(duration, (cycle - ageMs) / 1000)
        : -afterFirst / 1000;
      if (storm.state !== state) return storm.state;
      if (storm.active) return;
      if (this.drive.active) return changed ? "jump" : undefined;
      if (jumping || changed) return "next";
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
