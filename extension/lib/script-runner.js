'use strict'

const vm = require('vm')
const util = require('util')

let context = null
let currentOutput = null

function formatConsoleValue (value) {
  return typeof value === 'string' ? value : util.inspect(value, { depth: 4 })
}

function captureConsole (level) {
  return (...args) => {
    if (currentOutput) {
      currentOutput.push({
        level,
        message: args.map(formatConsoleValue).join(' ')
      })
    }
  }
}

function getContext (app, type) {
  if (!context) {
    const sandbox = {
      app,
      type,
      console: {
        log: captureConsole('log'),
        info: captureConsole('info'),
        warn: captureConsole('warn'),
        error: captureConsole('error')
      }
    }
    context = vm.createContext(sandbox)
  }
  return context
}

function formatResult (value) {
  if (typeof value === 'undefined') return 'undefined'
  if (typeof value === 'string') return JSON.stringify(value)
  return util.inspect(value, { depth: 4 })
}

function settleExplorer (app) {
  // StarUML queues one 500ms scroll animation per created element; a bulk script
  // leaves the queue running. Flush it without changing the selection.
  try {
    const content = app && app.modelExplorer && app.modelExplorer.$viewContent
    if (content && typeof content.stop === 'function') content.stop(true, true)
  } catch (_) {
    // explorer is optional
  }
}

function executeScript (code, app, type) {
  const output = []
  currentOutput = output
  try {
    const result = vm.runInContext(code, getContext(app, type), { timeout: 5000 })
    return { result: formatResult(result), error: null, output }
  } catch (error) {
    return {
      result: null,
      error: error && error.stack ? String(error.stack) : String(error),
      output
    }
  } finally {
    currentOutput = null
    settleExplorer(app)
  }
}

exports.executeScript = executeScript
