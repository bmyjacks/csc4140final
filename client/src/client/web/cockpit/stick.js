import * as T from "three/webgpu";

// A movable fixture, independent of the baked bridge and its UV atlas.
export function flightStick() {
  const base = new T.Group(),
    pivot = new T.Group();
  base.name = "FlightStick";
  base.position.set(0.3, 1.01, -3.94);
  base.add(pivot);
  pivot.position.y = 0.055;
  const metal = (color, metalness = 0.55) =>
    new T.MeshStandardMaterial({ color, roughness: 0.38, metalness });
  const rubber = metal(0x121c27, 0.12),
    steel = metal(0x97afc1),
    graphite = metal(0x394857);
  const ice = new T.MeshBasicMaterial({ color: 0x56e7ff });
  const amber = new T.MeshBasicMaterial({ color: 0xff9844 });
  function part(parent, geo, material, x, y, z) {
    const m = new T.Mesh(geo, material);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }
  const ring = (parent, y, top, bottom, h, m) =>
    part(parent, new T.CylinderGeometry(top, bottom, h, 32), m, 0, y, 0);
  ring(base, -0.034, 0.135, 0.15, 0.14, graphite);
  ring(base, 0.035, 0.134, 0.134, 0.008, ice);
  ring(base, 0.05, 0.111, 0.135, 0.023, steel);
  for (let i = 0; i < 4; i++)
    ring(
      pivot,
      0.02 + i * 0.018,
      0.085 - i * 0.012,
      0.103 - i * 0.012,
      0.019,
      rubber,
    );
  ring(pivot, 0.109, 0.028, 0.028, 0.095, steel);
  ring(pivot, 0.156, 0.057, 0.042, 0.022, graphite);
  ring(pivot, 0.19, 0.038, 0.056, 0.058, rubber);
  for (let i = 0; i < 9; i++)
    ring(pivot, 0.22 + i * 0.011, 0.04, 0.043, 0.011, rubber);
  ring(pivot, 0.328, 0.063, 0.042, 0.053, graphite);
  ring(pivot, 0.355, 0.064, 0.064, 0.009, ice);
  ring(pivot, 0.379, 0.055, 0.066, 0.042, graphite);
  ring(pivot, 0.402, 0.043, 0.054, 0.01, steel);
  ring(pivot, 0.413, 0.03, 0.033, 0.016, rubber);
  part(pivot, new T.SphereGeometry(0.023, 20, 12), amber, -0.032, 0.38, 0.048);
  for (let i = 0; i < 3; i++)
    part(
      pivot,
      new T.BoxGeometry(0.016, 0.005, 0.008),
      ice,
      0.016,
      0.322 - i * 0.011,
      0.048 - i * 0.003,
    );
  return {
    base,
    update(input) {
      pivot.rotation.z = -0.39 * input.x;
      pivot.rotation.x = -0.39 * input.y;
    },
  };
}
