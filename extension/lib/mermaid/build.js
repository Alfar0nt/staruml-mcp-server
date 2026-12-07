'use strict'

/*
 * IR -> StarUML model + views.
 *
 * Rules:
 *  - everything (shell + content) is created inside ONE OperationBuilder, so a
 *    single Undo removes the whole generated diagram;
 *  - properties are set before `insert`;
 *  - views get real coordinates before layout-free generation;
 *  - `app` / `type` are taken from arguments (never destructured at load time);
 *  - every StarUML type is feature-detected with a friendly error.
 */

function fail (msg) {
  throw new Error(msg)
}

// Page margin for generated content: keeps the diagram off the editor origin (0,0),
// otherwise the first nodes sit flush against the canvas edge and look cropped.
const MARGIN = 40

// A single axis longer than this gets folded into a grid; very wide/tall PNGs
// break canvas limits and are useless for image review.
const MAX_SPAN = 4000
const WRAP_GAP = 80
const MAX_COLS = 40

function typeOf (type, name, kind) {
  const T = type[name]
  if (!T) {
    fail(
      kind + ' is not available: StarUML type "' + name + '" is missing. ' +
      'Enable the StarUML extension that provides it (essential/sysml) and restart StarUML.'
    )
  }
  return T
}

function requireApp (app) {
  if (!app || !app.type || !app.repository) fail('StarUML app context is not available')
  if (!app.project || typeof app.project.getProject !== 'function') fail('StarUML project manager is not available')
  return app
}

function projectOf (app) {
  const project = app.project.getProject()
  if (!project) fail('Open a project in StarUML first (File > New or File > Open).')
  return project
}

function uniqueName (type, list, name) {
  const Element = type.Element
  if (Element && typeof Element.getNewName === 'function') return Element.getNewName(list, name)
  return name
}

function run (app, name, fn) {
  const builder = app.repository.getOperationBuilder()
  builder.begin(name)
  try {
    fn(builder)
  } catch (err) {
    if (builder.discard) builder.discard()
    throw err
  }
  builder.end()
  app.repository.doOperation(builder.getOperation())
}

function addModel (builder, parent, field, model) {
  builder.insert(model)
  builder.fieldInsert(parent, field, model)
}

function addView (builder, diagram, view) {
  view._parent = diagram
  builder.insert(view)
  builder.fieldInsert(diagram, 'ownedViews', view)
}

function nodeView (model, x, y, w, h) {
  if (!model.getViewType) return null
  const V = model.getViewType()
  if (!V) return null
  const view = new V()
  view.model = model
  view.initialize(null, x, y, x + w, y + h)
  return view
}

function edgeView (model, tail, head) {
  if (!model.getViewType) return null
  const V = model.getViewType()
  if (!V) return null
  const view = new V()
  view.model = model
  view.tail = tail
  view.head = head
  view.initialize(null, tail.left, tail.top, head.left, head.top)
  return view
}

// ---------------------------------------------------------------------------
// deterministic layout (no hidden editor, no extra undo step)
// ---------------------------------------------------------------------------

function layoutGraph (ids, edges, direction, width, height) {
  const adj = new Map(ids.map((id) => [id, []]))
  const indeg = new Map(ids.map((id) => [id, 0]))
  for (const edge of edges) {
    if (!adj.has(edge.from) || !adj.has(edge.to) || edge.from === edge.to) continue
    adj.get(edge.from).push(edge.to)
    indeg.set(edge.to, indeg.get(edge.to) + 1)
  }
  const queue = ids.filter((id) => indeg.get(id) === 0)
  const remaining = new Map(indeg)
  const order = []
  let cursor = 0
  while (cursor < queue.length) {
    const id = queue[cursor++]
    order.push(id)
    for (const next of adj.get(id)) {
      remaining.set(next, remaining.get(next) - 1)
      if (remaining.get(next) === 0) queue.push(next)
    }
  }
  for (const id of ids) if (!order.includes(id)) order.push(id)

  const rank = new Map(ids.map((id) => [id, 0]))
  for (const id of order) {
    for (const next of adj.get(id)) {
      if (rank.get(next) < rank.get(id) + 1) rank.set(next, rank.get(id) + 1)
    }
  }

  const groups = new Map()
  for (const id of ids) {
    const r = rank.get(id)
    if (!groups.has(r)) groups.set(r, [])
    groups.get(r).push(id)
  }

  const horizontal = direction === 'LR' || direction === 'RL'
  const rankKeys = [...groups.keys()].sort((a, b) => a - b)
  const positions = new Map()
  if (!rankKeys.length) return positions

  const mainStep = horizontal ? width + 80 : height + 70
  const crossStep = horizontal ? height + 40 : width + 60
  const perLine = Math.max(1, Math.floor(MAX_SPAN / crossStep))
  const rowsOf = (r) => Math.max(1, Math.ceil(groups.get(r).length / perLine))
  const slotRows = Math.max(...rankKeys.map(rowsOf))
  const mainSlot = slotRows * mainStep
  const span = rankKeys.length * mainSlot

  const lineWidth = (r) => Math.min(groups.get(r).length, perLine) * crossStep
  const cols = span <= MAX_SPAN ? rankKeys.length : bestCols(rankKeys, lineWidth, mainSlot, width)

  const bands = Math.ceil(rankKeys.length / cols)
  const bandWidth = new Array(bands).fill(0)
  rankKeys.forEach((r, i) => {
    const b = Math.floor(i / cols)
    bandWidth[b] = Math.max(bandWidth[b], lineWidth(r))
  })
  const bandStart = new Array(bands).fill(0)
  for (let b = 1; b < bands; b++) bandStart[b] = bandStart[b - 1] + bandWidth[b - 1] + WRAP_GAP

  rankKeys.forEach((r, i) => {
    const b = Math.floor(i / cols)
    const k = i % cols
    const base = bandStart[b] + (bandWidth[b] - lineWidth(r)) / 2
    groups.get(r).forEach((id, index) => {
      const main = k * mainSlot + Math.floor(index / perLine) * mainStep
      const cross = base + (index % perLine) * crossStep
      positions.set(id, horizontal ? { x: main, y: cross } : { x: cross, y: main })
    })
  })
  return applyMargin(positions)
}

/** Number of ranks per band that minimises the largest axis of the result. */
function bestCols (rankKeys, lineWidth, mainSlot, nodeWidth) {
  let best = { cols: 1, dim: Infinity }
  const limit = Math.min(rankKeys.length, MAX_COLS)
  for (let cols = 1; cols <= limit; cols++) {
    const bands = Math.ceil(rankKeys.length / cols)
    let cross = nodeWidth
    for (let b = 0; b < bands; b++) {
      let extent = 0
      const end = Math.min((b + 1) * cols, rankKeys.length)
      for (let i = b * cols; i < end; i++) extent = Math.max(extent, lineWidth(rankKeys[i]))
      cross += extent + (b ? WRAP_GAP : 0)
    }
    const main = Math.min(cols, rankKeys.length) * mainSlot
    const dim = Math.max(main, cross)
    if (dim < best.dim - 1e-9) best = { cols, dim }
  }
  return best.cols
}

// Translate computed coordinates so the top-left content edge lands on MARGIN.
// Also fixes negative x from centered groups (they would be cropped on the left).
function applyMargin (positions) {
  if (!positions.size) return positions
  let minX = Infinity
  let minY = Infinity
  for (const p of positions.values()) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
  }
  for (const p of positions.values()) {
    p.x += MARGIN - minX
    p.y += MARGIN - minY
  }
  return positions
}

function layoutTree (root, width, height) {
  const positions = new Map()
  const rowStep = height + 20
  const depthStep = width + 70
  let row = 0
  const walk = (node, depth) => {
    const x = depth * depthStep
    if (!node.children.length) {
      const y = row * rowStep
      row++
      positions.set(node, { x, y })
      return y
    }
    const ys = node.children.map((child) => walk(child, depth + 1))
    const y = (ys[0] + ys[ys.length - 1]) / 2
    positions.set(node, { x, y })
    return y
  }
  walk(root, 0)

  const ys = [...new Set([...positions.values()].map((p) => p.y))].sort((a, b) => a - b)
  if ((ys.length - 1) * rowStep + height <= MAX_SPAN) return applyMargin(positions)

  // Too many rows: fold them into bands placed to the right of the tree.
  const rowsPerBand = Math.max(1, Math.floor(MAX_SPAN / rowStep))
  const maxX = [...positions.values()].reduce((m, p) => Math.max(m, p.x), 0)
  const bandStep = maxX + width + 70
  const folded = new Map()
  ys.forEach((y, i) => {
    folded.set(y, {
      y: (i % rowsPerBand) * rowStep,
      x: Math.floor(i / rowsPerBand) * bandStep
    })
  })
  for (const p of positions.values()) {
    const target = folded.get(p.y)
    p.x += target.x
    p.y = target.y
  }
  return applyMargin(positions)
}

// ---------------------------------------------------------------------------
// shells (wrapper model + diagram), all inside the caller's builder
// ---------------------------------------------------------------------------

function shell (builder, type, parent, ids) {
  const DiagramType = typeOf(type, ids.diagram, ids.label)
  const WrapperType = typeOf(type, ids.wrapper, ids.label)
  const wrapper = new WrapperType()
  wrapper.name = uniqueName(type, parent.ownedElements, ids.wrapperName)
  wrapper._parent = parent
  const diagram = new DiagramType()
  const display = diagram.getDisplayClassName ? diagram.getDisplayClassName() : ids.diagram
  diagram.name = uniqueName(type, wrapper.ownedElements, display)
  diagram._parent = wrapper
  wrapper.ownedElements.push(diagram)
  addModel(builder, parent, 'ownedElements', wrapper)
  return { wrapper, diagram }
}

function stateShell (builder, type, parent) {
  const StateMachine = typeOf(type, 'UMLStateMachine', 'stateDiagram')
  const Region = typeOf(type, 'UMLRegion', 'stateDiagram')
  const DiagramType = typeOf(type, 'UMLStatechartDiagram', 'stateDiagram')
  const machine = new StateMachine()
  machine.name = uniqueName(type, parent.ownedElements, 'StateMachine')
  machine._parent = parent
  const region = new Region()
  region.name = 'Region'
  region._parent = machine
  machine.regions.push(region)
  const diagram = new DiagramType()
  diagram.name = uniqueName(type, machine.ownedElements, diagram.getDisplayClassName())
  diagram._parent = machine
  machine.ownedElements.push(diagram)
  addModel(builder, parent, 'ownedElements', machine)
  return { machine, region, diagram }
}

// ---------------------------------------------------------------------------
// ER
// ---------------------------------------------------------------------------

function buildEr (app, type, parent, ir) {
  const ERDColumn = typeOf(type, 'ERDColumn', 'erDiagram')
  const ERDEntity = typeOf(type, 'ERDEntity', 'erDiagram')
  const ERDRelationship = typeOf(type, 'ERDRelationship', 'erDiagram')

  let diagram = null
  run(app, 'generate mermaid erDiagram', (builder) => {
    const built = shell(builder, type, parent, {
      diagram: 'ERDDiagram',
      wrapper: 'ERDDataModel',
      wrapperName: 'Data Model',
      label: 'erDiagram'
    })
    diagram = built.diagram
    const container = built.wrapper
    const width = 170
    const height = 90
    const positions = layoutGraph(
      ir.entities.map((e) => e.name),
      ir.relationships.map((r) => ({ from: r.entity1, to: r.entity2 })),
      'TD', width, height
    )
    const models = new Map()
    const views = new Map()

    for (const entity of ir.entities) {
      const model = new ERDEntity()
      model.name = uniqueName(type, container.ownedElements, entity.name)
      for (const column of entity.columns) {
        const col = new ERDColumn()
        col.name = column.name
        col.type = column.type
        col.primaryKey = !!column.primaryKey
        col.foreignKey = !!column.foreignKey
        col.unique = !!column.unique
        col._parent = model
        model.columns.push(col)
      }
      addModel(builder, container, 'ownedElements', model)
      models.set(entity.name, model)
      const pos = positions.get(entity.name) || { x: 0, y: 0 }
      const view = nodeView(model, pos.x, pos.y, width, height)
      if (view) {
        addView(builder, diagram, view)
        views.set(entity.name, view)
      }
    }

    for (const rel of ir.relationships) {
      const model = new ERDRelationship()
      model.name = rel.label || ''
      model.end1.reference = models.get(rel.entity1)
      model.end2.reference = models.get(rel.entity2)
      model.end1.cardinality = rel.card1
      model.end2.cardinality = rel.card2
      model.identifying = !!rel.identifying
      addModel(builder, container, 'ownedElements', model)
      const tail = views.get(rel.entity1)
      const head = views.get(rel.entity2)
      if (tail && head) {
        const view = edgeView(model, tail, head)
        if (view) addView(builder, diagram, view)
      }
    }
  })

  return diagram
}

// ---------------------------------------------------------------------------
// classDiagram
// ---------------------------------------------------------------------------

function buildClassMember (type, owner, member) {
  if (member.kind === 'method') {
    const Operation = typeOf(type, 'UMLOperation', 'classDiagram')
    const Parameter = typeOf(type, 'UMLParameter', 'classDiagram')
    const op = new Operation()
    op.name = uniqueName(type, owner.operations, member.name)
    op.visibility = member.visibility
    op.isStatic = !!member.isStatic
    op.isAbstract = !!member.isAbstract
    op.type = member.type || ''
    op._parent = owner
    for (const param of member.params) {
      const p = new Parameter()
      p.name = param.name
      p.type = param.type
      p._parent = op
      op.parameters.push(p)
    }
    owner.operations.push(op)
    return op
  }
  const Attribute = typeOf(type, 'UMLAttribute', 'classDiagram')
  const attr = new Attribute()
  attr.name = uniqueName(type, owner.attributes, member.name)
  attr.visibility = member.visibility
  attr.isStatic = !!member.isStatic
  attr.type = member.type || ''
  attr._parent = owner
  owner.attributes.push(attr)
  return attr
}

function buildClass (app, type, parent, ir) {
  const UMLClass = typeOf(type, 'UMLClass', 'classDiagram')
  const UMLInterface = typeOf(type, 'UMLInterface', 'classDiagram')
  const UMLAssociation = typeOf(type, 'UMLAssociation', 'classDiagram')
  const UMLGeneralization = typeOf(type, 'UMLGeneralization', 'classDiagram')
  const UMLDependency = typeOf(type, 'UMLDependency', 'classDiagram')
  const UMLInterfaceRealization = typeOf(type, 'UMLInterfaceRealization', 'classDiagram')

  let diagram = null
  run(app, 'generate mermaid classDiagram', (builder) => {
    const built = shell(builder, type, parent, {
      diagram: 'UMLClassDiagram',
      wrapper: 'UMLModel',
      wrapperName: 'Model',
      label: 'classDiagram'
    })
    diagram = built.diagram
    const container = built.wrapper
    const width = 180
    const height = 90
    const positions = layoutGraph(
      ir.classes.map((c) => c.name),
      ir.relationships.map((r) => ({ from: r.from, to: r.to })),
      'TD', width, height
    )
    const models = new Map()
    const views = new Map()

    for (const klass of ir.classes) {
      const ModelType = klass.stereotype === 'interface' ? UMLInterface : UMLClass
      const model = new ModelType()
      model.name = uniqueName(type, container.ownedElements, klass.name)
      model._parent = container
      if (klass.stereotype === 'abstract') model.isAbstract = true
      for (const member of klass.members) buildClassMember(type, model, member)
      addModel(builder, container, 'ownedElements', model)
      models.set(klass.name, model)
      const pos = positions.get(klass.name) || { x: 0, y: 0 }
      const view = nodeView(model, pos.x, pos.y, width, height)
      if (view) {
        addView(builder, diagram, view)
        views.set(klass.name, view)
      }
    }

    for (const rel of ir.relationships) {
      const from = models.get(rel.from)
      const to = models.get(rel.to)
      if (!from || !to) continue
      let model = null
      if (rel.type === 'generalization') {
        model = new UMLGeneralization()
        model.source = from
        model.target = to
      } else if (rel.type === 'realization') {
        model = new UMLInterfaceRealization()
        model.source = from
        model.target = to
      } else if (rel.type === 'dependency') {
        model = new UMLDependency()
        model.source = from
        model.target = to
      } else {
        model = new UMLAssociation()
        model.end1.reference = from
        model.end2.reference = to
        if (rel.type === 'composition') model.end1.aggregation = type.UMLAttribute.AK_COMPOSITE
        if (rel.type === 'aggregation') model.end1.aggregation = type.UMLAttribute.AK_SHARED
        model.end1.multiplicity = rel.cardFrom || ''
        model.end2.multiplicity = rel.cardTo || ''
      }
      model.name = rel.label || ''
      addModel(builder, container, 'ownedElements', model)
      const tail = views.get(rel.from)
      const head = views.get(rel.to)
      if (tail && head) {
        const view = edgeView(model, tail, head)
        if (view) addView(builder, diagram, view)
      }
    }
  })

  return diagram
}

// ---------------------------------------------------------------------------
// mindmap
// ---------------------------------------------------------------------------

function buildMindmap (app, type, parent, ir) {
  const MMNode = typeOf(type, 'MMNode', 'mindmap')
  typeOf(type, 'MMMindmapDiagram', 'mindmap')
  typeOf(type, 'MMMindmap', 'mindmap')
  const MMEdge = typeOf(type, 'MMEdge', 'mindmap')

  let diagram = null
  run(app, 'generate mermaid mindmap', (builder) => {
    const built = shell(builder, type, parent, {
      diagram: 'MMMindmapDiagram',
      wrapper: 'MMMindmap',
      wrapperName: 'Mindmap',
      label: 'mindmap'
    })
    diagram = built.diagram
    const container = built.wrapper
    const width = 160
    const height = 44
    const positions = layoutTree(ir.root, width, height)
    const views = new Map()

    const create = (node) => {
      const model = new MMNode()
      model.name = uniqueName(type, container.ownedElements, node.label)
      model._parent = container
      addModel(builder, container, 'ownedElements', model)
      const pos = positions.get(node) || { x: 0, y: 0 }
      const view = nodeView(model, pos.x, pos.y, width, height)
      if (view) addView(builder, diagram, view)
      views.set(node, { model, view })
      return model
    }

    const walk = (node) => {
      const model = create(node)
      for (const child of node.children) {
        const childModel = walk(child)
        const edge = new MMEdge()
        edge.source = model
        edge.target = childModel
        addModel(builder, container, 'ownedElements', edge)
        const tail = views.get(node).view
        const head = views.get(child).view
        if (tail && head) {
          const view = edgeView(edge, tail, head)
          if (view) addView(builder, diagram, view)
        }
      }
      return model
    }

    walk(ir.root)
  })

  return diagram
}

// ---------------------------------------------------------------------------
// flowchart
// ---------------------------------------------------------------------------

const FLOW_MODEL = {
  rect: 'FCProcess',
  round: 'FCAlternateProcess',
  stadium: 'FCTerminator',
  diamond: 'FCDecision',
  circle: 'FCConnector',
  database: 'FCDatabase',
  subroutine: 'FCPredefinedProcess',
  hexagon: 'FCPreparation',
  parallelogram: 'FCData',
  asymmetric: 'FCManualInput'
}

function buildFlow (app, type, parent, ir) {
  typeOf(type, 'FCFlowchartDiagram', 'flowchart')
  typeOf(type, 'FCFlowchart', 'flowchart')
  const FCFlow = typeOf(type, 'FCFlow', 'flowchart')
  const models = new Map()
  for (const name of Object.values(FLOW_MODEL)) typeOf(type, name, 'flowchart')

  let diagram = null
  run(app, 'generate mermaid flowchart', (builder) => {
    const built = shell(builder, type, parent, {
      diagram: 'FCFlowchartDiagram',
      wrapper: 'FCFlowchart',
      wrapperName: 'Flowchart',
      label: 'flowchart'
    })
    diagram = built.diagram
    const container = built.wrapper
    const width = 150
    const height = 60
    const direction = ir.direction === 'LR' || ir.direction === 'RL' ? ir.direction : 'TD'
    const positions = layoutGraph(
      ir.nodes.map((n) => n.id),
      ir.edges,
      direction, width, height
    )
    const views = new Map()

    for (const node of ir.nodes) {
      const ModelType = typeOf(type, FLOW_MODEL[node.shape] || 'FCProcess', 'flowchart')
      const model = new ModelType()
      model.name = uniqueName(type, container.ownedElements, node.label || node.id)
      model._parent = container
      addModel(builder, container, 'ownedElements', model)
      models.set(node.id, model)
      const pos = positions.get(node.id) || { x: 0, y: 0 }
      const view = nodeView(model, pos.x, pos.y, width, height)
      if (view) {
        addView(builder, diagram, view)
        views.set(node.id, view)
      }
    }

    for (const edge of ir.edges) {
      const from = models.get(edge.from)
      const to = models.get(edge.to)
      if (!from || !to) continue
      const model = new FCFlow()
      model.name = edge.label || ''
      model.source = from
      model.target = to
      addModel(builder, container, 'ownedElements', model)
      const tail = views.get(edge.from)
      const head = views.get(edge.to)
      if (tail && head) {
        const view = edgeView(model, tail, head)
        if (!view) continue
        if (edge.dashed && 'lineMode' in view) view.lineMode = 'dashed'
        if (edge.thick && 'lineWidth' in view) view.lineWidth = 3
        if (edge.open && 'headEndStyle' in view) view.headEndStyle = 'flat'
        addView(builder, diagram, view)
      }
    }
  })

  return diagram
}

// ---------------------------------------------------------------------------
// stateDiagram
// ---------------------------------------------------------------------------

const STATE_WIDTH = 120
const STATE_HEIGHT = 54
const STATE_INITIAL_SIZE = 24
const STATE_FINAL_SIZE = 30

function statePseudoId (scopeKey, kind) {
  return (scopeKey || '') + '|' + kind
}

/**
 * Pure statechart layout. Returns id -> { x, y, w, h } where ids are either a
 * state key (`region/id`) or a synthetic pseudo-state id (`scope|initial`,
 * `scope|final`).
 *
 * `[*]` pseudo states are ordinary nodes of `layoutGraph`, so they always get
 * their own slot instead of being nudged next to a state (which used to clamp
 * onto the state itself). Nested scopes are stacked below the content already
 * placed, which keeps every rectangle disjoint.
 */
function layoutState (ir, width, height) {
  const w = width || STATE_WIDTH
  const h = height || STATE_HEIGHT
  const rects = new Map()
  const childrenOf = (scopeKey) => ir.states.filter((s) => (s.parent || null) === scopeKey)
  const transitionsOf = (scopeKey) => ir.transitions.filter((t) => (t.scope || null) === scopeKey)
  let cursorY = 0

  const placeScope = (scopeKey) => {
    const items = childrenOf(scopeKey)
    const transitions = transitionsOf(scopeKey)
    const hasInitial = transitions.some((t) => t.from === '[*]')
    const hasFinal = transitions.some((t) => t.to === '[*]')
    if (!items.length && !hasInitial && !hasFinal) return

    const ids = items.map((item) => item.key)
    if (hasInitial) ids.push(statePseudoId(scopeKey, 'initial'))
    if (hasFinal) ids.push(statePseudoId(scopeKey, 'final'))

    const edges = []
    for (const t of transitions) {
      if (t.from === '[*]' && t.to === '[*]') continue
      if (t.from === '[*]') {
        edges.push({ from: statePseudoId(scopeKey, 'initial'), to: registryKey(t.to, scopeKey) })
      } else if (t.to === '[*]') {
        edges.push({ from: registryKey(t.from, scopeKey), to: statePseudoId(scopeKey, 'final') })
      } else {
        edges.push({ from: registryKey(t.from, scopeKey), to: registryKey(t.to, scopeKey) })
      }
    }

    const positions = layoutGraph(ids, edges, 'TD', w, h)
    const root = !scopeKey
    const originX = root ? 0 : MARGIN + 40
    const originY = root ? 0 : cursorY + 120

    for (const id of ids) {
      const p = positions.get(id) || { x: 0, y: 0 }
      const rect = { x: originX + p.x, y: originY + p.y, w, h }
      rects.set(id, rect)
      cursorY = Math.max(cursorY, rect.y + h)
    }

    for (const item of items) {
      if (childrenOf(item.key).length) placeScope(item.key)
    }
  }

  placeScope(null)
  return rects
}

function buildState (app, type, parent, ir) {
  const UMLState = typeOf(type, 'UMLState', 'stateDiagram')
  const UMLFinalState = typeOf(type, 'UMLFinalState', 'stateDiagram')
  const UMLPseudostate = typeOf(type, 'UMLPseudostate', 'stateDiagram')
  const UMLTransition = typeOf(type, 'UMLTransition', 'stateDiagram')
  const Region = typeOf(type, 'UMLRegion', 'stateDiagram')
  const Event = typeOf(type, 'UMLEvent', 'stateDiagram')

  let diagram = null
  run(app, 'generate mermaid stateDiagram', (builder) => {
    const built = stateShell(builder, type, parent)
    diagram = built.diagram
    const rootRegion = built.region
    const width = STATE_WIDTH
    const height = STATE_HEIGHT

    const rects = layoutState(ir, width, height)
    const entries = new Map()
    const states = new Map(ir.states.map((s) => [s.key, s]))
    const regionOf = (scopeKey) => (scopeKey ? entries.get(scopeKey).region : rootRegion)

    // 1. state models + views (layout order guarantees parents first)
    for (const [id, rect] of rects) {
      if (id.includes('|')) continue
      const item = states.get(id)
      if (!item) continue
      const region = regionOf(item.parent || null)
      const model = new UMLState()
      model.name = uniqueName(type, region.vertices, item.label || item.id)
      model._parent = region
      const childScope = ir.states.some((s) => (s.parent || null) === id)
      const sub = childScope ? new Region() : null
      if (sub) {
        sub.name = 'Region'
        sub._parent = model
        model.regions.push(sub)
      }
      addModel(builder, region, 'vertices', model)
      entries.set(id, { model, region: sub || region })

      const view = nodeView(model, rect.x, rect.y, width, height)
      if (view) addView(builder, diagram, view)
    }

    // 2. [*] pseudo states, each in its own layout slot
    for (const [id, rect] of rects) {
      if (!id.includes('|')) continue
      const [scopeKey, kind] = id.split('|')
      const region = regionOf(scopeKey || null)
      const model = kind === 'initial' ? new UMLPseudostate() : new UMLFinalState()
      model.name = uniqueName(type, region.vertices, kind === 'initial' ? 'Initial' : 'Final')
      if (kind === 'initial') model.kind = UMLPseudostate.PSK_INITIAL
      model._parent = region
      addModel(builder, region, 'vertices', model)
      const size = kind === 'initial' ? STATE_INITIAL_SIZE : STATE_FINAL_SIZE
      const view = nodeView(
        model,
        rect.x + (rect.w - size) / 2,
        rect.y + (rect.h - size) / 2,
        size,
        size
      )
      entries.set(id, { model, view })
      if (view) addView(builder, diagram, view)
    }

    // 3. transitions (state -> state, [*] -> state, state -> [*])
    for (const transition of ir.transitions) {
      const scopeKey = transition.scope || null
      const region = regionOf(scopeKey)
      const key = (id) => registryKey(id, scopeKey)
      const source = transition.from === '[*]'
        ? entries.get(statePseudoId(scopeKey, 'initial'))
        : entries.get(key(transition.from))
      const target = transition.to === '[*]'
        ? entries.get(statePseudoId(scopeKey, 'final'))
        : entries.get(key(transition.to))
      if (!source || !target) continue

      const model = new UMLTransition()
      model.name = transition.label || ''
      model.source = source.model
      model.target = target.model
      model._parent = region
      if (transition.label) {
        const event = new Event()
        event.name = transition.label
        event._parent = model
        model.triggers.push(event)
      }
      addModel(builder, region, 'transitions', model)
      if (source.view && target.view) {
        const view = edgeView(model, source.view, target.view)
        if (view) addView(builder, diagram, view)
      }
    }
  })

  return diagram
}

function registryKey (id, scope) {
  return scope ? scope + '/' + id : id
}

// ---------------------------------------------------------------------------
// requirementDiagram
// ---------------------------------------------------------------------------

const REQUIREMENT_RELATION = {
  satisfies: 'SysMLSatisfy',
  satisfy: 'SysMLSatisfy',
  derives: 'SysMLDeriveReqt',
  derive: 'SysMLDeriveReqt',
  verifies: 'SysMLVerify',
  verify: 'SysMLVerify',
  refines: 'SysMLRefine',
  refine: 'SysMLRefine',
  copies: 'SysMLCopy',
  copy: 'SysMLCopy',
  traces: 'SysMLTrace',
  trace: 'SysMLTrace',
  contains: 'UMLAssociation'
}

function buildRequirement (app, type, parent, ir) {
  const SysMLRequirement = typeOf(type, 'SysMLRequirement', 'requirementDiagram')
  const UMLClass = typeOf(type, 'UMLClass', 'requirementDiagram')
  const UMLAssociation = typeOf(type, 'UMLAssociation', 'requirementDiagram')
  typeOf(type, 'SysMLRequirementDiagram', 'requirementDiagram')
  typeOf(type, 'UMLModel', 'requirementDiagram')
  typeOf(type, 'UMLFrameView', 'requirementDiagram')

  let diagram = null
  run(app, 'generate mermaid requirementDiagram', (builder) => {
    const built = shell(builder, type, parent, {
      diagram: 'SysMLRequirementDiagram',
      wrapper: 'UMLModel',
      wrapperName: 'Model',
      label: 'requirementDiagram'
    })
    diagram = built.diagram
    const container = built.wrapper

    const Frame = typeOf(type, 'UMLFrameView', 'requirementDiagram')
    const frame = new Frame()
    frame.model = diagram
    frame.initialize(null, MARGIN, MARGIN, 700, 600)
    addView(builder, diagram, frame)

    const width = 200
    const height = 90
    const ids = [...ir.requirements.map((r) => r.name), ...ir.elements.map((e) => e.name)]
    const positions = layoutGraph(
      ids,
      ir.relationships.map((r) => ({ from: r.from, to: r.to })),
      'TD', width, height
    )
    const models = new Map()
    const views = new Map()

    for (const item of ir.requirements) {
      const model = new SysMLRequirement()
      model.name = uniqueName(type, container.ownedElements, item.name)
      model.id = item.id || ''
      model.text = item.text || ''
      const notes = []
      if (item.risk) notes.push('risk: ' + item.risk)
      if (item.verifyMethod) notes.push('verifymethod: ' + item.verifyMethod)
      if (notes.length) model.documentation = notes.join('\n')
      model._parent = container
      addModel(builder, container, 'ownedElements', model)
      models.set(item.name, model)
      const pos = positions.get(item.name) || { x: 0, y: 0 }
      const view = nodeView(model, pos.x, pos.y, width, height)
      if (view) {
        addView(builder, diagram, view)
        views.set(item.name, view)
      }
    }

    for (const item of ir.elements) {
      const model = new UMLClass()
      model.name = uniqueName(type, container.ownedElements, item.name)
      model._parent = container
      addModel(builder, container, 'ownedElements', model)
      models.set(item.name, model)
      const pos = positions.get(item.name) || { x: 0, y: 0 }
      const view = nodeView(model, pos.x, pos.y, width, height)
      if (view) {
        addView(builder, diagram, view)
        views.set(item.name, view)
      }
    }

    for (const rel of ir.relationships) {
      const from = models.get(rel.from)
      const to = models.get(rel.to)
      if (!from || !to) continue
      const relType = REQUIREMENT_RELATION[rel.verb] || 'SysMLTrace'
      let model
      if (relType === 'UMLAssociation') {
        model = new UMLAssociation()
        model.end1.reference = from
        model.end2.reference = to
        model.end1.aggregation = type.UMLAttribute.AK_COMPOSITE
      } else {
        const Relation = typeOf(type, relType, 'requirementDiagram')
        model = new Relation()
        model.source = from
        model.target = to
      }
      model.name = rel.verb
      addModel(builder, container, 'ownedElements', model)
      const tail = views.get(rel.from)
      const head = views.get(rel.to)
      if (tail && head) {
        const view = edgeView(model, tail, head)
        if (view) addView(builder, diagram, view)
      }
    }
  })

  return diagram
}

// ---------------------------------------------------------------------------
// sequenceDiagram
// ---------------------------------------------------------------------------

function buildSequence (app, type, parent, ir) {
  const UMLClass = typeOf(type, 'UMLClass', 'sequenceDiagram')
  const UMLInteraction = typeOf(type, 'UMLInteraction', 'sequenceDiagram')
  const UMLSequenceDiagram = typeOf(type, 'UMLSequenceDiagram', 'sequenceDiagram')
  const UMLFrameView = typeOf(type, 'UMLFrameView', 'sequenceDiagram')
  const UMLAttribute = typeOf(type, 'UMLAttribute', 'sequenceDiagram')
  const UMLLifeline = typeOf(type, 'UMLLifeline', 'sequenceDiagram')
  const UMLMessage = typeOf(type, 'UMLMessage', 'sequenceDiagram')
  const UMLSeqLifelineView = typeOf(type, 'UMLSeqLifelineView', 'sequenceDiagram')
  const UMLSeqMessageView = typeOf(type, 'UMLSeqMessageView', 'sequenceDiagram')
  const Point = typeOf(type, 'Point', 'sequenceDiagram')

  let diagram = null
  run(app, 'generate mermaid sequenceDiagram', (builder) => {
    const host = new UMLClass()
    host.name = uniqueName(type, parent.ownedElements, 'Sequence')
    host._parent = parent
    addModel(builder, parent, 'ownedElements', host)

    const interaction = new UMLInteraction()
    interaction.name = uniqueName(type, host.ownedElements, 'Interaction')
    interaction._parent = host
    addModel(builder, host, 'ownedElements', interaction)

    const dgm = new UMLSequenceDiagram()
    dgm.name = uniqueName(type, interaction.ownedElements, dgm.getDisplayClassName())
    dgm._parent = interaction
    addModel(builder, interaction, 'ownedElements', dgm)
    diagram = dgm

    const frame = new UMLFrameView()
    frame.model = dgm
    frame._parent = dgm
    frame.initialize(null, MARGIN, MARGIN, 760, 600)
    addView(builder, dgm, frame)

    const step = 170
    const startX = 40
    const lifelines = new Map()

    ir.participants.forEach((participant, index) => {
      const role = new UMLAttribute()
      role.name = uniqueName(type, host.attributes, participant.label || participant.id)
      role._parent = host
      builder.insert(role)
      builder.fieldInsert(host, 'attributes', role)

      const lifeline = new UMLLifeline()
      lifeline.name = uniqueName(type, interaction.participants, participant.label || participant.id)
      lifeline.represent = role
      lifeline._parent = interaction
      builder.insert(lifeline)
      builder.fieldInsert(interaction, 'participants', lifeline)

      const view = new UMLSeqLifelineView()
      view.model = lifeline
      view._parent = dgm
      const x = startX + index * step
      view.initialize(null, x, 30, x + 120, 240)
      const linePart = view.linePart
      linePart.left = x + 60
      linePart.top = 90
      linePart.width = 1
      linePart.height = 320
      // _parent is required: view.getDiagram() walks _parent and returns null otherwise,
      // which crashes image export ('Cannot read properties of null (reading 'ownedViews')')
      addView(builder, dgm, view)
      lifelines.set(participant.id, { model: lifeline, view, linePart, x: x + 60 })
    })

    let y = 120
    for (const message of ir.messages) {
      const from = lifelines.get(message.from)
      const to = lifelines.get(message.to)
      if (!from || !to) continue

      const model = new UMLMessage()
      model.name = message.text || ''
      model.source = from.model
      model.target = to.model
      model.messageSort = message.reply ? 'reply' : 'synchCall'
      model._parent = interaction
      builder.insert(model)
      builder.fieldInsert(interaction, 'messages', model)

      const view = new UMLSeqMessageView()
      view.model = model
      view._parent = dgm
      view.tail = from.linePart
      view.head = to.linePart
      view.initialize(null, from.x, y, to.x, y)
      view.points.clear()
      if (message.from === message.to) {
        view.points.add(new Point(from.x, y))
        view.points.add(new Point(from.x + 40, y))
        view.points.add(new Point(from.x + 40, y + 26))
        view.points.add(new Point(from.x, y + 26))
      } else {
        view.points.add(new Point(from.x, y))
        view.points.add(new Point(to.x, y))
      }
      addView(builder, dgm, view)
      y += 40
    }
  })

  return diagram
}

// ---------------------------------------------------------------------------
// entry
// ---------------------------------------------------------------------------

const SIZES = {
  erDiagram: 'ERDDiagram',
  classDiagram: 'UMLClassDiagram',
  flowchart: 'FCFlowchartDiagram',
  mindmap: 'MMMindmapDiagram',
  stateDiagram: 'UMLStatechartDiagram',
  requirementDiagram: 'SysMLRequirementDiagram',
  sequenceDiagram: 'UMLSequenceDiagram'
}

function build (app, ir, opts) {
  requireApp(app)
  const type = app.type
  const options = opts || {}
  const parent = options.parent || projectOf(app)
  if (!ir || !ir.kind) fail('Invalid Mermaid IR')
  if (!SIZES[ir.kind]) fail('Unsupported Mermaid diagram kind: ' + ir.kind)

  let diagram
  switch (ir.kind) {
    case 'erDiagram': diagram = buildEr(app, type, parent, ir); break
    case 'classDiagram': diagram = buildClass(app, type, parent, ir); break
    case 'mindmap': diagram = buildMindmap(app, type, parent, ir); break
    case 'flowchart': diagram = buildFlow(app, type, parent, ir); break
    case 'stateDiagram': diagram = buildState(app, type, parent, ir); break
    case 'requirementDiagram': diagram = buildRequirement(app, type, parent, ir); break
    case 'sequenceDiagram': diagram = buildSequence(app, type, parent, ir); break
    default: fail('Unsupported Mermaid diagram kind: ' + ir.kind)
  }

  const fresh = app.repository.get(diagram._id)
  reveal(app, fresh, options)
  settleExplorer(app, fresh)
  return fresh
}

function reveal (app, diagram, opts) {
  if (!diagram || (opts && opts.open === false)) return
  try {
    if (app.diagrams && typeof app.diagrams.openDiagram === 'function') {
      app.diagrams.openDiagram(diagram)
      if (typeof app.diagrams.repaint === 'function') app.diagrams.repaint()
    }
  } catch (err) {
    console.error('[mermaid] could not open diagram: ' + err.message)
  }
}


function settleExplorer (app, diagram) {
  // StarUML's repository "created" handler (src/app-context.js) calls
  // modelExplorer.select(elem, true) for EVERY element, and each call starts a
  // 500ms scrollTop animation. One builder creates many models at once, so the
  // explorer keeps scrolling for seconds after generate. Kill the queue, then
  // highlight the diagram without scrolling.
  try {
    const content = app && app.modelExplorer && app.modelExplorer.$viewContent
    if (content && typeof content.stop === 'function') content.stop(true, true)
    if (app && app.modelExplorer && typeof app.modelExplorer.select === 'function' && diagram) {
      app.modelExplorer.select(diagram, false)
    }
  } catch (err) {
    // model explorer is optional; never fail generation because of it
  }
}

exports.build = build
exports.SIZES = SIZES
exports.layoutGraph = layoutGraph
exports.layoutTree = layoutTree
exports.applyMargin = applyMargin
exports.MARGIN = MARGIN
exports.MAX_SPAN = MAX_SPAN
exports.layoutState = layoutState
exports.statePseudoId = statePseudoId
