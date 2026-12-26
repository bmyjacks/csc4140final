export const jumpDuration = 3.4;

function smooth(start, end, t) {
  const u = Math.min(1, Math.max(0, (t - start) / (end - start)));
  return u * u * (3 - 2 * u);
}

// Both windows use the same phase and integrated travel, independent of FPS.
export function jumpDrive(age, extraTravel = 0) {
  if (age < 0 || age >= jumpDuration)
    return { active: false, veil: 0, light: 0, speed: 0, distance: 0 };
  const exit = Math.max(0, age - 2.4);
  // Loading extends the cruise without starting the exit or replaying entry.
  age += extraTravel;
  const veil = smooth(0.12, 0.8, age) * (1 - smooth(0.08, 1, exit));
  const speed = smooth(0, 0.76, age) * (1 - smooth(0, 0.88, exit));
  const peak = (x, w) => Math.exp((-x * x) / (w * w));
  const light =
    veil * (0.68 + 0.14 * Math.sin(age * 7)) +
    1.15 * peak(age - 0.82, 0.2) +
    1.46 * peak(exit - 0.18, 0.145) * smooth(0, 0.12, exit);
  function integral(t, width) {
    const u = Math.min(1, t / width);
    return width * u ** 3 * (1 - u / 2) + Math.max(0, t - width);
  }
  const distance = 2 * age + 92 * (integral(age, 0.76) - integral(exit, 0.88));
  return {
    active: true,
    progress: age / jumpDuration,
    veil,
    light,
    speed,
    distance,
  };
}
