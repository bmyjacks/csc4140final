import { resolveContacts } from "./layout.js";

export const maxSpeed = 3.2; // m/s
const thrust = 3.2; // m/s²
const braking = 6.4; // m/s²

export function advance(position, velocity, direction, brake, doors, seconds) {
  const input = Math.hypot(direction.x, direction.y, direction.z);
  const acceleration = !brake && input > 0 ? thrust / input : 0;
  // At maximum speed a substep travels at most 2.5 cm. Resolve contact
  // before advancing again so even a short impact changes the next step.
  const steps = Math.ceil((seconds * maxSpeed) / 0.025);
  if (!steps) return;
  const dt = seconds / steps;
  for (let i = 0; i < steps; i++) {
    const { x, y, z } = velocity;
    let duration = dt;
    if (brake) {
      const speed = Math.hypot(x, y, z);
      if (speed === 0) return;
      // A stop partway through a step leaves the remaining time at rest.
      duration = Math.min(dt, speed / braking);
      const scale = Math.max(0, 1 - (braking * dt) / speed);
      velocity.x = x * scale;
      velocity.y = y * scale;
      velocity.z = z * scale;
    } else if (acceleration) {
      velocity.x += direction.x * acceleration * dt;
      velocity.y += direction.y * acceleration * dt;
      velocity.z += direction.z * acceleration * dt;
      const speed = Math.hypot(velocity.x, velocity.y, velocity.z);
      if (speed > maxSpeed) {
        const scale = maxSpeed / speed;
        velocity.x *= scale;
        velocity.y *= scale;
        velocity.z *= scale;
      }
    } else if (x === 0 && y === 0 && z === 0) {
      return;
    }
    // Average velocity gives the constant-acceleration displacement.
    position.x += (x + velocity.x) * 0.5 * duration;
    position.y += (y + velocity.y) * 0.5 * duration;
    position.z += (z + velocity.z) * 0.5 * duration;
    resolveContacts(position, velocity, doors);
  }
}
