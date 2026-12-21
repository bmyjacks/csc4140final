// Ship coordinates in meters, Y up. The GLB batches furniture by material,
// so use the dimensions from the exploration branch's flight and deck plans.
export const radius = 0.32;

export function compartmentAt({ x, z }) {
  if (z < 5.81) return "Bridge";
  if (x > 2.44) return "Crew Lounge";
  if (x < -2.44) return "Equipment Room";
  return "Central Passage";
}

const obstacles = [];
function block(x, z, width, depth, top = 5.2, bottom = 0, yaw = 0) {
  obstacles.push({
    x,
    z,
    width,
    depth,
    top,
    bottom,
    c: Math.cos(yaw),
    s: Math.sin(yaw),
  });
}

block(0, -5, 12, 0.8); // forward bulkhead and glass
block(0, 5.81, 12, 0.94, 5.2, 2.56); // hatch lintel
block(0, 19.6, 5, 0.44); // sealed end of the corridor
block(0, -4.15, 2.42, 1.23, 1.53);
block(0, -2.49, 0.88, 0.96, 1.7);
block(-0.88, 0.78, 0.8, 0.64, 2.04, 1.04); // ARC-07
for (const s of [-1, 1]) {
  block(s * 5.4, 0.4, 0.5, 11);
  block(s * 2.17, -4.03, 1.88, 0.92, 0.763); // instrument cabinet
  block(s * 2.54, -2.94, 0.92, 1.02, 1.7, 0, s * 1.04);
  block(s * 4.24, -1.49, 3.59, 1.25, 1.96, 0, -s * 1.31);
  block(s * 3.51, 5.81, 4.98, 0.94);
  // Corridor walls on either side of the two facing hatches at Z=14.
  block(s * 2.25, 9.5, 0.62, 6.96);
  block(s * 2.25, 17.31, 0.62, 4.58);
  block(s * 2.44, 14, 1.06, 2.1, 3.48, 2.56);
  for (const edge of [-1, 1]) {
    block(s * 6.23, 14 + edge * 3.6, 7.2, 0.31);
    block(s * 2.63, 14 + edge * 2.31, 0.48, 2.58);
  }
  block(s * 9.83, 14, 0.32, 7.2);
}
// Lounge: sofas, table, galley and planter.
block(9.14, 14, 1.06, 4.12, 1.4);
block(7.29, 11.26, 2.52, 1.06, 1.4);
block(7.06, 14, 1.06, 2.34, 1);
block(5.45, 17.11, 4.3, 0.85, 2.8);
block(3.59, 11.13, 0.88, 0.88, 2.4);
// Equipment room: core, racks and stacked cargo.
block(-7.17, 14, 1.99, 1.99, 3.48);
for (const s of [-1, 1]) {
  block(-7.39, 14 + s * 3.03, 3.8, 0.96, 3.12);
  block(-3.88, 14 + s * 2.63, 1.05, 1.34, 1.38);
}

export function bindDoors(ship) {
  return ["bridge", "lounge", "equipment"].map((id) => {
    const hatch = ship.getObjectByName(`Hatch_${id}`);
    const left = hatch?.getObjectByName(`${id}Left`);
    const right = hatch?.getObjectByName(`${id}Right`);
    if (!left || !right) throw new Error(`Missing ${id} hatch panels.`);
    left.position.x = right.position.x = 0;
    return {
      center: hatch.position,
      left,
      right,
      target: 0,
      fraction: 0,
      along: id === "bridge" ? "x" : "z",
      normal: id === "bridge" ? "z" : "x",
    };
  });
}

export function tickDoors(doors, p, dt) {
  for (const door of doors) {
    const { center, along, normal } = door;
    const side = Math.max(0, Math.abs(p[along] - center[along]) - 0.92);
    const distance = Math.hypot(
      p[normal] - center[normal],
      side,
      Math.max(0, p.y - 2.56),
    );
    // Keep moving toward the last target between the two sensor thresholds.
    if (distance < 2.03) door.target = 1;
    if (distance > 2.36) door.target = 0;
    if (door.target === door.fraction) continue;
    door.fraction = door.target
      ? Math.min(1, door.fraction + dt * 2.4)
      : Math.max(0, door.fraction - dt * 1.6);
    const t = door.fraction;
    const offset = t * t * (3 - 2 * t) * 1.1;
    door.left.position.x = -offset;
    door.right.position.x = offset;
  }
}

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// Remove only the component directed into a surface with outward unit normal n.
function slide(v, nx, ny, nz) {
  const inward = Math.min(0, v.x * nx + v.y * ny + v.z * nz);
  v.x -= inward * nx;
  v.y -= inward * ny;
  v.z -= inward * nz;
}

export function resolveContacts(p, velocity, doors) {
  const bridge = p.z < 5.81;
  const floor = 0.04 + radius;
  const ceiling = (bridge ? 4.78 : 3.2) - radius;
  if (p.y <= floor) velocity.y = Math.max(0, velocity.y);
  if (p.y >= ceiling) velocity.y = Math.min(0, velocity.y);
  p.y = clamp(p.y, floor, ceiling);
  // Sloping shoulders of the bridge and corridor.
  const corridor = Math.abs(p.x) < 2.25 && Math.abs(p.z - 14) > 1.1;
  const limit = bridge ? 7.46 : corridor ? 4.95 : Infinity;
  const overlap = Math.abs(p.x) + p.y + Math.SQRT2 * radius - limit;
  if (overlap > 0) {
    slide(velocity, -Math.sign(p.x) * Math.SQRT1_2, -Math.SQRT1_2, 0);
    p.x -= (Math.sign(p.x) * overlap) / 2;
    p.y -= overlap / 2;
  }
  // Project the sphere out along each contact normal, preserving tangential
  // motion at walls, box corners and rotated furniture.
  for (const b of obstacles) {
    const x = b.c * (p.x - b.x) - b.s * (p.z - b.z);
    const z = b.s * (p.x - b.x) + b.c * (p.z - b.z);
    const dx = x - clamp(x, -b.width / 2, b.width / 2);
    const dz = z - clamp(z, -b.depth / 2, b.depth / 2);
    const dy = p.y - clamp(p.y, b.bottom, b.top);
    const d2 = dx * dx + dz * dz + dy * dy;
    if (d2 >= radius * radius || d2 === 0) continue;
    const d = Math.sqrt(d2);
    const nx = (b.c * dx + b.s * dz) / d;
    const ny = dy / d;
    const nz = (b.c * dz - b.s * dx) / d;
    slide(velocity, nx, ny, nz);
    p.x += nx * (radius - d);
    p.y += ny * (radius - d);
    p.z += nz * (radius - d);
  }
  for (const { center, along, normal, right } of doors) {
    const across = Math.abs(p[along] - center[along]);
    const depth = p[normal] - center[normal];
    if (across > 1.02 || Math.abs(depth) >= radius + 0.16) continue;
    if (across + radius > right.position.x) {
      if (velocity[normal] * depth < 0) velocity[normal] = 0;
      p[normal] = center[normal] + Math.sign(depth) * (radius + 0.16);
    }
  }
}
