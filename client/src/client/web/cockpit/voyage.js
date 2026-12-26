import { jumpDrive, jumpDuration } from "./jump.js?v=2";
import { supernova } from "./storm.js";

const sectors = ["Pelagos", "Lumen Shoal", "Ember Rift"];
export const duration = 30;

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
  const visits = sectors.map((_, i) => visit(i + 1, 0));
  let sector = visits[0];
  const first = jumpPreview ? 8 : duration;
  sector.remaining = first;
  const storm = supernova(stormPreview ? 4 : first + jumpDuration + 15);
  const cycle = (duration + jumpDuration) * 1000;
  let deadline = first * 1000;
  let previous,
    cruisingSince,
    extraTravel = 0,
    elapsed = 0;
  return {
    storm,
    visits,
    result: null,
    get finalSector() {
      return sector === visits.at(-1);
    },
    get settling() {
      return sector.remaining === 0 && sector.saving > 0;
    },
    drive: jumpDrive(-1),
    departure: null,
    startAt(scene) {
      const offset = Math.max(0, route.indexOf(scene));
      for (const entry of visits) entry.name = visit(entry.number, offset).name;
    },
    get current() {
      return sector;
    },
    // Sample on visibility and streaming transitions as well as draws. Only
    // charge time between samples for which the clock was running.
    update(now, running, animate = running) {
      if (this.result) return;
      if (previous !== undefined) elapsed += Math.max(0, now - previous);
      if (cruisingSince !== undefined)
        extraTravel += Math.max(0, now - cruisingSince) / 1000;
      previous = running ? now : undefined;
      const state = storm.state;
      // Check the first deadline before a delayed draw can trigger Sector 2's alarm.
      if (
        sector.number === 1 &&
        !stormPreview &&
        elapsed >= deadline + jumpDuration * 1000
      )
        elapsed = deadline;
      let time = storm.surveyTimeMs(elapsed);
      const jumping = this.drive.active;
      const before = sector.remaining;
      if (storm.state === "failed") {
        // A photo taken before the alarm still belongs in the final journal.
        if (sector.saving) return;
        this.result = "supernova";
        return "failed";
      }
      const changed = time >= deadline;
      if (changed) {
        sector.remaining = 0;
        if (sector.saving) {
          // Don't charge save latency to the jump or the next sector.
          elapsed -= time - deadline;
          previous = undefined;
          return;
        }
        if (!sector.photos || this.finalSector) {
          this.result = sector.photos ? "success" : "photos";
          return sector.photos ? "complete" : "failed";
        }
        if (time - deadline >= jumpDuration * 1000) {
          elapsed -= time - deadline;
          time = deadline;
        }
        this.departure = sector;
        sector = visits[sector.number];
        deadline += cycle;
        extraTravel = 0;
      }
      const ageMs = sector.number === 1 ? -1 : time - (deadline - cycle);
      this.drive = jumpDrive(ageMs / 1000, extraTravel);
      cruisingSince =
        animate && !running && this.drive.active ? now : undefined;
      sector.remaining = Math.min(duration, (deadline - time) / 1000);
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
