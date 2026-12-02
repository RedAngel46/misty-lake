import * as THREE from "three"
import { createGame, followCamera, createPhysics, createParticles, createAmbience as createWeather } from "./engine/index.js"
import { buildWorld, heightAt, roadInfo, startPose, PALETTE } from "./world.js"
import { createCar, driveCar, settleCar, createCarView, syncCarView } from "./car.js"
import { createAmbience } from "./ambience.js"

const game = createGame({
  background: PALETTE.fog,
  fov: 58,
  far: 1200,
  exposure: 1.15,
  actions: { mute: ["KeyM"] },
})

// Gravity is off: the terrain sets each car's height, the physics only keeps cars out of trees and rocks.
const physics = createPhysics({ gravity: 0 })
const world = buildWorld(game.scene, game.renderer, physics)
const ambience = createAmbience(game.audio)

// Every car in the valley by id. Only "me" is driven here; other players' cars
// would be added to this map with their state coming from the network.
const cars = new Map()
const views = new Map()
const me = createCar({ id: "me", ...startPose(), color: "#3f5b4a" })
cars.set(me.id, me)
const myBody = physics.addBody({ radius: 1.1, height: 1.4, gravityScale: 0 })

function viewFor(car) {
  if (!views.has(car.id)) views.set(car.id, game.add(createCarView(car.color)))
  return views.get(car.id)
}

// The camera follows the car's heading only, so slopes don't tip the horizon.
const chase = new THREE.Object3D()
const rig = followCamera(game.engine, chase, { distance: 8.5, height: 3.1, stiffness: 4, lookHeight: 1.4 })
const startHeading = me.heading
game.camera.position.set(me.x + Math.sin(startHeading) * 12, me.y + 5, me.z + Math.cos(startHeading) * 12)

// Light rain from the engine's drifting field, riding along with the car.
createWeather(game.engine, { count: 2200, radius: 40, color: "#e6e1d4", size: 0.15, drift: 15, follow: chase })
// Dust kicked up by the tyres off the asphalt.
const dust = createParticles(game.engine, { max: 400, size: 0.9, color: "#b9a88a", gravity: 0, blending: THREE.NormalBlending })

game.hud.keys({ "WASD / arrows": "drive", Space: "brake", R: "back to road", M: "sound" })
game.hud.toast("Misty Lake — no clock, no score. Just drive.", { at: "top-center", duration: 6000 })
setTimeout(() => game.hud.root?.querySelector?.(".hud-keys")?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 1500, fill: "forwards" }), 14000)

game.onUpdate((dt, elapsed) => {
  const throttle = -game.input.move.y
  const controls = { throttle, steer: game.input.move.x, brake: game.input.down("jump") }
  driveCar(me, controls, dt, myBody)
  physics.step(dt)
  settleCar(me, myBody, dt)

  if (game.input.pressed("restart")) {
    // Back onto the centreline, facing along the road the way the car was pointing.
    const info = roadInfo(me.x, me.z)
    const dir = Math.sign(-Math.sin(me.heading) * info.dx - Math.cos(me.heading) * info.dz) || 1
    Object.assign(me, createCar({ id: me.id, x: info.px, z: info.pz, heading: Math.atan2(-info.dx * dir, -info.dz * dir), color: me.color }))
  }
  if (game.input.pressed("mute")) game.hud.toast(game.audio.toggleMute().muted ? "Sound off" : "Sound on", { duration: 1200 })

  for (const car of cars.values()) syncCarView(viewFor(car), car, dt)
  ambience.update(dt, me, throttle)
  if (me.bump > 6) rig.shake(Math.min(me.bump / 60, 0.25))

  chase.position.set(me.x, me.y, me.z)
  chase.rotation.set(0, me.heading, 0)
  rig.distance = 8.5 + Math.abs(me.speed) * 0.06

  if (me.offRoad > 0.5 && Math.abs(me.speed) > 3) {
    dust.stream([me.x + Math.sin(me.heading) * 2, me.y + 0.3, me.z + Math.cos(me.heading) * 2], dt, { rate: Math.abs(me.speed) * 1.5, speed: 1, lifetime: 1.4, gravityScale: -0.1, drag: 2 })
  }

  world.follow(chase.position, game.camera, elapsed)
})

// After the chase camera: never let it dip into a hillside.
game.onLateUpdate(() => {
  const cam = game.camera.position
  const floor = heightAt(cam.x, cam.z) + 1.2
  if (cam.y < floor) cam.y = floor
})
