import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createServer } from '../../extension/lib/server.js'

const server = createServer({
  '/echo': async (args) => args,
  '/fail': async () => {
    const error = new Error('missing')
    error.statusCode = 404
    throw error
  },
  '/explode': async () => {
    throw new Error('unexpected')
  }
}, { maxBodyBytes: 32 })
let baseUrl

before(async () => {
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
})

async function post (path, body = '{}', headers = {}) {
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body
  })
}

test('GET / returns the health response', async () => {
  const response = await fetch(baseUrl)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8')
  assert.equal(await response.text(), 'Hello from StarUML API Server!')
})

test('port conflict emits EADDRINUSE without crashing', async () => {
  const occupied = createServer({})
  await new Promise((resolve, reject) => {
    occupied.once('error', reject)
    occupied.listen(0, '127.0.0.1', resolve)
  })
  const conflicting = createServer({})
  const errorPromise = new Promise((resolve) => conflicting.once('error', resolve))
  conflicting.listen(occupied.address().port, '127.0.0.1')
  const error = await errorPromise
  assert.equal(error.code, 'EADDRINUSE')
  await new Promise((resolve, reject) => occupied.close((closeError) => closeError ? reject(closeError) : resolve()))
})

test('POST routes return success envelope and accept UTF-8 charset', async () => {
  const response = await post('/echo?ignored=yes', '{"ok":true}', { 'content-type': 'application/json; charset=utf-8' })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { success: true, data: { ok: true } })
})

test('unknown path returns 404 envelope', async () => {
  const response = await post('/unknown')
  assert.equal(response.status, 404)
  assert.deepEqual(await response.json(), { success: false, error: 'Not found' })
})

test('request_api_token is not exposed unless explicitly handled', async () => {
  const response = await post('/request_api_token')
  assert.equal(response.status, 404)
  assert.deepEqual(await response.json(), { success: false, error: 'Not found' })
})

test('wrong method and browser Origin are rejected', async () => {
  const methodResponse = await fetch(`${baseUrl}/echo`)
  assert.equal(methodResponse.status, 405)
  const originResponse = await post('/echo', '{}', { origin: 'http://localhost' })
  assert.equal(originResponse.status, 403)
  assert.deepEqual(await originResponse.json(), { success: false, error: 'Requests from web browsers are not allowed' })
})

test('invalid content type and malformed JSON return 400 envelopes', async () => {
  const typeResponse = await post('/echo', '{}', { 'content-type': 'text/plain' })
  assert.equal(typeResponse.status, 400)
  assert.deepEqual(await typeResponse.json(), { success: false, error: 'Content-Type must be application/json' })
  const jsonResponse = await post('/echo', '{')
  assert.equal(jsonResponse.status, 400)
  assert.deepEqual(await jsonResponse.json(), { success: false, error: 'Invalid request body' })
})

test('oversized bodies return 413', async () => {
  const response = await post('/echo', JSON.stringify({ value: 'x'.repeat(40) }))
  assert.equal(response.status, 413)
  assert.deepEqual(await response.json(), { success: false, error: 'Request body too large' })
})

test('handler errors retain status and unexpected errors become 500 envelopes', async () => {
  const missing = await post('/fail')
  assert.equal(missing.status, 404)
  assert.deepEqual(await missing.json(), { success: false, error: 'missing' })
  const unexpected = await post('/explode')
  assert.equal(unexpected.status, 500)
  assert.deepEqual(await unexpected.json(), { success: false, error: 'unexpected' })
})
