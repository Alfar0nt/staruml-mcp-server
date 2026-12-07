import test from 'node:test'
import assert from 'node:assert/strict'
import build from '../../extension/lib/mermaid/build.js'
import mermaid from '../../extension/lib/mermaid/index.js'

const { layoutState } = build
const { parseMermaid } = mermaid

function assertNoOverlap (rects) {
  const list = [...rects.entries()]
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const [a, ra] = list[i]
      const [b, rb] = list[j]
      const overlap =
        ra.x < rb.x + rb.w && rb.x < ra.x + ra.w &&
        ra.y < rb.y + rb.h && rb.y < ra.y + ra.h
      assert.equal(overlap, false, 'overlap: ' + a + ' vs ' + b)
    }
  }
}

const scopes = (ir) => layoutState(parseMermaid(ir))

test('layoutState: `[*] --> A` gives the initial pseudo its own slot', () => {
  const rects = scopes('stateDiagram-v2\n  [*] --> Idle')
  assert.deepEqual([...rects.keys()].filter((id) => id.includes('|')), ['|initial'])
  assertNoOverlap(rects)
  const initial = rects.get('|initial')
  const idle = rects.get('Idle')
  assert.ok(initial.y < idle.y, 'initial should rank above its target')
})

test('layoutState: `A --> [*]` gives the final pseudo its own slot', () => {
  const rects = scopes('stateDiagram-v2\n  Idle --> [*]')
  assert.deepEqual([...rects.keys()].filter((id) => id.includes('|')), ['|final'])
  assertNoOverlap(rects)
  assert.ok(rects.get('|final').y > rects.get('Idle').y, 'final should rank below its source')
})

test('layoutState: initial + final + chain does not overlap', () => {
  const rects = scopes([
    'stateDiagram-v2',
    '  [*] --> Idle',
    '  Idle --> Busy : start',
    '  Busy --> [*]'
  ].join('\n'))
  assertNoOverlap(rects)
  assert.ok(rects.get('|initial').y < rects.get('Idle').y)
  assert.ok(rects.get('|final').y > rects.get('Busy').y)
})

test('layoutState: pseudo states at MARGIN push states down instead of colliding', () => {
  // Previous bug: `top - 80` clamped to MARGIN made the pseudo state sit on row 1.
  const rects = scopes('stateDiagram-v2\n  [*] --> A\n  A --> B')
  const initial = rects.get('|initial')
  const a = rects.get('A')
  assert.equal(initial.y, 40)
  assert.ok(a.y > initial.y, 'A must be pushed below the initial slot')
  assertNoOverlap(rects)
})

test('layoutState: nested region (initial/final inside and outside) does not overlap', () => {
  const rects = scopes([
    'stateDiagram-v2',
    '  [*] --> Running',
    '  state Running {',
    '    [*] --> Fast',
    '    Fast --> Slow',
    '    Slow --> [*]',
    '  }',
    '  Running --> [*]'
  ].join('\n'))
  assertNoOverlap(rects)
  assert.ok(rects.has('Running|initial'))
  assert.ok(rects.has('Running|final'))
  assert.ok(rects.get('|initial').y < rects.get('Running').y)
})

test('layoutState: deterministic for identical input', () => {
  const code = 'stateDiagram-v2\n  [*] --> A\n  A --> [*]\n  A --> B\n  B --> [*]'
  const signature = (rects) => JSON.stringify([...rects.entries()])
  assert.equal(signature(scopes(code)), signature(scopes(code)))
})

test('layoutState: 40 states with initial/final leave zero overlap', () => {
  const lines = ['stateDiagram-v2', '  [*] --> S1']
  for (let i = 2; i <= 40; i++) lines.push('  state S' + i)
  for (let i = 0; i < 50; i++) {
    lines.push('  S' + (1 + (i % 40)) + ' --> S' + (1 + ((i * 7 + 3) % 40)))
  }
  lines.push('  S40 --> [*]')
  const rects = scopes(lines.join('\n'))
  assertNoOverlap(rects)
})
