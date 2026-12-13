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

const { parseMermaid, countNodes, countElements, checkSize, SUPPORTED } = require('./parse')
const { build, SIZES } = require('./build')

function generateDiagram (app, code, opts) {
  const options = opts || {}
  const ir = parseMermaid(code, { type: options.type })
  checkSize(ir, options)
  return { diagram: build(app, ir, options) }
}

exports.generateDiagram = generateDiagram
exports.parseMermaid = parseMermaid
exports.countNodes = countNodes
exports.countElements = countElements
exports.checkSize = checkSize
exports.SUPPORTED = SUPPORTED
exports.SIZES = SIZES
