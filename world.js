import * as THREE from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"
import { models, materials, math } from "./engine/index.js"

// The whole valley is a pure function of position, so any player's game builds the same world.
const rand = math.createRandom(1971).next
const TAU = Math.PI * 2

// --- Noise ------------------------------------------------------------------

function hash(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453
  return s - Math.floor(s)
}
function valueNoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z)
  const xf = x - xi, zf = z - zi
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf)
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}
function fbm(x, z) {
  let sum = 0, amp = 0.5, f = 1
  for (let i = 0; i < 4; i++) {
    sum += valueNoise(x * f, z * f) * amp
    amp *= 0.5
    f *= 2.03
  }
  return sum
}

// --- Lake and road layout ----------------------------------------------------

export function shoreRadius(theta) {
  return 62 + 8 * Math.sin(3 * theta) + 5 * Math.cos(5 * theta + 1)
}
function roadRadius(theta) {
  return shoreRadius(theta) + 15 + 5 * Math.sin(2 * theta + 0.5)
}

/** Ground before the road is cut in: a lake bowl rising into forested hills. */
function baseHeight(x, z) {
  const r = Math.hypot(x, z)
  const shore = shoreRadius(Math.atan2(z, x))
  const d = r - shore
  if (d < 0) return 0.4 - math.smoothstep(math.clamp(-d / 22, 0, 1)) * 8
  const rise = math.smoothstep(math.clamp(d / 160, 0, 1))
  return 0.4 + d * 0.04 + rise * 38 * fbm(x * 0.012, z * 0.012) + fbm(x * 0.06, z * 0.06) * 2.2 * math.clamp(d / 10, 0, 1)
}

const ROAD_N = 480
export const ROAD_WIDTH = 8
const road = []
for (let i = 0; i < ROAD_N; i++) {
  const t = (i / ROAD_N) * TAU
  const r = roadRadius(t)
  road.push({ x: Math.cos(t) * r, z: Math.sin(t) * r, y: 0 })
}
for (const p of road) p.y = Math.max(1.2, baseHeight(p.x, p.z))
// Smooth the road's grade so it rolls instead of following every bump.
for (let pass = 0; pass < 40; pass++) {
  const ys = road.map((p) => p.y)
  for (let i = 0; i < ROAD_N; i++) road[i].y = (ys[(i - 1 + ROAD_N) % ROAD_N] + ys[i] * 2 + ys[(i + 1) % ROAD_N]) / 4
}

/** Distance to the road centreline, the road's height there and its direction. */
export function roadInfo(x, z, hint = -1) {
  let best = hint, bestD = Infinity
  if (hint < 0) {
    for (let i = 0; i < ROAD_N; i++) {
      const d = (road[i].x - x) ** 2 + (road[i].z - z) ** 2
      if (d < bestD) { bestD = d; best = i }
    }
  } else {
    // shortcut: walks from the last answer, so it assumes small moves per call (true for one car per frame).
    for (let k = -12; k <= 12; k++) {
      const i = (hint + k + ROAD_N) % ROAD_N
      const d = (road[i].x - x) ** 2 + (road[i].z - z) ** 2
      if (d < bestD) { bestD = d; best = i }
    }
  }
  let out = { dist: Math.sqrt(bestD), y: road[best].y, index: best, dx: 0, dz: 1, px: road[best].x, pz: road[best].z }
  for (const j of [best - 1, best]) {
    const a = road[(j + ROAD_N) % ROAD_N], b = road[(j + 1) % ROAD_N]
    const ex = b.x - a.x, ez = b.z - a.z
    const len2 = ex * ex + ez * ez
    const t = math.clamp(((x - a.x) * ex + (z - a.z) * ez) / len2, 0, 1)
    const px = a.x + ex * t, pz = a.z + ez * t
    const d = Math.hypot(x - px, z - pz)
    if (d <= out.dist) {
      const len = Math.sqrt(len2)
      out = { dist: d, y: a.y + (b.y - a.y) * t, index: best, dx: ex / len, dz: ez / len, px, pz }
    }
  }
  return out
}

/** The ground height everywhere, road included. */
export function heightAt(x, z, info = roadInfo(x, z)) {
  const w = 1 - math.smoothstep(math.clamp((info.dist - 5.5) / 14, 0, 1))
  return math.lerp(baseHeight(x, z), info.y, w)
}

export function startPose() {
  const a = road[0], b = road[1]
  return { x: a.x, z: a.z, heading: Math.atan2(-(b.x - a.x), -(b.z - a.z)) }
}

// --- Textures drawn in code -------------------------------------------------

function canvasTexture(size, draw, repeat = 1) {
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = size
  draw(canvas.getContext("2d"), size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = 8
  tex.repeat.set(repeat, repeat)
  return tex
}

function speckle(ctx, size, count, colors, maxR) {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[(rand() * colors.length) | 0]
    ctx.globalAlpha = 0.15 + rand() * 0.35
    ctx.beginPath()
    ctx.arc(rand() * size, rand() * size, 0.5 + rand() * maxR, 0, TAU)
    ctx.fill()
  }
  ctx.globalAlpha = 1
}

const groundTex = canvasTexture(256, (ctx, s) => {
  ctx.fillStyle = "#e6e2d2"
  ctx.fillRect(0, 0, s, s)
  speckle(ctx, s, 2600, ["#c4c8aa", "#f2ead2", "#aeb592", "#fff6dc", "#cfcab0"], 2.2)
}, 1)

const asphaltTex = (() => {
  const canvas = document.createElement("canvas")
  canvas.width = 128
  canvas.height = 256
  const ctx = canvas.getContext("2d")
  ctx.fillStyle = "#3b3d3f"
  ctx.fillRect(0, 0, 128, 256)
  for (let i = 0; i < 1800; i++) {
    const g = 40 + rand() * 40
    ctx.fillStyle = `rgba(${g},${g},${g + 3},0.5)`
    ctx.fillRect(rand() * 128, rand() * 256, 1.5, 1.5)
  }
  // Worn edge lines and a dashed yellow centre.
  ctx.fillStyle = "rgba(225,222,205,0.55)"
  ctx.fillRect(6, 0, 3, 256)
  ctx.fillRect(119, 0, 3, 256)
  ctx.fillStyle = "rgba(214,170,60,0.8)"
  ctx.fillRect(62, 0, 4, 120)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = 8
  return tex
})()

function softDot(inner = "rgba(255,255,255,1)") {
  return canvasTexture(128, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2)
    g.addColorStop(0, inner)
    g.addColorStop(1, "rgba(255,255,255,0)")
    ctx.fillStyle = g
    ctx.fillRect(0, 0, s, s)
  })
}

// --- The scene ---------------------------------------------------------------

export const PALETTE = {
  fog: "#cbb592",
  skyTop: "#97a2a4",
  skyLow: "#f3cf96",
  sun: "#ffc27a",
}

export function buildWorld(scene, renderer) {
  scene.background = materials.gradientTexture([[0, PALETTE.skyTop], [0.55, "#dcc8a4"], [1, PALETTE.skyLow]])
  scene.fog = new THREE.FogExp2(PALETTE.fog, 0.0105)

  // The water and the car's paint reflect this, so the lake picks up the evening sky.
  const envScene = new THREE.Scene()
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.MeshBasicMaterial({
    map: materials.gradientTexture([[0, PALETTE.skyTop], [0.5, "#d6c3a1"], [0.55, "#55604f"], [1, "#2b3128"]]),
    side: THREE.BackSide,
  })))
  const pmrem = new THREE.PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(envScene, 0.02).texture
  scene.environmentIntensity = 0.55

  // Golden-hour light: a low warm sun and a cool sky fill.
  const sun = new THREE.DirectionalLight(PALETTE.sun, 3.4)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 260 })
  sun.shadow.bias = -0.0005
  sun.shadow.normalBias = 0.04
  scene.add(sun, sun.target)
  const sunDir = new THREE.Vector3(-0.75, 0.22, -0.62).normalize()
  scene.add(new THREE.HemisphereLight("#e2d4b8", "#5c5238", 1.5))

  // A hazy sun disc low over the ridge.
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot("rgba(255,226,170,1)"), fog: false, depthWrite: false, transparent: true, opacity: 0.85 }))
  glow.scale.setScalar(160)
  glow.renderOrder = -1
  scene.add(glow)

  // Terrain.
  const SIZE = 640, SEG = 220
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.attributes.position
  const colors = new Float32Array(pos.count * 3)
  const col = new THREE.Color()
  const moss = new THREE.Color("#5f7046"), forest = new THREE.Color("#435034"), gravel = new THREE.Color("#7f7563"), mud = new THREE.Color("#5e5544"), shoal = new THREE.Color("#4f5a4c")
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i)
    const info = roadInfo(x, z)
    const y = heightAt(x, z, info)
    pos.setY(i, y)
    const n = fbm(x * 0.05, z * 0.05)
    col.copy(moss).lerp(forest, math.clamp((info.dist - 12) / 30, 0, 1) * 0.8 + n * 0.3)
    if (y < 1.1) col.lerp(mud, math.clamp((1.1 - y) / 0.9, 0, 1))
    if (y < -0.5) col.lerp(shoal, 0.7)
    col.lerp(gravel, 1 - math.smoothstep(math.clamp((info.dist - 4) / 4, 0, 1)))
    col.toArray(colors, i * 3)
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3))
  // Planar UVs in metres so the speckle tiles at a fixed size.
  const uv = geo.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / 6, pos.getZ(i) / 6)
  geo.computeVertexNormals()
  const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: groundTex, vertexColors: true, roughness: 0.95 }))
  ground.receiveShadow = true
  scene.add(ground)

  // The road ribbon, laid just above the terrain.
  const rp = [], ruv = [], rIdx = []
  let along = 0
  for (let i = 0; i <= ROAD_N; i++) {
    const a = road[i % ROAD_N], b = road[(i + 1) % ROAD_N]
    const dx = b.x - a.x, dz = b.z - a.z
    const len = Math.hypot(dx, dz)
    const nx = -dz / len, nz = dx / len
    const h = ROAD_WIDTH / 2
    rp.push(a.x + nx * h, a.y + 0.06, a.z + nz * h, a.x - nx * h, a.y + 0.06, a.z - nz * h)
    ruv.push(0, along / 10, 1, along / 10)
    along += len
    if (i < ROAD_N) {
      const k = i * 2
      rIdx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3)
    }
  }
  const roadGeo = new THREE.BufferGeometry()
  roadGeo.setAttribute("position", new THREE.Float32BufferAttribute(rp, 3))
  roadGeo.setAttribute("uv", new THREE.Float32BufferAttribute(ruv, 2))
  roadGeo.setIndex(rIdx)
  roadGeo.computeVertexNormals()
  const roadMesh = new THREE.Mesh(roadGeo, new THREE.MeshStandardMaterial({
    map: asphaltTex, roughness: 0.42, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: -2,
  }))
  roadMesh.receiveShadow = true
  scene.add(roadMesh)

  // The lake: dark, glassy, catching the sky.
  const water = new THREE.Mesh(new THREE.CircleGeometry(140, 96), new THREE.MeshStandardMaterial({
    color: "#2c3c3f", roughness: 0.06, metalness: 0.85, envMapIntensity: 1.4, transparent: true, opacity: 0.94,
  }))
  water.rotation.x = -Math.PI / 2
  water.position.y = 0
  water.receiveShadow = true
  scene.add(water)

  const colliders = buildForest(scene)
  buildShoreline(scene, colliders)
  buildCabin(scene, colliders)
  buildRidges(scene)
  const mist = buildMist(scene)

  return {
    sun,
    colliders,
    water,
    /** Keeps the sun's shadow box and disc around wherever the camera is. */
    follow(center, camera, elapsed) {
      sun.position.copy(center).addScaledVector(sunDir, 120)
      sun.target.position.copy(center)
      glow.position.copy(camera.position).addScaledVector(sunDir, 420)
      water.material.color.setHSL(0.5, 0.17, 0.2 + Math.sin(elapsed * 0.15) * 0.01)
      mist.update(elapsed, camera)
    },
  }
}

// --- Forest -----------------------------------------------------------------

function firGeometry() {
  const parts = [new THREE.CylinderGeometry(0.18, 0.3, 3, 6).translate(0, 1.5, 0)]
  const tiers = 5
  for (let i = 0; i < tiers; i++) {
    const r = 2.0 - i * 0.34
    const h = 3.4 - i * 0.3
    parts.push(new THREE.ConeGeometry(r, h, 9).translate(0, 2.4 + i * 1.9 + h / 2, 0))
  }
  // Darker low, lighter tips: baked as vertex colour so one draw call holds it all.
  const geos = parts.map((g, i) => {
    const c = i === 0 ? new THREE.Color("#4a3a2c") : new THREE.Color("#24331f").lerp(new THREE.Color("#4b5e38"), i / tiers)
    const n = g.attributes.position.count
    const arr = new Float32Array(n * 3)
    for (let k = 0; k < n; k++) c.toArray(arr, k * 3)
    g.setAttribute("color", new THREE.BufferAttribute(arr, 3))
    return g.toNonIndexed()
  })
  const merged = mergeGeometries(geos)
  merged.computeVertexNormals()
  return merged
}

function buildForest(scene) {
  const spots = []
  let tries = 0
  while (spots.length < 2600 && tries++ < 40000) {
    const t = rand() * TAU
    const r = shoreRadius(t) + 6 + Math.pow(rand(), 0.8) * 230
    const x = Math.cos(t) * r, z = Math.sin(t) * r
    if (Math.abs(x) > 315 || Math.abs(z) > 315) continue
    const info = roadInfo(x, z)
    if (info.dist < 9 + rand() * 4) continue
    // The lake side of the road stays a mostly open meadow, so the water is in view.
    if (r < roadRadius(t) && rand() < 0.85) continue
    // Clearings so it reads as a forest, not a carpet.
    if (fbm(x * 0.02 + 40, z * 0.02) < 0.36 && info.dist < 60) continue
    spots.push({ x, z, y: heightAt(x, z, info), s: 0.7 + rand() * 0.75 })
  }
  const mesh = new THREE.InstancedMesh(firGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true }), spots.length)
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3()
  const tint = new THREE.Color()
  spots.forEach((t, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * TAU)
    s.set(t.s, t.s * (0.9 + rand() * 0.5), t.s)
    p.set(t.x, t.y - 0.3, t.z)
    m.compose(p, q, s)
    mesh.setMatrixAt(i, m)
    mesh.setColorAt(i, tint.setHSL(0.25 + rand() * 0.06, 0.25, 0.55 + rand() * 0.3))
  })
  mesh.castShadow = true
  mesh.receiveShadow = true
  scene.add(mesh)
  return createColliderGrid(spots.map((t) => ({ x: t.x, z: t.z, r: 0.6 * t.s + 0.6 })))
}

/** A spatial hash of round obstacles, so the car only checks what is near it. */
function createColliderGrid(list) {
  const CELL = 10
  const grid = new Map()
  const key = (cx, cz) => cx * 10000 + cz
  const add = (c) => {
    const k = key(Math.floor(c.x / CELL), Math.floor(c.z / CELL))
    if (!grid.has(k)) grid.set(k, [])
    grid.get(k).push(c)
  }
  list.forEach(add)
  return {
    add,
    near(x, z) {
      const out = []
      const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL)
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(...(grid.get(key(cx + i, cz + j)) ?? []))
      return out
    },
  }
}

function buildShoreline(scene, colliders) {
  for (let i = 0; i < 46; i++) {
    const t = rand() * TAU
    const r = shoreRadius(t) + 1 + rand() * 4
    const x = Math.cos(t) * r, z = Math.sin(t) * r
    if (roadInfo(x, z).dist < 7) continue
    const size = 0.6 + rand() * 1.8
    const rock = models.rock({ radius: size, color: rand() < 0.5 ? "#6f6c64" : "#57584f" })
    rock.position.set(x, heightAt(x, z) + size * 0.2, z)
    scene.add(rock)
    colliders.add({ x, z, r: size * 0.9 })
  }
  // Drowned snags poking out of the shallows.
  const snag = new THREE.MeshStandardMaterial({ color: "#5c5348", roughness: 1 })
  for (let i = 0; i < 14; i++) {
    const t = rand() * TAU
    const r = shoreRadius(t) - 3 - rand() * 10
    const h = 2 + rand() * 4
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.22, h, 5), snag)
    mesh.position.set(Math.cos(t) * r, h / 2 - 1, Math.sin(t) * r)
    mesh.rotation.set((rand() - 0.5) * 0.5, 0, (rand() - 0.5) * 0.5)
    mesh.castShadow = true
    scene.add(mesh)
  }
}

function buildCabin(scene, colliders) {
  // A small cabin and dock on the north shore, a light already on inside.
  const t = -Math.PI / 2 + 0.25
  const shore = shoreRadius(t)
  const ux = Math.cos(t), uz = Math.sin(t)
  const cabinR = shore + 9
  const group = new THREE.Group()
  const wood = new THREE.MeshStandardMaterial({ color: "#6b4b35", roughness: 0.9 })
  const roofMat = new THREE.MeshStandardMaterial({ color: "#3d4540", roughness: 0.8 })
  const walls = new THREE.Mesh(new THREE.BoxGeometry(7, 3.4, 5.5), wood)
  walls.position.y = 1.7
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 4.6, 2.4, 4, 1), roofMat)
  roof.rotation.y = Math.PI / 4
  roof.scale.set(1.15, 1, 0.9)
  roof.position.y = 4.6
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.7, 2.4, 0.7), new THREE.MeshStandardMaterial({ color: "#6e665e", roughness: 1 }))
  chimney.position.set(2, 5, 0.8)
  const lit = new THREE.MeshStandardMaterial({ color: "#ffbe6b", emissive: "#ffa646", emissiveIntensity: 1.6 })
  for (const x of [-1.8, 1.8]) {
    const win = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1), lit)
    win.position.set(x, 2, 2.76)
    group.add(win)
  }
  const lamp = new THREE.PointLight("#ffae5c", 6, 14, 2)
  lamp.position.set(0, 2, 4)
  group.add(walls, roof, chimney, lamp)
  group.traverse((c) => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true } })
  const cx = ux * cabinR, cz = uz * cabinR
  group.position.set(cx, heightAt(cx, cz) - 0.2, cz)
  // Face the lake.
  group.rotation.y = Math.atan2(-ux, -uz)
  scene.add(group)
  colliders.add({ x: cx, z: cz, r: 4.6 })

  // Dock running out onto the water.
  const dock = new THREE.Group()
  const planks = new THREE.MeshStandardMaterial({ color: "#7a6450", roughness: 0.95 })
  const deck = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.2, 16), planks)
  deck.position.set(0, 0.55, -8)
  dock.add(deck)
  for (let k = 0; k < 6; k++) for (const sx of [-1.1, 1.1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.4), planks)
    post.position.set(sx, -0.5, -1 - k * 3)
    dock.add(post)
  }
  const boat = new THREE.Mesh(new THREE.CapsuleGeometry(0.5, 2.8, 4, 10), new THREE.MeshStandardMaterial({ color: "#8f3a2a", roughness: 0.6 }))
  boat.rotation.x = Math.PI / 2
  boat.scale.set(1, 1, 0.45)
  boat.position.set(1.9, 0.1, -12)
  dock.add(boat)
  dock.traverse((c) => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true } })
  const dx = ux * (shore + 2), dz = uz * (shore + 2)
  dock.position.set(dx, 0, dz)
  dock.rotation.y = Math.atan2(ux, uz)
  scene.add(dock)
}

function buildRidges(scene) {
  // Far ridgelines, pale with distance; fog is off so they stay as soft layers.
  const layers = [
    { r: 420, color: "#8d9693", h: 70 },
    { r: 520, color: "#a4a9a2", h: 110 },
  ]
  for (const layer of layers) {
    const seg = 160
    const pts = []
    for (let i = 0; i <= seg; i++) {
      const t = (i / seg) * TAU
      const h = layer.h * (0.35 + fbm(Math.cos(t) * 3 + layer.r, Math.sin(t) * 3) * 0.9)
      pts.push(Math.cos(t) * layer.r, -20, Math.sin(t) * layer.r, Math.cos(t) * layer.r, h, Math.sin(t) * layer.r)
    }
    const idx = []
    for (let i = 0; i < seg; i++) {
      const k = i * 2
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3))
    g.setIndex(idx)
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: layer.color, fog: false, side: THREE.DoubleSide }))
    mesh.renderOrder = -1
    scene.add(mesh)
  }
}

function buildMist(scene) {
  const tex = softDot("rgba(240,232,215,1)")
  const banks = []
  for (let i = 0; i < 70; i++) {
    const t = rand() * TAU
    const overLake = i < 40
    const r = overLake ? rand() * 60 : shoreRadius(t) + 30 + rand() * 120
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: overLake ? 0.32 : 0.22, color: "#efe6d6" })
    const sprite = new THREE.Sprite(mat)
    const x = Math.cos(t) * r, z = Math.sin(t) * r
    const size = 30 + rand() * 40
    sprite.scale.set(size, size * 0.28, 1)
    sprite.position.set(x, (overLake ? 1.5 : heightAt(x, z) + 3) + rand() * 3, z)
    sprite.userData = { x, z, phase: rand() * TAU, base: mat.opacity }
    banks.push(sprite)
    scene.add(sprite)
  }
  return {
    update(elapsed, camera) {
      for (const s of banks) {
        const { x, z, phase, base } = s.userData
        s.position.x = x + Math.sin(elapsed * 0.03 + phase) * 12
        s.position.z = z + Math.cos(elapsed * 0.025 + phase) * 8
        // Fade banks the camera drives into, so they never fill the screen.
        const d = s.position.distanceTo(camera.position)
        s.material.opacity = base * math.clamp((d - 8) / 25, 0, 1)
      }
    },
  }
}
