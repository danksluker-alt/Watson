// The MacBook as a real 3D object (three.js, WebGL): bead-blasted aluminium lit by a studio environment, a glossy black
// bezel, keycaps with their legends, speaker grilles, the trackpad and a soft shadow on the floor. The live Mac (mac.js)
// stays real HTML: its screen element is mounted on the lid with CSS3DRenderer, sharing the same camera, so it can be
// clicked and typed into. Units are millimetres of a 14-inch MacBook Pro (312.6 × 221.2 × 15.5).
// startMac3d() returns null when WebGL isn't there; the drawn CSS laptop then stays.
import * as THREE from 'three'
import { RoundedBoxGeometry } from './vendor/three/addons/geometries/RoundedBoxGeometry.js'
import { CSS3DObject, CSS3DRenderer } from './vendor/three/addons/renderers/CSS3DRenderer.js'
import { KEYS } from './keys.js'

const W = 312.6 // width
const D = 221.2 // depth
const TB = 9.8 // base thickness
const TL = 5.4 // lid thickness
const LH = 214 // lid height
const SCREEN_W = 302 // the visible display
const SCREEN_H = (SCREEN_W * 956) / 1470
const TOP_BEZEL = 5.2
const PX = 1470 // the live Mac's width in CSS pixels
const OPEN = THREE.MathUtils.degToRad(-14) // a little past upright
const CLOSED = Math.PI / 2 - 0.035

const rad = THREE.MathUtils.degToRad

function roundedRect(w, h, r) {
  const s = new THREE.Shape()
  const x = -w / 2
  const y = -h / 2
  s.moveTo(x + r, y)
  s.lineTo(x + w - r, y)
  s.quadraticCurveTo(x + w, y, x + w, y + r)
  s.lineTo(x + w, y + h - r)
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  s.lineTo(x + r, y + h)
  s.quadraticCurveTo(x, y + h, x, y + h - r)
  s.lineTo(x, y + r)
  s.quadraticCurveTo(x, y, x + r, y)
  return s
}

/** A slab: a rounded rectangle w × h (in X/Y) extruded t along Z, edges softly bevelled, its front face at z = 0. */
function slab(w, h, t, r, bevel) {
  const g = new THREE.ExtrudeGeometry(roundedRect(w - bevel * 2, h - bevel * 2, Math.max(0.5, r - bevel)), {
    depth: t - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 6,
    curveSegments: 24,
  })
  g.translate(0, 0, -t + bevel)
  g.computeVertexNormals()
  return g
}

function canvas(w, h, draw) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  return c
}

/** Bead-blasted aluminium: a fine random grain in the roughness, and the same grain as tiny bumps (it sparkles in light). */
function grainMaps() {
  const n = 512
  const data = new Uint8ClampedArray(n * n)
  for (let i = 0; i < data.length; i++) data[i] = 118 + Math.random() * 40
  const rough = canvas(n, n, (g) => {
    const img = g.createImageData(n, n)
    for (let i = 0; i < data.length; i++) {
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = data[i]
      img.data[i * 4 + 3] = 255
    }
    g.putImageData(img, 0, 0)
  })
  const normal = canvas(n, n, (g) => {
    const img = g.createImageData(n, n)
    const at = (x, y) => data[((y + n) % n) * n + ((x + n) % n)]
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const dx = (at(x + 1, y) - at(x - 1, y)) / 255
        const dy = (at(x, y + 1) - at(x, y - 1)) / 255
        const k = (y * n + x) * 4
        img.data[k] = 128 + dx * 127
        img.data[k + 1] = 128 + dy * 127
        img.data[k + 2] = 255
        img.data[k + 3] = 255
      }
    g.putImageData(img, 0, 0)
  })
  const wrap = (c, color) => {
    const t = new THREE.CanvasTexture(c)
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(5, 5)
    if (color) t.colorSpace = THREE.NoColorSpace
    return t
  }
  return { rough: wrap(rough, true), normal: wrap(normal, true) }
}

/** The key legends: one picture of every key's top, white on clear, cut per key by texture offset. */
function legendAtlas(keys, depth) {
  const S = 128 // pixels per key unit
  const rows = Math.ceil(depth)
  const c = canvas(S * 15, S * rows, (g) => {
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = 'rgba(245,246,250,0.92)'
    for (const k of keys) {
      const { label, corner, ax, ay, w, h } = k
      if (!label) continue
      const x = ax * S
      const y = ay * S
      const kw = w * S
      const kh = h * S
      const font = (px, weight = 500) => (g.font = `${weight} ${px}px -apple-system, "SF Pro Text", "Helvetica Neue", Arial, sans-serif`)
      const two = label.includes('|') && label.length > 1
      const cut = label.indexOf('|', 1)
      const [a, b] = two ? [label.slice(0, cut), label.slice(cut + 1)] : [label, '']
      if (corner === 'g') {
        font(30)
        g.fillText(a, x + kw / 2, y + kh / 2)
      } else if (corner === 'm') {
        font(26)
        g.textAlign = 'right'
        g.fillText(a, x + kw - 14, y + 30)
        font(19)
        g.textAlign = 'center'
        g.fillText(b, x + kw / 2, y + kh - 26)
      } else if (corner === 'l' || corner === 'r') {
        font(23)
        g.textAlign = corner === 'l' ? 'left' : 'right'
        g.fillText(a, corner === 'l' ? x + 14 : x + kw - 14, y + kh - 24)
        g.textAlign = 'center'
      } else if (two) {
        font(30)
        g.fillText(a, x + kw / 2, y + kh * 0.3)
        g.fillText(b, x + kw / 2, y + kh * 0.7)
      } else {
        font(label.length > 1 ? 24 : 46, label.length > 1 ? 500 : 400)
        g.fillText(a, x + kw / 2, y + kh / 2 + 1)
      }
    }
  })
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return { texture: t, S, cols: 15, rows }
}

/** Lays the keys out: every row filled to the same width (as on the real keyboard), the fn row shorter. */
function layout() {
  const ROW = 14.5
  const out = []
  let ay = 0
  KEYS.forEach((row, r) => {
    const h = r === 0 ? 0.62 : 1
    const units = row.reduce((s, k) => s + (k === 'arrows' ? 3 : k[1]), 0)
    const f = ROW / units
    let ax = 0
    for (const k of row) {
      if (k === 'arrows') {
        const w = f
        out.push({ label: '▲', code: 'ArrowUp', ax: ax + w, ay, w, h: 0.48, row: r, half: 'top' })
        out.push({ label: '◀', code: 'ArrowLeft', ax, ay: ay + 0.52, w, h: 0.48, row: r })
        out.push({ label: '▼', code: 'ArrowDown', ax: ax + w, ay: ay + 0.52, w, h: 0.48, row: r })
        out.push({ label: '▶', code: 'ArrowRight', ax: ax + 2 * w, ay: ay + 0.52, w, h: 0.48, row: r })
        ax += 3 * f
        continue
      }
      const [label, w, code, corner] = k
      out.push({ label, code, corner, ax, ay, w: w * f, h, row: r, touch: code === 'touch' })
      ax += w * f
    }
    ay += h
  })
  return { keys: out, units: ROW, depth: ay }
}

/** The studio the metal reflects: dark walls, soft boxes, a rim strip, a violet glow behind (matches the page). */
function studio() {
  const room = new THREE.Scene()
  // Walls a deep grey that lightens towards the ceiling (a dark studio, never pure black: the metal would turn black).
  const g = new THREE.SphereGeometry(30, 32, 16)
  const col = []
  const p = g.attributes.position
  for (let k = 0; k < p.count; k++) {
    const t = THREE.MathUtils.clamp((p.getY(k) + 30) / 60, 0, 1)
    const c = new THREE.Color(0x101116).lerp(new THREE.Color(0x3a3c44), t)
    col.push(c.r, c.g, c.b)
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  room.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })))
  const box = (w, h, color, strength, pos) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), side: THREE.DoubleSide }))
    m.position.set(...pos)
    m.lookAt(0, 0, 0)
    room.add(m)
  }
  box(26, 12, 0xffffff, 1.6, [0, 16, -10]) // above and behind: what the keyboard deck reflects
  box(22, 10, 0xf4f6ff, 1.2, [-2, 10, 18]) // in front, high: the lid's back and the front lip
  box(1.6, 16, 0xffffff, 3, [-18, 6, 4]) // thin strips at the sides: the long edge highlights
  box(1.6, 16, 0xffffff, 2.4, [18, 6, -2])
  box(24, 6, 0x7c5cff, 0.8, [0, 3, -22]) // violet bounce from the page's sky behind it
  return room
}

export function startMac3d({ host, screenEl, reduce }) {
  // WebGL first: no context, no 3D (the CSS laptop stays).
  const probe = document.createElement('canvas')
  if (!(probe.getContext('webgl2') || probe.getContext('webgl'))) return null
  let renderer
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
  } catch {
    return null
  }
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap

  const stage = document.createElement('div')
  stage.className = 'gl-stage'
  host.appendChild(stage)
  renderer.domElement.className = 'gl-canvas'
  stage.appendChild(renderer.domElement)
  const css = new CSS3DRenderer()
  css.domElement.className = 'gl-css'
  stage.appendChild(css.domElement)

  const scene = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(renderer)
  // A dark photo studio, not a white room: space gray metal mirrors its surroundings, and a bright room turned it silver.
  // Two soft boxes (above and to the left), a thin strip on the right for the edges, and a faint violet bounce from
  // the page's sky behind it.
  scene.environment = pmrem.fromScene(studio(), 0.04).texture
  scene.environmentIntensity = 1

  const camera = new THREE.PerspectiveCamera(22, 1, 10, 9000)

  // ——— Lights: a soft key from above left (it casts the shadow), a cool fill, and a violet rim from behind that matches
  // the page's sky. The screen's own glow falls on the keys. ———
  const key = new THREE.DirectionalLight(0xfff6ee, 2.6)
  key.position.set(-70, 820, 380)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  Object.assign(key.shadow.camera, { left: -260, right: 260, top: 260, bottom: -260, near: 100, far: 1400 })
  key.shadow.bias = -0.0004
  key.shadow.radius = 4
  scene.add(key)
  const fill = new THREE.DirectionalLight(0xbfd2ff, 0.4)
  fill.position.set(380, 160, 260)
  scene.add(fill)
  const rim = new THREE.DirectionalLight(0x9d86ff, 2)
  rim.position.set(60, 40, -520)
  scene.add(rim)
  const rim2 = new THREE.DirectionalLight(0xff7ac8, 0.7)
  rim2.position.set(-420, 30, -300)
  scene.add(rim2)

  // ——— Materials ———
  const grain = grainMaps()
  const alu = new THREE.MeshPhysicalMaterial({
    // Space gray: a dark, slightly cool aluminium (its colour is what the metal reflects).
    color: 0x86888d,
    metalness: 1,
    roughness: 0.46,
    roughnessMap: grain.rough,
    normalMap: grain.normal,
    normalScale: new THREE.Vector2(0.06, 0.06),
    clearcoat: 0.08,
    clearcoatRoughness: 0.4,
  })
  const aluEdge = alu.clone()
  aluEdge.roughness = 0.2 // the diamond-cut edges and the trackpad's frame catch more light
  aluEdge.color.set(0x9a9ca1)
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x050506, metalness: 0, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.04, reflectivity: 0.6 })
  const well = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.85, metalness: 0.1 })
  const panel = new THREE.MeshBasicMaterial({ color: 0x000000 })
  const capMat = new THREE.MeshPhysicalMaterial({ color: 0x111113, roughness: 0.72, metalness: 0, specularIntensity: 0.35 })

  const mac = new THREE.Group() // turns with scroll and the pointer
  scene.add(mac)

  // ——— The base: an aluminium slab lying flat, its top at y = 0. ———
  const baseGeo = slab(W, D, TB, 11, 2.2)
  baseGeo.rotateX(-Math.PI / 2)
  const base = new THREE.Mesh(baseGeo, alu)
  base.castShadow = true
  base.receiveShadow = true
  mac.add(base)
  const top = 0.06 // things lying on the deck sit a hair above it

  // The keyboard well: a dark tray the keys sit in.
  const lay = layout()
  const U = 18.6 // key pitch (mm)
  const UV = 17.4
  const kbW = lay.units * U
  const kbD = lay.depth * UV
  const kbBack = -D / 2 + 12.5
  const kbZ = kbBack + kbD / 2
  const wellGeo = new THREE.ShapeGeometry(roundedRect(kbW + 3.6, kbD + 3.4, 3), 12)
  wellGeo.rotateX(-Math.PI / 2)
  const wellMesh = new THREE.Mesh(wellGeo, well)
  wellMesh.position.set(0, top, kbZ)
  wellMesh.receiveShadow = true
  mac.add(wellMesh)

  // Keycaps: rounded, slightly glossy black; legends from one atlas.
  const atlas = legendAtlas(lay.keys, lay.depth)
  const capGeos = new Map()
  const keyMeshes = new Map()
  const gap = 2.1
  for (const k of lay.keys) {
    const w = k.w * U - gap
    const d = k.h * UV - gap
    const geoKey = `${w.toFixed(2)}x${d.toFixed(2)}`
    if (!capGeos.has(geoKey)) capGeos.set(geoKey, new RoundedBoxGeometry(w, 1.3, d, 3, 0.9))
    let mat = capMat
    if (k.label && !k.touch) {
      mat = capMat.clone()
      const t = atlas.texture.clone()
      t.repeat.set(k.w / atlas.cols, k.h / atlas.rows)
      t.offset.set(k.ax / atlas.cols, 1 - (k.ay + k.h) / atlas.rows)
      t.needsUpdate = true
      mat.map = t
      mat.color.set(0xffffff)
      // Black keys with white legends: the map carries both (transparent pixels read as the cap's black).
      mat.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
            vec4 legend = texture2D( map, vMapUv );
            diffuseColor.rgb = mix( vec3( 0.0065 ), legend.rgb, legend.a );
          #endif`,
        )
      }
    }
    const m = new THREE.Mesh(capGeos.get(geoKey), k.touch ? glass : mat)
    const x = -kbW / 2 + (k.ax + k.w / 2) * U
    const z = kbBack + (k.ay + k.h / 2) * UV
    m.position.set(x, top + 0.75, z)
    m.castShadow = true
    m.receiveShadow = true
    m.userData.rest = m.position.y
    mac.add(m)
    if (k.code) keyMeshes.set(k.code, m)
  }
  // Only the top face should show a legend: RoundedBoxGeometry maps every face, so the sides keep their UVs pointing at
  // a clear corner of the key.
  for (const g of capGeos.values()) {
    const n = g.attributes.normal
    const uv = g.attributes.uv
    for (let i = 0; i < n.count; i++) if (n.getY(i) < 0.6) uv.setXY(i, 0.02, 0.02)
    uv.needsUpdate = true
  }

  // Speaker grilles: a field of tiny holes either side of the keyboard.
  const holes = canvas(128, 1024, (g, w, h) => {
    g.fillStyle = '#000'
    for (let y = 6; y < h; y += 11) for (let x = (y / 11) % 2 ? 6 : 11.5; x < w; x += 11) (g.beginPath(), g.arc(x, y, 2.6, 0, Math.PI * 2), g.fill())
  })
  const holeTex = new THREE.CanvasTexture(holes)
  const grilleW = (W - kbW) / 2 - 9
  for (const side of [-1, 1]) {
    const gm = new THREE.Mesh(new THREE.PlaneGeometry(grilleW, kbD), new THREE.MeshBasicMaterial({ color: 0x0c0c0e, alphaMap: holeTex, transparent: true, depthWrite: false }))
    gm.rotation.x = -Math.PI / 2
    gm.position.set(side * (kbW / 2 + 4.5 + grilleW / 2), top + 0.02, kbZ)
    mac.add(gm)
  }

  // The trackpad: a smoother glass-like aluminium panel in a hairline groove.
  const tpW = 150
  const tpD = 94
  const tpZ = D / 2 - 9 - tpD / 2
  const groove = new THREE.Mesh(new THREE.ShapeGeometry(roundedRect(tpW + 0.7, tpD + 0.7, 6.9), 16), new THREE.MeshBasicMaterial({ color: 0x2c2d30 }))
  groove.rotation.x = -Math.PI / 2
  groove.position.set(0, top + 0.01, tpZ)
  mac.add(groove)
  const pad = new THREE.Mesh(new THREE.ShapeGeometry(roundedRect(tpW, tpD, 6.6), 16), new THREE.MeshPhysicalMaterial({ color: 0x7c7e83, metalness: 1, roughness: 0.44, clearcoat: 0.06, clearcoatRoughness: 0.6, normalMap: grain.normal, normalScale: new THREE.Vector2(0.02, 0.02) }))
  pad.rotation.x = -Math.PI / 2
  pad.position.set(0, top + 0.03, tpZ)
  pad.receiveShadow = false // it sits a hair above the deck: receiving made stair-step acne from the deck's own shadow
  mac.add(pad)
  // The scoop at the front edge, where a thumb opens the lid.
  const scoop = new THREE.Mesh(new THREE.PlaneGeometry(56, 2.6), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 }))
  scoop.position.set(0, -2.2, D / 2 + 0.05)
  mac.add(scoop)

  // ——— The hinge: a dark bar under the display. ———
  const hingeGeo = new THREE.CylinderGeometry(3.3, 3.3, W - 46, 24)
  hingeGeo.rotateZ(Math.PI / 2)
  const hinge = new THREE.Mesh(hingeGeo, new THREE.MeshPhysicalMaterial({ color: 0x121315, metalness: 0.8, roughness: 0.35 }))
  hinge.position.set(0, 1.4, -D / 2 + TL + 1)
  mac.add(hinge)

  // ——— The lid: hinged at the back of the deck; its screen face at z = 0 of its own frame, top at y = LH. ———
  const lid = new THREE.Group()
  lid.position.set(0, 0.7, -D / 2 + TL + 1.2)
  mac.add(lid)
  const lidGeo = slab(W, LH, TL, 11, 1.6)
  lidGeo.translate(0, LH / 2, 0)
  const lidMesh = new THREE.Mesh(lidGeo, alu)
  lidMesh.castShadow = true
  lid.add(lidMesh)
  const bezelGeo = new THREE.ShapeGeometry(roundedRect(W - 2.6, LH - 2.6, 9.6), 24)
  bezelGeo.translate(0, LH / 2, 0)
  const bezel = new THREE.Mesh(bezelGeo, glass)
  bezel.position.z = 0.05
  lid.add(bezel)
  const screenY = LH - TOP_BEZEL - SCREEN_H / 2
  const black = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_W, SCREEN_H), panel)
  black.position.set(0, screenY, 0.08)
  lid.add(black)
  // The live Mac, as HTML on the lid.
  screenEl.style.width = `${PX}px`
  screenEl.style.height = `${(PX * 956) / 1470}px`
  const live = new CSS3DObject(screenEl)
  live.scale.setScalar(SCREEN_W / PX)
  live.position.set(0, screenY, 0.12)
  lid.add(live)
  // Its light falls on the keyboard.
  const glow = new THREE.PointLight(0x9fb4ff, 0, 420, 1.6)
  glow.position.set(0, screenY, 40)
  lid.add(glow)

  // ——— The floor: a real soft shadow plus a dark contact blur right under the base. ———
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), new THREE.ShadowMaterial({ opacity: 0.3 }))
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -TB - 0.4
  floor.receiveShadow = true
  mac.add(floor)
  const contact = canvas(256, 256, (g, w, h) => {
    const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2)
    r.addColorStop(0, 'rgba(0,0,0,0.75)')
    r.addColorStop(0.55, 'rgba(0,0,0,0.35)')
    r.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = r
    g.fillRect(0, 0, w, h)
  })
  const blur = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.25, D * 1.3), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(contact), transparent: true, depthWrite: false }))
  blur.rotation.x = -Math.PI / 2
  blur.position.y = -TB - 0.2
  mac.add(blur)

  // ——— Size, camera, drawing ———
  // The camera looks down at ELEV degrees and stands just far enough back that the open MacBook (base corners and the lid's
  // top corners) fits the stage with a margin, so nothing is ever cut off at any window shape.
  const ELEV = 17
  const local = []
  for (const x of [-W / 2, W / 2]) {
    for (const z of [-D / 2, D / 2]) local.push(new THREE.Vector3(x, -TB, z), new THREE.Vector3(x, 0, z))
    for (const z of [0, -TL]) local.push(new THREE.Vector3(x, LH, z).applyAxisAngle(new THREE.Vector3(1, 0, 0), OPEN).add(lid.position))
  }
  // Every way the MacBook can turn (scroll leans it up to 10°, the pointer turns it ±13° and tips it ±3°).
  const corners = []
  for (const lean of [-3, 0, 13]) for (const yaw of [-13, 0, 13]) {
    const e = new THREE.Euler(rad(lean), rad(yaw), 0)
    for (const p of local) corners.push(p.clone().applyEuler(e))
  }
  const look = new THREE.Vector3(0, 62, -18)
  const dir = new THREE.Vector3(0, Math.sin(rad(ELEV)), Math.cos(rad(ELEV)))
  const ndc = new THREE.Vector3()
  function fits(dist) {
    camera.position.copy(look).addScaledVector(dir, dist)
    camera.lookAt(look)
    camera.updateMatrixWorld()
    camera.updateProjectionMatrix()
    span.lo = 1
    span.hi = -1
    let ok = true
    for (const c of corners) {
      ndc.copy(c).project(camera)
      span.lo = Math.min(span.lo, ndc.y)
      span.hi = Math.max(span.hi, ndc.y)
      if (Math.abs(ndc.x) > 0.84 || Math.abs(ndc.y) > 0.9) ok = false
    }
    return ok
  }
  const span = { lo: 0, hi: 0 }
  function size() {
    const w = stage.clientWidth
    const h = stage.clientHeight
    if (!w || !h) return
    renderer.setSize(w, h, false)
    css.setSize(w, h)
    camera.aspect = w / h
    // Find the distance, then slide the point looked at so the MacBook sits in the middle, and again.
    let hi = 6000
    for (let pass = 0; pass < 3; pass++) {
      let lo = 200
      hi = 6000
      for (let i = 0; i < 28; i++) {
        const mid = (lo + hi) / 2
        if (fits(mid)) hi = mid
        else lo = mid
      }
      fits(hi)
      const c = (span.lo + span.hi) / 2
      look.y += c * hi * Math.tan(rad(camera.fov / 2))
    }
    fits(hi)
    cam0.pos.copy(camera.position)
    cam0.look.copy(look)
    narrow = w < 560
    draw()
  }
  new ResizeObserver(size).observe(stage)

  // ——— The close-up: as the MacBook reaches the middle of the window the camera glides in to the top of its screen, so
  // the notch and what opens under it are big enough to read (and click). `focus` 0 = the whole MacBook, 1 = close. ———
  const cam0 = { pos: new THREE.Vector3(), look: new THREE.Vector3() }
  let fz = 0
  let narrow = false
  const keep = { w: 0, h: 0 }
  const near = { at: new THREE.Vector3(), dir: new THREE.Vector3(), pos: new THREE.Vector3(), q: new THREE.Quaternion() }
  function placeCamera() {
    camera.position.copy(cam0.pos)
    if (fz < 0.001) {
      camera.lookAt(cam0.look)
      return
    }
    mac.updateMatrixWorld(true)
    // Far enough back that this much of the screen fits the stage: at least the notch's neighbourhood, more while a
    // wide panel (the dashboard) is open.
    const tanV = Math.tan(rad(camera.fov / 2))
    const tanH = tanV * camera.aspect
    const frameW = SCREEN_W * Math.max(narrow ? 0.32 : 0.52, keep.w)
    const frameH = SCREEN_H * Math.max(0.42, keep.h)
    const dist = Math.max(frameW / 2 / tanH, frameH / 2 / tanV)
    // The point looked at sits low enough that the screen's top edge is just inside the frame's top.
    const down = Math.min(SCREEN_H * 0.62, dist * tanV * 0.88)
    near.at.set(0, LH - TOP_BEZEL - down, 0.12)
    lid.localToWorld(near.at)
    lid.getWorldQuaternion(near.q)
    near.dir.set(0, 0, 1).applyQuaternion(near.q).lerp(dir, 0.4).normalize()
    near.pos.copy(near.at).addScaledVector(near.dir, dist)
    const e = fz * fz * (3 - 2 * fz)
    camera.position.lerp(near.pos, e)
    camera.lookAt(cam0.look.clone().lerp(near.at, e))
  }

  const pose = { lean: 12, x: 0, y: 0 }
  let angle = reduce ? OPEN : CLOSED
  let openAt = 0
  const OPEN_MS = 1900
  let visible = true
  let dirty = true
  function draw() {
    dirty = true
  }
  function frame(t) {
    requestAnimationFrame(frame)
    if (openAt) {
      const k = Math.min(1, (t - openAt) / OPEN_MS)
      const e = 1 - Math.pow(1 - k, 3) // ease out
      angle = CLOSED + (OPEN - CLOSED) * e
      glow.intensity = 520 * e
      if (k >= 1) openAt = 0
      dirty = true
    }
    if (!visible || !dirty) return
    dirty = false
    lid.rotation.x = angle
    mac.rotation.x = rad(pose.lean * 0.55 - pose.y * 3)
    mac.rotation.y = rad(pose.x * 13)
    placeCamera()
    renderer.render(scene, camera)
    css.render(scene, camera)
  }
  requestAnimationFrame(frame)
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting
    if (visible) dirty = true
  }).observe(stage)

  // Keys go down as you type into the Mac.
  const press = (code, down) => {
    const m = keyMeshes.get(code)
    if (!m) return
    m.position.y = m.userData.rest - (down ? 0.75 : 0)
    dirty = true
  }
  addEventListener('keydown', (e) => press(e.code, true))
  addEventListener('keyup', (e) => press(e.code, false))
  addEventListener('blur', () => keyMeshes.forEach((m) => (m.position.y = m.userData.rest)))

  size()
  return {
    open() {
      if (reduce) {
        angle = OPEN
        glow.intensity = 520
        dirty = true
      } else if (angle === CLOSED) openAt = performance.now()
    },
    focus(v, w = 0, h = 0) {
      if (Math.abs(v - fz) + Math.abs(w - keep.w) + Math.abs(h - keep.h) < 1e-4) return
      fz = v
      keep.w = w
      keep.h = h
      dirty = true
    },
    pose(lean, x, y) {
      if (Math.abs(lean - pose.lean) + Math.abs(x - pose.x) + Math.abs(y - pose.y) < 1e-4) return
      Object.assign(pose, { lean, x, y })
      dirty = true
    },
  }
}
