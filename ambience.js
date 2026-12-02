/**
 * The soundscape: steady rain, birds in the trees, a soft engine and tyres on gravel.
 * These play continuously, which the engine's one-shot sounds can't, so this owns
 * its own audio graph. Browsers only allow sound after a key or tap.
 */
export function createAmbience() {
  let ctx = null
  let master, engineOsc, engineSub, engineFilter, engineGain, gravelGain, rainGain
  let birdTimer = 0
  let muted = false

  function loopNoise(seconds) {
    const buffer = ctx.createBuffer(2, ctx.sampleRate * seconds, ctx.sampleRate)
    for (let c = 0; c < 2; c++) {
      const d = buffer.getChannelData(c)
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    }
    const src = ctx.createBufferSource()
    src.buffer = buffer
    src.loop = true
    return src
  }

  function start() {
    if (ctx) return ctx.state === "suspended" && ctx.resume()
    const Ctx = window.AudioContext ?? window.webkitAudioContext
    if (!Ctx) return
    ctx = new Ctx()
    master = ctx.createGain()
    master.gain.value = muted ? 0 : 0.8
    master.connect(ctx.destination)

    // Rain: broadband hiss shaped toward a soft patter.
    const rain = loopNoise(3)
    const hp = ctx.createBiquadFilter()
    hp.type = "highpass"
    hp.frequency.value = 900
    const lp = ctx.createBiquadFilter()
    lp.type = "lowpass"
    lp.frequency.value = 6500
    rainGain = ctx.createGain()
    rainGain.gain.value = 0.09
    rain.connect(hp).connect(lp).connect(rainGain).connect(master)
    rain.start()

    // Engine: two detuned saws through a low filter, more purr than roar.
    engineOsc = ctx.createOscillator()
    engineOsc.type = "sawtooth"
    engineSub = ctx.createOscillator()
    engineSub.type = "triangle"
    engineFilter = ctx.createBiquadFilter()
    engineFilter.type = "lowpass"
    engineFilter.frequency.value = 300
    engineGain = ctx.createGain()
    engineGain.gain.value = 0
    engineOsc.connect(engineFilter)
    engineSub.connect(engineFilter)
    engineFilter.connect(engineGain).connect(master)
    engineOsc.start()
    engineSub.start()

    // Tyres on gravel and grass.
    const gravel = loopNoise(2)
    const bp = ctx.createBiquadFilter()
    bp.type = "bandpass"
    bp.frequency.value = 700
    bp.Q.value = 0.6
    gravelGain = ctx.createGain()
    gravelGain.gain.value = 0
    gravel.connect(bp).connect(gravelGain).connect(master)
    gravel.start()
  }

  // A thrush-like phrase: a few quick whistled notes, panned somewhere in the trees.
  function bird() {
    const pan = ctx.createStereoPanner()
    pan.pan.value = Math.random() * 1.6 - 0.8
    const out = ctx.createGain()
    out.gain.value = 0.035 + Math.random() * 0.035
    pan.connect(out).connect(master)
    const base = 2200 + Math.random() * 1800
    const notes = 2 + Math.floor(Math.random() * 5)
    let t = ctx.currentTime + 0.05
    for (let i = 0; i < notes; i++) {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.type = "sine"
      const f = base * (0.8 + Math.random() * 0.5)
      const len = 0.06 + Math.random() * 0.14
      o.frequency.setValueAtTime(f, t)
      o.frequency.exponentialRampToValueAtTime(f * (Math.random() < 0.5 ? 1.35 : 0.75), t + len)
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(1, t + 0.015)
      g.gain.exponentialRampToValueAtTime(0.0001, t + len)
      o.connect(g).connect(pan)
      o.start(t)
      o.stop(t + len + 0.02)
      t += len + 0.03 + Math.random() * 0.08
    }
  }

  for (const e of ["keydown", "pointerdown", "touchstart"]) window.addEventListener(e, start, { passive: true })

  return {
    toggleMute() {
      muted = !muted
      if (master) master.gain.setTargetAtTime(muted ? 0 : 0.8, ctx.currentTime, 0.1)
      return muted
    },
    /** Called every frame with the local car. */
    update(dt, car, throttle) {
      if (!ctx || ctx.state !== "running") return
      const now = ctx.currentTime
      const s = Math.abs(car.speed)
      const rpm = 42 + s * 3.2 + Math.max(0, throttle) * 10
      engineOsc.frequency.setTargetAtTime(rpm, now, 0.12)
      engineSub.frequency.setTargetAtTime(rpm * 0.502, now, 0.12)
      engineFilter.frequency.setTargetAtTime(220 + s * 18 + Math.max(0, throttle) * 200, now, 0.15)
      engineGain.gain.setTargetAtTime(0.05 + Math.min(s / 24, 1) * 0.05 + Math.abs(throttle) * 0.03, now, 0.2)
      gravelGain.gain.setTargetAtTime(car.offRoad * Math.min(s / 10, 1) * 0.22, now, 0.1)
      rainGain.gain.setTargetAtTime(0.08 + Math.min(s / 24, 1) * 0.04, now, 0.5)
      birdTimer -= dt
      if (birdTimer <= 0) {
        bird()
        birdTimer = 1.5 + Math.random() * 5
      }
    },
  }
}
