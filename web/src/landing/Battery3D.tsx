import './battery3d.css'
import { useEffect, useRef, type RefObject } from 'react'
import {
  BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, Fog, InstancedMesh, LineBasicMaterial, LineSegments,
  Matrix4, MeshBasicMaterial, OrthographicCamera, Scene, WebGLRenderer,
  SRGBColorSpace,
} from 'three'
import { palette } from '../lib/theme'
import type { Story } from './useStoryData'

/** The hero's background film: PeakShift's 1 MW / 2 MWh battery as what it is on site, a 20 ft containerised battery
 *  (BESS), reduced to its essence: the container's twelve edges in hairline and 96 module slabs inside, two rows of
 *  racks eight high. It fills the frame behind the centred hero and turns slowly, a full orbit every ORBIT_S seconds,
 *  while the modules play one real day (the story day's plan) in a 24 s loop: the charged level rises while the plan
 *  buys and falls while it sells. It is dimmed by colour (edges and charge mixed toward the black field), so the white
 *  claim and grey lead keep their contrast over it. Lazy-loaded (three is its own chunk); the loop runs only while the
 *  hero step is on screen; reduced motion gets one still frame, charged in mid-afternoon. */

const DEG = Math.PI / 180

/* ---- the object, in metres: ISO 20 ft container, base on y = 0, centred on x and z ---- */
const L = 6.06, W = 2.44, H = 2.59
const HX = L / 2, HZ = W / 2
const RACKS = 6, LEVELS = 8                       // racks per row (two rows: 12 racks × 8 slabs = 96 modules)
const RK = { w: 0.66, d: 0.6, h: 2.06, gap: 0.07, y0: 0.1 }
const MD = { w: 0.58, d: 0.52, h: 0.17 }
const PITCH = (RK.h - 0.16) / LEVELS
const ROW_Z = HZ - 0.12 - RK.d / 2
const RACK_X0 = -(RACKS * RK.w + (RACKS - 1) * RK.gap) / 2 + RK.w / 2   // the racks, centred along the container
const TY = H / 2                                  // orbit target height
const rackX = (r: number) => RACK_X0 + r * (RK.w + RK.gap)
const modY = (k: number) => RK.y0 + 0.08 + PITCH * k + PITCH / 2

/* ---- camera, and placement in the frame ---- */
const EL = 22 * DEG, AZ0 = -27 * DEG, ORBIT_S = 60, PAR_X = 4 * DEG, PAR_Y = 2 * DEG, DIST = 40
// Fitted, over a whole turn, to FIT_W x FIT_H of the frame, centred across it with its centre CY of the way down; under
// MIN_PX of height (a very short frame) it stays hidden rather than shrink to a speck.
const FIT_W = 0.9, FIT_H = 0.74, CY = 0.52, MIN_PX = 140
// Dimmed by colour toward the field, mixed in screen (sRGB) space: the charge's top face stays dark enough that the
// grey third line of the claim keeps 3:1 over it and the lead 4.5:1; the edges stay a quiet hairline.
const EDGE_DIM = 0.7, CHARGE_DIM = 0.68

/* ---- the day: one 15-minute block every 0.25 s, so 96 blocks loop in 24 s ---- */
const BLOCK_S = 0.25
const LEAD = 6                                    // the loop opens this many blocks before the first purchase

const IDLE = 0, CHARGE = 1, DISCHARGE = 2
/** soc: 97 positions (start of each block, then end of day), 0..1 of usable energy; mode per block. */
type Run = { soc: Float32Array; mode: Uint8Array; start: number; still: number }

function finish(soc: Float32Array, mode: Uint8Array): Run {
  const first = mode.indexOf(CHARGE)
  let top = 0
  for (let i = 1; i <= 96; i++) if (soc[i] > soc[top] + 1e-6) top = i
  let still = Math.min(95, top)
  while (still < 95 && mode[still] !== IDLE) still++
  return { soc, mode, start: Math.max(0, first - LEAD), still: still + 0.5 }
}

/** API down: a plain day, buy 11:00–15:00, sell 18:00–22:00. */
function synthetic(): Run {
  const soc = new Float32Array(97), mode = new Uint8Array(96)
  for (let i = 0; i <= 96; i++) soc[i] = i < 44 ? 0 : i <= 60 ? (i - 44) / 16 : i <= 72 ? 1 : i <= 88 ? 1 - (i - 72) / 16 : 0
  mode.fill(CHARGE, 44, 60)
  mode.fill(DISCHARGE, 72, 88)
  return finish(soc, mode)
}

/** The story day: PeakShift's own day-ahead plan when the API sends it, else the hindsight plan. */
function fromStory(story: Story | null): Run {
  if (!story) return synthetic()
  const { plans, battery: bat } = story.day
  const p = plans.scenario ?? plans.perfect
  if (p?.soc?.length !== 96 || p.charge?.length !== 96 || p.discharge?.length !== 96) return synthetic()
  const lo = bat.soc_min * bat.energy_mwh
  const span = Math.max(1e-6, bat.energy_mwh * (bat.soc_max - bat.soc_min))
  const norm = (v: number) => Math.max(0, Math.min(1, (v - lo) / span))
  const soc = new Float32Array(97), mode = new Uint8Array(96)
  soc[0] = norm(bat.soc_start * bat.energy_mwh)
  for (let b = 0; b < 96; b++) {
    soc[b + 1] = norm(p.soc[b])
    mode[b] = p.charge[b] > 1e-6 ? CHARGE : p.discharge[b] > 1e-6 ? DISCHARGE : IDLE
  }
  return finish(soc, mode)
}

/* ---- the line: segment pairs pushed into one flat array, drawn as one LineSegments ---- */
type Segs = number[]
const seg = (a: Segs, x1: number, y1: number, z1: number, x2: number, y2: number, z2: number) => { a.push(x1, y1, z1, x2, y2, z2) }
/** The container's twelve edges: the drawing's only line. */
function containerLines(): Segs {
  const a: Segs = []
  for (const y of [0, H]) for (const z of [-HZ, HZ]) seg(a, -HX, y, z, HX, y, z)
  for (const x of [-HX, HX]) for (const z of [-HZ, HZ]) seg(a, x, 0, z, x, H, z)
  for (const x of [-HX, HX]) for (const y of [0, H]) seg(a, x, y, -HZ, x, y, HZ)
  return a
}

/** View-space extents of the whole object over every pose the camera can take (a full turn, parallax included),
 *  relative to the orbit target; the frustum is fitted to these once per resize, so the object never leaves its bounds. */
function extents() {
  const pts: [number, number, number][] = []
  for (const sx of [-1, 1]) for (const y of [0, H]) for (const sz of [-1, 1]) pts.push([sx * HX, y, sz * HZ])
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (let az = 0; az < 2 * Math.PI; az += 0.5 * DEG) {
    for (const el of [EL - PAR_Y, EL, EL + PAR_Y]) {
      const sa = Math.sin(az), ca = Math.cos(az), se = Math.sin(el), ce = Math.cos(el)
      for (const [x, y, z] of pts) {
        const vx = x * ca - z * sa
        const vy = -x * se * sa + (y - TY) * ce - z * se * ca
        x0 = Math.min(x0, vx); x1 = Math.max(x1, vx); y0 = Math.min(y0, vy); y1 = Math.max(y1, vy)
      }
    }
  }
  return { x0, x1, y0, y1 }
}

type Disposable = { dispose(): void }
function mount(host: HTMLElement, pin: HTMLElement, run: RefObject<Run>) {
  const trash: Disposable[] = []
  const keep = <T extends Disposable>(x: T): T => { trash.push(x); return x }
  let renderer: WebGLRenderer | null = null
  let disposed = false, lost = false, running = false, fits = true, raf = 0, readyRaf = 0, last = 0, clock = 0
  let stepA = pin.dataset.step === 'a', inView = true
  const mq = matchMedia('(prefers-reduced-motion: reduce)')
  let reduced = mq.matches
  let vw = innerWidth, vh = innerHeight
  const ptr = { x: 0, y: 0 }, par = { x: 0, y: 0 }
  const cleanups: (() => void)[] = []

  const dispose = () => {
    if (disposed) return
    disposed = true
    running = false
    cancelAnimationFrame(raf); cancelAnimationFrame(readyRaf)
    cleanups.forEach((f) => f())
    host.removeAttribute('data-ready')
    for (const d of trash) d.dispose()
    if (renderer) {
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    }
  }

  try {
    renderer = new WebGLRenderer({ alpha: true, antialias: true })
    renderer.setClearColor(0x000000, 0)
    host.appendChild(renderer.domElement)
    const gl = renderer

    // Two colours and the field: hairline white for the drawing and the empty slots, mist teal for stored charge, both
    // mixed toward the field's black so the film stays behind the words.
    const p = palette()
    const field = getComputedStyle(host).getPropertyValue('--field-abyss').trim() || p.abyss   // the hero's black
    const C = { abyss: new Color(field), ground: new Color(p.ground), mist: new Color(p.mistTeal) }
    const dim = (c: Color, t: number) => {
      const a = c.getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace), f = C.abyss.getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace)
      return new Color().setRGB(a.r + (f.r - a.r) * t, a.g + (f.g - a.g) * t, a.b + (f.b - a.b) * t, SRGBColorSpace)
    }
    const EMPTY = { color: C.ground, a: 0.04 }, CHARGED = { color: dim(C.mist, CHARGE_DIM), a: 1 }
    const EDGE = dim(C.ground, EDGE_DIM)
    const mix = new Color()

    const scene = new Scene()
    // Depth cue by colour, not opacity: far edges settle toward the abyss field behind them.
    scene.fog = new Fog(C.abyss, DIST - 3.5, DIST + 11)
    const cam = new OrthographicCamera(-1, 1, 1, -1, 0.1, DIST * 2)

    // Module slabs: one InstancedMesh per level (12 racks each), so a level fills as one; the faces the camera sees
    // carry fixed tones (top full, front 0.82, end 0.66) so the slabs read as volumes without lighting. Instances run
    // back row then front row, so the blend draws far to near. Out of the fog: the charge keeps its true colour.
    const modGeo = keep(new BoxGeometry(MD.w, MD.h, MD.d))
    const shade = [0.66, 0.66, 1, 0.5, 0.82, 0.66]   // +x, -x, +y, -y, +z, -z
    const col = new Float32Array(24 * 3)
    for (let v = 0; v < 24; v++) col.fill(shade[Math.floor(v / 4)], v * 3, v * 3 + 3)
    modGeo.setAttribute('color', new Float32BufferAttribute(col, 3))
    const m = new Matrix4()
    const fills: MeshBasicMaterial[] = []
    for (let k = 0; k < LEVELS; k++) {
      const fm = keep(new MeshBasicMaterial({ color: EMPTY.color, vertexColors: true, transparent: true, opacity: EMPTY.a, depthWrite: false, fog: false }))
      const mesh = keep(new InstancedMesh(modGeo, fm, RACKS * 2))
      let i = 0
      for (const z of [-ROW_Z, ROW_Z]) for (let r = 0; r < RACKS; r++) mesh.setMatrixAt(i++, m.makeTranslation(rackX(r), modY(k), z))
      mesh.renderOrder = 1
      scene.add(mesh)
      fills.push(fm)
    }

    const lineGeo = keep(new BufferGeometry())
    lineGeo.setAttribute('position', new Float32BufferAttribute(containerLines(), 3))
    const outline = new LineSegments(lineGeo, keep(new LineBasicMaterial({ color: EDGE, depthWrite: false })))
    outline.renderOrder = 2
    scene.add(outline)

    const ext = extents()

    const paint = () => {
      const r = run.current
      const u = reduced ? r.still : (clock / BLOCK_S + r.start) % 96
      const b = Math.min(95, Math.floor(u)), f = u - b
      const level = (r.soc[b] + (r.soc[b + 1] - r.soc[b]) * f) * LEVELS
      for (let k = 0; k < LEVELS; k++) {
        const on = Math.max(0, Math.min(1, level - k))      // the top charged level fills smoothly
        // Mixed premultiplied (colour weighted by its alpha), so a filling slab only ever moves from the faint empty
        // tone to the dim charge; a straight mix of white and teal would flash a bright grey half way.
        const a = EMPTY.a + (CHARGED.a - EMPTY.a) * on
        fills[k].color.copy(EMPTY.color).multiplyScalar(EMPTY.a * (1 - on)).add(mix.copy(CHARGED.color).multiplyScalar(CHARGED.a * on)).multiplyScalar(1 / a)
        fills[k].opacity = a
      }
      const az = AZ0 + (reduced ? 0 : (2 * Math.PI * clock) / ORBIT_S + par.x * PAR_X)
      const el = EL + (reduced ? 0 : par.y * PAR_Y)
      cam.position.set(DIST * Math.cos(el) * Math.sin(az), TY + DIST * Math.sin(el), DIST * Math.cos(el) * Math.cos(az))
      cam.lookAt(0, TY, 0)
      gl.render(scene, cam)
    }

    // Placement: the frame's size is read here (resize), never per frame.
    const layout = () => {
      const pr = pin.getBoundingClientRect()
      if (pr.width < 1 || pr.height < 1) return false
      vw = innerWidth; vh = innerHeight
      gl.setPixelRatio(Math.min(devicePixelRatio || 1, 2))
      gl.setSize(pr.width, pr.height, false)
      const ew = ext.x1 - ext.x0, eh = ext.y1 - ext.y0
      const s = Math.min((pr.width * FIT_W) / ew, (pr.height * FIT_H) / eh)
      fits = s * eh >= MIN_PX
      host.toggleAttribute('data-nofit', !fits)
      if (!fits) return true
      const cx = pr.width / 2, cy = pr.height * CY
      const mx = (ext.x0 + ext.x1) / 2, my = (ext.y0 + ext.y1) / 2
      cam.left = mx - cx / s; cam.right = mx + (pr.width - cx) / s
      cam.top = my + cy / s; cam.bottom = my - (pr.height - cy) / s
      cam.updateProjectionMatrix()
      return true
    }

    const tick = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000))
      last = now
      clock += dt
      const k = 1 - Math.exp(-dt * 2.5)
      par.x += (ptr.x - par.x) * k; par.y += (ptr.y - par.y) * k
      paint()
      raf = requestAnimationFrame(tick)
    }
    const sync = () => {
      const go = !disposed && !lost && fits && stepA && inView && !document.hidden && !reduced
      if (go === running) return
      running = go
      if (go) { last = performance.now(); raf = requestAnimationFrame(tick) }
      else cancelAnimationFrame(raf)
    }

    let shown = false
    const firstFrame = () => {
      if (shown || !layout()) return
      paint()
      shown = true
      readyRaf = requestAnimationFrame(() => { if (!disposed && !lost) host.setAttribute('data-ready', '') })
    }

    const ro = new ResizeObserver(() => {
      if (!shown) firstFrame()
      else if (layout() && fits && !running) paint()
      sync()
    })
    ro.observe(pin)
    const io = new IntersectionObserver(([en]) => { inView = en.isIntersecting; sync() })
    io.observe(pin)
    const mo = new MutationObserver(() => { stepA = pin.dataset.step === 'a'; sync() })
    mo.observe(pin, { attributes: true, attributeFilter: ['data-step'] })
    // Clamped: a drag that leaves the window must not tilt the camera past the poses the box was fitted to.
    const clamp1 = (v: number) => Math.max(-1, Math.min(1, v))
    const onPtr = (ev: PointerEvent) => { ptr.x = clamp1((ev.clientX / vw) * 2 - 1); ptr.y = clamp1((ev.clientY / vh) * 2 - 1) }
    const onMq = () => { reduced = mq.matches; if (reduced) { par.x = par.y = 0; if (shown) paint() } sync() }
    const onLost = () => { lost = true; host.removeAttribute('data-ready'); sync() }
    addEventListener('pointermove', onPtr, { passive: true })
    document.addEventListener('visibilitychange', sync)
    mq.addEventListener('change', onMq)
    gl.domElement.addEventListener('webglcontextlost', onLost)
    cleanups.push(
      () => ro.disconnect(), () => io.disconnect(), () => mo.disconnect(),
      () => removeEventListener('pointermove', onPtr),
      () => document.removeEventListener('visibilitychange', sync),
      () => mq.removeEventListener('change', onMq),
      () => gl.domElement.removeEventListener('webglcontextlost', onLost),
    )

    firstFrame()
    sync()
    return { dispose, redraw: () => { if (shown && !running && !disposed && !lost) paint() } }
  } catch {
    dispose()
    return null
  }
}

export default function Battery3D({ story }: { story: Story | null }) {
  const host = useRef<HTMLDivElement>(null)
  const run = useRef<Run>(synthetic())
  const redraw = useRef<(() => void) | null>(null)

  useEffect(() => {
    const el = host.current
    const pin = el?.closest<HTMLElement>('.lp-pin')
    if (!el || !pin) return
    const view = mount(el, pin, run)
    if (!view) return
    redraw.current = view.redraw
    return () => { redraw.current = null; view.dispose() }
  }, [])

  useEffect(() => {
    run.current = fromStory(story)
    redraw.current?.()
  }, [story])

  return <div ref={host} className="b3d" aria-hidden />
}
