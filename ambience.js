import { createTicker } from "./engine/index.js"

/**
 * The soundscape, built on the engine's synthesised sounds: overlapping short
 * bursts of rain, an engine purr and gravel make a steady bed, and birds sing
 * now and then from somewhere in the trees.
 */
export function createAmbience(audio) {
  audio.define("rain", () => audio.noise({ duration: 0.5, frequency: 1400, type: "highpass", gain: 0.05 }))
  audio.define("purr", ({ rpm = 50, load = 0 }) =>
    audio.tone({ frequency: rpm, type: "triangle", duration: 0.16, gain: 0.07 + load * 0.05, attack: 0.03 }))
  audio.define("gravel", ({ amount = 1 }) => audio.noise({ duration: 0.18, frequency: 700, type: "bandpass", gain: 0.12 * amount }))
  audio.define("bird", () => {
    const base = 2200 + Math.random() * 1800
    let delay = 0
    for (let i = 0, n = 2 + Math.floor(Math.random() * 5); i < n; i++) {
      const len = 0.06 + Math.random() * 0.14
      const f = base * (0.8 + Math.random() * 0.5)
      audio.tone({ frequency: f, type: "sine", duration: len, gain: 0.03 + Math.random() * 0.03, slide: f * (Math.random() < 0.5 ? 0.35 : -0.25), attack: 0.015, delay })
      delay += len + 0.03 + Math.random() * 0.08
    }
  })

  let car = null, throttle = 0
  const rain = createTicker(0.22, () => audio.play("rain", { vary: 0.08 }))
  const engine = createTicker(0.1, () => {
    const s = Math.abs(car.speed)
    audio.play("purr", { rpm: 42 + s * 3.2 + Math.max(0, throttle) * 10, load: Math.min(s / 24, 1) })
  })
  const gravel = createTicker(0.12, () => {
    const amount = car.offRoad * Math.min(Math.abs(car.speed) / 10, 1)
    if (amount > 0.05) audio.play("gravel", { amount, vary: 0.2 })
  })
  let nextBird = 1

  return {
    /** Called every frame with the local car. */
    update(dt, localCar, localThrottle) {
      if (!audio.ready || audio.muted) return
      car = localCar
      throttle = localThrottle
      rain.update(dt)
      engine.update(dt)
      gravel.update(dt)
      nextBird -= dt
      if (nextBird <= 0) {
        audio.play("bird")
        nextBird = 1.5 + Math.random() * 5
      }
    },
  }
}
