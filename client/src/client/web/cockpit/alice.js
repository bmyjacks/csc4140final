// Keep the window centered on wide screens. On narrow screens turn just
// enough toward Alice for her face to stay in the opening shot.
export function bridgeHeading(aspect) {
  return Math.max(0, 0.36 - 0.23 * aspect);
}

export function inReach(player, berth) {
  return (
    Math.hypot(player.x - berth.x, player.y - berth.y, player.z - berth.z) <=
    3.35
  );
}

// ARC-07 is part of the cabin GLB. Its chassis pivot is in ship coordinates.
export function bindAlice(ship, camera, reduced) {
  const body = ship.getObjectByName("ARC-07")?.getObjectByName("Chassis");
  function part(name) {
    const node = body?.getObjectByName(name);
    if (!node) throw new Error(`Missing Alice-01 rig part: ${name}`);
    return node;
  }
  const head = part("Cranium");
  const eyes = [part("PortEye"), part("StarboardEye")];
  const arms = [part("PortArm"), part("StarboardArm")];
  const ring = part("Telemetry_beacon002");
  const core = part("Telemetry_beacon004");
  // The original emissive material is also used by other cabin displays.
  const beacon = ring.material.clone();
  ring.material = core.material = beacon;
  const berth = body.position.clone();
  const point = berth.clone();

  return {
    speaking: false,
    update(dt, now) {
      const t = reduced.matches ? 0 : now / 1000;
      const sway = Math.sin(1.95 * t);
      const talk = this.speaking && !reduced.matches;
      body.position.y = berth.y + 0.031 * sway;

      const dx = camera.position.x - berth.x;
      const dz = camera.position.z - berth.z;
      const range = Math.hypot(dx, dz);
      if (range > 0.001) {
        const delta = Math.atan2(dx, dz) - body.rotation.y;
        const gain = reduced.matches ? 1 : 1 - Math.exp(-4 * dt);
        body.rotation.y += Math.atan2(Math.sin(delta), Math.cos(delta)) * gain;
      }
      const pitch = Math.atan2(
        body.position.y + head.position.y - camera.position.y,
        range,
      );
      head.rotation.x =
        Math.max(-0.85, Math.min(0.85, pitch)) +
        (talk ? 0.052 * Math.sin(10 * t) : 0.023 * sway);
      head.rotation.z = 0.054 * Math.sin(0.94 * t) - 0.035;
      const blink = Math.min(1, 0.08 + Math.abs(((t + 1) % 4.8) - 2.4) * 9);
      for (let i = 0; i < arms.length; i++) {
        const side = i === 0 ? -1 : 1;
        eyes[i].scale.y = blink;
        arms[i].rotation.z =
          side *
          (0.075 + 0.064 * Math.sin(1.95 * t - 0.8) + (talk ? 0.115 : 0));
        arms[i].rotation.x = 0.08 * Math.sin(1.95 * t + side);
      }
      beacon.emissiveIntensity = talk ? 1.45 + 0.85 * Math.sin(12 * t) : 1;
    },
    // Project with the current camera matrix, including the player's roll.
    promptPosition() {
      if (!inReach(camera.position, berth)) return null;
      // Keep the button still while the robot hovers above its berth.
      point.copy(berth).project(camera);
      if (Math.max(Math.abs(point.x), Math.abs(point.y), Math.abs(point.z)) > 1)
        return null;
      const distance = berth.distanceTo(camera.position);
      const offset = (0.46 * camera.projectionMatrix.elements[5]) / distance;
      point.y -= offset;
      return point;
    },
    hit(ray) {
      return (
        inReach(camera.position, berth) &&
        ray.intersectObject(body, true).length > 0
      );
    },
  };
}
