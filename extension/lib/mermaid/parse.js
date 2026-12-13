'use strict'

/*
 * Pure Mermaid subset parser: code -> IR (no StarUML, no `app`).
 *
 * Supported headers (case-sensitive, like Mermaid):
 *   classDiagram, erDiagram, flowchart/graph, mindmap,
 *   requirementDiagram, sequenceDiagram, stateDiagram[-v2]
 *
 * Anything else throws an Error listing the supported kinds.
 */

const SUPPORTED = [
  'classDiagram',
  'erDiagram',
  'flowchart',
  'mindmap',
  'requirementDiagram',
  'sequenceDiagram',
  'stateDiagram'
]

const HEADER = [
  [/^classDiagram(-v2)?$/i, 'classDiagram'],
  [/^erDiagram$/i, 'erDiagram'],
  [/^(flowchart|graph)(\s+(TB|TD|BT|RL|LR))?$/i, 'flowchart'],
  [/^mindmap$/i, 'mindmap'],
  [/^requirementDiagram$/i, 'requirementDiagram'],
  [/^sequenceDiagram$/i, 'sequenceDiagram'],
  [/^stateDiagram(-v2)?$/i, 'stateDiagram']
]

function fail (msg) {
  throw new Error(msg)
}

function unescapeEntities (s) {
  return s
    .replace(/#quot;/g, '"')
    .replace(/#amp;/g, '&')
    .replace(/#lt;/g, '<')
    .replace(/#gt;/g, '>')
    .replace(/#nbsp;/g, ' ')
}

function unquote (s) {
  const t = s.trim()
  if (t.length >= 2 && t[0] === '"' && t[t.length - 1] === '"') return t.slice(1, -1)
  return t
}

function splitOutsideQuotes (line, sep) {
  const out = []
  let cur = ''
  let quoted = false
  for (const ch of line) {
    if (ch === '"') quoted = !quoted
    if (ch === sep && !quoted) {
      out.push(cur)
      cur = ''
      continue
    }
    cur += ch
  }
  out.push(cur)
  return out
}

function indexOutsideQuotes (line, ch, from) {
  let quoted = false
  for (let i = from || 0; i < line.length; i++) {
    if (line[i] === '"') quoted = !quoted
    else if (line[i] === ch && !quoted) return i
  }
  return -1
}

/** Split input into logical statements: frontmatter/directives/comments removed. */
function statements (code) {
  if (typeof code !== 'string') fail('Mermaid code must be a string')
  let s = code.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const front = /^\s*---\n[\s\S]*?\n---\n?/.exec(s)
  if (front) s = s.slice(front[0].length)
  s = s.replace(/%%\{[\s\S]*?\}%%/g, '')
  const out = []
  for (const raw of s.split('\n')) {
    const noComment = raw.replace(/%%[^\n]*$/, '')
    for (const part of splitOutsideQuotes(noComment, ';')) {
      // keep leading indentation (mindmap needs it); parsers trim as needed
      const t = unescapeEntities(part.replace(/\s+$/, '')).replace(/;\s*$/, '').replace(/\s+$/, '')
      if (t.trim()) out.push(t)
    }
  }
  return out
}

function detectKind (header) {
  for (const [re, kind] of HEADER) {
    if (re.test(header.trim())) return kind
  }
  return null
}

function unsupported (header) {
  fail(
    'Unsupported Mermaid diagram type: "' + header + '". ' +
    'Supported: ' + SUPPORTED.join(', ') + '.'
  )
}

// ---------------------------------------------------------------------------
// ER
// ---------------------------------------------------------------------------

const ER_CARD = {
  '||': '1',
  '|o': '0..1',
  'o|': '0..1',
  '|{': '1..*',
  '}|': '1..*',
  'o{': '0..*',
  '}o': '0..*'
}

const ENTITY_NAME = '("[^"]*"|[A-Za-z_][\\w-]*)'

function erEntityName (raw) {
  return unquote(raw)
}

function parseEr (lines) {
  const entities = new Map()
  const relationships = []
  let block = null

  function entity (name) {
    if (!entities.has(name)) entities.set(name, { name, columns: [] })
    return entities.get(name)
  }

  const relRe = new RegExp(
    '^' + ENTITY_NAME + '\\s+([|o}{]{2})(\\.\\.|--)([|o}{]{2})\\s+' + ENTITY_NAME +
    '(?:\\s*:\\s*(.+))?$'
  )

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (block) {
      if (line === '}') {
        block = null
        continue
      }
      const col = parseErColumn(line)
      if (col) block.columns.push(col)
      continue
    }
    const open = /^("[^"]*"|[A-Za-z_][\w-]*)\s*\{$/.exec(line)
    if (open) {
      block = entity(erEntityName(open[1]))
      continue
    }
    const inline = /^("[^"]*"|[A-Za-z_][\w-]*)\s*\{\s*\S/.exec(line)
    if (inline) {
      fail(
        'erDiagram: attribute block for "' + erEntityName(inline[1]) + '" must be multi-line: ' +
        'put the entity name and "{" on one line, each column on its own line, then "}".'
      )
    }
    const rel = relRe.exec(line)
    if (rel) {
      const left = erEntityName(rel[1])
      const right = erEntityName(rel[5])
      entity(left)
      entity(right)
      relationships.push({
        entity1: left,
        entity2: right,
        card1: ER_CARD[rel[2]] || '1',
        card2: ER_CARD[rel[4]] || '1',
        identifying: rel[3] === '--',
        label: (rel[6] || '').trim()
      })
      continue
    }
    // bare entity declaration is not valid Mermaid, but be forgiving
    const bare = /^([A-Za-z_][\w-]*)$/.exec(line)
    if (bare) entity(bare[1])
  }

  if (!entities.size && !relationships.length) {
    fail(
      'erDiagram: no entities or relationships parsed. Check the cardinality tokens ' +
      '(e.g. ||--o{) or use a multi-line attribute block.'
    )
  }

  return {
    kind: 'erDiagram',
    entities: [...entities.values()],
    relationships
  }
}

function parseErColumn (line) {
  const m = /^("[^"]*"|[A-Za-z_][\w-]*)\s+("[^"]*"|[A-Za-z_][\w-]*)\s*(.*)$/.exec(line)
  if (!m) return null
  const type = unquote(m[1])
  const name = unquote(m[2])
  let rest = m[3] || ''
  const commentAt = rest.indexOf('"')
  if (commentAt !== -1) rest = rest.slice(0, commentAt)
  const keys = rest.split(/[\s,]+/).filter(Boolean).map((k) => k.toUpperCase())
  return {
    name,
    type,
    primaryKey: keys.includes('PK'),
    foreignKey: keys.includes('FK'),
    unique: keys.includes('UK')
  }
}

// ---------------------------------------------------------------------------
// Mindmap
// ---------------------------------------------------------------------------

const MM_SHAPES = [
  ['((', '))'],
  ['{{', '}}'],
  ['[[', ']]'],
  ['[(', ')]'],
  ['([', '])'],
  ['[', ']'],
  ['(', ')'],
  ['{{', '}}']
]

function parseMindmap (lines) {
  if (!lines.length) fail('mindmap: no nodes found')
  const root = null
  const stack = []
  let baseIndent = -1
  let result = null

  for (const raw of lines) {
    if (/^:::?\w+$/.test(raw) || /^::icon\(/.test(raw)) continue
    if (/^(classDef|style|class|click|accTitle|accDescr)\b/.test(raw)) continue
    const indent = raw.match(/^[ \t]*/)[0].replace(/\t/g, '    ').length
    let text = raw.trim()
    if (!text) continue
    if (/^::icon\(/.test(text)) continue
    const node = {
      id: mindmapId(text),
      label: mindmapLabel(text),
      children: []
    }
    if (result === null) {
      baseIndent = indent
      result = node
      stack.push({ indent, node })
      continue
    }
    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop()
    const parent = stack[stack.length - 1].node
    parent.children.push(node)
    stack.push({ indent, node })
  }

  if (!result) fail('mindmap: no root node found')
  return { kind: 'mindmap', root: result }
}

function mindmapLabel (text) {
  for (const [open, close] of MM_SHAPES) {
    const start = text.indexOf(open)
    if (start > 0 && text.endsWith(close)) {
      return text.slice(start + open.length, text.length - close.length).trim()
    }
  }
  return text.trim()
}

function mindmapId (text) {
  const label = mindmapLabel(text)
  return label
}

// ---------------------------------------------------------------------------
// classDiagram
// ---------------------------------------------------------------------------

const CLASS_ARROWS = [
  '<|..', '..|>', '<|--', '--|>',
  '*--', '--*', 'o--', '--o',
  '<--', '-->', '<..', '..>',
  '..', '--'
]

function visibilityOf (ch) {
  switch (ch) {
    case '+': return 'public'
    case '-': return 'private'
    case '#': return 'protected'
    case '~': return 'package'
    default: return null
  }
}

function parseParams (text) {
  if (!text.trim()) return []
  return splitOutsideQuotes(text, ',').map((raw) => {
    const part = raw.trim()
    if (!part) return null
    const colon = indexOutsideQuotes(part, ':')
    if (colon !== -1) {
      return { name: part.slice(0, colon).trim(), type: part.slice(colon + 1).trim() }
    }
    const tokens = part.split(/\s+/)
    if (tokens.length === 1) return { name: tokens[0], type: '' }
    return { name: tokens[tokens.length - 1], type: tokens.slice(0, -1).join(' ') }
  }).filter(Boolean)
}

function parseMember (line) {
  let s = line.trim()
  if (!s) return null
  let visibility = 'public'
  const vis = /^([+\-#~])\s*/.exec(s)
  if (vis) {
    visibility = visibilityOf(vis[1])
    s = s.slice(vis[0].length)
  }
  let isStatic = false
  let isAbstract = false
  if (s.endsWith('$')) {
    isStatic = true
    s = s.slice(0, -1).trim()
  }
  if (s.endsWith('*')) {
    isAbstract = true
    s = s.slice(0, -1).trim()
  }
  const paren = indexOutsideQuotes(s, '(')
  const close = paren !== -1 ? indexOutsideQuotes(s, ')', paren) : -1
  if (paren > 0 && close > paren) {
    let type = s.slice(close + 1).trim()
    if (type.startsWith(':')) type = type.slice(1).trim()
    let name = s.slice(0, paren).trim()
    // Tolerate Java-style `void +m(...)`: return type before the visibility+name.
    const embedded = /^(.*\S)\s+([+\-#~])?([A-Za-z_$][\w$]*)$/.exec(name)
    if (embedded && !type) {
      if (embedded[2]) visibility = visibilityOf(embedded[2])
      type = embedded[1].trim()
      name = embedded[3]
    }
    return {
      kind: 'method',
      visibility,
      name,
      type,
      params: parseParams(s.slice(paren + 1, close)),
      isStatic,
      isAbstract
    }
  }
  const colon = indexOutsideQuotes(s, ':')
  if (colon !== -1) {
    return {
      kind: 'attribute',
      visibility,
      name: s.slice(0, colon).trim(),
      type: s.slice(colon + 1).trim(),
      params: [],
      isStatic,
      isAbstract
    }
  }
  const tokens = s.split(/\s+/)
  if (tokens.length >= 2) {
    return {
      kind: 'attribute',
      visibility,
      name: tokens[tokens.length - 1],
      type: tokens.slice(0, -1).join(' '),
      params: [],
      isStatic,
      isAbstract
    }
  }
  return { kind: 'attribute', visibility, name: s, type: '', params: [], isStatic, isAbstract }
}

function findClassArrow (line) {
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      quoted = !quoted
      continue
    }
    if (quoted) continue
    for (const arrow of CLASS_ARROWS) {
      if (line.startsWith(arrow, i)) return { arrow, index: i }
    }
  }
  return null
}

function parseClassSide (text) {
  let t = text.trim()
  let card = ''
  const leading = /^"([^"]*)"\s*(.*)$/.exec(t)
  if (leading) {
    card = leading[1]
    t = leading[2].trim()
  }
  if (!card) {
    const trailing = /^(.*?)\s*"([^"]*)"$/.exec(t)
    if (trailing) {
      t = trailing[1].trim()
      card = trailing[2]
    }
  }
  return { name: unquote(t), card }
}

function classRelation (arrow, left, right) {
  // tail/head semantics: return { type, from, to } where 'from' is the source
  switch (arrow) {
    case '<|--':
    case '<|..':
      return { type: 'generalization', from: right.name, to: left.name, cardFrom: right.card, cardTo: left.card }
    case '--|>':
    case '..|>':
      return { type: 'generalization', from: left.name, to: right.name, cardFrom: left.card, cardTo: right.card }
    case '*--':
      return { type: 'composition', from: left.name, to: right.name, cardFrom: left.card, cardTo: right.card }
    case '--*':
      return { type: 'composition', from: right.name, to: left.name, cardFrom: right.card, cardTo: left.card }
    case 'o--':
      return { type: 'aggregation', from: left.name, to: right.name, cardFrom: left.card, cardTo: right.card }
    case '--o':
      return { type: 'aggregation', from: right.name, to: left.name, cardFrom: right.card, cardTo: left.card }
    case '-->':
    case '<--':
      return { type: 'association', from: left.name, to: right.name, cardFrom: left.card, cardTo: right.card }
    case '..>':
    case '<..':
    case '..':
      return { type: 'dependency', from: left.name, to: right.name, cardFrom: left.card, cardTo: right.card }
    default:
      return { type: 'association', from: left.name, to: right.name, cardFrom: left.card, cardTo: right.card }
  }
}

function parseClass (lines) {
  const classes = new Map()
  const relations = []
  const stack = []
  let pendingInterface = new Set()

  function klass (name) {
    if (!classes.has(name)) {
      classes.set(name, {
        name,
        stereotype: pendingInterface.has(name) ? 'interface' : '',
        members: []
      })
    }
    return classes.get(name)
  }

  for (const raw of lines) {
    const line = raw.trim()
    if (/^direction\s+/i.test(line)) continue
    if (/^(note|style|classDef|cssClass|click|accTitle|accDescr)\b/.test(line)) continue

    const annotation = /^<<(\w+)>>\s+(.+)$/.exec(line)
    if (annotation) {
      const stereo = annotation[1].toLowerCase()
      if (stereo === 'abstract') {
        klass(unquote(annotation[2])).stereotype = 'abstract'
      } else if (stereo === 'interface') {
        const name = unquote(annotation[2])
        pendingInterface.add(name)
        klass(name).stereotype = 'interface'
      }
      continue
    }

    const namespaceOpen = /^namespace\s+(\S+)\s*\{$/.exec(line)
    if (namespaceOpen) {
      stack.push({ kind: 'namespace' })
      continue
    }

    const classOpen = /^class\s+("[^"]*"|\S+)\s*\{$/.exec(line)
    if (classOpen) {
      const k = klass(unquote(classOpen[1]))
      stack.push({ kind: 'class', klass: k })
      continue
    }
    const bareBlock = /^("[^"]*"|[A-Za-z_][\w-]*)\s*\{$/.exec(line)
    if (bareBlock) {
      const k = klass(unquote(bareBlock[1]))
      stack.push({ kind: 'class', klass: k })
      continue
    }
    if (line === '}') {
      stack.pop()
      continue
    }

    const decl = /^class\s+("[^"]*"|\S+?)(\s*~[^~]+~)?$/.exec(line)
    if (decl) {
      klass(unquote(decl[1]))
      continue
    }

    const member = findClassArrow(line) ? null : stack.slice().reverse().find((b) => b.kind === 'class')
    if (member) {
      const m = parseMember(line)
      if (m) member.klass.members.push(m)
      continue
    }

    const colon = indexOutsideQuotes(line, ':')
    if (colon !== -1) {
      const head = line.slice(0, colon).trim()
      const body = line.slice(colon + 1).trim()
      if (/^("[^"]*"|[A-Za-z_][\w-]*)$/.test(head) && body) {
        const k = klass(unquote(head))
        const m = parseMember(body)
        if (m) k.members.push(m)
        continue
      }
    }

    const found = findClassArrow(line)
    if (found) {
      const leftText = line.slice(0, found.index)
      const rightText = line.slice(found.index + found.arrow.length)
      const labelAt = indexOutsideQuotes(rightText, ':')
      let label = ''
      let rightHead = rightText
      if (labelAt !== -1) {
        label = rightText.slice(labelAt + 1).trim()
        rightHead = rightText.slice(0, labelAt)
      }
      const left = parseClassSide(leftText)
      const right = parseClassSide(rightHead)
      if (!left.name || !right.name) continue
      klass(left.name)
      klass(right.name)
      const rel = classRelation(found.arrow, left, right)
      relations.push({ ...rel, label })
    }
  }

  return {
    kind: 'classDiagram',
    classes: [...classes.values()],
    relationships: relations
  }
}

// ---------------------------------------------------------------------------
// flowchart
// ---------------------------------------------------------------------------

const FLOW_SHAPES = [
  ['(((', ')))', 'circle'],
  ['((', '))', 'circle'],
  ['{{', '}}', 'hexagon'],
  ['[[', ']]', 'subroutine'],
  ['[(', ')]', 'database'],
  ['([', '])', 'stadium'],
  ['[/', '/]', 'parallelogram'],
  ['[\\', '\\]', 'parallelogram'],
  ['[', ']', 'rect'],
  ['(', ')', 'round'],
  ['{', '}', 'diamond'],
  ['>', ']', 'asymmetric']
]

const FLOW_ARROWS = [
  ['-->|', 'solid'],
  ['-.->|', 'dashed'],
  ['==>|', 'thick'],
  ['-->', 'solid'],
  ['-.->', 'dashed'],
  ['==>', 'thick'],
  ['---', 'none'],
  ['-.-', 'none'],
  ['===', 'none'],
  ['--x', 'solid'],
  ['--o', 'solid'],
  ['<-->', 'solid'],
  ['~~~', 'none']
]

function normalizeFlowLabels (text) {
  return text
    .replace(/\s*--\s+([^>|]+?)\s+-->/g, ' -->|$1| ')
    .replace(/\s*-\.\s+([^>|]+?)\s+\.->/g, ' -.->|$1| ')
    .replace(/\s*==\s+([^>|]+?)\s+==>/g, ' ==>|$1| ')
}

function readFlowNode (text, i) {
  let j = i
  while (j < text.length && /\s/.test(text[j])) j++
  let k = j
  while (k < text.length && !/[\s[\](){}<>|&]/.test(text[k])) {
    if (FLOW_ARROWS.some(([token]) => text.startsWith(token, k))) break
    k++
  }
  if (k === j) return null
  const id = text.slice(j, k)
  let label = id
  let shape = 'rect'
  for (const [open, close, name] of FLOW_SHAPES) {
    if (text.startsWith(open, k)) {
      const end = text.indexOf(close, k + open.length)
      if (end === -1) continue
      label = unquote(text.slice(k + open.length, end))
      shape = name
      k = end + close.length
      break
    }
  }
  return { node: { id, label, shape }, next: k }
}

function readFlowArrow (text, i) {
  let j = i
  while (j < text.length && /\s/.test(text[j])) j++
  for (const [token, line] of FLOW_ARROWS) {
    if (!text.startsWith(token, j)) continue
    let end = j + token.length
    let label = ''
    if (token.endsWith('|')) {
      const close = text.indexOf('|', end)
      if (close === -1) return null
      label = text.slice(end, close).trim()
      end = close + 1
    }
    return { arrow: { label, line }, next: end }
  }
  return null
}

function parseFlow (lines, direction) {
  const nodes = new Map()
  const edges = []

  function node (n) {
    if (!nodes.has(n.id)) nodes.set(n.id, n)
    else if (n.label !== n.id) Object.assign(nodes.get(n.id), { label: n.label, shape: n.shape })
    return nodes.get(n.id)
  }

  for (const raw of lines) {
    const line = raw.trim()
    if (/^(subgraph|end|direction|style|classDef|class|linkStyle|click|accTitle|accDescr)\b/.test(line)) continue
    if (line === 'end') continue
    const text = normalizeFlowLabels(line)
    let i = 0
    let group = []
    let guard = 0
    while (i < text.length && guard++ < 200) {
      const n = readFlowNode(text, i)
      if (!n) break
      node(n.node)
      group.push(n.node.id)
      i = n.next
      while (true) {
        let k = i
        while (k < text.length && /\s/.test(text[k])) k++
        if (text[k] !== '&') break
        const seq = readFlowNode(text, k + 1)
        if (!seq) break
        node(seq.node)
        group.push(seq.node.id)
        i = seq.next
      }
      const a = readFlowArrow(text, i)
      if (!a) break
      i = a.next
      const nextGroup = []
      const target = readFlowNode(text, i)
      if (!target) break
      node(target.node)
      nextGroup.push(target.node.id)
      i = target.next
      while (true) {
        let k = i
        while (k < text.length && /\s/.test(text[k])) k++
        if (text[k] !== '&') break
        const seq = readFlowNode(text, k + 1)
        if (!seq) break
        node(seq.node)
        nextGroup.push(seq.node.id)
        i = seq.next
      }
      for (const from of group) {
        for (const to of nextGroup) {
          edges.push({
            from,
            to,
            label: a.arrow.label,
            dashed: a.arrow.line === 'dashed',
            thick: a.arrow.line === 'thick',
            open: a.arrow.line === 'none'
          })
        }
      }
      group = nextGroup
    }
  }

  if (!nodes.size) fail('flowchart: no nodes found')
  return {
    kind: 'flowchart',
    direction: direction || 'TD',
    nodes: [...nodes.values()],
    edges
  }
}

// ---------------------------------------------------------------------------
// stateDiagram
// ---------------------------------------------------------------------------

function parseState (lines) {
  const states = new Map()
  const transitions = []
  const stack = [{ scope: null }]
  const aliases = new Map()

  function scope () {
    return stack[stack.length - 1].scope
  }

  function state (id, label, parent) {
    const key = parent ? parent + '/' + id : id
    if (!states.has(key)) {
      states.set(key, { key, id, label: label || id, parent: parent || null })
    } else if (label) {
      states.get(key).label = label
    }
    return states.get(key)
  }

  for (const raw of lines) {
    const line = raw.trim()
    if (/^direction\s+/i.test(line)) continue
    if (/^(note|accTitle|accDescr)\b/.test(line)) continue
    if (line === '--') continue
    if (/^(scale|hide|classDef|class)\b/.test(line)) continue

    const alias = /^state\s+("[^"]*"|[^\s{]+)\s+as\s+([A-Za-z_][\w-]*)\s*\{?$/.exec(line)
    if (alias) {
      const label = unquote(alias[1])
      const id = alias[2]
      aliases.set(id, label)
      state(id, label, scope())
      if (line.endsWith('{')) {
        stack.push({ scope: state(id, label, scope()).key })
      }
      continue
    }

    const composite = /^state\s+([A-Za-z_][\w-]*)\s*\{$/.exec(line)
    if (composite) {
      stack.push({ scope: state(composite[1], composite[1], scope()).key })
      continue
    }

    const decl = /^state\s+([A-Za-z_][\w-]*)(\s*<<[^>]+>>)?$/.exec(line)
    if (decl) {
      state(decl[1], decl[1], scope())
      continue
    }

    if (line === '}') {
      if (stack.length > 1) stack.pop()
      continue
    }

    const trans = /^(\[\*\]|[A-Za-z_][\w-]*)\s*-->\s*(\[\*\]|[A-Za-z_][\w-]*)\s*(?::\s*(.*))?$/.exec(line)
    if (trans) {
      const parent = scope()
      const from = trans[1]
      const to = trans[2]
      if (from !== '[*]') state(from, aliases.get(from) || from, parent)
      if (to !== '[*]') state(to, aliases.get(to) || to, parent)
      transitions.push({ from, to, label: (trans[3] || '').trim(), scope: parent })
      continue
    }

    const desc = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line)
    if (desc) {
      state(desc[1], aliases.get(desc[1]) || desc[1], scope())
    }
  }

  return {
    kind: 'stateDiagram',
    states: [...states.values()],
    transitions
  }
}

// ---------------------------------------------------------------------------
// requirementDiagram
// ---------------------------------------------------------------------------

function parseRequirement (lines) {
  const requirements = []
  const elements = []
  const relationships = []
  let block = null

  for (const raw of lines) {
    const line = raw.trim()
    if (block) {
      if (line === '}') {
        block = null
        continue
      }
      const kv = /^([A-Za-z]+)\s*:\s*(.*)$/.exec(line)
      if (kv) {
        const key = kv[1].toLowerCase() === 'verifymethod' ? 'verifyMethod' : kv[1].toLowerCase()
        block[1][key] = unquote(kv[2])
      }
      continue
    }
    const req = /^requirement\s+([A-Za-z_][\w-]*)\s*\{$/.exec(line)
    if (req) {
      const item = { name: req[1], id: '', text: '', risk: '', verifyMethod: '' }
      requirements.push(item)
      block = ['requirement', item]
      continue
    }
    const el = /^element\s+([A-Za-z_][\w-]*)\s*\{$/.exec(line)
    if (el) {
      const item = { name: el[1], type: '' }
      elements.push(item)
      block = ['element', item]
      continue
    }
    const rel = /^("[^"]*"|[A-Za-z_][\w-]*)\s*-\s*([A-Za-z]+)\s*->\s*("[^"]*"|[A-Za-z_][\w-]*)$/.exec(line)
    if (rel) {
      relationships.push({
        from: unquote(rel[1]),
        verb: rel[2].toLowerCase(),
        to: unquote(rel[3])
      })
    }
  }

  if (!requirements.length && !elements.length && !relationships.length) {
    fail(
      'requirementDiagram: no requirements, elements, or relationships parsed. ' +
      'Use form: requirement name { ... } or name - verb -> name.'
    )
  }

  return { kind: 'requirementDiagram', requirements, elements, relationships }
}

// ---------------------------------------------------------------------------
// sequenceDiagram
// ---------------------------------------------------------------------------

const SEQ_ARROWS = ['-->>', '->>', '-->', '->', '--x', '-x', '--)', '-)', '<<-->>', '<<->>']

function parseSequence (lines) {
  const participants = new Map()
  const messages = []

  function participant (id, label, actor) {
    if (!participants.has(id)) participants.set(id, { id, label: label || id, actor: !!actor })
    return participants.get(id)
  }

  for (const raw of lines) {
    const line = raw.trim()
    if (/^(autonumber|activate|deactivate|title|accTitle|accDescr)\b/.test(line)) continue
    if (/^(note|alt|opt|loop|par|critical|break|rect|box|end|else|and)\b/i.test(line)) continue
    const decl = /^(participant|actor)\s+([^\s]+)(?:\s+as\s+(.+))?$/.exec(line)
    if (decl) {
      participant(decl[2], decl[3] ? unquote(decl[3]) : decl[2], decl[1] === 'actor')
      continue
    }
    const msg = /^([^\s:]+?)\s*(-->>|->>|-->|->|--x|-x|--\)|-)\s*([^\s:]+?)\s*:\s*(.*)$/.exec(line)
    if (msg) {
      const from = msg[1]
      const to = msg[3]
      participant(from)
      participant(to)
      messages.push({
        from,
        to,
        text: msg[4].trim(),
        reply: msg[2].startsWith('--') || msg[2] === '<<-->>',
        async: msg[2].includes(')')
      })
    }
  }

  return {
    kind: 'sequenceDiagram',
    participants: [...participants.values()],
    messages
  }
}

// ---------------------------------------------------------------------------
// entry
// ---------------------------------------------------------------------------

function parseMermaid (code, opts) {
  const lines = statements(code)
  if (!lines.length) fail('Mermaid code is empty')
  const options = opts || {}

  let kind = options.type ? null : detectKind(lines[0])
  let body = lines
  if (kind) {
    body = lines.slice(1)
  } else if (options.type) {
    const mapped = detectKind(options.type)
    if (!mapped) unsupported(options.type)
    kind = mapped
    if (detectKind(lines[0])) body = lines.slice(1)
  } else {
    unsupported(lines[0])
  }

  switch (kind) {
    case 'erDiagram': return parseEr(body)
    case 'mindmap': return parseMindmap(body)
    case 'classDiagram': return parseClass(body)
    case 'flowchart': {
      const direction = /^(flowchart|graph)\s+(TB|TD|BT|RL|LR)$/i.exec(lines[0].trim())
      return parseFlow(body, direction ? direction[2].toUpperCase() : 'TD')
    }
    case 'stateDiagram': return parseState(body)
    case 'requirementDiagram': return parseRequirement(body)
    case 'sequenceDiagram': return parseSequence(body)
    default: unsupported(lines[0])
  }
}

/** Number of nodes in an IR (used for the maxNodes guard). */
function countNodes (ir) {
  if (!ir || !ir.kind) return 0
  switch (ir.kind) {
    case 'mindmap': {
      let n = 0
      const walk = (node) => {
        n++
        for (const child of node.children) walk(child)
      }
      walk(ir.root)
      return n
    }
    case 'classDiagram': return ir.classes.length
    case 'erDiagram': return ir.entities.length
    case 'flowchart': return ir.nodes.length
    case 'stateDiagram': return ir.states.length
    case 'requirementDiagram': return ir.requirements.length + ir.elements.length
    case 'sequenceDiagram': return ir.participants.length
    default: return 0
  }
}

/**
 * Number of model elements the builder will create: nodes plus relationships,
 * members, messages and columns. The node count alone is not a size signal —
 * `A --> B` repeated thousands of times has two nodes and hangs the renderer.
 */
function countElements (ir) {
  if (!ir || !ir.kind) return 0
  const sum = (list) => (Array.isArray(list) ? list.length : 0)
  switch (ir.kind) {
    case 'mindmap': return countNodes(ir)
    case 'classDiagram':
      return ir.classes.length + ir.classes.reduce((n, c) => n + sum(c.members), 0) + sum(ir.relationships)
    case 'erDiagram':
      return ir.entities.length + ir.entities.reduce((n, e) => n + sum(e.columns), 0) + sum(ir.relationships)
    case 'flowchart': return ir.nodes.length + sum(ir.edges)
    case 'stateDiagram': return ir.states.length + sum(ir.transitions)
    case 'requirementDiagram': return sum(ir.requirements) + sum(ir.elements) + sum(ir.relationships)
    case 'sequenceDiagram': return ir.participants.length + sum(ir.messages)
    default: return 0
  }
}

const DEFAULT_MAX_NODES = 200
const DEFAULT_MAX_ELEMENTS = 800

/** Throw a friendly error when an IR is too big to build. Pure: no StarUML needed. */
function checkSize (ir, opts) {
  const o = opts || {}
  const maxNodes = Number(o.maxNodes) > 0 ? Number(o.maxNodes) : DEFAULT_MAX_NODES
  const maxElements = Number(o.maxElements) > 0 ? Number(o.maxElements) : DEFAULT_MAX_ELEMENTS
  const nodes = countNodes(ir)
  if (nodes > maxNodes) {
    throw new Error(
      'Mermaid diagram is too large (' + nodes + ' nodes, limit ' + maxNodes + '). ' +
      'Split it or raise the maxNodes option.'
    )
  }
  const total = countElements(ir)
  if (total > maxElements) {
    throw new Error(
      'Mermaid diagram has too many elements (' + total + ', limit ' + maxElements + '): ' +
      'nodes, relationships, members, messages and columns all count. ' +
      'Split the diagram or raise the maxElements option.'
    )
  }
}
exports.parseMermaid = parseMermaid
exports.countNodes = countNodes
exports.countElements = countElements
exports.checkSize = checkSize
exports.SUPPORTED = SUPPORTED
