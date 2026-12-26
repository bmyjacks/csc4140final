import { resolveContacts } from "./layout.js?v=walk";

export const maxSpeed = 3.2; // m/s
export const eyeHeight = 1.81;

export function advance(
  position,
  velocity,
  direction,
  doors,
  seconds,
  yaw = 0,
) {
  // Only heading affects walking, even when looking straight up or down.
  const { x, z } = direction;
  const length = Math.hypot(x, z);
  const speed = length ? maxSpeed / length : 0;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  position.y = eyeHeight;
  velocity.y = 0;
  velocity.x = (c * x + s * z) * speed;
  velocity.z = (c * z - s * x) * speed;
  if (!length || seconds <= 0) return;

  // Resolve contacts at most 2.5 cm apart to catch thin, rotated obstacles.
  const steps = Math.ceil((seconds * maxSpeed) / 0.025);
  const dt = seconds / steps;
  for (let i = 0; i < steps; i++) {
    position.x += velocity.x * dt;
    position.z += velocity.z * dt;
    resolveContacts(position, velocity, doors);
  }
}
