'use strict'

const path = require('path')
const scriptRunner = require('./script-runner')
const layoutCheck = require('./layout-check')
const { flattenPngOnWhite } = require('./png-flatten')
const mermaid = require('./mermaid')
const extensionPackage = require('../package.json')

const EXTENSION_VERSION = extensionPackage.version || '0.0.0'
const DEFAULT_PORT = 58321

function httpError (statusCode, message) {
  const error = new Error(message)
  error.statusCode = statusCode
  return error
}

function diagramInfo (diagram) {
  return {
    id: diagram._id,
    type: diagram.constructor.name,
    name: diagram.name,
    description: diagram.documentation || ''
  }
}

// (flattenPngOnWhite in ./png-flatten is synchronous and DOM-free: Chromium may
// never resolve img.decode() when the StarUML window is hidden/occluded, which
// used to hang this endpoint for minutes.)

function createHandlers (app, options = {}) {
  const port = Number(options.port) || DEFAULT_PORT
  return {
    '/request_api_token': async () => {
      throw httpError(404, 'Not found')
    },
    '/generate_diagram': async (args) => {
      if (!args || typeof args.code !== 'string' || args.code.length === 0) {
        throw httpError(400, 'code is required')
      }
      try {
        const result = mermaid.generateDiagram(app, args.code)
        return diagramInfo(result.diagram)
      } catch (error) {
        if (!error.statusCode) error.statusCode = 400
        throw error
      }
    },
    '/get_all_diagrams_info': async () => {
      return app.repository.select('@Diagram').map(diagramInfo)
    },
    '/get_current_diagram_info': async () => {
      const diagram = app.diagrams.getCurrentDiagram()
      return diagram ? diagramInfo(diagram) : null
    },
    '/get_diagram_image_by_id': async (args) => {
      if (!args || typeof args.diagramId !== 'string' || args.diagramId.length === 0) {
        throw httpError(400, 'diagramId is required')
      }
      const diagram = app.repository.get(args.diagramId)
      if (!diagram || !(diagram instanceof app.type.Diagram)) {
        throw httpError(404, 'Diagram not found')
      }
      const exportPath = path.join(app.getAppPath(), 'src', 'engine', 'diagram-export.js')
      const diagramExport = require(exportPath)
      return flattenPngOnWhite(diagramExport.getImageData(diagram, 'image/png'))
    },
    '/execute_script': async (args) => {
      if (!args || typeof args.code !== 'string') {
        throw httpError(400, 'code is required')
      }
      if (args.isolated !== undefined && typeof args.isolated !== 'boolean') {
        throw httpError(400, 'isolated must be a boolean')
      }
      if (args.timeoutMs !== undefined && typeof args.timeoutMs !== 'number') {
        throw httpError(400, 'timeoutMs must be a number')
      }
      return scriptRunner.executeScript(args.code, app, app.type || global.type, {
        isolated: args.isolated,
        timeoutMs: args.timeoutMs
      })
    },
    '/check_diagram_layout': async (args) => {
      if (!args || typeof args.diagramId !== 'string' || args.diagramId.length === 0) {
        throw httpError(400, 'diagramId is required')
      }
      return layoutCheck.checkLayout(app, app.type || global.type, args.diagramId)
    },
    '/get_server_info': async () => {
      return {
        server: 'staruml-api-server',
        version: EXTENSION_VERSION,
        staruml: app.version || null,
        electron: process.versions.electron || null,
        node: process.versions.node,
        port,
        platform: process.platform
      }
    }
  }
}

exports.createHandlers = createHandlers
exports.flattenPngOnWhite = flattenPngOnWhite
