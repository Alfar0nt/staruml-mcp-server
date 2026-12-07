'use strict'

/**
 * Layout overlap checker for diagram node views.
 * Pure: no I/O, only app.repository lookup + view.getBoundingBox().
 * Edge views and UML frame views are ignored; only node views count.
 */
function checkLayout (app, type, diagramId) {
  const diagram = app && app.repository ? app.repository.get(diagramId) : null
  if (!diagram) {
    const error = new Error('Diagram not found')
    error.statusCode = 404
    throw error
  }

  const NodeView = type && type.NodeView
  const FrameView = type && type.UMLFrameView
  const views = Array.isArray(diagram.ownedViews) ? diagram.ownedViews : []
  const boxes = []

  for (const view of views) {
    if (typeof NodeView !== 'function' || !(view instanceof NodeView)) continue
    if (typeof FrameView === 'function' && view instanceof FrameView) continue
    let box = null
    try {
      box = typeof view.getBoundingBox === 'function' ? view.getBoundingBox() : null
    } catch (_) {
      box = null
    }
    if (!box) continue
    boxes.push({
      view,
      x1: Number(box.x1),
      y1: Number(box.y1),
      x2: Number(box.x2),
      y2: Number(box.y2)
    })
  }

  const overlaps = []
  let overlapCount = 0
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]
      const b = boxes[j]
      const width = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)
      const height = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1)
      if (width > 1 && height > 1) {
        overlapCount++
        if (overlaps.length < 100) {
          overlaps.push({
            a: describe(a.view),
            b: describe(b.view),
            area: Math.round(width * height)
          })
        }
      }
    }
  }

  return {
    diagramId: diagram._id,
    name: diagram.name,
    type: diagram.constructor.name,
    nodes: boxes.length,
    overlaps,
    overlapCount,
    ok: overlapCount === 0
  }
}

function describe (view) {
  const model = view && view.model
  return {
    id: (model && model._id) || view._id,
    name: (model && model.name) || '',
    type: (model && model.constructor && model.constructor.name) || view.constructor.name
  }
}

exports.checkLayout = checkLayout
