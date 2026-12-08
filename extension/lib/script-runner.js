'use strict'

const vm = require('vm')
const util = require('util')

let context = null

function formatConsoleValue (value) {
  return typeof value === 'string' ? value : util.inspect(value, { depth: 4 })
}

function createConsole (output) {
  let active = true
  const capture = (level) => (...args) => {
    if (active) output.push({ level, message: args.map(formatConsoleValue).join(' ') })
  }
  return {
    value: {
      log: capture('log'),
      info: capture('info'),
      warn: capture('warn'),
      error: capture('error')
    },
    close: () => { active = false }
  }
}

function getContext (app, type, consoleObject) {
  if (!context) context = vm.createContext({ app, type, console: consoleObject })
  else {
    context.app = app
    context.type = type
    context.console = consoleObject
  }
  return context
}

function normalizeTimeoutMs (timeoutMs) {
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs)) return 5000
  return Math.min(30000, Math.max(100, Math.trunc(timeoutMs)))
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

function executeScript (code, app, type, { isolated = false, timeoutMs = 5000 } = {}) {
  const output = []
  const capturedConsole = createConsole(output)
  try {
    const options = { timeout: normalizeTimeoutMs(timeoutMs) }
    const result = isolated
      ? vm.runInNewContext(code, { app, type, console: capturedConsole.value }, options)
      : vm.runInContext(code, getContext(app, type, capturedConsole.value), options)
    return { result: formatResult(result), error: null, output }
  } catch (error) {
    return {
      result: null,
      error: error && error.stack ? String(error.stack) : String(error),
      output
    }
  } finally {
    capturedConsole.close()
    settleExplorer(app)
  }
}

exports.executeScript = executeScript
exports._normalizeTimeoutMs = normalizeTimeoutMs
