import test from 'node:test'
import assert from 'node:assert/strict'
import mermaid from '../../extension/lib/mermaid/index.js'

const { parseMermaid, countNodes, SUPPORTED } = mermaid

test('erDiagram: entities, columns, relationships', () => {
  const code = [
    'erDiagram',
    '  CUSTOMER ||--o{ ORDER : places',
    '  CUSTOMER {',
    '    string id PK',
    '    string name UK',
    '  }',
    '  ORDER {',
    '    int id PK, FK',
    '  }'
  ].join('\n')

  assert.deepEqual(parseMermaid(code), {
    kind: 'erDiagram',
    entities: [
      {
        name: 'CUSTOMER',
        columns: [
          { name: 'id', type: 'string', primaryKey: true, foreignKey: false, unique: false },
          { name: 'name', type: 'string', primaryKey: false, foreignKey: false, unique: true }
        ]
      },
      {
        name: 'ORDER',
        columns: [{ name: 'id', type: 'int', primaryKey: true, foreignKey: true, unique: false }]
      }
    ],
    relationships: [
      {
        entity1: 'CUSTOMER',
        entity2: 'ORDER',
        card1: '1',
        card2: '0..*',
        identifying: true,
        label: 'places'
      }
    ]
  })
})

test('mindmap: nesting follows indentation', () => {
  const code = ['mindmap', '  root((Root))', '    Child A', '    Child B', '      Grandchild'].join('\n')

  assert.deepEqual(parseMermaid(code), {
    kind: 'mindmap',
    root: {
      id: 'Root',
      label: 'Root',
      children: [
        { id: 'Child A', label: 'Child A', children: [] },
        {
          id: 'Child B',
          label: 'Child B',
          children: [{ id: 'Grandchild', label: 'Grandchild', children: [] }]
        }
      ]
    }
  })
})

test('classDiagram: members, stereotypes, relations', () => {
  const code = [
    'classDiagram',
    '  class Animal {',
    '    +String name',
    '    -int age',
    '    +makeSound(int times) void',
    '  }',
    '  <<interface>> Swimmer',
    '  Animal <|-- Dog : extends',
    '  Swimmer <|.. Dog',
    '  Animal "1" *-- "0..*" Leg : has'
  ].join('\n')

  assert.deepEqual(parseMermaid(code), {
    kind: 'classDiagram',
    classes: [
      {
        name: 'Animal',
        stereotype: '',
        members: [
          { kind: 'attribute', visibility: 'public', name: 'name', type: 'String', params: [], isStatic: false, isAbstract: false },
          { kind: 'attribute', visibility: 'private', name: 'age', type: 'int', params: [], isStatic: false, isAbstract: false },
          {
            kind: 'method',
            visibility: 'public',
            name: 'makeSound',
            type: 'void',
            params: [{ name: 'times', type: 'int' }],
            isStatic: false,
            isAbstract: false
          }
        ]
      },
      { name: 'Swimmer', stereotype: 'interface', members: [] },
      { name: 'Dog', stereotype: '', members: [] },
      { name: 'Leg', stereotype: '', members: [] }
    ],
    relationships: [
      { type: 'generalization', from: 'Dog', to: 'Animal', cardFrom: '', cardTo: '', label: 'extends' },
      { type: 'generalization', from: 'Dog', to: 'Swimmer', cardFrom: '', cardTo: '', label: '' },
      { type: 'composition', from: 'Animal', to: 'Leg', cardFrom: '1', cardTo: '0..*', label: 'has' }
    ]
  })
})

test('flowchart: nodes, shapes, labelled and grouped edges', () => {
  const code = [
    'flowchart LR',
    '  A[Start] --> B{OK?}',
    '  B -->|yes| C[(DB)]',
    '  C -.-> D((End))',
    '  A & B --> D'
  ].join('\n')

  assert.deepEqual(parseMermaid(code), {
    kind: 'flowchart',
    direction: 'LR',
    nodes: [
      { id: 'A', label: 'Start', shape: 'rect' },
      { id: 'B', label: 'OK?', shape: 'diamond' },
      { id: 'C', label: 'DB', shape: 'database' },
      { id: 'D', label: 'End', shape: 'circle' }
    ],
    edges: [
      { from: 'A', to: 'B', label: '', dashed: false, thick: false, open: false },
      { from: 'B', to: 'C', label: 'yes', dashed: false, thick: false, open: false },
      { from: 'C', to: 'D', label: '', dashed: true, thick: false, open: false },
      { from: 'A', to: 'D', label: '', dashed: false, thick: false, open: false },
      { from: 'B', to: 'D', label: '', dashed: false, thick: false, open: false }
    ]
  })
})

test('stateDiagram-v2: nested states and scoped transitions', () => {
  const code = [
    'stateDiagram-v2',
    '  [*] --> Idle',
    '  Idle --> Busy : start',
    '  state Busy {',
    '    [*] --> Fast',
    '    Fast --> Slow',
    '  }',
    '  Busy --> [*]'
  ].join('\n')

  assert.deepEqual(parseMermaid(code), {
    kind: 'stateDiagram',
    states: [
      { key: 'Idle', id: 'Idle', label: 'Idle', parent: null },
      { key: 'Busy', id: 'Busy', label: 'Busy', parent: null },
      { key: 'Busy/Fast', id: 'Fast', label: 'Fast', parent: 'Busy' },
      { key: 'Busy/Slow', id: 'Slow', label: 'Slow', parent: 'Busy' }
    ],
    transitions: [
      { from: '[*]', to: 'Idle', label: '', scope: null },
      { from: 'Idle', to: 'Busy', label: 'start', scope: null },
      { from: '[*]', to: 'Fast', label: '', scope: 'Busy' },
      { from: 'Fast', to: 'Slow', label: '', scope: 'Busy' },
      { from: 'Busy', to: '[*]', label: '', scope: null }
    ]
  })
})

test('requirementDiagram: requirements, elements, relations', () => {
  const code = [
    'requirementDiagram',
    '  requirement r1 {',
    '    id: 1',
    '    text: must work',
    '    risk: high',
    '    verifymethod: test',
    '  }',
    '  element e1 {',
    '    type: simulation',
    '  }',
    '  e1 - satisfies -> r1'
  ].join('\n')

  assert.deepEqual(parseMermaid(code), {
    kind: 'requirementDiagram',
    requirements: [
      { name: 'r1', id: '1', text: 'must work', risk: 'high', verifyMethod: 'test' }
    ],
    elements: [{ name: 'e1', type: 'simulation' }],
    relationships: [{ from: 'e1', verb: 'satisfies', to: 'r1' }]
  })
})

test('sequenceDiagram: participants and messages', () => {
  const code = [
    'sequenceDiagram',
    '  participant A as Alice',
    '  actor B as Bob',
    '  A->>B: hello',
    '  B-->>A: hi'
  ].join('\n')

  assert.deepEqual(parseMermaid(code), {
    kind: 'sequenceDiagram',
    participants: [
      { id: 'A', label: 'Alice', actor: false },
      { id: 'B', label: 'Bob', actor: true }
    ],
    messages: [
      { from: 'A', to: 'B', text: 'hello', reply: false, async: false },
      { from: 'B', to: 'A', text: 'hi', reply: true, async: false }
    ]
  })
})

test('negative: unknown header lists supported kinds', () => {
  assert.throws(() => parseMermaid('gantt\n  title x'), /Unsupported Mermaid diagram type: "gantt"/)
  assert.throws(() => parseMermaid('gantt'), new RegExp(SUPPORTED.join(', ')))
})

test('negative: empty input', () => {
  assert.throws(() => parseMermaid('   \n\n'), /Mermaid code is empty/)
  assert.throws(() => parseMermaid(42), /must be a string/)
})

test('negative: CRLF and BOM are normalized', () => {
  const ir = parseMermaid('\uFEFFerDiagram\r\n  A ||--o{ B : has\r\n')
  assert.equal(ir.kind, 'erDiagram')
  assert.deepEqual(ir.relationships[0], {
    entity1: 'A',
    entity2: 'B',
    card1: '1',
    card2: '0..*',
    identifying: true,
    label: 'has'
  })
})

test('negative: %% comments and directives are dropped', () => {
  const ir = parseMermaid('%%{init: {"theme":"dark"}}%%\n%% a comment\nflowchart TD\n  %% inner\n  A --> B')
  assert.deepEqual(ir.nodes.map((n) => n.id), ['A', 'B'])
})

test('negative: unclosed quote does not crash', () => {
  const ir = parseMermaid('classDiagram\n  class A {\n    +String name\n  }\n  A --> "B')
  assert.equal(ir.kind, 'classDiagram')
})

test('negative: type can be forced when the header is missing', () => {
  const ir = parseMermaid('A --> B', { type: 'flowchart' })
  assert.equal(ir.kind, 'flowchart')
  assert.equal(ir.nodes.length, 2)
})

test('countNodes counts the right thing per kind', () => {
  assert.equal(countNodes(parseMermaid('mindmap\n  r\n    a\n    b')), 3)
  assert.equal(countNodes(parseMermaid('flowchart TD\n  A --> B')), 2)
  assert.equal(countNodes(parseMermaid('classDiagram\n  class A\n  class B')), 2)
})

test('negative: inline ER attribute block asks for multi-line', () => {
  assert.throws(
    () => parseMermaid('erDiagram\n  A { id int name varchar }\n  A ||--o{ B : has'),
    /attribute block for "A" must be multi-line/
  )
})

test('negative: ER with no parsed entities fails loudly', () => {
  assert.throws(
    () => parseMermaid('erDiagram\n  A ||--|o{ B : x'),
    /no entities or relationships parsed/
  )
})

test('negative: requirementDiagram with no parsed items fails loudly', () => {
  assert.throws(
    () => parseMermaid('requirementDiagram\n  "r1" - "contains" -> "r2"'),
    /no requirements, elements, or relationships parsed/
  )
})

test('classDiagram: Java-style return type before the name', () => {
  const ir = parseMermaid('classDiagram\n  class A\n  A : void +m(int a)')
  assert.deepEqual(ir.classes[0].members[0], {
    kind: 'method',
    visibility: 'public',
    name: 'm',
    type: 'void',
    params: [{ name: 'a', type: 'int' }],
    isStatic: false,
    isAbstract: false
  })
})

test('countElements counts relationships, members, messages and columns', () => {
  const { countElements } = mermaid
  assert.equal(countElements(parseMermaid('flowchart TD\n  A --> B')), 3) // 2 nodes + 1 edge
  assert.equal(countElements(parseMermaid('classDiagram\n  class A {\n    +int x\n    +void m()\n  }\n  class B\n  A <|-- B')), 5) // 2 classes + 2 members + 1 relationship
  assert.equal(countElements(parseMermaid('sequenceDiagram\n  participant A\n  participant B\n  A->>B: hi')), 3)
  assert.equal(countElements(parseMermaid('erDiagram\n  A ||--o{ B : has\n  A {\n    string id PK\n  }')), 4) // 2 entities + 1 relationship + 1 column
  assert.equal(countElements(parseMermaid('mindmap\n  r\n    a')), 2)
})

test('the size guard counts edges, not just nodes', () => {
  const { checkSize, parseMermaid: parse } = mermaid
  // 2 nodes but 5000 edges: used to pass the node-only cap and hang StarUML.
  const edges = Array.from({ length: 5000 }, () => '  A --> B').join('\n')
  assert.throws(() => checkSize(parse('flowchart TD\n' + edges)), /too many elements \(5002, limit 800\)/)
  // legitimately large diagrams still pass
  const classes = ['classDiagram']
  for (let i = 0; i < 120; i++) classes.push(`  class C${i} {\n    +int f\n    +void m()\n  }`)
  for (let i = 1; i < 120; i++) classes.push(`  C${i - 1} <|-- C${i}`)
  assert.doesNotThrow(() => checkSize(parse(classes.join('\n'))))
  assert.throws(() => checkSize(parse('flowchart TD\n  A --> B'), { maxNodes: 1 }), /too large \(2 nodes, limit 1\)/)
})

test('index exposes the frozen generateDiagram contract', () => {
  assert.equal(typeof mermaid.generateDiagram, 'function')
  assert.equal(mermaid.generateDiagram.length, 3)
  assert.deepEqual(Object.keys(mermaid.SIZES).sort(), [
    'classDiagram',
    'erDiagram',
    'flowchart',
    'mindmap',
    'requirementDiagram',
    'sequenceDiagram',
    'stateDiagram'
  ])
})
