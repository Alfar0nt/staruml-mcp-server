import test from 'node:test'
import assert from 'node:assert/strict'
import build from '../../extension/lib/mermaid/build.js'

const { layoutGraph, layoutTree, MARGIN, MAX_SPAN } = build

function span (positions, width, height) {
  let maxX = 0
  let maxY = 0
  for (const p of positions.values()) {
    maxX = Math.max(maxX, p.x + width)
    maxY = Math.max(maxY, p.y + height)
  }
  return { w: maxX, h: maxY, max: Math.max(maxX, maxY) }
}

function assertNoOverlap (positions, width, height) {
  const list = [...positions.entries()]
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const [a, pa] = list[i]
      const [b, pb] = list[j]
      const overlap =
        pa.x < pb.x + width && pb.x < pa.x + width &&
        pa.y < pb.y + height && pb.y < pa.y + height
      assert.equal(overlap, false, 'overlap: ' + a + ' vs ' + b)
    }
  }
}

function assertMargin (positions) {
  let minX = Infinity
  let minY = Infinity
  for (const p of positions.values()) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
  }
  assert.equal(minX, MARGIN)
  assert.equal(minY, MARGIN)
}

function signature (positions) {
  return JSON.stringify([...positions.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)))
}

function chain (n) {
  const ids = Array.from({ length: n }, (_, i) => 'N' + (i + 1))
  const edges = ids.slice(1).map((id, i) => ({ from: ids[i], to: id }))
  return { ids, edges }
}

test('90-rank chain (TD) is folded into a bounded grid', () => {
  const { ids, edges } = chain(90)
  const w = 150
  const h = 60
  const positions = layoutGraph(ids, edges, 'TD', w, h)
  const s = span(positions, w, h)
  assert.ok(s.max <= 6000, 'max span ' + s.max)
  assert.ok(s.max <= MAX_SPAN + 500, 'near MAX_SPAN, got ' + s.max)
  assertNoOverlap(positions, w, h)
  assertMargin(positions)
  assert.equal(signature(positions), signature(layoutGraph(ids, edges, 'TD', w, h)))
})

test('90-rank chain (LR) is folded into a bounded grid', () => {
  const { ids, edges } = chain(90)
  const w = 150
  const h = 60
  const positions = layoutGraph(ids, edges, 'LR', w, h)
  const s = span(positions, w, h)
  assert.ok(s.max <= 6000, 'max span ' + s.max)
  assertNoOverlap(positions, w, h)
})

test('120 classes with inheritance/dependency edges stay reasonable', () => {
  const ids = Array.from({ length: 120 }, (_, i) => 'C' + (i + 1))
  const edges = []
  for (let i = 0; i < 60; i++) edges.push({ from: ids[i + 1], to: ids[i] })
  for (let i = 0; i < 30; i++) edges.push({ from: ids[i], to: ids[i + 40] })
  const w = 180
  const h = 90
  const positions = layoutGraph(ids, edges, 'TD', w, h)
  const s = span(positions, w, h)
  assert.ok(s.max <= 6000, 'max span ' + s.max)
  assertNoOverlap(positions, w, h)
  assertMargin(positions)
})

test('short graph keeps one rank per row (no needless folding)', () => {
  const { ids, edges } = chain(5)
  const positions = layoutGraph(ids, edges, 'TD', 150, 60)
  const ys = [...positions.values()].map((p) => p.y)
  assert.equal(new Set(ys).size, 5)
  assert.equal(Math.min(...ys), MARGIN)
})

test('mindmap depth 5 (61 nodes) fits without folding', () => {
  const root = { children: [] }
  for (let b = 0; b < 6; b++) {
    const branch = { children: [] }
    root.children.push(branch)
    for (let i = 0; i < 5; i++) {
      const sub = { children: [] }
      branch.children.push(sub)
      if (i < 2) {
        const detail = { children: [] }
        sub.children.push(detail)
        detail.children.push({ children: [] })
      }
    }
  }
  const positions = layoutTree(root, 160, 44)
  const s = span(positions, 160, 44)
  assert.ok(s.max <= 6000, 'max span ' + s.max)
  assertNoOverlap(positions, 160, 44)
  assertMargin(positions)
  assert.equal(signature(positions), signature(layoutTree(root, 160, 44)))
})

test('very wide mindmap (200 leaves) is folded', () => {
  const root = { children: [] }
  for (let i = 0; i < 200; i++) root.children.push({ children: [] })
  const positions = layoutTree(root, 160, 44)
  const s = span(positions, 160, 44)
  assert.ok(s.max <= 6000, 'max span ' + s.max)
  assertNoOverlap(positions, 160, 44)
})

test('empty layout is a no-op', () => {
  assert.equal(layoutGraph([], [], 'TD', 100, 40).size, 0)
})
