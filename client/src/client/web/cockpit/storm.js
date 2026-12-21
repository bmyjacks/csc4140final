// The equipment column's display faces the junction (+X in ship space).
export const consolePosition = { x: -6.285, y: 1.582, z: 14 };
export const warningDuration = 20;
const impactEnd = warningDuration + 1.4;
const recoveryEnd = warningDuration + 4.8;

export function canDeploy(position, forward) {
  const dx = consolePosition.x - position.x;
  const dy = consolePosition.y - position.y;
  const dz = consolePosition.z - position.z;
  const range = Math.hypot(dx, dy, dz);
  return (
    dx < 0 &&
    range <= 2.25 &&
    dx * forward.x + dy * forward.y + dz * forward.z > range * 0.8
  );
}

export function supernova(trigger = 120) {
  let deployedAt;
  return {
    age: -trigger,
    get state() {
      if (this.age < 0) return "flight";
      if (this.age < warningDuration) return "warning";
      if (this.age < impactEnd) return "impact";
      if (!this.shielded) return "failed";
      return this.age < recoveryEnd ? "recovery" : "clear";
    },
    get active() {
      return this.state !== "flight" && this.state !== "clear";
    },
    get remaining() {
      return Math.max(0, warningDuration - this.age);
    },
    get shielded() {
      return deployedAt !== undefined;
    },
    get fieldAge() {
      return this.shielded ? this.age - deployedAt : 0;
    },
    deploy(position, forward) {
      if (
        this.state !== "warning" ||
        this.shielded ||
        !canDeploy(position, forward)
      )
        return false;
      deployedAt = this.age;
      return true;
    },
    // Mission time includes jumps. The survey clock excludes the emergency.
    surveyTimeMs(elapsedMs) {
      const ageMs = elapsedMs - trigger * 1000;
      this.age = ageMs / 1000;
      const heldMs = Math.max(0, ageMs);
      return (
        elapsedMs -
        (this.shielded ? Math.min(heldMs, recoveryEnd * 1000) : heldMs)
      );
    },
  };
}

// Guide a floating player through the low hatch openings and around furniture.
export function waypoint({ x, y, z }) {
  if (z < 5.81) {
    if (z < 4.8 && (y > 2.2 || Math.abs(x) > 0.76))
      return [0, 1.6, 4.8, "Line up with aft hatch"];
    return [0, 1.6, 6.6, "Aft hatch"];
  }
  if (x > 2.44) {
    const aisle = 14 + (z >= 14 ? 1.78 : -1.78);
    if (x > 7.78 && Math.abs(z - 14) < 1.57 && y < 1.35)
      return [8.04, 1.6, aisle, "Around table"];
    if (x > 6.22) return [5.85, 1.6, aisle, "Lounge exit"];
    return [1, 1.6, 14, "Central passage"];
  }
  if (x >= -2.44) {
    if (Math.abs(z - 14) > 0.65 || y > 2.2) return [0, 1.6, 14, "Junction"];
    return [-3.4, 1.6, 14, "Equipment Room"];
  }
  if (x < consolePosition.x + 0.4)
    return [-4.9, 1.6, z > 14 ? 15.72 : 12.28, "Front of column"];
  return [
    consolePosition.x,
    consolePosition.y,
    consolePosition.z,
    "Shield console",
  ];
}
