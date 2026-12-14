/**
 * 3D Workbench Model — Tartlet
 * A tactile walnut-and-anodized-metal desktop step-sequencer & mini-notation
 * synthesizer with miniature piano keys, a 4x4 illuminated pad grid with a
 * live rhythmic playhead, knurled brass filter knobs, and pulsing acoustic rings.
 */
export default function createModel(THREE, opts = {}) {
  const accent = opts.accent ?? 0xf472b6;
  const group = new THREE.Group();
  group.name = 'TartletModel';

  const chassisMat = new THREE.MeshStandardMaterial({
    color: 0x1d2332,
    metalness: 0.6,
    roughness: 0.34,
  });
  const walnutMat = new THREE.MeshStandardMaterial({
    color: 0x6b3e26,
    metalness: 0.08,
    roughness: 0.62,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd9a74a,
    metalness: 0.86,
    roughness: 0.22,
  });
  const whiteKeyMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.3,
  });
  const blackKeyMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.35,
  });

  // Sloped synth body + walnut side cheeks
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.2, 0.82), chassisMat);
  body.position.set(0, 0.1, 0);
  group.add(body);

  const cheekGeo = new THREE.BoxGeometry(0.06, 0.24, 0.86);
  const cheekL = new THREE.Mesh(cheekGeo, walnutMat);
  cheekL.position.set(-0.54, 0.12, 0);
  group.add(cheekL);
  const cheekR = new THREE.Mesh(cheekGeo, walnutMat);
  cheekR.position.set(0.54, 0.12, 0);
  group.add(cheekR);

  // Sloped control deck
  const deck = new THREE.Group();
  deck.position.set(0, 0.22, 0);
  deck.rotation.x = 0.22;
  group.add(deck);

  // 4 knurled brass rotary knobs along top back row
  const knobs = [];
  for (let i = 0; i < 4; i++) {
    const k = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 0.075, 16), brassMat);
    k.position.set(-0.33 + i * 0.22, 0.04, -0.28);
    deck.add(k);
    knobs.push(k);
  }

  // 2x8 illuminated step-sequencer pad matrix
  const pads = [];
  const padGeo = new THREE.BoxGeometry(0.095, 0.032, 0.095);
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 8; col++) {
      const mat = new THREE.MeshStandardMaterial({
        color: row === 0 ? accent : 0x38bdf8,
        emissive: row === 0 ? accent : 0x38bdf8,
        emissiveIntensity: 0.2,
        roughness: 0.25,
      });
      const pad = new THREE.Mesh(padGeo, mat);
      pad.position.set(-0.42 + col * 0.12, 0.02, -0.1 + row * 0.125);
      pad.userData.col = col;
      pad.userData.row = row;
      deck.add(pad);
      pads.push(pad);
    }
  }

  // Miniature front piano keyboard (10 white keys + black sharps)
  const wKeyGeo = new THREE.BoxGeometry(0.084, 0.045, 0.22);
  for (let i = 0; i < 10; i++) {
    const wk = new THREE.Mesh(wKeyGeo, whiteKeyMat);
    wk.position.set(-0.43 + i * 0.095, 0.02, 0.24);
    deck.add(wk);
  }
  const bKeyGeo = new THREE.BoxGeometry(0.052, 0.06, 0.13);
  for (const idx of [0, 1, 3, 4, 5, 7, 8]) {
    const bk = new THREE.Mesh(bKeyGeo, blackKeyMat);
    bk.position.set(-0.382 + idx * 0.095, 0.042, 0.2);
    deck.add(bk);
  }

  // Pulsing acoustic wave rings rising behind the synth
  const waveGroup = new THREE.Group();
  waveGroup.position.set(0, 0.56, -0.26);
  group.add(waveGroup);

  const rings = [];
  for (let i = 0; i < 3; i++) {
    const rMat = new THREE.MeshStandardMaterial({
      color: i === 1 ? 0x38bdf8 : accent,
      emissive: i === 1 ? 0x38bdf8 : accent,
      emissiveIntensity: 0.7,
      transparent: true,
      opacity: 0.85 - i * 0.2,
      roughness: 0.2,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.14 + i * 0.09, 0.013, 10, 32), rMat);
    waveGroup.add(ring);
    rings.push(ring);
  }

  return {
    group,
    animate(t, _dt, state = {}) {
      const speed = state.hovered || state.selected ? 2.0 : 1.0;
      const stepIdx = Math.floor(t * 4.5 * speed) % 8;

      for (const pad of pads) {
        const active = pad.userData.col === stepIdx;
        const beatPattern =
          (pad.userData.row === 0 && pad.userData.col % 2 === 0) ||
          (pad.userData.row === 1 && (pad.userData.col === 1 || pad.userData.col === 5));
        pad.material.emissiveIntensity = active ? 1.35 : beatPattern ? 0.45 : 0.12;
        pad.position.y = active ? 0.032 : 0.02;
      }

      for (let i = 0; i < knobs.length; i++) {
        knobs[i].rotation.y = Math.sin(t * (0.8 + i * 0.2) * speed) * 0.9;
      }

      for (let i = 0; i < rings.length; i++) {
        const s = 0.9 + 0.18 * Math.sin(t * 3.2 * speed - i * 0.9);
        rings[i].scale.setScalar(s);
        rings[i].rotation.z = t * (i % 2 === 0 ? 0.5 : -0.4) * speed;
      }
    },
  };
}
