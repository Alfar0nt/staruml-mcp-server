import assert from 'node:assert/strict'
import { test } from 'node:test'
import { flattenPngOnWhite } from '../../extension/lib/endpoints.js'
import { executeScript } from '../../extension/lib/script-runner.js'

test('flattenPngOnWhite echoes non-PNG base64 unchanged (no DOM involved)', () => {
  const original = 'iVBORw0KGgo='
  assert.equal(flattenPngOnWhite(original), original)
})

test('executeScript settles the model explorer without changing selection', () => {
  const calls = []
  const app = {
    modelExplorer: {
      selection: 'kept',
      $viewContent: { stop: (...args) => calls.push(args) }
    }
  }
  const result = executeScript('1 + 1', app, {})
  assert.equal(result.error, null)
  assert.equal(result.result, '2')
  assert.deepEqual(calls, [[true, true]])
  assert.equal(app.modelExplorer.selection, 'kept')
})

test('executeScript keeps running when the explorer is missing or throws', () => {
  assert.equal(executeScript('2 + 2', {}, {}).result, '4')
  const app = { modelExplorer: { $viewContent: { stop: () => { throw new Error('boom') } } } }
  assert.equal(executeScript('3 + 3', app, {}).result, '6')
})
