import * as THREE from 'three';

const START_RADIUS = 1.4;
const STOP_RADIUS = 1.6;

function makeSnowflake() {
  const halfBranch = [
    [0.21, 0.121], [0.34, 0.065], [0.43, 0.072], [0.45, 0.16],
    [0.57, 0.245], [0.63, 0.218], [0.61, 0.175], [0.53, 0.11],
    [0.56, 0.064], [0.65, 0.063], [0.69, 0.139], [0.79, 0.196],
    [0.85, 0.164], [0.83, 0.122], [0.77, 0.062], [0.94, 0.06],
    [1, 0.023], [1, 0],
  ];
  const outline = [
    ...halfBranch.map(([r, y]) => [r, -y]),
    ...halfBranch.slice(0, -1).reverse(),
  ];
  const boundary = [];
  const holes = [];
  const veins = [];

  for (let arm = 0; arm < 6; arm++) {
    const angle = arm * Math.PI / 3;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const turn = ([x, y]) => new THREE.Vector2(x * cos - y * sin, x * sin + y * cos);
    boundary.push(...outline.slice(0, -1).map(turn));
    holes.push([[0.31, 0], [0.43, -0.031], [0.58, 0], [0.43, 0.031]].map(turn));
    for (const side of [-1, 1]) {
      veins.push([[0.45, 0.051], [0.49, 0.105], [0.575, 0.2]]
        .map(([r, d]) => turn([r, d * side])));
      veins.push([[0.65, 0.015], [0.72, 0.125], [0.797, 0.159]]
        .map(([r, d]) => turn([r, d * side])));
    }
  }
  holes.push(Array.from({ length: 6 }, (_, i) => {
    const angle = i * Math.PI / 3;
    return new THREE.Vector2(Math.cos(angle) * 0.105, Math.sin(angle) * 0.105);
  }));

  const shape = new THREE.Shape(boundary);
  shape.closePath();
  for (const points of holes) {
    const hole = new THREE.Path(points);
    hole.closePath();
    shape.holes.push(hole);
  }

  const depth = 0.036;
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelThickness: 0.009, bevelSize: 0.008, bevelSegments: 2,
  });
  geometry.translate(0, 0, -depth / 2);
  const grooveVertices = [];
  for (const trace of veins) {
    for (const z of [-depth / 2 - 0.0005, depth / 2 + 0.0005]) {
      for (let i = 1; i < trace.length; i++) {
        grooveVertices.push(trace[i-1].x, trace[i-1].y, z, trace[i].x, trace[i].y, z);
      }
    }
  }
  const grooves = new THREE.BufferGeometry().setAttribute(
    'position', new THREE.Float32BufferAttribute(grooveVertices, 3)
  );
  const vertices = [];
  for (const contour of [boundary, ...holes]) {
    for (const z of [-depth / 2 - 0.01, depth / 2 + 0.01]) {
      for (let i = 0; i < contour.length; i++) {
        const a = contour[i], b = contour[(i + 1) % contour.length];
        vertices.push(a.x, a.y, z, b.x, b.y, z);
      }
    }
  }
  const engraving = new THREE.BufferGeometry().setAttribute(
    'position', new THREE.Float32BufferAttribute(vertices, 3)
  );
  return { geometry, engraving, grooves };
}

export function makeSnowTree(scene) {
  const tree = new THREE.Group();
  const rotor = new THREE.Group();
  tree.add(rotor);
  scene.add(tree);

  const face = new THREE.MeshStandardMaterial({
    color: 0xb89462, metalness: 0.47, roughness: 0.39, emissive: 0x80613c,
  });
  const edge = new THREE.MeshStandardMaterial({
    color: 0xe7bf85, metalness: 0.60, roughness: 0.30, emissive: 0xad7947,
  });
  const engraving = new THREE.LineBasicMaterial({ color: 0xffdda8, toneMapped: false });
  const veins = new THREE.LineBasicMaterial({ color: 0xc29c68, toneMapped: false });
  const flake = makeSnowflake();

  // A fluted, short stem is visible below the lowest snowflake.
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.035, 0.25, 6), [edge, face]);
  stem.position.y = 0.14;
  rotor.add(stem);

  // Let the bottom tiers overlap into a broad skirt, then taper towards the crown.
  const tiers = [
    [0.32, 0.88], [0.43, 0.94], [0.54, 0.92], [0.66, 0.86],
    [0.78, 0.81], [0.92, 0.76], [1.06, 0.72], [1.20, 0.66],
    [1.34, 0.59], [1.48, 0.54], [1.62, 0.48], [1.76, 0.43],
    [1.90, 0.36], [2.04, 0.29], [2.17, 0.23],
  ];
  for (const [layer, [height, radius]] of tiers.entries()) {
    const tier = new THREE.Group();
    tier.position.y = height;
    tier.rotation.y = layer * Math.PI / 9;
    const mesh = new THREE.Mesh(flake.geometry, [face, edge]);
    // Angle alternating faces so the engravings can be seen from gallery eye level.
    const tilt = layer % 2 === 0 ? 0.42 : -0.34;
    mesh.rotation.x = layer === tiers.length - 1 ? -0.34 : -Math.PI / 2 + tilt;
    mesh.scale.setScalar(radius);
    mesh.add(
      new THREE.LineSegments(flake.engraving, engraving),
      new THREE.LineSegments(flake.grooves, veins),
    );
    tier.add(mesh);
    rotor.add(tier);
  }

  let running = false;
  let speed = 0;
  const restingGold = new THREE.Color(0xe3bf8d);
  const litGold = new THREE.Color(0xffefd6);

  function update(dt, figures, pairPresent) {
    const radius = running ? STOP_RADIUS : START_RADIUS;
    const next = pairPresent && figures.every(({ group }) =>
      Math.hypot(group.position.x, group.position.z) <= radius
    );
    if (next !== running) {
      running = next;
      window.dispatchEvent(new CustomEvent('snowline:motor', { detail: { running } }));
    }

    speed += ((running ? 0.85 : 0) - speed) * (1 - Math.exp(-4 * dt));
    rotor.rotation.y += speed * dt;
    const progress = speed / 0.85;
    engraving.color.copy(restingGold).lerp(litGold, progress);
    veins.color.copy(engraving.color).multiplyScalar(0.78);
    face.emissiveIntensity = 0.26 + progress * 0.48;
    edge.emissiveIntensity = 0.38 + progress * 0.8;
    return running;
  }

  return { update };
}
