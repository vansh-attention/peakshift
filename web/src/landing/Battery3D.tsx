import './battery3d.css'
import { useEffect, useRef, type RefObject } from 'react'
import {
  BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, Fog, InstancedMesh, LineBasicMaterial, LineSegments,
  Matrix4, Mesh, MeshBasicMaterial, OrthographicCamera, Scene, WebGLRenderer,
} from 'three'
import { palette } from '../lib/theme'
import type { Story } from './useStoryData'

/** The hero's background object: PeakShift's 1 MW / 2 MWh battery as what it is on site, a 20 ft containerised battery
 *  (BESS), drawn as an x-ray technical drawing: hairline edges, faint faces, two rows of racks of 8 module slabs inside.
 *  The modules play one real day (the story day's plan) in a 24 s loop: lit levels follow the state of charge, teal while
 *  buying, coral while selling, mist teal while full and waiting. Lazy-loaded (three is its own chunk); the loop runs
 *  only while the hero step is on screen; reduced motion gets one still frame, charged in mid-afternoon. */

const DEG = Math.PI / 180

/* ---- the object, in metres: ISO 20 ft container, base on y = 0, centred on x and z; HVAC on +x, doors on -x ---- */
const L = 6.06, W = 2.44, H = 2.59
const HX = L / 2, HZ = W / 2
const RACKS = 6, LEVELS = 8                       // racks per row (two rows: 12 racks × 8 slabs = 96 modules)
const RK = { w: 0.66, d: 0.6, h: 2.06, gap: 0.07, y0: 0.1 }
const MD = { w: 0.58, d: 0.52, h: 0.17 }
const PITCH = (RK.h - 0.16) / LEVELS
const ROW_Z = HZ - 0.12 - RK.d / 2
const RACK_X0 = -2.35 + RK.w / 2                  // racks start 0.58 m inside the doors; the HVAC end keeps ~1 m clear
const AC = { d: 0.3, w: 1.2, h: 1.25, y0: 1.06 }  // HVAC unit on the +x end wall
const PAD = 0.26                                  // plinth margin around the footprint
const TY = H / 2                                  // orbit target height
const rackX = (r: number) => RACK_X0 + r * (RK.w + RK.gap)
const modY = (k: number) => RK.y0 + 0.08 + PITCH * k + PITCH / 2

/* ---- camera, and placement on the 35 × 20 board (cell units) ---- */
const EL = 28 * DEG, AZ0 = -27 * DEG, SWAY = 15 * DEG, SWAY_S = 30, PAR_X = 3 * DEG, PAR_Y = 2 * DEG, DIST = 40
// Centred right of the claim, between the top bar (row 0) and the day grid's bracket (row 11); the projection's aspect
// (about 1.3 : 1 over the sway) makes the rows, not MAX_W, the binding limit: the worst-case silhouette spans about
// 12 cells (x 20.5–32.5), clear of the claim's last word at 1024 and 1536 wide.
const CX = 26.5, TOP = 1.1, BOTTOM = 10.2, MAX_W = 17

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

/* ---- line drawing helpers: segment pairs pushed into flat arrays, merged into one LineSegments per tone ---- */
type Segs = number[]
const seg = (a: Segs, x1: number, y1: number, z1: number, x2: number, y2: number, z2: number) => { a.push(x1, y1, z1, x2, y2, z2) }
function box(a: Segs, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number) {
  const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2
  for (const y of [y0, y1]) for (const z of [z0, z1]) seg(a, x0, y, z, x1, y, z)
  for (const x of [x0, x1]) for (const z of [z0, z1]) seg(a, x, y0, z, x, y1, z)
  for (const x of [x0, x1]) for (const y of [y0, y1]) seg(a, x, y, z0, x, y, z1)
}
/** A rectangle or circle in the y–z plane at x (end walls, the HVAC face). */
function rectX(a: Segs, x: number, y0: number, y1: number, z0: number, z1: number) {
  seg(a, x, y0, z0, x, y0, z1); seg(a, x, y1, z0, x, y1, z1); seg(a, x, y0, z0, x, y1, z0); seg(a, x, y0, z1, x, y1, z1)
}
function circleX(a: Segs, x: number, cy: number, cz: number, r: number, n = 56) {
  for (let i = 0; i < n; i++) {
    const t0 = (i / n) * 2 * Math.PI, t1 = ((i + 1) / n) * 2 * Math.PI
    seg(a, x, cy + r * Math.sin(t0), cz + r * Math.cos(t0), x, cy + r * Math.sin(t1), cz + r * Math.cos(t1))
  }
}

/** The container shell, doors, HVAC and fan: the drawing's primary line. */
function shellLines(): Segs {
  const a: Segs = []
  box(a, 0, H / 2, 0, L, H, W)
  box(a, HX + AC.d / 2, AC.y0 + AC.h / 2, 0, AC.d, AC.h, AC.w)
  const fx = HX + AC.d, fy = AC.y0 + AC.h * 0.56
  circleX(a, fx, fy, 0, 0.42)
  circleX(a, fx, fy, 0, 0.07, 24)
  // doors: the leaf split and four locking bars standing just off the leaves
  seg(a, -HX, 0.06, 0, -HX, H - 0.06, 0)
  for (const z of [-0.86, -0.34, 0.34, 0.86]) seg(a, -HX - 0.04, 0.12, z, -HX - 0.04, H - 0.12, z)
  return a
}

/** Rack frames and cable trays: the interior's quiet structure. */
function rackLines(): Segs {
  const a: Segs = []
  for (const z of [-ROW_Z, ROW_Z]) {
    for (let r = 0; r < RACKS; r++) box(a, rackX(r), RK.y0 + RK.h / 2, z, RK.w, RK.h, RK.d)
    const x0 = rackX(0) - RK.w / 2, x1 = rackX(RACKS - 1) + RK.w / 2, y = RK.y0 + RK.h + 0.1
    for (const dz of [-0.14, 0.14]) seg(a, x0, y, z + dz, x1, y, z + dz)
  }
  box(a, 2.5, 0.1 + 1.0, -(HZ - 0.12 - 0.4), 0.5, 2.0, 0.8)   // PCS / BMS cabinet at the HVAC end
  return a
}

/** Secondary line: rails, corner posts, door frame, hinges, handles, fan guard, louvres, plinth. */
function detailLines(): Segs {
  const a: Segs = []
  for (const z of [-HZ, HZ]) {
    seg(a, -HX, 0.16, z, HX, 0.16, z)
    seg(a, -HX, H - 0.1, z, HX, H - 0.1, z)
    for (const x of [-HX + 0.15, HX - 0.15]) seg(a, x, 0, z, x, H, z)
  }
  rectX(a, -HX, 0.06, H - 0.06, -HZ + 0.08, HZ - 0.08)
  for (const z of [-HZ + 0.1, HZ - 0.1]) for (const y of [0.4, 1.0, 1.65, 2.2]) seg(a, -HX - 0.03, y, z - 0.07, -HX - 0.03, y, z + 0.07)
  for (const z of [-0.86, -0.34, 0.34, 0.86]) {
    for (const y of [0.12, H - 0.12]) seg(a, -HX - 0.04, y, z - 0.06, -HX - 0.04, y, z + 0.06)
    seg(a, -HX - 0.06, 1.15, z, -HX - 0.06, 1.15, z + (z < 0 ? 0.22 : -0.22))
  }
  const fx = HX + AC.d, fy = AC.y0 + AC.h * 0.56
  seg(a, fx, fy - 0.42, 0, fx, fy + 0.42, 0)
  seg(a, fx, fy, -0.42, fx, fy, 0.42)
  for (let i = 0; i < 3; i++) seg(a, fx, AC.y0 + 0.1 + i * 0.07, -0.48, fx, AC.y0 + 0.1 + i * 0.07, 0.48)
  const px = HX + PAD, pz = HZ + PAD
  seg(a, -px, 0, -pz, px, 0, -pz); seg(a, -px, 0, pz, px, 0, pz); seg(a, -px, 0, -pz, -px, 0, pz); seg(a, px, 0, -pz, px, 0, pz)
  return a
}

/** Corrugation on the long walls: the finest line. */
function corrugation(): Segs {
  const a: Segs = []
  for (const z of [-HZ, HZ]) for (let x = -HX + 0.3; x <= HX - 0.3 + 1e-6; x += 0.135) seg(a, x, 0.16, z, x, H - 0.1, z)
  return a
}

/** View-space extents of the whole object over every pose the camera can take (sway and parallax included), relative
 *  to the orbit target; the frustum is fitted to these once per resize, so the object never drifts across its bounds. */
function extents() {
  const pts: [number, number, number][] = []
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    pts.push([sx * (HX + PAD), 0, sz * (HZ + PAD)], [sx * HX, H, sz * HZ])
  }
  for (const sz of [-1, 1]) pts.push([HX + AC.d, AC.y0 + AC.h, sz * AC.w / 2])
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (let az = AZ0 - SWAY - PAR_X; az <= AZ0 + SWAY + PAR_X + 1e-9; az += 0.5 * DEG) {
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

type Look = { fill: Color; fillA: number; edge: Color; edgeA: number }
type Disposable = { dispose(): void }

function mount(host: HTMLElement, pin: HTMLElement, board: HTMLElement, run: RefObject<Run>) {
  const trash: Disposable[] = []
  const keep = <T extends Disposable>(x: T): T => { trash.push(x); return x }
  let renderer: WebGLRenderer | null = null
  let disposed = false, lost = false, running = false, raf = 0, readyRaf = 0, last = 0, clock = 0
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

    const p = palette()
    const C = {
      abyss: new Color(p.abyss), deep: new Color(p.deepTeal), teal: new Color(p.teal), mist: new Color(p.mistTeal), coral: new Color(p.coral),
    }
    // Lit looks per mode, and the unlit slab. The lead paragraph sits over the racks, so every value is chosen for the
    // text first: each lit edge stays at or under ~0.12 luminance on abyss (about 5:1 against the lead), fills ≤ 0.36.
    const LOOKS: Look[] = [
      { fill: C.mist, fillA: 0.13, edge: C.mist, edgeA: 0.38 },     // full, waiting
      { fill: C.teal, fillA: 0.36, edge: C.teal, edgeA: 0.85 },     // buying
      { fill: C.coral, fillA: 0.26, edge: C.coral, edgeA: 0.55 },   // selling
    ]
    const UNLIT = { fillA: 0.03, edge: C.mist, edgeA: 0.12 }

    const scene = new Scene()
    // Depth cue by colour, not opacity: far edges settle toward the abyss field behind them.
    scene.fog = new Fog(C.abyss, DIST - 3.5, DIST + 11)
    const cam = new OrthographicCamera(-1, 1, 1, -1, 0.1, DIST * 2)

    const addLines = (segs: Segs, color: Color, opacity: number, order: number) => {
      const g = keep(new BufferGeometry())
      g.setAttribute('position', new Float32BufferAttribute(segs, 3))
      const mat = keep(new LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }))
      const o = new LineSegments(g, mat)
      o.renderOrder = order
      scene.add(o)
      return mat
    }

    const shell = new Mesh(keep(new BoxGeometry(L, H, W)), keep(new MeshBasicMaterial({ color: C.deep, transparent: true, opacity: 0.1, depthWrite: false })))
    shell.position.y = H / 2
    scene.add(shell)

    // Module slabs: one InstancedMesh per level (12 racks each), so a level lights as one; faces carry fixed tones
    // (top light, front mid, end dark) so the slabs read as volumes without lighting.
    const modGeo = keep(new BoxGeometry(MD.w, MD.h, MD.d))
    const shade = [0.5, 0.56, 1, 0.42, 0.74, 0.5]
    const col = new Float32Array(24 * 3)
    for (let v = 0; v < 24; v++) col.fill(shade[Math.floor(v / 4)], v * 3, v * 3 + 3)
    modGeo.setAttribute('color', new Float32BufferAttribute(col, 3))
    const m = new Matrix4()
    const fills: MeshBasicMaterial[] = [], edges: LineBasicMaterial[] = []
    for (let k = 0; k < LEVELS; k++) {
      const fm = keep(new MeshBasicMaterial({ color: C.mist, vertexColors: true, transparent: true, opacity: 0, depthWrite: false }))
      const mesh = keep(new InstancedMesh(modGeo, fm, RACKS * 2))
      const segs: Segs = []
      let i = 0
      for (const z of [-ROW_Z, ROW_Z]) for (let r = 0; r < RACKS; r++) {
        mesh.setMatrixAt(i++, m.makeTranslation(rackX(r), modY(k), z))
        box(segs, rackX(r), modY(k), z, MD.w, MD.h, MD.d)
      }
      mesh.renderOrder = 1
      scene.add(mesh)
      fills.push(fm)
      edges.push(addLines(segs, C.mist, UNLIT.edgeA, 3))
    }

    addLines(corrugation(), C.mist, 0.12, 2)
    addLines(rackLines(), C.mist, 0.13, 2)
    addLines(detailLines(), C.mist, 0.24, 4)
    addLines(shellLines(), C.mist, 0.5, 5)

    // ISO corner castings: eight small solids, the object's own bracket handles.
    // Dimmed by colour toward the field (never by opacity), so a casting passing behind the lead never blots a word.
    const castTone = new Color().copy(C.mist).lerp(C.abyss, 0.6)
    const cast = keep(new InstancedMesh(keep(new BoxGeometry(0.2, 0.13, 0.18)), keep(new MeshBasicMaterial({ color: castTone })), 8))
    let n = 0
    for (const sx of [-1, 1]) for (const y of [0.06, H - 0.06]) for (const sz of [-1, 1]) {
      cast.setMatrixAt(n++, m.makeTranslation(sx * (HX - 0.095), y, sz * (HZ - 0.085)))
    }
    scene.add(cast)

    const ext = extents()
    const cur = { fill: new Color().copy(C.mist), fillA: 0, edge: new Color().copy(C.mist), edgeA: UNLIT.edgeA }

    const paint = (dt: number) => {
      const r = run.current
      const u = reduced ? r.still : (clock / BLOCK_S + r.start) % 96
      const b = Math.min(95, Math.floor(u)), f = u - b
      const level = (r.soc[b] + (r.soc[b + 1] - r.soc[b]) * f) * LEVELS
      const look = LOOKS[r.mode[b]]
      const e = dt === Infinity ? 1 : 1 - Math.exp(-dt * 9)
      cur.fill.lerp(look.fill, e); cur.fillA += (look.fillA - cur.fillA) * e
      cur.edge.lerp(look.edge, e); cur.edgeA += (look.edgeA - cur.edgeA) * e
      for (let k = 0; k < LEVELS; k++) {
        const on = Math.max(0, Math.min(1, level - k))
        fills[k].color.copy(cur.fill)
        fills[k].opacity = UNLIT.fillA + (cur.fillA - UNLIT.fillA) * on
        edges[k].color.copy(UNLIT.edge).lerp(cur.edge, on)
        edges[k].opacity = UNLIT.edgeA + (cur.edgeA - UNLIT.edgeA) * on
      }
      const az = AZ0 + (reduced ? 0 : SWAY * Math.sin((2 * Math.PI * clock) / SWAY_S) + par.x * PAR_X)
      const el = EL + (reduced ? 0 : par.y * PAR_Y)
      cam.position.set(DIST * Math.cos(el) * Math.sin(az), TY + DIST * Math.sin(el), DIST * Math.cos(el) * Math.cos(az))
      cam.lookAt(0, TY, 0)
      gl.render(scene, cam)
    }

    // Placement: board geometry is read here (resize), never per frame.
    const layout = () => {
      const pr = pin.getBoundingClientRect(), br = board.getBoundingClientRect()
      const c = br.width / 35
      if (pr.width < 1 || pr.height < 1 || c <= 0) return false
      vw = innerWidth; vh = innerHeight
      gl.setPixelRatio(Math.min(devicePixelRatio || 1, 2))
      gl.setSize(pr.width, pr.height, false)
      const s = Math.min((MAX_W * c) / (ext.x1 - ext.x0), ((BOTTOM - TOP) * c) / (ext.y1 - ext.y0))
      const cx = br.left - pr.left + CX * c, cy = br.top - pr.top + ((TOP + BOTTOM) / 2) * c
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
      paint(dt)
      raf = requestAnimationFrame(tick)
    }
    const sync = () => {
      const go = !disposed && !lost && stepA && inView && !document.hidden && !reduced
      if (go === running) return
      running = go
      if (go) { last = performance.now(); raf = requestAnimationFrame(tick) }
      else cancelAnimationFrame(raf)
    }

    let shown = false
    const firstFrame = () => {
      if (shown || !layout()) return
      paint(Infinity)
      shown = true
      readyRaf = requestAnimationFrame(() => { if (!disposed && !lost) host.setAttribute('data-ready', '') })
    }

    const ro = new ResizeObserver(() => {
      if (!shown) { firstFrame(); return }
      if (layout() && !running) paint(Infinity)
    })
    ro.observe(pin)
    const io = new IntersectionObserver(([en]) => { inView = en.isIntersecting; sync() })
    io.observe(pin)
    const mo = new MutationObserver(() => { stepA = pin.dataset.step === 'a'; sync() })
    mo.observe(pin, { attributes: true, attributeFilter: ['data-step'] })
    const onPtr = (ev: PointerEvent) => { ptr.x = (ev.clientX / vw) * 2 - 1; ptr.y = (ev.clientY / vh) * 2 - 1 }
    const onMq = () => { reduced = mq.matches; if (reduced) { par.x = par.y = 0; if (shown) paint(Infinity) } sync() }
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
    return { dispose, redraw: () => { if (shown && !running && !disposed && !lost) paint(Infinity) } }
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
    const board = pin?.querySelector<HTMLElement>('.lp-board')
    if (!el || !pin || !board) return
    const view = mount(el, pin, board, run)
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
