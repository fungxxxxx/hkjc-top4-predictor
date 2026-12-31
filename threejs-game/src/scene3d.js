import {
  Scene,
  PerspectiveCamera,
  WebGLRenderer,
  Color,
  FogExp2,
  AmbientLight,
  DirectionalLight,
  HemisphereLight,
  PointLight,
  Group,
  Mesh,
  BoxGeometry,
  CylinderGeometry,
  SphereGeometry,
  PlaneGeometry,
  RingGeometry,
  ConeGeometry,
  TorusGeometry,
  MeshStandardMaterial,
  MeshBasicMaterial,
  CanvasTexture,
  Sprite,
  SpriteMaterial,
  BufferGeometry,
  Float32BufferAttribute,
  Points,
  PointsMaterial,
  Raycaster,
  Vector2,
  Vector3,
  DoubleSide,
  RepeatWrapping,
  SRGBColorSpace
} from "three";

// Vibrant HKJC Jockey Silk palettes (body, sleeve/trim, cap)
const SILK_PALETTES = [
  { body: "#e11d48", trim: "#fde047", cap: "#e11d48" }, // #1 Crimson & Gold
  { body: "#2563eb", trim: "#ffffff", cap: "#1d4ed8" }, // #2 Royal Blue
  { body: "#16a34a", trim: "#fef08a", cap: "#15803d" }, // #3 Emerald
  { body: "#f59e0b", trim: "#111827", cap: "#d97706" }, // #4 Amber & Black
  { body: "#ec4899", trim: "#ffffff", cap: "#db2777" }, // #5 Hot Pink
  { body: "#06b6d4", trim: "#0f172a", cap: "#0891b2" }, // #6 Cyan
  { body: "#f97316", trim: "#ffffff", cap: "#ea580c" }, // #7 Orange
  { body: "#84cc16", trim: "#1e293b", cap: "#65a30d" }, // #8 Lime
  { body: "#facc15", trim: "#b91c1c", cap: "#eab308" }, // #9 Gold & Red
  { body: "#ffffff", trim: "#dc2626", cap: "#dc2626" }, // #10 White & Red
  { body: "#14b8a6", trim: "#fef08a", cap: "#0d9488" }, // #11 Teal
  { body: "#e2e8f0", trim: "#2563eb", cap: "#2563eb" }  // #12 Silver & Blue
];

const COAT_COLORS = [
  0x5c3317, 0x7b3f00, 0x3b2314, 0x8b4513, 0x4a2c16, 0x6b3e26,
  0x2b1d14, 0x8e542a, 0x4e2a12, 0x704224, 0x9ca3af, 0x3d2415
];

// Oval track geometry (Happy Valley night circuit — clockwise!)
// Track coordinate param s in [0, TOTAL_LEN]:
// Home straight along x = +RADIUS from z = +HALF_STR -> -HALF_STR (Finish at z = -HALF_STR + 18)
const HALF_STR = 68;     // Straight length = 136m in 3D units
const BASE_R = 46;       // Inner-rail radius of turns
const TRACK_W = 19;      // Wide enough for 12 horses + passing room
const STR_LEN = HALF_STR * 2;
const TURN_LEN = Math.PI * BASE_R;
const LAP_LEN = STR_LEN * 2 + TURN_LEN * 2;

export function sampleOvalPoint(s, laneOffset = 0) {
  // laneOffset: 0 = near inner rail, TRACK_W = outer rail
  // Clockwise loop viewed from above (+Y):
  // Segment 0: Home straight (x = +(BASE_R + lane), z from +HALF_STR to -HALF_STR) -> heading (0, 0, -1)
  // Segment 1: Top bend (center (0, -HALF_STR), angle from 0 to -PI) -> clockwise!
  // Segment 2: Back straight (x = -(BASE_R + lane), z from -HALF_STR to +HALF_STR) -> heading (0, 0, +1)
  // Segment 3: Home bend (center (0, +HALF_STR), angle from PI to 0) -> clockwise into home straight!
  let d = ((s % LAP_LEN) + LAP_LEN) % LAP_LEN;
  const r = BASE_R + 1.5 + laneOffset;

  if (d < STR_LEN) {
    const t = d / STR_LEN;
    return {
      x: r,
      z: HALF_STR - t * STR_LEN,
      yaw: Math.PI // facing -Z
    };
  }
  d -= STR_LEN;
  if (d < TURN_LEN) {
    const theta = -(d / TURN_LEN) * Math.PI; // 0 -> -PI
    return {
      x: Math.cos(theta) * r,
      z: -HALF_STR + Math.sin(theta) * r,
      yaw: Math.PI - theta
    };
  }
  d -= TURN_LEN;
  if (d < STR_LEN) {
    const t = d / STR_LEN;
    return {
      x: -r,
      z: -HALF_STR + t * STR_LEN,
      yaw: 0 // facing +Z
    };
  }
  d -= STR_LEN;
  const theta = Math.PI - (d / TURN_LEN) * Math.PI; // PI -> 0
  return {
    x: Math.cos(theta) * r,
    z: HALF_STR + Math.sin(theta) * r,
    yaw: Math.PI - theta
  };
}

function makeNumberTexture(num, bgColor, textColor = "#ffffff", border = "#ffffff") {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.roundRect(10, 10, 108, 108, 22);
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = border;
  ctx.stroke();
  ctx.fillStyle = textColor;
  ctx.font = "bold 68px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(num), 64, 68);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function makeSkyscraperTexture(tint) {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, 128, 256);
  for (let y = 10; y < 248; y += 14) {
    for (let x = 8; x < 120; x += 14) {
      const lit = Math.random();
      if (lit > 0.42) {
        ctx.fillStyle = lit > 0.85 ? "#fef08a" : lit > 0.65 ? "#bae6fd" : "#fde68a";
        ctx.globalAlpha = 0.45 + Math.random() * 0.55;
        ctx.fillRect(x, y, 8, 8);
      }
    }
  }
  ctx.globalAlpha = 1;
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function makeTurfTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#1f6f3b";
  ctx.fillRect(0, 0, 256, 256);
  // Mowed grass stripes
  ctx.fillStyle = "#257d43";
  for (let y = 0; y < 256; y += 32) {
    ctx.fillRect(0, y, 256, 16);
  }
  // Subtle grass grain
  for (let i = 0; i < 600; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.06)";
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 3, 3);
  }
  const tex = new CanvasTexture(c);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(22, 22);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function makeBoardTexture(line1, line2, line3 = "") {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 192;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#09131f";
  ctx.fillRect(0, 0, 512, 192);
  ctx.strokeStyle = "#f59e0b";
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, 500, 180);

  ctx.fillStyle = "#facc15";
  ctx.font = "bold 32px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(line1, 256, 56);

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 38px system-ui, sans-serif";
  ctx.fillText(line2, 256, 114);

  if (line3) {
    ctx.fillStyle = "#38bdf8";
    ctx.font = "bold 24px monospace";
    ctx.fillText(line3, 256, 158);
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

const _emojiTexCache = {};
function makeEmojiTexture(emoji) {
  if (_emojiTexCache[emoji]) return _emojiTexCache[emoji];
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  ctx.font = "92px 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(emoji, 64, 68);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  _emojiTexCache[emoji] = tex;
  return tex;
}

function createChibiJockeyMesh(silk) {
  const jockeyGroup = new Group();
  const silkMat = new MeshStandardMaterial({ color: silk.body, roughness: 0.42 });
  const trimMat = new MeshStandardMaterial({ color: silk.trim, roughness: 0.4 });
  const capMat = new MeshStandardMaterial({ color: silk.cap, roughness: 0.35 });
  const pantsMat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.65 });
  const skinMat = new MeshStandardMaterial({ color: 0xffd5a8, roughness: 0.55 });
  const blushMat = new MeshBasicMaterial({ color: 0xff7da8, transparent: true, opacity: 0.65 });
  const eyeMat = new MeshBasicMaterial({ color: 0x111827 });

  // Plump mini torso
  const jTorso = new Mesh(new SphereGeometry(0.32, 12, 10), silkMat);
  jTorso.scale.set(0.95, 1.05, 1.0);
  jTorso.position.set(0, 0.34, 0.08);
  jockeyGroup.add(jTorso);

  // Cute belt/sash
  const sash = new Mesh(new TorusGeometry(0.28, 0.055, 6, 14), trimMat);
  sash.rotation.x = Math.PI / 2;
  sash.position.set(0, 0.33, 0.08);
  jockeyGroup.add(sash);

  // Big cute chibi head
  const jHead = new Mesh(new SphereGeometry(0.3, 14, 12), skinMat);
  jHead.position.set(0, 0.78, 0.22);
  jockeyGroup.add(jHead);

  // Cute eyes
  [-0.1, 0.1].forEach(ex => {
    const eye = new Mesh(new SphereGeometry(0.042, 8, 8), eyeMat);
    eye.position.set(ex, 0.79, 0.49);
    jockeyGroup.add(eye);
    const cheek = new Mesh(new SphereGeometry(0.05, 8, 8), blushMat);
    cheek.position.set(ex * 1.6, 0.72, 0.44);
    jockeyGroup.add(cheek);
  });

  // Oversized racing helmet + visor
  const jHelmet = new Mesh(new SphereGeometry(0.33, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), capMat);
  jHelmet.position.set(0, 0.83, 0.21);
  jockeyGroup.add(jHelmet);
  const visor = new Mesh(new BoxGeometry(0.36, 0.06, 0.22), trimMat);
  visor.position.set(0, 0.87, 0.48);
  visor.rotation.x = 0.2;
  jockeyGroup.add(visor);

  // Cute arms (wave wildly when falling!)
  const arms = [];
  [-0.36, 0.36].forEach(ax => {
    const arm = new Mesh(new CylinderGeometry(0.075, 0.07, 0.38, 8), silkMat);
    arm.position.set(ax, 0.44, 0.18);
    arm.rotation.z = ax < 0 ? 0.55 : -0.55;
    arm.rotation.x = 0.6;
    jockeyGroup.add(arm);
    arms.push(arm);
  });

  // Cute stubby legs
  const legs = [];
  [-0.22, 0.22].forEach(lx => {
    const leg = new Mesh(new CylinderGeometry(0.09, 0.08, 0.38, 8), pantsMat);
    leg.position.set(lx, 0.06, 0.04);
    leg.rotation.x = -0.35;
    jockeyGroup.add(leg);
    legs.push(leg);
  });

  jockeyGroup.userData = { arms, legs };
  return jockeyGroup;
}

function createTrashMesh(kind) {
  const g = new Group();
  if (kind === "banana") {
    const peelMat = new MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 });
    for (let i = 0; i < 3; i++) {
      const petal = new Mesh(new BoxGeometry(0.16, 0.08, 0.46), peelMat);
      petal.rotation.y = (i * Math.PI * 2) / 3;
      petal.position.set(Math.sin((i * Math.PI * 2) / 3) * 0.16, 0.06, Math.cos((i * Math.PI * 2) / 3) * 0.16);
      petal.rotation.x = 0.35;
      g.add(petal);
    }
  } else if (kind === "can") {
    const can = new Mesh(
      new CylinderGeometry(0.18, 0.18, 0.48, 10),
      new MeshStandardMaterial({ color: 0xef4444, metalness: 0.5, roughness: 0.3 })
    );
    const band = new Mesh(
      new CylinderGeometry(0.185, 0.185, 0.14, 10),
      new MeshBasicMaterial({ color: 0xffffff })
    );
    g.add(can, band);
  } else if (kind === "popcorn") {
    const box = new Mesh(
      new BoxGeometry(0.36, 0.46, 0.36),
      new MeshStandardMaterial({ color: 0xf43f5e, roughness: 0.6 })
    );
    const puff = new Mesh(
      new SphereGeometry(0.24, 8, 8),
      new MeshStandardMaterial({ color: 0xfef08a, roughness: 0.8 })
    );
    puff.position.y = 0.25;
    g.add(box, puff);
  } else if (kind === "cabbage") {
    const cab = new Mesh(
      new SphereGeometry(0.3, 10, 8),
      new MeshStandardMaterial({ color: 0x4ade80, roughness: 0.6 })
    );
    g.add(cab);
  } else {
    const bot = new Mesh(
      new CylinderGeometry(0.13, 0.18, 0.52, 8),
      new MeshStandardMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85, roughness: 0.2 })
    );
    g.add(bot);
  }
  return g;
}

function createTrapMesh(type) {
  const g = new Group();
  if (type === "banana") {
    const peelMat = new MeshStandardMaterial({ color: 0xfde047, emissive: 0x854d0e, emissiveIntensity: 0.35, roughness: 0.35 });
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2;
      const p = new Mesh(new BoxGeometry(0.24, 0.1, 0.65), peelMat);
      p.rotation.y = ang;
      p.position.set(Math.sin(ang) * 0.28, 0.12, Math.cos(ang) * 0.28);
      p.rotation.x = 0.28;
      g.add(p);
    }
    const stem = new Mesh(new ConeGeometry(0.22, 0.52, 8), peelMat);
    stem.position.y = 0.34;
    g.add(stem);
    const ring = new Mesh(new RingGeometry(0.65, 0.88, 20), new MeshBasicMaterial({ color: 0xfef08a, side: DoubleSide, transparent: true, opacity: 0.65 }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    g.add(ring);
  } else if (type === "spring") {
    const base = new Mesh(new CylinderGeometry(0.95, 1.05, 0.18, 16), new MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 }));
    base.position.y = 0.09;
    const coil = new Mesh(new CylinderGeometry(0.45, 0.45, 0.42, 12), new MeshStandardMaterial({ color: 0xfacc15, metalness: 0.7, roughness: 0.25 }));
    coil.position.y = 0.32;
    const pad = new Mesh(new CylinderGeometry(0.88, 0.88, 0.16, 16), new MeshStandardMaterial({ color: 0xef4444, emissive: 0x991b1b, emissiveIntensity: 0.4, roughness: 0.35 }));
    pad.position.y = 0.56;
    const star = new Mesh(new RingGeometry(0.32, 0.58, 16), new MeshBasicMaterial({ color: 0xfef08a, side: DoubleSide }));
    star.rotation.x = -Math.PI / 2;
    star.position.y = 0.66;
    g.add(base, coil, pad, star);
  } else {
    // Mud puddle!
    const mudMat = new MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.25, metalness: 0.15 });
    const puddle = new Mesh(new CylinderGeometry(1.18, 1.25, 0.08, 18), mudMat);
    puddle.position.y = 0.04;
    const blob = new Mesh(new CylinderGeometry(0.72, 0.8, 0.1, 14), mudMat);
    blob.position.set(0.7, 0.05, 0.45);
    const bubble = new Mesh(new SphereGeometry(0.18, 8, 8), new MeshStandardMaterial({ color: 0x784a2a, roughness: 0.2 }));
    bubble.position.set(-0.35, 0.14, 0.2);
    g.add(puddle, blob, bubble);
  }
  return g;
}

function createLightningBolt() {
  const g = new Group();
  const boltMat = new MeshBasicMaterial({ color: 0xfef08a });
  const glowMat = new MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55 });
  const pts = [
    [0, 26, 0],
    [-1.4, 20, 0.5],
    [1.1, 14, -0.4],
    [-1.2, 8.5, 0.3],
    [0.9, 4.0, -0.2],
    [0, 1.0, 0]
  ];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = new Vector3(...pts[i]);
    const b = new Vector3(...pts[i + 1]);
    const len = a.distanceTo(b);
    const seg = new Mesh(new CylinderGeometry(0.22, 0.32, len, 6), boltMat);
    seg.position.copy(a).lerp(b, 0.5);
    seg.lookAt(b);
    seg.rotateX(Math.PI / 2);
    g.add(seg);

    const halo = new Mesh(new CylinderGeometry(0.55, 0.7, len, 6), glowMat);
    halo.position.copy(seg.position);
    halo.quaternion.copy(seg.quaternion);
    g.add(halo);
  }
  const impact = new Mesh(new RingGeometry(0.5, 2.2, 18), new MeshBasicMaterial({ color: 0xfef08a, side: DoubleSide, transparent: true, opacity: 0.85 }));
  impact.rotation.x = -Math.PI / 2;
  impact.position.y = 0.2;
  g.add(impact);
  return g;
}

function createHorseActor(horse, isBetHorse) {
  const root = new Group();
  const bodyGroup = new Group();
  root.add(bodyGroup);

  const coatHex = COAT_COLORS[(horse.no - 1) % COAT_COLORS.length];
  const silk = SILK_PALETTES[(horse.no - 1) % SILK_PALETTES.length];

  const coatMat = new MeshStandardMaterial({ color: coatHex, roughness: 0.55, metalness: 0.04 });
  const muzzleMat = new MeshStandardMaterial({ color: 0xfde8d0, roughness: 0.65 });
  const darkMat = new MeshStandardMaterial({ color: 0x231610, roughness: 0.75 });
  const innerEarMat = new MeshStandardMaterial({ color: 0xfda4af, roughness: 0.7 });
  const eyeMat = new MeshBasicMaterial({ color: 0x111827 });
  const glintMat = new MeshBasicMaterial({ color: 0xffffff });
  const blushMat = new MeshBasicMaterial({ color: 0xf472b6, transparent: true, opacity: 0.68 });

  // Chubby rounded chibi torso (super cute bean shape!)
  const torso = new Mesh(new SphereGeometry(0.72, 14, 12), coatMat);
  torso.scale.set(0.95, 0.82, 1.48);
  torso.position.set(0, 1.32, 0);
  bodyGroup.add(torso);

  // Cute fluffy saddlecloth with vibrant silk border
  const cloth = new Mesh(new BoxGeometry(1.18, 0.44, 0.86), new MeshStandardMaterial({ color: silk.body, roughness: 0.5 }));
  cloth.position.set(0, 1.56, 0.02);
  bodyGroup.add(cloth);
  const clothTrim = new Mesh(new BoxGeometry(1.22, 0.1, 0.9), new MeshStandardMaterial({ color: silk.trim, roughness: 0.4 }));
  clothTrim.position.set(0, 1.38, 0.02);
  bodyGroup.add(clothTrim);

  // Big adorable Chibi Neck & Head pivot
  const neckGroup = new Group();
  neckGroup.position.set(0, 1.56, 0.78);
  bodyGroup.add(neckGroup);

  const neck = new Mesh(new CylinderGeometry(0.32, 0.4, 0.68, 10), coatMat);
  neck.position.set(0, 0.28, 0.14);
  neck.rotation.x = 0.45;
  neckGroup.add(neck);

  // Oversized cute rounded head!
  const head = new Mesh(new SphereGeometry(0.54, 14, 12), coatMat);
  head.scale.set(0.95, 0.92, 1.12);
  head.position.set(0, 0.68, 0.54);
  neckGroup.add(head);

  // Soft cream snout / muzzle
  const muzzle = new Mesh(new SphereGeometry(0.34, 12, 10), muzzleMat);
  muzzle.scale.set(0.95, 0.75, 0.9);
  muzzle.position.set(0, 0.54, 1.02);
  neckGroup.add(muzzle);

  // Cute nostrils
  [-0.1, 0.1].forEach(nx => {
    const nos = new Mesh(new SphereGeometry(0.04, 6, 6), darkMat);
    nos.position.set(nx, 0.58, 1.3);
    neckGroup.add(nos);
  });

  // Big glossy cartoon eyes + white sparkle glint + pink blush cheeks!
  [-0.36, 0.36].forEach(ex => {
    const eye = new Mesh(new SphereGeometry(0.11, 10, 10), eyeMat);
    eye.position.set(ex, 0.76, 0.92);
    neckGroup.add(eye);
    const glint = new Mesh(new SphereGeometry(0.042, 6, 6), glintMat);
    glint.position.set(ex + (ex > 0 ? 0.03 : -0.03), 0.8, 1.01);
    neckGroup.add(glint);
    const blush = new Mesh(new SphereGeometry(0.095, 8, 8), blushMat);
    blush.scale.set(1.2, 0.65, 0.6);
    blush.position.set(ex * 1.18, 0.58, 0.9);
    neckGroup.add(blush);
  });

  // Fluffy tuft mane
  for (let i = 0; i < 4; i++) {
    const tuft = new Mesh(new SphereGeometry(0.17, 8, 8), darkMat);
    tuft.position.set(0, 1.02 - i * 0.22, 0.32 - i * 0.12);
    neckGroup.add(tuft);
  }

  // Tall bouncy ears with pink inner ear!
  [-0.26, 0.26].forEach(ex => {
    const ear = new Mesh(new ConeGeometry(0.13, 0.42, 8), coatMat);
    ear.position.set(ex, 1.24, 0.42);
    ear.rotation.z = ex < 0 ? 0.22 : -0.22;
    ear.rotation.x = 0.15;
    neckGroup.add(ear);
    const inner = new Mesh(new ConeGeometry(0.075, 0.28, 6), innerEarMat);
    inner.position.set(ex, 1.21, 0.47);
    inner.rotation.z = ex < 0 ? 0.22 : -0.22;
    inner.rotation.x = 0.15;
    neckGroup.add(inner);
  });

  // Fluffy pom-pom cartoon tail!
  const tailPivot = new Group();
  tailPivot.position.set(0, 1.48, -1.0);
  bodyGroup.add(tailPivot);
  const tail = new Mesh(new SphereGeometry(0.32, 10, 8), darkMat);
  tail.scale.set(0.75, 0.9, 1.4);
  tail.position.set(0, -0.08, -0.26);
  tailPivot.add(tail);

  // 4 Cute stubby bouncy legs
  const legGeo = new CylinderGeometry(0.135, 0.105, 0.95, 8);
  const hoofGeo = new CylinderGeometry(0.115, 0.13, 0.16, 8);
  const legSpecs = [
    { x: -0.34, z: 0.62, phase: 0 },
    { x: 0.34, z: 0.62, phase: 0.55 },
    { x: -0.34, z: -0.62, phase: Math.PI },
    { x: 0.34, z: -0.62, phase: Math.PI + 0.55 }
  ];
  const legs = legSpecs.map(spec => {
    const pivot = new Group();
    pivot.position.set(spec.x, 1.05, spec.z);
    const legMesh = new Mesh(legGeo, coatMat);
    legMesh.position.y = -0.45;
    pivot.add(legMesh);
    const hoof = new Mesh(hoofGeo, darkMat);
    hoof.position.y = -0.94;
    pivot.add(hoof);
    bodyGroup.add(pivot);
    return { pivot, phase: spec.phase };
  });

  // Big-headed Chibi Jockey
  const jockeyGroup = createChibiJockeyMesh(silk);
  jockeyGroup.position.set(0, 1.68, 0.02);
  bodyGroup.add(jockeyGroup);

  // Floating crisp Horse Number Sprite Badge
  const badgeTex = makeNumberTexture(
    horse.no,
    isBetHorse ? "#f59e0b" : silk.body,
    isBetHorse ? "#111827" : "#ffffff",
    isBetHorse ? "#fef08a" : "#ffffff"
  );
  const badge = new Sprite(new SpriteMaterial({ map: badgeTex, depthTest: false }));
  badge.position.set(0, 3.65, 0);
  badge.scale.set(isBetHorse ? 1.6 : 1.2, isBetHorse ? 1.6 : 1.2, 1);
  badge.renderOrder = 10;
  root.add(badge);

  // Floating Cartoon Chaos Status Emoji Sprite (⚡ 🍌 ⏪ 💫 🚀 💦 😱)
  const fxSprite = new Sprite(new SpriteMaterial({ map: makeEmojiTexture("⚡"), depthTest: false, transparent: true }));
  fxSprite.position.set(0, 4.95, 0);
  fxSprite.scale.set(1.8, 1.8, 1);
  fxSprite.visible = false;
  fxSprite.renderOrder = 12;
  root.add(fxSprite);

  // Golden Ground Halo for user's bet horses!
  const haloMat = new MeshBasicMaterial({
    color: 0xfacc15,
    side: DoubleSide,
    transparent: true,
    opacity: isBetHorse ? 0.88 : 0.0
  });
  const halo = new Mesh(new RingGeometry(1.05, 1.5, 24), haloMat);
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = 0.06;
  root.add(halo);

  // Cute puffy black Afro hairdo (pops permanently when struck by lightning! ⚡)
  const afroGroup = new Group();
  afroGroup.position.set(0, 1.18, 0.45);
  const afroMat = new MeshStandardMaterial({ color: 0x171717, roughness: 0.92 });
  const afroPuffs = [
    [0, 0.14, 0, 0.44],
    [-0.28, 0.04, 0.12, 0.28],
    [0.28, 0.04, 0.12, 0.28],
    [-0.24, 0.1, -0.18, 0.27],
    [0.24, 0.1, -0.18, 0.27],
    [0, 0.34, -0.02, 0.28]
  ];
  afroPuffs.forEach(([px, py, pz, r]) => {
    const puff = new Mesh(new SphereGeometry(r, 8, 8), afroMat);
    puff.position.set(px, py, pz);
    afroGroup.add(puff);
  });
  afroGroup.visible = false;
  neckGroup.add(afroGroup);

  // Red Target Lock Ring when user selects a horse to snipe!
  const targetRingMat = new MeshBasicMaterial({
    color: 0xf43f5e,
    side: DoubleSide,
    transparent: true,
    opacity: 0.92
  });
  const targetRing = new Mesh(new RingGeometry(1.62, 1.98, 24), targetRingMat);
  targetRing.rotation.x = -Math.PI / 2;
  targetRing.position.y = 0.08;
  targetRing.visible = false;
  root.add(targetRing);

  return {
    horse,
    root,
    bodyGroup,
    neckGroup,
    tailPivot,
    jockeyGroup,
    afroGroup,
    targetRing,
    legs,
    badge,
    fxSprite,
    halo,
    haloMat,
    silk,
    isBetHorse,
    gallopPhase: Math.random() * Math.PI * 2,
    s: 0,
    lane: 0,
    speed: 0,
    finished: false,
    finishTime: 0,
    // Chaos runtime state
    chaosOffset: 0,
    spinTimer: 0,
    stunTimer: 0,
    backwardsTimer: 0,
    jumpTimer: 0,
    jumpHeight: 0,
    slowTimer: 0,
    fxTimer: 0,
    jockeyOff: false,
    trapCooldown: 0,
    hasAfro: false,
    isWinnerDance: false,
    isLoserCry: false
  };
}

export class HappyValley3DScene {
  constructor(container) {
    this.container = container;
    this.baseSkyColor = new Color(0x132245);
    this.flashSkyColor = new Color(0xdbeafe);
    this.scene = new Scene();
    this.scene.background = this.baseSkyColor.clone();
    this.scene.fog = new FogExp2(0x132245, 0.0022);

    const w = Math.max(320, container.clientWidth);
    const h = Math.max(320, container.clientHeight);

    this.camera = new PerspectiveCamera(52, w / h, 0.5, 900);
    this.camera.position.set(BASE_R + 26, 18, HALF_STR + 18);

    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = false; // Keep 60fps rock-solid across all devices
    this.renderer.outputColorSpace = SRGBColorSpace;
    container.innerHTML = "";
    container.appendChild(this.renderer.domElement);

    this.actors = [];
    this.actorGroup = new Group();
    this.scene.add(this.actorGroup);

    this.gateDoors = [];
    this.gateGroup = new Group();
    this.scene.add(this.gateGroup);

    // Cute chaos party-game layers!
    this.chaosGroup = new Group();
    this.scene.add(this.chaosGroup);
    this.trapGroup = new Group();
    this.scene.add(this.trapGroup);
    this.crowdGroup = new Group();
    this.scene.add(this.crowdGroup);

    this.chaosMode = true;
    this.onChaosEvent = null;
    this.onHorseClicked = null;
    this.targetHorseNo = null;
    this.traps = [];
    this.projectiles = [];
    this.bolts = [];
    this.fallenJockeys = [];
    this.crowdSprites = [];
    this.confetti = [];
    this.confettiGroup = new Group();
    this.scene.add(this.confettiGroup);
    this.raycaster = new Raycaster();
    this.pointer = new Vector2();
    this.lightningFlashTimer = 0;
    this.autoChaosTimer = 2.6;
    this.cameraShakeTimer = 0;

    this.cameraMode = "broadcast"; // broadcast | follow | aerial | finish
    this.followHorseNo = null;
    this.windDeg = 45;
    this.windSpeed = 18;
    this.cameraLookTarget = new Vector3(BASE_R + 8, 1.5, 0);

    this.racePhase = "idle"; // idle | racing | finished
    this.raceDuration = 22.0; // seconds at 1x speed
    this.raceElapsed = 0;
    this.raceLength3D = LAP_LEN * 0.96; // Nearly a full electrifying Happy Valley circuit!
    this.finishS = STR_LEN - 14; // Home straight near grandstand
    this.startS = this.finishS - this.raceLength3D; // Wraps smoothly cleanly around the oval

    this.buildStadium();
    this.buildCrowd();
    this.buildWindParticles();
    this.buildDustParticles();
    this.bindResize();
    this.bindCanvasClick();
  }

  bindCanvasClick() {
    this._onPointerDown = e => {
      if (!this.actors.length) return;
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.actorGroup.children, true);
      if (hits.length > 0) {
        let obj = hits[0].object;
        while (obj && obj.parent !== this.actorGroup) obj = obj.parent;
        const found = this.actors.find(a => a.root === obj);
        if (found) {
          this.setTargetHorse(found.horse.no);
          this.onHorseClicked?.(found.horse);
        }
      }
    };
    this.renderer.domElement.addEventListener("pointerdown", this._onPointerDown);
  }

  setTargetHorse(horseNo) {
    this.targetHorseNo = horseNo == null ? null : Number(horseNo);
    this.actors.forEach(a => {
      a.targetRing.visible = this.targetHorseNo != null && a.horse.no === this.targetHorseNo;
    });
  }

  burstConfetti(origin) {
    this.confettiGroup.clear();
    this.confetti = [];
    const colors = [0xf43f5e, 0xfacc15, 0x38bdf8, 0x4ade80, 0xa855f7, 0xf97316, 0xffffff];
    const geo = new PlaneGeometry(0.45, 0.24);
    for (let i = 0; i < 120; i++) {
      const mat = new MeshBasicMaterial({ color: colors[i % colors.length], side: DoubleSide });
      const mesh = new Mesh(geo, mat);
      mesh.position.set(origin.x + (Math.random() - 0.5) * 4, origin.y + 3.2 + Math.random() * 2.5, origin.z + (Math.random() - 0.5) * 4);
      this.confettiGroup.add(mesh);
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.5 + Math.random() * 8.5;
      this.confetti.push({
        mesh,
        vx: Math.cos(ang) * spd,
        vy: 6.5 + Math.random() * 10,
        vz: Math.sin(ang) * spd,
        rx: (Math.random() - 0.5) * 12,
        ry: (Math.random() - 0.5) * 12,
        life: 3.8 + Math.random() * 2.0
      });
    }
  }

  bindResize() {
    this._onResize = () => {
      if (!this.container) return;
      const w = Math.max(300, this.container.clientWidth);
      const h = Math.max(260, this.container.clientHeight);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    };
    window.addEventListener("resize", this._onResize);
  }

  buildStadium() {
    // Lighting — Happy Valley Night Floodlights
    this.scene.add(new AmbientLight(0x8aa8d6, 0.65));
    this.scene.add(new HemisphereLight(0x9ec5fe, 0x123822, 0.75));

    const mainLight = new DirectionalLight(0xfff5dc, 1.55);
    mainLight.position.set(110, 95, 25);
    this.scene.add(mainLight);

    const fillLight = new DirectionalLight(0x93c5fd, 0.65);
    fillLight.position.set(-90, 70, -40);
    this.scene.add(fillLight);

    // Ground base
    const groundMat = new MeshStandardMaterial({ color: 0x0b1724, roughness: 0.95 });
    const ground = new Mesh(new PlaneGeometry(900, 900), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.15;
    this.scene.add(ground);

    // Lush Turf Track + Infield built smoothly along the oval
    const turfTex = makeTurfTexture();
    const turfMat = new MeshStandardMaterial({ map: turfTex, roughness: 0.88 });
    const infieldMat = new MeshStandardMaterial({ color: 0x134e2a, roughness: 0.92 });

    // Build flat oval turf using segmented quads around the circuit for crisp curvature
    const segs = 96;
    const turfPos = [];
    const turfUv = [];
    const turfIdx = [];
    for (let i = 0; i <= segs; i++) {
      const s = (i / segs) * LAP_LEN;
      const pIn = sampleOvalPoint(s, -1.2);
      const pOut = sampleOvalPoint(s, TRACK_W + 1.2);
      turfPos.push(pIn.x, 0, pIn.z, pOut.x, 0, pOut.z);
      turfUv.push(0, i * 0.45, 1, i * 0.45);
      if (i < segs) {
        const b = i * 2;
        turfIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    const turfGeo = new BufferGeometry();
    turfGeo.setAttribute("position", new Float32BufferAttribute(turfPos, 3));
    turfGeo.setAttribute("uv", new Float32BufferAttribute(turfUv, 2));
    turfGeo.setIndex(turfIdx);
    turfGeo.computeVertexNormals();
    this.scene.add(new Mesh(turfGeo, turfMat));

    // Infield oval cover
    const infieldRect = new Mesh(new PlaneGeometry(BASE_R * 2.02, STR_LEN), infieldMat);
    infieldRect.rotation.x = -Math.PI / 2;
    infieldRect.position.set(0, -0.04, 0);
    this.scene.add(infieldRect);
    [-HALF_STR, HALF_STR].forEach(zPos => {
      const cap = new Mesh(new CylinderGeometry(BASE_R + 0.5, BASE_R + 0.5, 0.1, 36), infieldMat);
      cap.position.set(0, -0.09, zPos);
      this.scene.add(cap);
    });

    // White Inner & Outer Running Rails
    const railMat = new MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
    const postGeo = new CylinderGeometry(0.09, 0.09, 1.15, 5);
    const barGeo = new BoxGeometry(0.14, 0.18, 6.2);
    const railSegs = 84;
    for (let i = 0; i < railSegs; i++) {
      const s = (i / railSegs) * LAP_LEN;
      const sNext = ((i + 1) / railSegs) * LAP_LEN;
      [-0.6, TRACK_W + 0.6].forEach(lane => {
        const p1 = sampleOvalPoint(s, lane);
        const p2 = sampleOvalPoint(sNext, lane);
        const post = new Mesh(postGeo, railMat);
        post.position.set(p1.x, 0.55, p1.z);
        this.scene.add(post);

        const bar = new Mesh(barGeo, railMat);
        const mx = (p1.x + p2.x) * 0.5;
        const mz = (p1.z + p2.z) * 0.5;
        bar.position.set(mx, 1.05, mz);
        bar.scale.z = Math.hypot(p2.x - p1.x, p2.z - p1.z) / 6.2;
        bar.lookAt(p2.x, 1.05, p2.z);
        this.scene.add(bar);
      });
    }

    // Checkered Finish Line & Glowing Winning Post!
    const fpIn = sampleOvalPoint(this.finishS, -0.4);
    const fpOut = sampleOvalPoint(this.finishS, TRACK_W + 0.4);
    const finishLine = new Mesh(
      new PlaneGeometry(TRACK_W + 1.2, 1.4),
      new MeshBasicMaterial({ color: 0xffffff })
    );
    finishLine.rotation.x = -Math.PI / 2;
    finishLine.position.set((fpIn.x + fpOut.x) / 2, 0.03, fpIn.z);
    this.scene.add(finishLine);

    const postMat = new MeshStandardMaterial({ color: 0xef4444, emissive: 0x7f1d1d, roughness: 0.3 });
    const winPost = new Mesh(new CylinderGeometry(0.28, 0.34, 6.5, 10), postMat);
    winPost.position.set(fpIn.x - 1.2, 3.25, fpIn.z);
    this.scene.add(winPost);
    const winOrb = new Mesh(
      new SphereGeometry(0.65, 12, 10),
      new MeshBasicMaterial({ color: 0xfacc15 })
    );
    winOrb.position.set(fpIn.x - 1.2, 6.8, fpIn.z);
    this.scene.add(winOrb);

    // Distance Marker Poles (200M, 400M, 600M, 800M before finish)
    [200, 400, 600].forEach((mDist, idx) => {
      const mS = this.finishS - (idx + 1) * 42;
      const p = sampleOvalPoint(mS, -1.6);
      const pole = new Mesh(new CylinderGeometry(0.12, 0.12, 3.2, 6), railMat);
      pole.position.set(p.x, 1.6, p.z);
      this.scene.add(pole);
      const sp = new Sprite(
        new SpriteMaterial({ map: makeNumberTexture(`${mDist}m`, "#0f172a", "#facc15", "#facc15") })
      );
      sp.position.set(p.x, 3.8, p.z);
      sp.scale.set(2.4, 2.4, 1);
      this.scene.add(sp);
    });

    // Iconic Happy Valley Illuminated Grandstand (East / Home Straight side)
    const standMat = new MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
    const glassMat = new MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 0.35, roughness: 0.25 });
    const roofMat = new MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4 });
    const stand = new Group();
    stand.position.set(BASE_R + TRACK_W + 17, 0, -10);
    const baseBlock = new Mesh(new BoxGeometry(18, 16, 118), standMat);
    baseBlock.position.set(0, 8, 0);
    stand.add(baseBlock);
    [4.5, 9.5, 14.0].forEach(y => {
      const tierGlass = new Mesh(new BoxGeometry(1.2, 2.2, 114), glassMat);
      tierGlass.position.set(-9.1, y, 0);
      stand.add(tierGlass);
    });
    const canopy = new Mesh(new BoxGeometry(24, 1.1, 122), roofMat);
    canopy.position.set(-2.5, 17.5, 0);
    canopy.rotation.z = 0.08;
    stand.add(canopy);
    this.scene.add(stand);

    // Giant Infield LED Jumbotron Board
    this.boardMat = new MeshBasicMaterial({
      map: makeBoardTexture("HAPPY VALLEY NIGHT RACING", "跑馬地夜賽 · 準備開閘", "ZERO-ODDS 3D SIMULATOR")
    });
    const boardGroup = new Group();
    boardGroup.position.set(16, 0, -24);
    boardGroup.rotation.y = Math.PI * 0.46;
    const boardScreen = new Mesh(new PlaneGeometry(26, 9.8), this.boardMat);
    boardScreen.position.set(0, 10.5, 0);
    boardGroup.add(boardScreen);
    [-9, 9].forEach(px => {
      const leg = new Mesh(new CylinderGeometry(0.45, 0.55, 6.2, 8), standMat);
      leg.position.set(px, 3.1, -0.4);
      boardGroup.add(leg);
    });
    this.scene.add(boardGroup);

    // 6 Tall Stadium Floodlight Towers with Warm Glow
    const towerCoords = [
      [BASE_R + TRACK_W + 8, -72],
      [BASE_R + TRACK_W + 8, 52],
      [-BASE_R - TRACK_W - 8, -72],
      [-BASE_R - TRACK_W - 8, 52],
      [0, -HALF_STR - BASE_R - TRACK_W - 8],
      [0, HALF_STR + BASE_R + TRACK_W + 8]
    ];
    const poleSteel = new MeshStandardMaterial({ color: 0x64748b, metalness: 0.6, roughness: 0.4 });
    const lampMat = new MeshBasicMaterial({ color: 0xfffbeb });
    towerCoords.forEach(([tx, tz], i) => {
      const mast = new Mesh(new CylinderGeometry(0.45, 0.85, 36, 8), poleSteel);
      mast.position.set(tx, 18, tz);
      this.scene.add(mast);
      const bank = new Mesh(new BoxGeometry(6.5, 2.8, 1.4), lampMat);
      bank.position.set(tx, 36, tz);
      bank.lookAt(0, 0, 0);
      this.scene.add(bank);
      if (i < 2) {
        const pt = new PointLight(0xfff1cc, 650, 160, 1.6);
        pt.position.set(tx * 0.88, 33, tz);
        this.scene.add(pt);
      }
    });

    // Surrounding Hong Kong Night Skyline Towers (Happy Valley signature backdrop!)
    const buildingTints = ["#0f1d33", "#13233b", "#182842", "#0c1829"];
    for (let i = 0; i < 36; i++) {
      const ang = (i / 36) * Math.PI * 2;
      const rad = 148 + (i % 4) * 26;
      const bx = Math.cos(ang) * rad;
      const bz = Math.sin(ang) * (rad * 1.15);
      // Leave slight gap directly behind grandstand so skyline wraps cleanly
      const bw = 14 + (i % 5) * 4.5;
      const bd = 14 + ((i + 2) % 4) * 4;
      const bh = 38 + ((i * 19) % 75);
      const bMat = new MeshStandardMaterial({
        map: makeSkyscraperTexture(buildingTints[i % buildingTints.length]),
        roughness: 0.75
      });
      const bMesh = new Mesh(new BoxGeometry(bw, bh, bd), bMat);
      bMesh.position.set(bx, bh / 2, bz);
      this.scene.add(bMesh);
    }
  }

  buildStartingGate() {
    this.gateGroup.clear();
    this.gateDoors = [];
    const pMid = sampleOvalPoint(this.startS, TRACK_W * 0.48);
    const pAhead = sampleOvalPoint(this.startS + 2, TRACK_W * 0.48);
    this.gateGroup.position.set(pMid.x, 0, pMid.z);
    this.gateGroup.lookAt(pAhead.x, 0, pAhead.z);

    const frameMat = new MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.5, roughness: 0.4 });
    const doorMat = new MeshStandardMaterial({ color: 0xef4444, roughness: 0.45 });
    const topBeam = new Mesh(new BoxGeometry(TRACK_W + 1.5, 0.55, 1.4), frameMat);
    topBeam.position.set(0, 3.6, 0);
    this.gateGroup.add(topBeam);

    for (let i = 0; i < 12; i++) {
      const lx = -TRACK_W * 0.46 + (i / 11) * (TRACK_W * 0.92);
      const divider = new Mesh(new BoxGeometry(0.12, 2.3, 3.1), frameMat);
      divider.position.set(lx - 0.72, 1.2, 0);
      this.gateGroup.add(divider);

      const doorPivot = new Group();
      doorPivot.position.set(lx - 0.65, 1.1, 1.45);
      const door = new Mesh(new BoxGeometry(1.25, 1.85, 0.08), doorMat);
      door.position.set(0.62, 0, 0);
      doorPivot.add(door);
      this.gateGroup.add(doorPivot);
      this.gateDoors.push(doorPivot);
    }
  }

  buildWindParticles() {
    const count = 200;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 200;
      positions[i * 3 + 1] = 2 + Math.random() * 24;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 240;
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(positions, 3));
    const mat = new PointsMaterial({
      color: 0xbae6fd,
      size: 0.65,
      transparent: true,
      opacity: 0.45
    });
    this.windPoints = new Points(geo, mat);
    this.scene.add(this.windPoints);
  }

  buildDustParticles() {
    const count = 140;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = 0;
      positions[i * 3 + 1] = -20; // hidden until racing
      positions[i * 3 + 2] = 0;
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(positions, 3));
    this.dustLife = new Float32Array(count).fill(0);
    this.dustVel = new Float32Array(count * 3);
    this.dustCursor = 0;
    this.dustPoints = new Points(
      geo,
      new PointsMaterial({ color: 0x86efac, size: 0.55, transparent: true, opacity: 0.55 })
    );
    this.scene.add(this.dustPoints);
  }

  buildCrowd() {
    this.crowdGroup.clear();
    this.crowdSprites = [];
    const palette = [0xf43f5e, 0x3b82f6, 0xfacc15, 0x22c55e, 0xa855f7, 0xf97316, 0xec4899, 0x38bdf8];
    const headMat = new MeshStandardMaterial({ color: 0xffd5a8, roughness: 0.6 });
    // Cute bouncing spectators along home straight grandstand & outer rail!
    for (let i = 0; i < 42; i++) {
      const s = this.startS + 10 + (i / 41) * (this.raceLength3D - 10);
      const lane = TRACK_W + 2.6 + (i % 3) * 1.4;
      const pt = sampleOvalPoint(s, lane);
      const fan = new Group();
      const body = new Mesh(
        new CylinderGeometry(0.42, 0.52, 1.05, 8),
        new MeshStandardMaterial({ color: palette[i % palette.length], roughness: 0.55 })
      );
      body.position.y = 0.55;
      const head = new Mesh(new SphereGeometry(0.36, 8, 8), headMat);
      head.position.y = 1.28;
      fan.add(body, head);
      fan.position.set(pt.x, 0, pt.z);
      this.crowdGroup.add(fan);
      this.crowdSprites.push({ mesh: fan, phase: Math.random() * Math.PI * 2, baseY: 0 });
    }
  }

  clearChaosObjects() {
    this.chaosGroup.clear();
    this.trapGroup.clear();
    this.confettiGroup.clear();
    this.traps = [];
    this.projectiles = [];
    this.bolts = [];
    this.fallenJockeys = [];
    this.confetti = [];
    this.lightningFlashTimer = 0;
    this.cameraShakeTimer = 0;
    this.scene.background.copy(this.baseSkyColor);
  }

  setChaosMode(enabled) {
    this.chaosMode = !!enabled;
  }

  showHorseFx(actor, emoji, duration = 2.0) {
    if (!actor || !actor.fxSprite) return;
    actor.fxSprite.material.map = makeEmojiTexture(emoji);
    actor.fxSprite.material.needsUpdate = true;
    actor.fxSprite.visible = true;
    actor.fxTimer = duration;
  }

  pickTargetActor(targetNo = null) {
    if (!this.actors.length) return null;
    if (targetNo != null) {
      return this.actors.find(a => a.horse.no === targetNo) || this.actors[0];
    }
    const active = this.actors.filter(a => !a.finished);
    const pool = active.length ? active : this.actors;
    // Slight bias toward the top half so you actually see it on camera!
    const sorted = [...pool].sort((a, b) => b.s - a.s);
    const topSlice = sorted.slice(0, Math.min(6, sorted.length));
    return topSlice[Math.floor(Math.random() * topSlice.length)];
  }

  spawnTraps(count = 11) {
    this.trapGroup.clear();
    this.traps = [];
    const types = ["banana", "spring", "mud"];
    for (let i = 0; i < count; i++) {
      const frac = 0.08 + (i / count) * 0.8 + (Math.random() - 0.5) * 0.03;
      const s = this.startS + frac * this.raceLength3D;
      const lane = 1.6 + Math.random() * (TRACK_W - 3.2);
      const type = types[i % types.length];
      const mesh = createTrapMesh(type);
      const pt = sampleOvalPoint(s, lane);
      mesh.position.set(pt.x, 0, pt.z);
      mesh.rotation.y = Math.random() * Math.PI * 2;
      this.trapGroup.add(mesh);
      this.traps.push({ type, s, lane, mesh, triggered: false, cooldown: 0 });
    }
  }

  dropTrapAhead() {
    if (!this.actors.length) return null;
    const leader = [...this.actors].sort((a, b) => b.s - a.s)[0];
    const types = ["banana", "spring", "mud"];
    const baseS = leader.s + 22;
    const picked = [];
    for (let i = 0; i < 3; i++) {
      const type = types[(Math.floor(Math.random() * types.length) + i) % types.length];
      const s = baseS + i * 7 + (Math.random() - 0.5) * 3;
      const lane = 2.0 + Math.random() * (TRACK_W - 4.0);
      const mesh = createTrapMesh(type);
      const pt = sampleOvalPoint(s, lane);
      mesh.position.set(pt.x, 0.2, pt.z);
      this.trapGroup.add(mesh);
      this.traps.push({ type, s, lane, mesh, triggered: false, cooldown: 0 });
      picked.push(type);
    }
    this.onChaosEvent?.("trap_drop", { count: 3, types: picked });
    return picked;
  }

  throwTrash(targetNo = null) {
    const actor = this.pickTargetActor(targetNo);
    if (!actor) return null;
    const kinds = ["banana", "can", "popcorn", "cabbage", "bottle"];
    const count = 3 + Math.floor(Math.random() * 2);
    for (let i = 0; i < count; i++) {
      const kind = kinds[Math.floor(Math.random() * kinds.length)];
      const mesh = createTrashMesh(kind);
      const fromOuter = Math.random() > 0.25 ? TRACK_W + 9 : -9;
      const startPt = sampleOvalPoint(actor.s + (Math.random() - 0.5) * 14, fromOuter);
      const start = new Vector3(startPt.x, 4.5 + Math.random() * 4.5, startPt.z);
      mesh.position.copy(start);
      this.chaosGroup.add(mesh);
      this.projectiles.push({
        mesh,
        start,
        targetActor: actor,
        t: -i * 0.1,
        duration: 0.62 + Math.random() * 0.18,
        spinX: (Math.random() - 0.5) * 14,
        spinZ: (Math.random() - 0.5) * 14,
        done: false,
        kind,
        isPrimary: i === 0
      });
    }
    this.onChaosEvent?.("trash", { horse: actor.horse });
    return actor.horse;
  }

  triggerLightning(targetNo = null) {
    const actor = this.pickTargetActor(targetNo);
    if (!actor) return null;
    const bolt = createLightningBolt();
    bolt.position.copy(actor.root.position);
    this.chaosGroup.add(bolt);
    this.bolts.push({ mesh: bolt, timer: 0.55 });
    this.lightningFlashTimer = 0.28;
    this.cameraShakeTimer = 0.35;

    actor.stunTimer = 1.65;
    actor.slowTimer = 1.65;
    actor.jumpTimer = 0.55;
    actor.jumpHeight = 1.8;
    actor.chaosOffset -= 0.045;
    actor.hasAfro = true;
    actor.afroGroup.visible = true;
    this.showHorseFx(actor, "⚡", 2.0);
    for (let i = 0; i < 8; i++) this.emitDust(actor.root.position.x, actor.root.position.z);

    this.onChaosEvent?.("lightning", { horse: actor.horse });
    return actor.horse;
  }

  triggerBackwards(targetNo = null) {
    const actor = this.pickTargetActor(targetNo);
    if (!actor) return null;
    actor.backwardsTimer = 2.15;
    this.showHorseFx(actor, "⏪", 2.2);
    this.onChaosEvent?.("backwards", { horse: actor.horse });
    return actor.horse;
  }

  triggerJockeyFall(targetNo = null) {
    const candidates = this.actors.filter(a => !a.jockeyOff && !a.finished);
    const actor = targetNo != null
      ? this.pickTargetActor(targetNo)
      : candidates.length
      ? [...candidates].sort((a, b) => b.s - a.s)[Math.floor(Math.random() * Math.min(5, candidates.length))]
      : null;
    if (!actor || actor.jockeyOff) return null;

    actor.jockeyOff = true;
    actor.jockeyGroup.visible = false;
    this.showHorseFx(actor, "😱", 2.5);

    const runner = createChibiJockeyMesh(actor.silk);
    runner.position.set(actor.root.position.x, 2.2, actor.root.position.z);
    this.chaosGroup.add(runner);
    this.fallenJockeys.push({
      mesh: runner,
      actor,
      elapsed: 0,
      duration: 2.8,
      fallS: actor.s - 2.5,
      fallLane: actor.lane + (Math.random() > 0.5 ? 1.6 : -1.6)
    });
    this.onChaosEvent?.("jockey_fall", { horse: actor.horse });
    return actor.horse;
  }

  updateJumbotron(line1, line2, line3) {
    if (!this.boardMat) return;
    if (this.boardMat.map) this.boardMat.map.dispose();
    this.boardMat.map = makeBoardTexture(line1, line2, line3);
    this.boardMat.needsUpdate = true;
  }

  setWind(deg, speed) {
    this.windDeg = deg;
    this.windSpeed = speed;
    if (this.windPoints) {
      this.windPoints.material.opacity = speed < 3 ? 0.05 : Math.min(0.75, 0.2 + speed / 55);
    }
  }

  setCameraMode(mode, followNo = null) {
    this.cameraMode = mode;
    if (followNo != null) this.followHorseNo = followNo;
  }

  setupRace(race, rankings, betHorseNos = new Set()) {
    this.clearChaosObjects();
    this.actorGroup.clear();
    this.actors = [];
    this.racePhase = "idle";
    this.raceElapsed = 0;
    this.buildStartingGate();
    this.spawnTraps(11);

    // Sort by draw so horses load into stalls 1..12 accurately
    const byDraw = [...rankings].sort((a, b) => a.draw - b.draw);
    byDraw.forEach((h, idx) => {
      const isBet = betHorseNos.has(h.no);
      const actor = createHorseActor(h, isBet);
      const lane = 1.0 + (idx / Math.max(1, byDraw.length - 1)) * (TRACK_W - 2.4);
      actor.startLane = lane;
      actor.lane = lane;
      actor.s = this.startS - 0.6;
      const pt = sampleOvalPoint(actor.s, actor.lane);
      actor.root.position.set(pt.x, 0, pt.z);
      actor.root.rotation.y = pt.yaw;
      this.actorGroup.add(actor.root);
      this.actors.push(actor);
    });

    if (betHorseNos.size > 0) {
      this.followHorseNo = [...betHorseNos][0];
    } else if (rankings.length > 0) {
      this.followHorseNo = rankings[0].no;
    }

    this.updateJumbotron(race.name, `${race.distance}米 · 搞怪開跑！`, `Q版爆笑 3D 賽馬派對`);
    // Position camera nicely overlooking the starting gate
    const gPt = sampleOvalPoint(this.startS + 14, TRACK_W * 0.5);
    this.camera.position.set(gPt.x + 14, 11, gPt.z + 18);
    this.cameraLookTarget.set(gPt.x, 1.8, gPt.z - 8);
    this.camera.lookAt(this.cameraLookTarget);
  }

  highlightBetHorses(betHorseNos) {
    this.actors.forEach(a => {
      const isBet = betHorseNos.has(a.horse.no);
      a.isBetHorse = isBet;
      a.haloMat.opacity = isBet ? 0.88 : 0.0;
      if (a.badge.material.map) a.badge.material.map.dispose();
      a.badge.material.map = makeNumberTexture(
        a.horse.no,
        isBet ? "#f59e0b" : a.silk.body,
        isBet ? "#111827" : "#ffffff",
        isBet ? "#fef08a" : "#ffffff"
      );
      a.badge.scale.set(isBet ? 1.6 : 1.2, isBet ? 1.6 : 1.2, 1);
      a.badge.material.needsUpdate = true;
    });
    if (betHorseNos.size > 0) {
      this.followHorseNo = [...betHorseNos][0];
    }
  }

  startRace(finishOrderHorses, windHeadwind) {
    this.racePhase = "racing";
    this.raceElapsed = 0;
    this.raceDuration = 22.0;
    this.autoChaosTimer = 2.4;
    this.clearChaosObjects();
    this.spawnTraps(11);
    this.actors.forEach(a => {
      a.chaosOffset = 0;
      a.spinTimer = 0;
      a.stunTimer = 0;
      a.backwardsTimer = 0;
      a.jumpTimer = 0;
      a.jumpHeight = 0;
      a.slowTimer = 0;
      a.fxTimer = 0;
      a.jockeyOff = false;
      a.jockeyGroup.visible = true;
      a.fxSprite.visible = false;
      a.trapCooldown = 0;
      a.hasAfro = false;
      a.afroGroup.visible = false;
      a.isWinnerDance = false;
      a.isLoserCry = false;
    });

    // Assign exact realistic finish times (winner = 21.0s, photo-finish gaps!)
    const finishRankByNo = {};
    finishOrderHorses.forEach((h, idx) => {
      finishRankByNo[h.no] = idx;
    });

    const winnerTime = 20.6;
    const rankFinishTimes = [];
    let accGap = 0;
    for (let i = 0; i < finishOrderHorses.length; i++) {
      if (i > 0) {
        // Thrilling tight gaps at the top (0.06s - 0.28s)
        accGap += i <= 3 ? 0.07 + Math.random() * 0.22 : 0.14 + Math.random() * 0.34;
      }
      rankFinishTimes.push(winnerTime + accGap);
    }

    this.actors.forEach(a => {
      const finIdx = finishRankByNo[a.horse.no] ?? 6;
      a.finishRank = finIdx;
      a.targetFinishTime = rankFinishTimes[finIdx];
      a.finished = false;
      a.finishTime = 0;

      // Build sectional pace profile by running style + headwind!
      // earlyBias > 0 means faster early & slower late; < 0 means patient early & huge late kick!
      const styleMap = { 領放: 0.075, 前置: 0.032, 居中: -0.025, 後上: -0.072 };
      let earlyBias = styleMap[a.horse.style] ?? 0;
      if (windHeadwind > 10 && a.horse.style === "領放") earlyBias += 0.018;
      if (windHeadwind > 10 && a.horse.style === "後上") earlyBias -= 0.015;
      a.earlyBias = earlyBias + (Math.random() - 0.5) * 0.015;

      // Target rail lane during mid-race vs passing lane in home straight
      a.midLane = a.horse.style === "領放" || a.horse.style === "前置"
        ? 1.2 + Math.random() * 4.5
        : 2.5 + Math.random() * 7.5;
      a.straightLane = finIdx <= 3 && a.horse.style === "後上"
        ? 6.5 + Math.random() * 7.5 // dramatic outside sweep!
        : 1.5 + (finIdx % 5) * 2.2 + Math.random() * 1.5;
    });
  }

  emitDust(x, z) {
    const pos = this.dustPoints.geometry.attributes.position.array;
    const i = this.dustCursor;
    this.dustCursor = (this.dustCursor + 1) % this.dustLife.length;
    pos[i * 3] = x + (Math.random() - 0.5) * 0.6;
    pos[i * 3 + 1] = 0.25;
    pos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.6;
    this.dustVel[i * 3] = (Math.random() - 0.5) * 1.5;
    this.dustVel[i * 3 + 1] = 1.6 + Math.random() * 1.8;
    this.dustVel[i * 3 + 2] = (Math.random() - 0.5) * 1.5;
    this.dustLife[i] = 0.45 + Math.random() * 0.3;
  }

  update(dt, speedMultiplier = 1, autoSlowMo = true) {
    const rawDt = Math.min(dt, 0.05);

    // Animate wind streak particles continuously
    if (this.windPoints) {
      const pos = this.windPoints.geometry.attributes.position.array;
      // Blowing FROM windDeg -> moving toward windDeg + 180
      const rad = ((this.windDeg + 180) * Math.PI) / 180;
      const vx = Math.sin(rad) * (this.windSpeed * 1.25);
      const vz = -Math.cos(rad) * (this.windSpeed * 1.25);
      for (let i = 0; i < pos.length; i += 3) {
        pos[i] += vx * rawDt;
        pos[i + 2] += vz * rawDt;
        if (pos[i] > 110) pos[i] = -110;
        if (pos[i] < -110) pos[i] = 110;
        if (pos[i + 2] > 130) pos[i + 2] = -130;
        if (pos[i + 2] < -130) pos[i + 2] = 130;
      }
      this.windPoints.geometry.attributes.position.needsUpdate = true;
    }

    // Update cute cheering crowd bouncing
    const nowSec = performance.now() * 0.001;
    for (let i = 0; i < this.crowdSprites.length; i++) {
      const c = this.crowdSprites[i];
      const freq = this.racePhase === "racing" ? 8.5 : 3.2;
      const amp = this.racePhase === "racing" ? 0.45 : 0.14;
      c.mesh.position.y = Math.abs(Math.sin(nowSec * freq + c.phase)) * amp;
    }

    // Sky lightning flash decay
    if (this.lightningFlashTimer > 0) {
      this.lightningFlashTimer = Math.max(0, this.lightningFlashTimer - rawDt);
      const f = this.lightningFlashTimer / 0.28;
      this.scene.background.copy(this.baseSkyColor).lerp(this.flashSkyColor, f * 0.9);
    } else {
      this.scene.background.copy(this.baseSkyColor);
    }

    // Fade & remove lightning bolts
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.timer -= rawDt;
      const flicker = Math.sin(b.timer * 75) > 0 ? 1 : 0.25;
      b.mesh.scale.set(flicker, 1, flicker);
      if (b.timer <= 0) {
        this.chaosGroup.remove(b.mesh);
        this.bolts.splice(i, 1);
      }
    }

    // Animate thrown trash projectiles arcing from spectators onto horses!
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.t += rawDt;
      if (p.t < 0) continue;
      const u = Math.min(1, p.t / p.duration);
      const tgt = p.targetActor.root.position;
      const endPos = new Vector3(tgt.x, 1.9, tgt.z);
      p.mesh.position.lerpVectors(p.start, endPos, u);
      p.mesh.position.y += Math.sin(u * Math.PI) * 5.2;
      p.mesh.rotation.x += p.spinX * rawDt;
      p.mesh.rotation.z += p.spinZ * rawDt;

      if (u >= 1) {
        this.chaosGroup.remove(p.mesh);
        this.projectiles.splice(i, 1);
        if (p.isPrimary) {
          p.targetActor.jumpTimer = 0.42;
          p.targetActor.jumpHeight = 1.1;
          p.targetActor.spinTimer = 0.55;
          p.targetActor.slowTimer = 0.7;
          p.targetActor.chaosOffset -= 0.018;
          this.showHorseFx(p.targetActor, "💫", 1.5);
          for (let k = 0; k < 4; k++) this.emitDust(tgt.x, tgt.z);
        }
      }
    }

    // Animate fallen jockeys tumbling & comically chasing after their horse!
    for (let i = this.fallenJockeys.length - 1; i >= 0; i--) {
      const fj = this.fallenJockeys[i];
      fj.elapsed += rawDt;
      const u = Math.min(1, fj.elapsed / fj.duration);
      const horse = fj.actor;
      if (u < 0.25) {
        // Tumbling arc into the air & bounce onto turf!
        const k = u / 0.25;
        const ptFall = sampleOvalPoint(fj.fallS, fj.fallLane);
        const startPt = horse.root.position;
        fj.mesh.position.x = startPt.x + (ptFall.x - startPt.x) * k;
        fj.mesh.position.z = startPt.z + (ptFall.z - startPt.z) * k;
        fj.mesh.position.y = Math.max(0.25, Math.sin(k * Math.PI) * 4.4);
        fj.mesh.rotation.x = k * Math.PI * 3.5;
        fj.mesh.rotation.z = k * Math.PI * 2.0;
      } else {
        // Comically sprint-chasing behind the runaway horse, arms flailing!
        const k = (u - 0.25) / 0.75;
        const chaseS = fj.fallS + (horse.s - fj.fallS) * (k * k);
        const chaseLane = fj.fallLane + (horse.lane - fj.fallLane) * k;
        const pt = sampleOvalPoint(chaseS, chaseLane);
        fj.mesh.position.set(pt.x, Math.abs(Math.sin(fj.elapsed * 22)) * 0.45 + (k > 0.85 ? (k - 0.85) * 10 : 0), pt.z);
        fj.mesh.rotation.set(0.22, pt.yaw, Math.sin(fj.elapsed * 20) * 0.16);
        const { arms, legs } = fj.mesh.userData || {};
        if (arms) {
          arms[0].rotation.x = Math.sin(fj.elapsed * 24) * 1.1;
          arms[1].rotation.x = -Math.sin(fj.elapsed * 24) * 1.1;
        }
        if (legs) {
          legs[0].rotation.x = Math.sin(fj.elapsed * 26) * 0.9;
          legs[1].rotation.x = -Math.sin(fj.elapsed * 26) * 0.9;
        }
      }

      if (u >= 1) {
        this.chaosGroup.remove(fj.mesh);
        this.fallenJockeys.splice(i, 1);
        horse.jockeyOff = false;
        horse.jockeyGroup.visible = true;
        this.showHorseFx(horse, "😅", 1.2);
      }
    }

    // Update hoof dust particles
    if (this.dustPoints) {
      const pos = this.dustPoints.geometry.attributes.position.array;
      for (let i = 0; i < this.dustLife.length; i++) {
        if (this.dustLife[i] > 0) {
          this.dustLife[i] -= rawDt;
          pos[i * 3] += this.dustVel[i * 3] * rawDt;
          pos[i * 3 + 1] += this.dustVel[i * 3 + 1] * rawDt;
          this.dustVel[i * 3 + 1] -= 5.2 * rawDt;
          pos[i * 3 + 2] += this.dustVel[i * 3 + 2] * rawDt;
          if (this.dustLife[i] <= 0 || pos[i * 3 + 1] < 0) pos[i * 3 + 1] = -20;
        }
      }
      this.dustPoints.geometry.attributes.position.needsUpdate = true;
    }

    // Gently bob traps for visibility
    for (let i = 0; i < this.traps.length; i++) {
      const tr = this.traps[i];
      if (tr.cooldown > 0) tr.cooldown -= rawDt;
      if (tr.type === "banana") tr.mesh.rotation.y += rawDt * 1.4;
      if (tr.type === "spring") tr.mesh.scale.y = 1 + Math.sin(nowSec * 6 + i) * 0.12;
    }

    let leaderProgress = 0;
    let allFinished = false;
    let liveOrder = [];

    if (this.racePhase === "idle") {
      // Cute idle bobbing / ear wiggle preview before gate opens
      this.actors.forEach((a, idx) => {
        a.neckGroup.rotation.x = Math.sin(nowSec * 2.8 + idx) * 0.08;
        a.tailPivot.rotation.z = Math.sin(nowSec * 3.8 + idx) * 0.22;
        a.bodyGroup.position.y = Math.abs(Math.sin(nowSec * 2.2 + idx * 0.7)) * 0.08;
      });
      this.renderer.render(this.scene, this.camera);
      return { progress: 0, liveOrder: [], finished: false, effectiveSlowMo: false };
    }

    // Check if leader is in final 6% stretch for dramatic photo-finish slow-motion!
    const preLeader = this.actors.reduce((m, a) => Math.max(m, (a.s - this.startS) / this.raceLength3D), 0);
    const inPhotoZone = autoSlowMo && this.racePhase === "racing" && preLeader > 0.935 && preLeader < 1.015;
    const simDt = rawDt * (inPhotoZone ? 0.35 : speedMultiplier);
    this.raceElapsed += simDt;

    // Auto-trigger cute random chaos events during racing when chaosMode is ON!
    if (this.chaosMode && this.racePhase === "racing" && preLeader > 0.08 && preLeader < 0.88) {
      this.autoChaosTimer -= simDt;
      if (this.autoChaosTimer <= 0) {
        this.autoChaosTimer = 2.6 + Math.random() * 1.8;
        const r = Math.random();
        if (r < 0.30) this.throwTrash();
        else if (r < 0.56) this.triggerLightning();
        else if (r < 0.78) this.triggerBackwards();
        else this.triggerJockeyFall();
      }
    }

    // Swing starting gate doors open in first 0.5s
    const doorOpen = Math.min(1, this.raceElapsed / 0.45);
    this.gateDoors.forEach(d => {
      d.rotation.y = -doorOpen * 1.45;
    });

    allFinished = true;
    this.actors.forEach(a => {
      // Tick chaos timers
      if (a.fxTimer > 0) {
        a.fxTimer -= simDt;
        a.fxSprite.position.y = 4.95 + Math.sin(nowSec * 12) * 0.22;
        if (a.fxTimer <= 0) a.fxSprite.visible = false;
      }
      if (a.trapCooldown > 0) a.trapCooldown -= simDt;
      if (a.spinTimer > 0) a.spinTimer = Math.max(0, a.spinTimer - simDt);
      if (a.stunTimer > 0) a.stunTimer = Math.max(0, a.stunTimer - simDt);
      if (a.slowTimer > 0) a.slowTimer = Math.max(0, a.slowTimer - simDt);
      if (a.jumpTimer > 0) a.jumpTimer = Math.max(0, a.jumpTimer - simDt);

      if (a.backwardsTimer > 0) {
        a.backwardsTimer = Math.max(0, a.backwardsTimer - simDt);
        // Moonwalk backwards smoothly!
        a.chaosOffset -= simDt * 0.095;
      }

      const normT = this.raceElapsed / a.targetFinishTime;
      let progress;
      if (normT <= 1.0) {
        const easeStart = Math.min(1, normT * 8);
        const startLag = -0.015 * (1 - easeStart);
        const midCurve = a.earlyBias * Math.sin(normT * Math.PI);
        progress = Math.max(0.01, normT + midCurve + startLag + a.chaosOffset);
      } else {
        const past = normT - 1.0;
        const base = Math.max(0.1, 1.0 + a.chaosOffset);
        progress = base + Math.min(0.16, past * 0.72 * Math.exp(-past * 1.6));
      }

      const prevS = a.s;
      a.s = this.startS + progress * this.raceLength3D;
      a.speed = (a.s - prevS) / Math.max(0.001, simDt);
      if (progress >= 1.0 && !a.finished) {
        a.finished = true;
        a.finishTime = this.raceElapsed;
      }
      if (!a.finished) allFinished = false;
      if (progress > leaderProgress) leaderProgress = progress;

      // Smooth lane transitions: Gate -> Mid-race rail -> Home straight sprint lane
      const pClamp = Math.min(1, Math.max(0, progress));
      let targetLane = a.startLane;
      if (pClamp < 0.15) {
        const k = pClamp / 0.15;
        targetLane = a.startLane + (a.midLane - a.startLane) * k;
      } else if (pClamp < 0.72) {
        targetLane = a.midLane;
      } else {
        const k = (pClamp - 0.72) / 0.28;
        targetLane = a.midLane + (a.straightLane - a.midLane) * k;
      }
      a.lane += (targetLane - a.lane) * Math.min(1, simDt * 3.5);

      // Track Trap Collision Detection!
      if (!a.finished && a.trapCooldown <= 0 && progress > 0.05 && progress < 0.96) {
        for (let tIdx = 0; tIdx < this.traps.length; tIdx++) {
          const tr = this.traps[tIdx];
          if (tr.cooldown > 0) continue;
          if (Math.abs(a.s - tr.s) < 2.2 && Math.abs(a.lane - tr.lane) < 2.1) {
            tr.cooldown = 1.6;
            a.trapCooldown = 1.3;
            if (tr.type === "banana") {
              a.spinTimer = 0.85;
              a.slowTimer = 0.8;
              a.chaosOffset -= 0.025;
              this.showHorseFx(a, "🍌", 1.6);
              this.onChaosEvent?.("trap_banana", { horse: a.horse });
            } else if (tr.type === "spring") {
              a.jumpTimer = 0.85;
              a.jumpHeight = 5.4;
              a.chaosOffset += 0.068;
              this.showHorseFx(a, "🚀", 1.7);
              this.onChaosEvent?.("trap_spring", { horse: a.horse });
            } else {
              a.slowTimer = 1.25;
              a.chaosOffset -= 0.032;
              this.showHorseFx(a, "💦", 1.6);
              for (let k = 0; k < 6; k++) this.emitDust(a.root.position.x, a.root.position.z);
              this.onChaosEvent?.("trap_mud", { horse: a.horse });
            }
            break;
          }
        }
      }

      const pt = sampleOvalPoint(a.s, a.lane);
      a.root.position.set(pt.x, 0, pt.z);

      // Base yaw + backwards flip + banana spin!
      let extraYaw = 0;
      if (a.spinTimer > 0) extraYaw += a.spinTimer * Math.PI * 5.0;
      if (a.backwardsTimer > 0) extraYaw += Math.sin(nowSec * 6) * 0.25;
      a.root.rotation.y = pt.yaw + extraYaw;

      // Cute bouncy gallop + jump arc + lightning stun shake!
      const speedAbs = Math.min(26, Math.max(6, Math.abs(a.speed) * 0.92));
      const dir = a.backwardsTimer > 0 ? -1 : 1;
      a.gallopPhase += simDt * speedAbs * dir;
      const ph = a.gallopPhase;

      const jumpY = a.jumpTimer > 0 ? Math.sin(Math.min(1, a.jumpTimer * 2.0) * Math.PI) * a.jumpHeight : 0;
      const stunJitterX = a.stunTimer > 0 ? (Math.random() - 0.5) * 0.36 : 0;
      const stunJitterZ = a.stunTimer > 0 ? (Math.random() - 0.5) * 0.36 : 0;
      a.bodyGroup.position.set(stunJitterX, Math.abs(Math.sin(ph)) * 0.28 + jumpY, stunJitterZ);
      a.bodyGroup.rotation.x = Math.sin(ph) * 0.11 * dir;
      a.bodyGroup.rotation.z = Math.cos(ph * 0.5) * 0.06;
      a.neckGroup.rotation.x = Math.sin(ph - 0.5) * 0.22;
      a.tailPivot.rotation.x = -0.2 + Math.sin(ph * 1.4) * 0.28;
      if (a.jockeyGroup.visible) {
        a.jockeyGroup.position.y = 1.66 + Math.sin(ph + 0.4) * 0.1;
      }

      a.legs.forEach(leg => {
        leg.pivot.rotation.x = Math.sin(ph + leg.phase) * 0.92;
      });

      // Emit occasional turf dust when galloping fast
      if (Math.abs(a.speed) > 9 && Math.random() < 0.18) {
        this.emitDust(pt.x, pt.z);
      }
    });

    // Live sorted order (finished horses sorted by finishTime, others by s)
    liveOrder = [...this.actors].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.s - a.s;
    });

    // Update Camera Smoothly!
    this.updateCamera(liveOrder, rawDt, leaderProgress);

    // Update confetti burst physics!
    for (let i = this.confetti.length - 1; i >= 0; i--) {
      const cf = this.confetti[i];
      cf.life -= rawDt;
      cf.vy -= 12.5 * rawDt;
      cf.mesh.position.x += cf.vx * rawDt;
      cf.mesh.position.y += cf.vy * rawDt;
      cf.mesh.position.z += cf.vz * rawDt;
      cf.mesh.rotation.x += cf.rx * rawDt;
      cf.mesh.rotation.y += cf.ry * rawDt;
      if (cf.mesh.position.y < 0.08) {
        cf.mesh.position.y = 0.08;
        cf.vy = 0;
        cf.vx *= 0.92;
        cf.vz *= 0.92;
      }
      if (cf.life <= 0) {
        this.confettiGroup.remove(cf.mesh);
        this.confetti.splice(i, 1);
      }
    }

    // Pulse red target lock ring if a horse is targeted
    this.actors.forEach(a => {
      if (a.targetRing && a.targetRing.visible) {
        const sc = 1 + Math.sin(nowSec * 9) * 0.14;
        a.targetRing.scale.set(sc, sc, 1);
      }
    });

    // Finish trigger slightly after top 4 cross the post
    const top4Done = liveOrder.slice(0, 4).every(a => a.finished);
    const finishedNow = this.racePhase === "racing" && (allFinished || (top4Done && this.raceElapsed > (liveOrder[3]?.finishTime || 20) + 1.1));
    if (finishedNow) {
      this.racePhase = "finished";
      if (liveOrder[0]) {
        this.burstConfetti(liveOrder[0].root.position);
        liveOrder[0].isWinnerDance = true;
        this.showHorseFx(liveOrder[0], "👑", 5.0);
        liveOrder.slice(1).forEach(a => {
          a.isLoserCry = true;
          this.showHorseFx(a, "💧", 4.5);
        });
      }
    }

    // Animate winner happy victory dance & loser drooping heads post-race!
    if (this.racePhase === "finished") {
      this.actors.forEach(a => {
        if (a.isWinnerDance) {
          a.bodyGroup.position.y = Math.abs(Math.sin(nowSec * 10)) * 0.95;
          a.root.rotation.y += rawDt * 4.2;
          a.neckGroup.rotation.x = Math.sin(nowSec * 14) * 0.35;
        } else if (a.isLoserCry) {
          a.neckGroup.rotation.x = 0.42;
        }
      });
    }

    this.renderer.render(this.scene, this.camera);
    return {
      progress: Math.min(1, leaderProgress),
      liveOrder,
      finished: finishedNow,
      effectiveSlowMo: inPhotoZone
    };
  }

  updateCamera(liveOrder, dt, progress) {
    if (!liveOrder.length) return;
    const leader = liveOrder[0];
    const followActor =
      this.cameraMode === "follow"
        ? this.actors.find(a => a.horse.no === this.followHorseNo) || leader
        : leader;

    const targetPos = new Vector3();
    const lookAt = new Vector3();

    if (this.cameraMode === "aerial") {
      targetPos.set(leader.root.position.x * 0.35, 92, leader.root.position.z * 0.45 + 42);
      lookAt.set(leader.root.position.x * 0.6, 0, leader.root.position.z * 0.6);
    } else if (this.cameraMode === "finish") {
      const fp = sampleOvalPoint(this.finishS - 3, TRACK_W * 0.5);
      targetPos.set(fp.x - 16, 4.8, fp.z - 14);
      lookAt.set(leader.root.position.x, 1.8, leader.root.position.z);
    } else if (this.cameraMode === "follow") {
      const ptBehind = sampleOvalPoint(followActor.s - 10, followActor.lane + 3.2);
      targetPos.set(ptBehind.x, 5.2, ptBehind.z);
      const ptAhead = sampleOvalPoint(followActor.s + 8, followActor.lane);
      lookAt.set(ptAhead.x, 2.0, ptAhead.z);
    } else {
      const focusS = leader.s - 3.5;
      if (progress > 0.76) {
        const camPt = sampleOvalPoint(focusS + 10, -11.5);
        targetPos.set(camPt.x, 7.2, camPt.z);
      } else {
        const camPt = sampleOvalPoint(focusS - 9, TRACK_W + 11);
        targetPos.set(camPt.x, 13.5, camPt.z);
      }
      lookAt.set(leader.root.position.x, 1.9, leader.root.position.z);
    }

    const lerpAmt = Math.min(1, dt * 4.5);
    this.camera.position.lerp(targetPos, lerpAmt);
    if (this.cameraShakeTimer > 0) {
      this.cameraShakeTimer = Math.max(0, this.cameraShakeTimer - dt);
      const mag = this.cameraShakeTimer * 1.4;
      this.camera.position.x += (Math.random() - 0.5) * mag;
      this.camera.position.y += (Math.random() - 0.5) * mag;
    }
    this.cameraLookTarget.lerp(lookAt, Math.min(1, dt * 6.5));
    this.camera.lookAt(this.cameraLookTarget);
  }
}
