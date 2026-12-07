// End-to-end check against a running StarUML with the extension installed.
// Usage: npm run e2e   (StarUML must be open with a project)
import zlib from 'node:zlib'

const BASE = process.env.STARUML_API || 'http://127.0.0.1:58321'

// Decode a PNG enough to report size/colour type/minimum alpha (proves the
// image has a flat opaque background instead of a transparent one).
function pngInfo (buf) {
  const width = buf.readUInt32BE(16)
  const height = buf.readUInt32BE(20)
  const colorType = buf[25]
  if (colorType !== 6) return { width, height, colorType, minAlpha: 255 }
  const chunks = []
  for (let off = 8; off < buf.length;) {
    const len = buf.readUInt32BE(off)
    if (buf.toString('ascii', off + 4, off + 8) === 'IDAT') chunks.push(buf.subarray(off + 8, off + 8 + len))
    off += 12 + len
  }
  const raw = zlib.inflateSync(Buffer.concat(chunks))
  const bpp = 4
  const stride = width * bpp
  const prev = Buffer.alloc(stride)
  const cur = Buffer.alloc(stride)
  let p = 0
  let minAlpha = 255
  for (let y = 0; y < height; y++) {
    const filter = raw[p++]
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0
      const b = prev[i]
      const c = i >= bpp ? prev[i - bpp] : 0
      let v = raw[p + i]
      if (filter === 1) v += a
      else if (filter === 2) v += b
      else if (filter === 3) v += (a + b) >> 1
      else if (filter === 4) {
        const pp = a + b - c
        const pa = Math.abs(pp - a); const pb = Math.abs(pp - b); const pc = Math.abs(pp - c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      cur[i] = v & 0xff
    }
    p += stride
    for (let i = 3; i < stride; i += bpp) if (cur[i] < minAlpha) minAlpha = cur[i]
    cur.copy(prev)
  }
  return { width, height, colorType, minAlpha }
}

async function call (slug, body = {}) {
  let r
  try {
    r = await fetch(BASE + slug, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  } catch (e) {
    // one retry: a busy StarUML can drop the socket of the very first request
    r = await fetch(BASE + slug, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  }
  const j = await r.json()
  if (!r.ok || !j.success) throw new Error(slug + ' -> ' + r.status + ' ' + JSON.stringify(j))
  return j.data
}
const script = async (code) => {
  const d = await call('/execute_script', { code })
  if (d.error) throw new Error('script: ' + d.error)
  return d.result
}
const ids = async () => JSON.parse(await script('app.repository.select("@Diagram").map((d) => d._id).join(",")')).split(",")
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
// StarUML may finish creating a diagram a moment after generate_diagram returns.
async function newDiagram (known, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const now = await ids()
    const fresh = now.filter((id) => !known.has(id))
    if (fresh.length > 0) return { all: now, id: fresh[0] }
    if (Date.now() > deadline) return { all: now, id: null }
    await sleep(100)
  }
}

const CASES = {
  classDiagram: `classDiagram\n  class Animal {\n    +String name\n    +makeSound()\n  }\n  class Dog\n  Animal <|-- Dog\n  Animal <|-- Cat\n`,
  erDiagram: `erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  ORDER ||--|{ LINE_ITEM : contains\n  CUSTOMER {\n    string name PK\n    string email\n  }\n  ORDER {\n    int id PK\n    int customerId FK\n  }\n`,
  mindmap: `mindmap\n  root((Root))\n    Alpha\n      Alpha1\n    Beta\n`,
  flowchart: `flowchart TD\n  A[Start] --> B{OK?}\n  B -->|yes| C[Done]\n  B -->|no| D[Retry]\n  D --> A\n`,
  stateDiagram: `stateDiagram-v2\n  [*] --> Idle\n  Idle --> Running : start\n  Running --> Idle : stop\n  state Running {\n    [*] --> Fast\n    Fast --> Slow\n    Slow --> [*]\n  }\n  Running --> [*]\n`,
  requirementDiagram: `requirementDiagram\n  requirement req1 {\n    id: 1\n    text: Must work\n    risk: high\n    verifymethod: test\n  }\n  element e1 {\n    type: simulation\n  }\n  e1 - satisfies -> req1\n`,
  sequenceDiagram: `sequenceDiagram\n  participant A as Alice\n  participant B as Bob\n  A->>B: Hello\n  B-->>A: Hi\n`
}

let failures = 0
const check = (name, ok, detail) => {
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' | ' + detail : ''))
  if (!ok) failures++
}

check('health', (await fetch(BASE + '/').then((r) => r.text())) === 'Hello from StarUML API Server!')

for (const [kind, code] of Object.entries(CASES)) {
  const beforeIds = await ids()
  try {
    await call('/generate_diagram', { code })
    const created = await newDiagram(new Set(beforeIds))
    if (!created.id) throw new Error('no new diagram was created')
    const info = (await call('/get_all_diagrams_info')).find((d) => d.id === created.id)
    const png = Buffer.from(await call('/get_diagram_image_by_id', { diagramId: info.id }), 'base64')
    const isPng = png.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
    const px = pngInfo(png)
    const scrolling = JSON.parse(await script('!!(app.modelExplorer.$viewContent && app.modelExplorer.$viewContent.is(":animated"))'))
    const margin = JSON.parse(await script(`(() => {
      const d = app.repository.get(${JSON.stringify(info.id)})
      const nums = d.ownedViews.flatMap((v) => [v.left, v.top]).filter((n) => typeof n === 'number')
      return nums.length > 0 && Math.min.apply(null, nums) >= 20
    })()`))
    const layout = await call('/check_diagram_layout', { diagramId: info.id })
    const undoneCount = JSON.parse(await script('app.commands.execute("edit:undo"); app.repository.select("@Diagram").length'))
    const redoneCount = JSON.parse(await script('app.commands.execute("edit:redo"); app.repository.select("@Diagram").length'))
    const undone = undoneCount === beforeIds.length
    const redone = redoneCount === created.all.length
    check(kind, isPng && undone && redone,
      `type=${info.type} png=${png.length}B undo=${undone} redo=${redone}`)
    check(kind + ' no runaway explorer scroll', scrolling === false)
    check(kind + ' content not stuck at (0,0)', margin === true)
    check(kind + ' PNG has opaque white background', px.minAlpha === 255,
      `${px.width}x${px.height} ct=${px.colorType} minAlpha=${px.minAlpha}`)
    check(kind + ' no overlapping node views', layout.ok === true,
      `nodes=${layout.nodes} overlapCount=${layout.overlapCount}`)
  } catch (e) {
    check(kind, false, e.message.slice(0, 200))
  }
}

const cur = await call('/get_current_diagram_info')
check('get_current_diagram_info', !!(cur && cur.id), cur && cur.type)

try { await call('/generate_diagram', { code: 'nonsenseDiagram\n  x' }); check('unsupported mermaid rejected', false) } catch (_) { check('unsupported mermaid rejected', true) }
try { await call('/get_diagram_image_by_id', { diagramId: 'nope' }); check('unknown diagramId rejected', false) } catch (_) { check('unknown diagramId rejected', true) }
const err = await call('/execute_script', { code: 'throw new Error("boom")' })
check('execute_script reports error', err.error !== null && err.result === null)

console.log(failures ? `\n${failures} failure(s)` : '\nall checks passed')
process.exit(failures ? 1 : 0)