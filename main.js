import * as THREE from "three"
import { createGame, followCamera, math } from "./engine/index.js"
import { buildWorld, heightAt, roadInfo, startPose, PALETTE } from "./world.js"
import { createCar, driveCar, createCarView, syncCarView } from "./car.js"
import { createAmbience } from "./ambience.js"

const game = createGame({
  background: PALETTE.fog,
  fov: 58,
  far: 1200,
  exposure: 1.15,
  actions: { mute: ["KeyM"] },
})

const world = buildWorld(game.scene, game.renderer)
const ambience = createAmbience()

// Every car in the valley by id. Only "me" is driven here; other players' cars
// would be added to this map with their state coming from the network.
const cars = new Map()
const views = new Map()
const me = createCar({ id: "me", ...startPose(), color: "#3f5b4a" })
cars.set(me.id, me)

function viewFor(car) {
  if (!views.has(car.id)) views.set(car.id, game.add(createCarView(car.color)))
  return views.get(car.id)
}

// The camera follows the car's heading only, so slopes don't tip the horizon.
const chase = new THREE.Object3D()
const rig = followCamera(game.engine, chase, { distance: 8.5, height: 3.1, stiffness: 4, lookHeight: 1.4 })
const startHeading = me.heading
game.camera.position.set(me.x + Math.sin(startHeading) * 12, me.y + 5, me.z + Math.cos(startHeading) * 12)

// Light rain, in a box that travels with the camera.
const DROPS = 1800
const RAIN = { w: 70, h: 34 }
const rainPos = new Float32Array(DROPS * 6)
const drops = []
for (let i = 0; i < DROPS; i++) drops.push({ x: math.randRange(-RAIN.w / 2, RAIN.w / 2), y: math.randRange(0, RAIN.h), z: math.randRange(-RAIN.w / 2, RAIN.w / 2), v: math.randRange(14, 19) })
const rainGeo = new THREE.BufferGeometry()
rainGeo.setAttribute("position", new THREE.BufferAttribute(rainPos, 3))
const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: "#d9d6cc", transparent: true, opacity: 0.28, depthWrite: false }))
rain.frustumCulled = false
game.add(rain)
const wind = new THREE.Vector2(1.4, 0.6)

game.hud.keys({ "WASD / arrows": "drive", Space: "brake", R: "back to road", M: "sound" })
game.hud.toast("Misty Lake — no clock, no score. Just drive.", { at: "top-center", duration: 6000 })
setTimeout(() => game.hud.root?.querySelector?.(".hud-keys")?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 1500, fill: "forwards" }), 14000)

game.onUpdate((dt, elapsed) => {
  const throttle = -game.input.move.y
  const controls = { throttle, steer: game.input.move.x, brake: game.input.down("jump") }
  driveCar(me, controls, dt, world.colliders)

  if (game.input.pressed("restart")) {
    // Back onto the centreline, facing along the road the way the car was pointing.
    const info = roadInfo(me.x, me.z)
    const dir = Math.sign(-Math.sin(me.heading) * info.dx - Math.cos(me.heading) * info.dz) || 1
    Object.assign(me, createCar({ id: me.id, x: info.px, z: info.pz, heading: Math.atan2(-info.dx * dir, -info.dz * dir), color: me.color }))
  }
  if (game.input.pressed("mute")) game.hud.toast(ambience.toggleMute() ? "Sound off" : "Sound on", { duration: 1200 })

  for (const car of cars.values()) syncCarView(viewFor(car), car, dt)
  ambience.update(dt, me, throttle)
  if (me.bump > 6) rig.shake(Math.min(me.bump / 60, 0.25))

  chase.position.set(me.x, me.y, me.z)
  chase.rotation.set(0, me.heading, 0)
  rig.distance = 8.5 + Math.abs(me.speed) * 0.06

  // Rain falls, slanted by the wind, and wraps around the camera.
  const cam = game.camera.position
  for (let i = 0; i < DROPS; i++) {
    const d = drops[i]
    d.y -= d.v * dt
    if (d.y < 0) d.y += RAIN.h
    const x = cam.x + math.wrap(d.x + wind.x * elapsed - cam.x, -RAIN.w / 2, RAIN.w / 2)
    const z = cam.z + math.wrap(d.z + wind.y * elapsed - cam.z, -RAIN.w / 2, RAIN.w / 2)
    const y = cam.y - RAIN.h / 2 + d.y
    const k = i * 6
    rainPos[k] = x
    rainPos[k + 1] = y
    rainPos[k + 2] = z
    rainPos[k + 3] = x - wind.x * 0.05
    rainPos[k + 4] = y + 0.55
    rainPos[k + 5] = z - wind.y * 0.05
  }
  rainGeo.attributes.position.needsUpdate = true

  world.follow(chase.position, game.camera, elapsed)
})

// After the chase camera: never let it dip into a hillside.
game.onLateUpdate(() => {
  const cam = game.camera.position
  const floor = heightAt(cam.x, cam.z) + 1.2
  if (cam.y < floor) cam.y = floor
})
