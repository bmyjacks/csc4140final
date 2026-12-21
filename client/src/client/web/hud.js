import * as THREE from "three/webgpu";

const HUD_WIDTH = 280;
const HUD_HEIGHT = 128;
const HUD_SCALE = 2;

export function createHud() {
  const canvas = document.createElement("canvas");
  canvas.width = HUD_WIDTH * HUD_SCALE;
  canvas.height = HUD_HEIGHT * HUD_SCALE;
  const text = canvas.getContext("2d");
  text.scale(HUD_SCALE, HUD_SCALE);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(),
    new THREE.MeshBasicMaterial({
      map,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
  );
  mesh.renderOrder = 10;

  function setHud(state, status) {
    text.clearRect(0, 0, HUD_WIDTH, HUD_HEIGHT);
    text.fillStyle = "rgba(12, 17, 26, 0.94)";
    text.fillRect(0, 0, HUD_WIDTH, HUD_HEIGHT);
    text.fillStyle = "#4f637d";
    text.fillRect(0, 0, HUD_WIDTH, 2);
    text.fillRect(0, 38, HUD_WIDTH, 1);
    text.font = "600 12px system-ui, sans-serif";
    text.fillStyle = status === "offline" ? "#ffcd8c" : "#b9c8d9";
    text.textAlign = "left";
    text.fillText(
      { waiting: "WAITING FOR HUD", live: "PLAYER", offline: "HUD OFFLINE" }[
        status
      ],
      16,
      25,
    );
    text.textAlign = "right";
    text.fillStyle = "#f3f5fa";
    text.fillText(`LEVEL ${state?.playerLevel ?? "—"}`, 264, 25, 106);

    for (const [label, y, value, max, fill] of [
      ["HP", 61, state?.hp, state?.maxHp, "#fc7370"],
      ["STAMINA", 99, state?.stamina, state?.maxStamina, "#6bd9ba"],
    ]) {
      text.textAlign = "left";
      text.font = "600 12px system-ui, sans-serif";
      text.fillStyle = "#b9c8d9";
      text.fillText(label, 16, y);
      text.textAlign = "right";
      text.font = "13px ui-monospace, monospace";
      text.fillStyle = "#f3f5fa";
      text.fillText(state ? `${value} / ${max}` : "—", 264, y, 170);
      text.fillStyle = "#333d4d";
      text.fillRect(16, y + 7, 248, 6);
      if (state) {
        text.fillStyle = fill;
        text.fillRect(16, y + 7, (248 * value) / max, 6);
      }
    }
    map.needsUpdate = true;
  }

  function layout(width, height, metersPerPixel) {
    const margin = Math.min(24, width * 0.04, height * 0.04);
    const scale = Math.min(
      1,
      (width - 2 * margin) / HUD_WIDTH,
      (height - 2 * margin) / HUD_HEIGHT,
    );
    mesh.scale.set(
      HUD_WIDTH * scale * metersPerPixel,
      HUD_HEIGHT * scale * metersPerPixel,
      1,
    );
    mesh.position.set(
      (margin - width / 2) * metersPerPixel + mesh.scale.x / 2,
      (height / 2 - margin) * metersPerPixel - mesh.scale.y / 2,
      -1,
    );
  }

  return { mesh, layout, setHud };
}
