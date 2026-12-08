import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHandlers } from '../../extension/lib/endpoints.js'
import { executeScript, _normalizeTimeoutMs } from '../../extension/lib/script-runner.js'

function makeApp (stop = () => {}) {
  return {
    modelExplorer: { $viewContent: { stop } }
  }
}

test('persistent mode retains lexical declarations; isolated mode permits redeclaration', () => {
  const app = makeApp()
  const type = {}
  assert.equal(executeScript('const f61PersistentProbe = 1; f61PersistentProbe', app, type).result, '1')
  const collision = executeScript('const f61PersistentProbe = 2; f61PersistentProbe', app, type)
  assert.equal(collision.result, null)
  assert.match(collision.error, /already been declared/)
  assert.equal(executeScript('const f61IsolatedProbe = 1; f61IsolatedProbe', app, type, { isolated: true }).result, '1')
  assert.equal(executeScript('const f61IsolatedProbe = 2; f61IsolatedProbe', app, type, { isolated: true }).result, '2')
})

test('isolated globals do not leak to the next isolated or persistent call', () => {
  const app = makeApp()
  const type = {}
  assert.equal(executeScript('var f61IsolatedGlobal = 41; f61IsolatedGlobal', app, type, { isolated: true }).result, '41')
  assert.match(executeScript('typeof f61IsolatedGlobal', app, type, { isolated: true }).result, /undefined/)
  assert.match(executeScript('typeof f61IsolatedGlobal', app, type).result, /undefined/)
})

test('custom synchronous timeout preserves prior output, settles explorer, and runner remains usable', () => {
  let settled = 0
  const app = makeApp(() => { settled++ })
  const timedOut = executeScript('console.log("before timeout"); while (true) {}', app, {}, { isolated: true, timeoutMs: 100 })
  assert.equal(timedOut.result, null)
  assert.match(timedOut.error, /timed out/i)
  assert.deepEqual(timedOut.output, [{ level: 'log', message: 'before timeout' }])
  assert.equal(settled, 1)
  assert.equal(executeScript('6 * 7', app, {}, { isolated: true }).result, '42')
  assert.equal(settled, 2)
})

test('timeout normalization clamps bounds and defaults invalid values', () => {
  assert.equal(_normalizeTimeoutMs(undefined), 5000)
  assert.equal(_normalizeTimeoutMs('1000'), 5000)
  assert.equal(_normalizeTimeoutMs(NaN), 5000)
  assert.equal(_normalizeTimeoutMs(Infinity), 5000)
  assert.equal(_normalizeTimeoutMs(-1), 100)
  assert.equal(_normalizeTimeoutMs(0), 100)
  assert.equal(_normalizeTimeoutMs(99), 100)
  assert.equal(_normalizeTimeoutMs(100), 100)
  assert.equal(_normalizeTimeoutMs(100.9), 100)
  assert.equal(_normalizeTimeoutMs(30000), 30000)
  assert.equal(_normalizeTimeoutMs(30001), 30000)
})

test('console capture is per-call even during synchronous re-entry', () => {
  const app = makeApp()
  app.nested = () => executeScript('console.log("inner"); 7', app, {}, { isolated: true })
  const outer = executeScript('console.log("outer-before"); app.nested(); console.log("outer-after")', app, {}, { isolated: true })
  assert.deepEqual(outer.output, [
    { level: 'log', message: 'outer-before' },
    { level: 'log', message: 'outer-after' }
  ])
  assert.deepEqual(app.nested().output, [{ level: 'log', message: 'inner' }])
})

test('settleExplorer runs once after success and throw; missing or throwing explorer is harmless', () => {
  let settled = 0
  const app = makeApp(() => { settled++ })
  assert.equal(executeScript('1', app, {}).result, '1')
  const thrown = executeScript('throw new Error("expected")', app, {})
  assert.equal(thrown.result, null)
  assert.match(thrown.error, /expected/)
  assert.equal(settled, 2)
  assert.equal(executeScript('2', {}, {}).result, '2')
  const badApp = makeApp(() => { throw new Error('ignored cleanup error') })
  assert.equal(executeScript('3', badApp, {}).result, '3')
})

test('execute_script endpoint forwards options, preserves default persistence, and validates types', async () => {
  const handlers = createHandlers(makeApp())
  const persistent = await handlers['/execute_script']({ code: 'const f61EndpointPersistentProbe = 1; f61EndpointPersistentProbe' })
  assert.deepEqual(persistent, { result: '1', error: null, output: [] })
  const persistentCollision = await handlers['/execute_script']({ code: 'const f61EndpointPersistentProbe = 2; f61EndpointPersistentProbe' })
  assert.equal(persistentCollision.result, null)
  assert.match(persistentCollision.error, /already been declared/)
  const isolated = await handlers['/execute_script']({ code: 'const f61EndpointProbe = 1; f61EndpointProbe', isolated: true, timeoutMs: 100 })
  assert.deepEqual(isolated, { result: '1', error: null, output: [] })
  const isolatedAgain = await handlers['/execute_script']({ code: 'const f61EndpointProbe = 2; f61EndpointProbe', isolated: true })
  assert.deepEqual(isolatedAgain, { result: '2', error: null, output: [] })
  await assert.rejects(handlers['/execute_script']({ code: '1', isolated: 'true' }), (error) => error.statusCode === 400)
  await assert.rejects(handlers['/execute_script']({ code: '1', timeoutMs: '1000' }), (error) => error.statusCode === 400)
  await assert.rejects(handlers['/execute_script']({ code: '1', timeoutMs: null }), (error) => error.statusCode === 400)
})
