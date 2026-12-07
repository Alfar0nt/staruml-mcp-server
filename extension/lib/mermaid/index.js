'use strict'

/*
 * Public contract (frozen by .ai/DESIGN.md):
 *
 *   generateDiagram(app, code, opts) -> { diagram }
 *
 * opts (all optional): type, parent, maxNodes (default 200), open (default true)
 *
 * The diagram shell and every element are created inside one OperationBuilder,
 * so a single Undo removes the generated diagram.
 */

const { parseMermaid, countNodes, SUPPORTED } = require('./parse')
const { build, SIZES } = require('./build')

const DEFAULT_MAX_NODES = 200

function generateDiagram (app, code, opts) {
  const options = opts || {}
  const ir = parseMermaid(code, { type: options.type })
  const max = Number(options.maxNodes) > 0 ? Number(options.maxNodes) : DEFAULT_MAX_NODES
  const total = countNodes(ir)
  if (total > max) {
    throw new Error(
      'Mermaid diagram is too large (' + total + ' nodes, limit ' + max + '). ' +
      'Split it or raise the maxNodes option.'
    )
  }
  return { diagram: build(app, ir, options) }
}

exports.generateDiagram = generateDiagram
exports.parseMermaid = parseMermaid
exports.countNodes = countNodes
exports.SUPPORTED = SUPPORTED
exports.SIZES = SIZES
