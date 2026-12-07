'use strict'

const { createServer } = require('./lib/server')
const { createHandlers } = require('./lib/endpoints')

let server = null
let unloadHandler = null

function stopServer () {
  const current = server
  server = null
  if (unloadHandler && typeof window !== 'undefined') {
    window.removeEventListener('beforeunload', unloadHandler)
    unloadHandler = null
  }
  if (current && current.listening) {
    current.close((error) => {
      if (error) console.error('[api-server] Failed to close server:', error)
    })
  }
}

exports.init = function () {
  const app = global.app
  if (!app || server) return

  const runOnStart = app.preferences.get('apiServer.runOnStart', true)
  if (runOnStart === false) {
    console.info('[api-server] Disabled by apiServer.runOnStart preference')
    return
  }

  const rawPort = app.preferences.get('apiServer.port', 58321)
  const port = Number(rawPort)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('[api-server] Invalid apiServer.port preference:', rawPort)
    return
  }

  const instance = createServer(createHandlers(app, { port }))
  server = instance
  instance.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      console.error(`[api-server] Cannot listen on 127.0.0.1:${port}: address already in use; close the other StarUML window or change apiServer.port`)
    } else {
      console.error('[api-server] HTTP server error:', error)
    }
  })
  instance.listen(port, '127.0.0.1', () => {
    console.info(`[api-server] Listening on http://127.0.0.1:${port}`)
  })

  if (typeof window !== 'undefined' && window.addEventListener) {
    unloadHandler = stopServer
    window.addEventListener('beforeunload', unloadHandler)
  }
}

exports.dispose = stopServer
