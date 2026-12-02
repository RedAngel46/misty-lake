import * as THREE from "three"
import { models, math } from "./engine/index.js"
import { heightAt, roadInfo, shoreRadius, ROAD_WIDTH } from "./world.js"

/**
 * A car is plain data, so it can be sent over a network as-is later:
 * { id, x, y, z, heading, pitch, roll, speed, steer, color }.
 * The local car is stepped by `driveCar`; a remote car's state would be set from
 * the network and drawn by the same `syncCarView`.
 */
export function createCar({ id, x, z, heading, color = "#3f5b4a" }) {
  return { id, x, z, y: heightAt(x, z), heading, pitch: 0, roll: 0, speed: 0, steer: 0, color, roadHint: -1, offRoad: 0, bump: 0 }
}

const MAX_ROAD = 24
const MAX_OFF = 11
const ACCEL = 7
const BRAKE = 18
const REVERSE = 7

/**
 * One arcade step, in two halves around the engine's physics step:
 * `driveCar` turns the controls into the body's velocity, then after
 * `physics.step(dt)` has pushed it off trees and rocks, `settleCar` reads it back.
 * `controls` is { throttle: -1..1, steer: -1..1, brake: bool }.
 */
export function driveCar(car, controls, dt, body) {
  const info = roadInfo(car.x, car.z, car.roadHint)
  car.roadHint = info.index
  car.offRoad = math.damp(car.offRoad, info.dist > ROAD_WIDTH / 2 + 0.6 ? 1 : 0, 5, dt)
  const top = math.lerp(MAX_ROAD, MAX_OFF, car.offRoad)

  const { throttle, steer, brake } = controls
  if (brake) car.speed = math.moveTowards(car.speed, 0, BRAKE * dt)
  else if (throttle > 0) car.speed = car.speed < -0.5 ? car.speed + BRAKE * throttle * dt : math.moveTowards(car.speed, top, ACCEL * throttle * dt)
  else if (throttle < 0) car.speed = car.speed > 0.5 ? car.speed + BRAKE * throttle * dt : math.moveTowards(car.speed, -REVERSE, ACCEL * 0.6 * -throttle * dt)
  else car.speed = math.moveTowards(car.speed, 0, (1.5 + Math.abs(car.speed) * 0.12) * dt)
  // Off the asphalt the ground drags the car down to a crawl, gently.
  if (car.speed > top) car.speed = math.moveTowards(car.speed, top, 8 * dt)

  car.steer = math.damp(car.steer, steer, 5, dt)
  const grip = 1 / (1 + Math.abs(car.speed) / 28)
  const yawRate = car.steer * 1.7 * math.clamp(Math.abs(car.speed) / 4, 0, 1) * grip * Math.sign(car.speed)
  car.heading -= yawRate * dt

  const fx = -Math.sin(car.heading), fz = -Math.cos(car.heading)
  body.position.set(car.x, car.y + 1, car.z)
  body.velocity.set(fx * car.speed, 0, fz * car.speed)
}

export function settleCar(car, body, dt) {
  let nx = body.position.x
  let nz = body.position.z
  // Trees, rocks and the cabin, from the physics contacts.
  car.bump = body.contacts.length ? Math.abs(car.speed) : 0
  // The water's edge and the valley rim are curves the engine's boxes and spheres can't describe.
  const r = Math.hypot(nx, nz), theta = Math.atan2(nz, nx)
  const inner = shoreRadius(theta) - 2.5
  if (r < inner) {
    nx = Math.cos(theta) * inner
    nz = Math.sin(theta) * inner
    car.bump = Math.max(car.bump, Math.abs(car.speed) * 0.5)
  }
  const outer = 290
  if (r > outer || Math.abs(nx) > 300 || Math.abs(nz) > 300) {
    nx = Math.cos(theta) * Math.min(r, outer)
    nz = Math.sin(theta) * Math.min(r, outer)
    car.bump = Math.max(car.bump, Math.abs(car.speed))
  }
  if (car.bump > 0) car.speed *= Math.exp(-6 * dt)

  car.x = nx
  car.z = nz
  const ground = heightAt(nx, nz, roadInfo(nx, nz, car.roadHint))
  car.y = math.damp(car.y, ground, 18, dt)

  // Lean the body into slopes and corners.
  const fx = -Math.sin(car.heading), fz = -Math.cos(car.heading)
  const front = heightAt(nx + fx * 1.6, nz + fz * 1.6)
  const back = heightAt(nx - fx * 1.6, nz - fz * 1.6)
  const lx = -fz, lz = fx // the car's right side
  const right_ = heightAt(nx + lx * 0.9, nz + lz * 0.9)
  const left_ = heightAt(nx - lx * 0.9, nz - lz * 0.9)
  car.pitch = math.damp(car.pitch, Math.atan2(front - back, 3.2), 8, dt)
  car.roll = math.damp(car.roll, Math.atan2(right_ - left_, 1.8) + car.steer * car.speed * 0.004, 6, dt)
}

// --- What a car looks like ---------------------------------------------------

/** An old station wagon with a canoe on the roof. Faces -Z. */
export function createCarView(color) {
  const root = new THREE.Group()
  const body = new THREE.Group()
  root.add(body)
  const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.3 })
  const trim = new THREE.MeshStandardMaterial({ color: "#c8c2b6", roughness: 0.3, metalness: 0.8 })
  const glass = new THREE.MeshStandardMaterial({ color: "#4a5a62", roughness: 0.08, metalness: 0.7 })
  const dark = new THREE.MeshStandardMaterial({ color: "#1b1b1b", roughness: 0.8 })

  body.add(models.box([1.9, 0.62, 4.5], { material: paint, radius: 0.2, position: [0, 0.72, 0] }))
  body.add(models.box([1.72, 0.62, 2.9], { material: glass, radius: 0.16, position: [0, 1.28, 0.45] }))
  body.add(models.box([1.78, 0.1, 2.95], { material: paint, radius: 0.05, position: [0, 1.6, 0.45] }))
  body.add(models.box([1.96, 0.16, 0.2], { material: trim, radius: 0.06, position: [0, 0.5, -2.27] }))
  body.add(models.box([1.96, 0.16, 0.2], { material: trim, radius: 0.06, position: [0, 0.5, 2.27] }))
  // Wood side panels, the giveaway of a seventies wagon.
  const woodPanel = new THREE.MeshStandardMaterial({ color: "#7a5434", roughness: 0.7 })
  for (const sx of [-0.96, 0.96]) body.add(models.box([0.04, 0.34, 3.4], { material: woodPanel, position: [sx, 0.78, 0.2] }))

  const headlight = new THREE.MeshStandardMaterial({ color: "#fff3d6", emissive: "#ffe2a8", emissiveIntensity: 1.2 })
  const taillight = new THREE.MeshStandardMaterial({ color: "#7a1612", emissive: "#d11f17", emissiveIntensity: 0.6 })
  for (const sx of [-0.62, 0.62]) {
    const h = new THREE.Mesh(new THREE.CircleGeometry(0.17, 16), headlight)
    h.position.set(sx, 0.8, -2.26)
    h.rotation.y = Math.PI
    body.add(h)
    const t = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.16), taillight)
    t.position.set(sx, 0.85, 2.26)
    body.add(t)
  }

  // Roof rack and canoe.
  for (const z of [-0.4, 1.3]) body.add(models.box([1.7, 0.06, 0.08], { material: dark, position: [0, 1.7, z] }))
  const canoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 4.4, 6, 12), new THREE.MeshStandardMaterial({ color: "#b4472c", roughness: 0.55 }))
  canoe.rotation.x = Math.PI / 2
  canoe.scale.set(0.85, 1, 0.42)
  canoe.position.set(0, 1.86, 0.4)
  body.add(canoe)

  const wheels = []
  const wheelGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.3, 18).rotateZ(Math.PI / 2)
  const hubGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.32, 10).rotateZ(Math.PI / 2)
  for (const [x, z, front] of [[-0.88, -1.45, true], [0.88, -1.45, true], [-0.88, 1.5, false], [0.88, 1.5, false]]) {
    const pivot = new THREE.Group()
    pivot.position.set(x, 0.4, z)
    const wheel = new THREE.Group()
    wheel.add(new THREE.Mesh(wheelGeo, dark), new THREE.Mesh(hubGeo, trim))
    pivot.add(wheel)
    root.add(pivot)
    wheels.push({ pivot, wheel, front })
  }
  models.castShadows(root)
  root.userData = { body, wheels, spin: 0 }
  return root
}

export function syncCarView(view, car, dt) {
  view.position.set(car.x, car.y, car.z)
  view.rotation.set(car.pitch, car.heading, car.roll, "YXZ")
  const u = view.userData
  u.spin -= (car.speed / 0.4) * dt
  // A little suspension bob on rough ground.
  u.body.position.y = car.offRoad * Math.sin(u.spin * 0.7) * 0.025 * math.clamp(Math.abs(car.speed) / 6, 0, 1)
  for (const w of u.wheels) {
    w.wheel.rotation.x = u.spin
    if (w.front) w.pivot.rotation.y = -car.steer * 0.45
  }
}
