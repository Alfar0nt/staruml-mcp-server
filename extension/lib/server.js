'use strict'

const http = require('http')

const DEFAULT_MAX_BODY_BYTES = 10 * 1024 * 1024
const HEALTH_BODY = 'Hello from StarUML API Server!'

function sendJson (res, statusCode, payload) {
  if (res.destroyed || res.headersSent) return
  const body = JSON.stringify(payload)
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  })
  res.end(body)
}

function errorStatus (error) {
  const status = Number(error && error.statusCode)
  return Number.isInteger(status) && status >= 400 && status <= 599 ? status : 500
}

function readJsonBody (req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let settled = false

    req.on('data', (chunk) => {
      if (settled) return
      size += chunk.length
      if (size > limit) {
        settled = true
        const error = new Error('Request body too large')
        error.statusCode = 413
        reject(error)
        req.resume()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (settled) return
      settled = true
      try {
        const text = Buffer.concat(chunks).toString('utf8')
        resolve(JSON.parse(text))
      } catch (_) {
        const error = new Error('Invalid request body')
        error.statusCode = 400
        reject(error)
      }
    })
    req.on('aborted', () => {
      if (settled) return
      settled = true
      const error = new Error('Request body was aborted')
      error.statusCode = 400
      reject(error)
    })
    req.on('error', (error) => {
      if (settled) return
      settled = true
      error.statusCode = 400
      reject(error)
    })
  })
}

function createServer (handlers, options = {}) {
  const maxBodyBytes = options.maxBodyBytes || DEFAULT_MAX_BODY_BYTES
  return http.createServer(async (req, res) => {
    if (req.headers.origin !== undefined) {
      sendJson(res, 403, { success: false, error: 'Requests from web browsers are not allowed' })
      req.resume()
      return
    }

    const url = new URL(req.url, 'http://127.0.0.1')
    const pathname = url.pathname
    if (req.method === 'GET' && pathname === '/') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': Buffer.byteLength(HEALTH_BODY),
        'Cache-Control': 'no-store'
      })
      res.end(HEALTH_BODY)
      return
    }

    if (req.method !== 'POST') {
      sendJson(res, 405, { success: false, error: 'Method not allowed' })
      req.resume()
      return
    }

    const contentType = req.headers['content-type'] || ''
    if (!/^application\/json(?:\s*;\s*charset\s*=\s*(?:"utf-8"|utf-8))?\s*$/i.test(contentType)) {
      sendJson(res, 400, { success: false, error: 'Content-Type must be application/json' })
      req.resume()
      return
    }

    const handler = handlers[pathname]
    if (typeof handler !== 'function') {
      sendJson(res, 404, { success: false, error: 'Not found' })
      req.resume()
      return
    }

    try {
      const args = await readJsonBody(req, maxBodyBytes)
      const data = await handler(args)
      sendJson(res, 200, { success: true, data })
    } catch (error) {
      const status = errorStatus(error)
      const message = error && error.message ? error.message : String(error)
      if (status >= 500) console.error('[api-server] Request failed:', error)
      sendJson(res, status, { success: false, error: message })
    }
  })
}

exports.createServer = createServer
