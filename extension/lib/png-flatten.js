'use strict'

// Composite a transparent PNG on white, synchronously, without any DOM.
//
// StarUML's DiagramExport returns an RGBA PNG with a transparent background,
// which reads as black in dark viewers and in AI vision. The obvious fix is a
// canvas round trip, but `await img.decode()` in Chromium is deferred while the
// window is occluded/minimized, so that path can hang for minutes. Node's zlib
// is available in the extension (renderer) context, so decode/re-encode here.

const zlib = require('zlib')

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const WHITE = 255

const CRC_TABLE = (() => {
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c
  }
  return table
})()

function crc32 (buf) {
  let c = -1
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ -1) >>> 0
}

function chunk (type, data) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4, 8), data])), 0)
  return Buffer.concat([head, data, crc])
}

function paeth (a, b, c) {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

function unfilter (raw, width, height, bpp) {
  const stride = width * bpp
  const out = Buffer.alloc(stride * height)
  let p = 0
  for (let y = 0; y < height; y++) {
    const filter = raw[p++]
    const row = y * stride
    const prev = row - stride
    for (let i = 0; i < stride; i++) {
      const x = raw[p + i]
      const a = i >= bpp ? out[row + i - bpp] : 0
      const b = y > 0 ? out[prev + i] : 0
      const c = i >= bpp && y > 0 ? out[prev + i - bpp] : 0
      let v
      switch (filter) {
        case 0: v = x; break
        case 1: v = x + a; break
        case 2: v = x + b; break
        case 3: v = x + ((a + b) >> 1); break
        case 4: v = x + paeth(a, b, c); break
        default: throw new Error('Unsupported PNG filter ' + filter)
      }
      out[row + i] = v & 0xff
    }
    p += stride
  }
  return out
}

// RGBA8 -> RGB8 composited on white, one filter-0 row at a time.
function compositeRows (rgba, width, height) {
  const stride = width * 4
  const rowBytes = width * 3 + 1
  const out = Buffer.alloc(rowBytes * height)
  for (let y = 0; y < height; y++) {
    const src = y * stride
    const dst = y * rowBytes
    out[dst] = 0
    for (let x = 0, s = src, d = dst + 1; x < width; x++, s += 4, d += 3) {
      const alpha = rgba[s + 3]
      if (alpha === 255) {
        out[d] = rgba[s]
        out[d + 1] = rgba[s + 1]
        out[d + 2] = rgba[s + 2]
      } else {
        const inv = 255 - alpha
        out[d] = (rgba[s] * alpha + WHITE * inv + 127) / 255 | 0
        out[d + 1] = (rgba[s + 1] * alpha + WHITE * inv + 127) / 255 | 0
        out[d + 2] = (rgba[s + 2] * alpha + WHITE * inv + 127) / 255 | 0
      }
    }
  }
  return out
}

/**
 * @param {string|Buffer} input PNG data (base64 string, no data: prefix, or Buffer)
 * @returns {string} PNG data composited on white (always base64), or the input
 *   unchanged when it cannot (or need not) be flattened.
 */
function flattenPngOnWhite (input) {
  const isBuffer = Buffer.isBuffer(input)
  if (!isBuffer && (typeof input !== 'string' || input.length === 0)) return input
  let buffer
  try {
    buffer = isBuffer ? input : Buffer.from(input, 'base64')
  } catch (_) {
    return input
  }
  const unchanged = () => input
  try {
    if (buffer.length < 8 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return unchanged()
    const idat = []
    let ihdr = null
    let sawIend = false
    for (let off = 8; off + 8 <= buffer.length;) {
      const length = buffer.readUInt32BE(off)
      const type = buffer.toString('ascii', off + 4, off + 8)
      const start = off + 8
      const end = start + length
      if (end + 4 > buffer.length) return unchanged()
      if (type === 'IHDR') ihdr = buffer.subarray(start, end)
      else if (type === 'IDAT') idat.push(buffer.subarray(start, end))
      else if (type === 'IEND') { sawIend = true; break }
      off = end + 4
    }
    if (!sawIend || !ihdr || idat.length === 0) return unchanged()
    const width = ihdr.readUInt32BE(0)
    const height = ihdr.readUInt32BE(4)
    const bitDepth = ihdr[8]
    const colorType = ihdr[9]
    const interlace = ihdr[12]
    // 8-bit RGBA is what Chromium's canvas produces; anything else is either
    // already opaque (RGB/gray) or needs palette handling we do not need here.
    if (bitDepth !== 8 || colorType !== 6 || interlace !== 0) return unchanged()
    if (width === 0 || height === 0) return unchanged()

    const inflated = zlib.inflateSync(Buffer.concat(idat))
    const rgba = unfilter(inflated, width, height, 4)
    const rgb = compositeRows(rgba, width, height)

    const header = Buffer.alloc(13)
    header.writeUInt32BE(width, 0)
    header.writeUInt32BE(height, 4)
    header[8] = 8
    header[9] = 2
    header[10] = 0
    header[11] = 0
    header[12] = 0

    return Buffer.concat([
      PNG_SIGNATURE,
      chunk('IHDR', header),
      chunk('IDAT', zlib.deflateSync(rgb, { level: 6 })),
      chunk('IEND', Buffer.alloc(0))
    ]).toString('base64')
  } catch (_) {
    return unchanged()
  }
}

module.exports = { flattenPngOnWhite, crc32 }
