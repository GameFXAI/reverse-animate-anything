import * as THREE from "three";
import { zipSync } from "three/addons/libs/fflate.module.js";

const ANGLES = [
  ["front", 0, 0],
  ["left", -Math.PI / 2, 0],
  ["right", Math.PI / 2, 0],
  ["back", Math.PI, 0],
  ["top", 0, Math.PI / 2],
  ["three-quarter", -Math.PI / 5, Math.PI / 8],
];

export async function exportReferenceViews({ host, stage, source, target, yaw = 0 }) {
  const { renderer, scene } = host;
  const size = renderer.getSize(new THREE.Vector2());
  const ratio = renderer.getPixelRatio();
  const background = scene.background;
  const hidden = [...new Set([...scene.children.filter(object => object !== stage && !object.isLight), target].filter(Boolean))];
  const visibility = hidden.map(object => object.visible);
  const point = new THREE.Vector3();
  const vertices = [];
  const pictures = [];

  try {
    hidden.forEach(object => { object.visible = false; });
    scene.background = new THREE.Color(0xe6e4df);
    stage.updateMatrixWorld(true);
    for (const mesh of source.meshes) {
      if (!mesh.visible) continue;
      const positions = mesh.geometry.getAttribute("position");
      for (let i = 0; i < positions.count; i++) {
        mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld);
        vertices.push(point.clone());
      }
    }
    if (!vertices.length) throw new Error("The source model has no visible vertices.");

    const worldBounds = new THREE.Box3().setFromPoints(vertices);
    const center = worldBounds.getCenter(new THREE.Vector3());
    const distance = Math.max(1, worldBounds.getSize(point).length()) * 2;
    const lens = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, distance * 3);
    const bounds = new THREE.Box3();
    renderer.setPixelRatio(1);
    for (const [name, azimuth, pitch] of ANGLES) {
      const heading = yaw + azimuth;
      lens.position.set(Math.sin(heading) * Math.cos(pitch), Math.sin(pitch), Math.cos(heading) * Math.cos(pitch))
        .multiplyScalar(distance).add(center);
      if (name === "top") lens.up.set(Math.sin(yaw), 0, Math.cos(yaw));
      else lens.up.set(0, 1, 0);
      lens.lookAt(center);
      lens.updateMatrixWorld(true);
      bounds.makeEmpty();
      for (const vertex of vertices) bounds.expandByPoint(point.copy(vertex).applyMatrix4(lens.matrixWorldInverse));
      const margin = Math.max(bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y) * 0.026;
      lens.left = bounds.min.x - margin;
      lens.right = bounds.max.x + margin;
      lens.bottom = bounds.min.y - margin;
      lens.top = bounds.max.y + margin;
      lens.updateProjectionMatrix();
      const width = lens.right - lens.left;
      const height = lens.top - lens.bottom;
      const pixelsPerUnit = 1600 / Math.max(width, height);
      renderer.setSize(Math.round(width * pixelsPerUnit), Math.round(height * pixelsPerUnit), false);
      renderer.clear();
      renderer.render(scene, lens);
      pictures.push([name, new Promise(resolve => renderer.domElement.toBlob(resolve, "image/png"))]);
    }
  } finally {
    scene.background = background;
    hidden.forEach((object, i) => { object.visible = visibility[i]; });
    renderer.setPixelRatio(ratio);
    renderer.setSize(size.x, size.y, false);
  }

  const files = await Promise.all(pictures.map(async ([name, pending]) => {
    const png = await pending;
    if (!png) throw new Error(`Could not encode the ${name} reference.`);
    return [`${name}.png`, new Uint8Array(await png.arrayBuffer())];
  }));
  const archive = zipSync(Object.fromEntries(files), { level: 0 });
  const url = URL.createObjectURL(new Blob([archive], { type: "application/zip" }));
  const download = document.createElement("a");
  download.href = url;
  download.download = `${source.id}-source-views.zip`;
  download.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
