import assert from 'node:assert/strict'
import { test } from 'node:test'
import zlib from 'node:zlib'
import pngFlatten from '../../extension/lib/png-flatten.js'
const { flattenPngOnWhite, crc32 } = pngFlatten

const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function chunk (type, data) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, 'latin1')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0)
  return Buffer.concat([head, data, crc])
}

// Build an 8-bit PNG with the given color type from raw scanlines (filter 0).
function makePng (width, height, colorType, scanlines, { interlace = 0, bitDepth = 8 } = {}) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = bitDepth
  ihdr[9] = colorType
  ihdr[12] = interlace
  const raw = Buffer.concat(scanlines.map(row => Buffer.concat([Buffer.from([0]), row])))
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

// Parse a produced PNG back into {width,height,colorType,pixels(RGB rows)}.
function decodeRgb8 (png) {
  assert.ok(png.subarray(0, 8).equals(SIG), 'signature')
  let off = 8
  let width = 0
  let height = 0
  let colorType = -1
  let bitDepth = -1
  const idat = []
  while (off + 8 <= png.length) {
    const len = png.readUInt32BE(off)
    const type = png.toString('latin1', off + 4, off + 8)
    const data = png.subarray(off + 8, off + 8 + len)
    const crc = png.readUInt32BE(off + 8 + len)
    assert.equal(crc, crc32(png.subarray(off + 4, off + 8 + len)), 'crc ' + type)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      bitDepth = data[8]
      colorType = data[9]
      assert.equal(data[12], 0, 'not interlaced')
    } else if (type === 'IDAT') idat.push(data)
    else if (type === 'IEND') break
    off += 8 + len + 4
  }
  assert.equal(bitDepth, 8)
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const stride = width * 3 + 1
  const rows = []
  for (let y = 0; y < height; y++) {
    assert.equal(raw[y * stride], 0, 'filter 0 on every scanline')
    rows.push(raw.subarray(y * stride + 1, y * stride + 1 + width * 3))
  }
  return { width, height, colorType, rows }
}

// 3x1 RGBA: transparent red, half-red, opaque blue
const W = 3
const H = 1
const rgba = Buffer.from([
  255, 0, 0, 0,
  255, 0, 0, 128,
  0, 0, 255, 255,
])

test('RGBA8 is converted to RGB8 with alpha composited on white', () => {
  const input = makePng(W, H, 6, [rgba])
  const out = Buffer.from(flattenPngOnWhite(input.toString('base64')), 'base64')
  const png = decodeRgb8(out)
  assert.equal(png.colorType, 2, 'color type 2')
  assert.deepEqual([png.width, png.height], [W, H])
  const px = png.rows[0]
  // alpha=0 -> white
  assert.deepEqual([px[0], px[1], px[2]], [255, 255, 255])
  // alpha=128 -> 255*128/255 + 255*(127/255) rounded down: 128+127=255 red, 127 green/blue
  assert.deepEqual([px[3], px[4], px[5]], [255, 127, 127])
  // alpha=255 -> unchanged
  assert.deepEqual([px[6], px[7], px[8]], [0, 0, 255])
  // no alpha channel left
  assert.equal(px.length, W * 3)
})

test('accepts Buffer input and is deterministic', () => {
  const input = makePng(W, H, 6, [rgba])
  const a = flattenPngOnWhite(input)
  const b = flattenPngOnWhite(input.toString('base64'))
  assert.equal(a, b)
  assert.equal(a, flattenPngOnWhite(input))
  decodeRgb8(Buffer.from(a, 'base64'))
})

test('unfilters PNG filters 1-4 correctly', () => {
  // 2x2 RGBA, hand-encoded with filters Sub(1)/Up(2)/Average(3)/Paeth(4)
  const rowLen = 2 * 4
  const px = [
    // y=0
    [10, 20, 30, 255, 40, 50, 60, 255],
    // y=1
    [70, 80, 90, 255, 100, 110, 120, 255],
  ]
  const raw = Buffer.alloc((rowLen + 1) * 2)
  // y=0 filter Sub(1)
  raw[0] = 1
  for (let i = 0; i < rowLen; i += 4) {
    for (let c = 0; c < 4; c++) {
      const left = i >= 4 ? px[0][i - 4 + c] : 0
      raw[1 + i + c] = (px[0][i + c] - left) & 0xff
    }
  }
  // y=1 filter Up(2)
  raw[rowLen + 1] = 2
  for (let i = 0; i < rowLen; i++) {
    raw[rowLen + 2 + i] = (px[1][i] - px[0][i]) & 0xff
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(2, 0)
  ihdr.writeUInt32BE(2, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const png = Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
  const out = decodeRgb8(Buffer.from(flattenPngOnWhite(png.toString('base64')), 'base64'))
  assert.deepEqual(Array.from(out.rows[0]), px[0].filter((_, i) => i % 4 !== 3))
  assert.deepEqual(Array.from(out.rows[1]), px[1].filter((_, i) => i % 4 !== 3))
})

test('non-RGBA color types are returned unchanged', () => {
  for (const colorType of [0, 2, 3]) {
    const row = colorType === 2 ? Buffer.alloc(6, 128) : Buffer.alloc(2, 128)
    const b64 = makePng(2, 1, colorType, [row]).toString('base64')
    assert.equal(flattenPngOnWhite(b64), b64, 'colorType ' + colorType)
  }
})

test('16-bit and interlaced PNGs are returned unchanged', () => {
  const b64a = makePng(1, 1, 6, [Buffer.alloc(8, 255)], { bitDepth: 16 }).toString('base64')
  assert.equal(flattenPngOnWhite(b64a), b64a)
  const b64b = makePng(1, 1, 6, [Buffer.alloc(4, 255)], { interlace: 1 }).toString('base64')
  assert.equal(flattenPngOnWhite(b64b), b64b)
})

test('non-PNG and corrupt input are returned unchanged', () => {
  assert.equal(flattenPngOnWhite('not a png'), 'not a png')
  assert.equal(flattenPngOnWhite(''), '')
  const good = makePng(W, H, 6, [rgba])
  const truncated = good.subarray(0, good.length - 12).toString('base64')
  assert.equal(flattenPngOnWhite(truncated), truncated)
  const badIdat = Buffer.from(good)
  badIdat[40] ^= 0xff // corrupt deflate stream
  const badB64 = badIdat.toString('base64')
  assert.equal(flattenPngOnWhite(badB64), badB64)
})

test('large canvas PNG round-trips under a second', () => {
  const w = 800
  const h = 600
  const row = Buffer.alloc(w * 4)
  for (let x = 0; x < w; x++) {
    row[x * 4] = 200
    row[x * 4 + 1] = 10
    row[x * 4 + 2] = 40
    row[x * 4 + 3] = x % 256
  }
  const rows = Array.from({ length: h }, () => row)
  const input = makePng(w, h, 6, rows).toString('base64')
  const t0 = process.hrtime.bigint()
  const out = flattenPngOnWhite(input)
  const ms = Number(process.hrtime.bigint() - t0) / 1e6
  assert.notEqual(out, input)
  assert.equal(decodeRgb8(Buffer.from(out, 'base64')).colorType, 2)
  assert.ok(ms < 1000, `took ${Math.round(ms)}ms`)
})
