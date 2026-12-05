/**
 * 生成应用图标 build/icon.png（256×256），不引入任何依赖。
 * 用 Node 内置 zlib 手写最小 PNG 编码，画一个紫色圆角方块 + 白色「剧」字轮廓。
 * 纯构建期脚本，不进入成品。
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const OUT_DIR = path.join(__dirname, '..', 'build')
const SIZE = 256

function crc32(buf) {
  let c = ~0
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i]
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
    }
  }
  return (~c) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const typeBuf = Buffer.from(type, 'ascii')
  const crcBuf = Buffer.alloc(4)
  const crcInput = Buffer.concat([typeBuf, data])
  crcBuf.writeUInt32BE(crc32(crcInput))
  return Buffer.concat([len, typeBuf, data, crcBuf])
}

// 逐像素生成 RGBA：圆角渐变方块（紫→青），中心留白色圆环作视觉锚点。
const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE)
for (let y = 0; y < SIZE; y += 1) {
  const rowStart = y * (SIZE * 4 + 1)
  raw[rowStart] = 0 // filter type: none
  for (let x = 0; x < SIZE; x += 1) {
    const px = rowStart + 1 + x * 4
    // 圆角半径 48
    const r = 48
    const inCorner =
      (x < r && y < r && (x - r) ** 2 + (y - r) ** 2 > r * r) ||
      (x > SIZE - 1 - r && y < r && (x - (SIZE - 1 - r)) ** 2 + (y - r) ** 2 > r * r) ||
      (x < r && y > SIZE - 1 - r && (x - r) ** 2 + (y - (SIZE - 1 - r)) ** 2 > r * r) ||
      (x > SIZE - 1 - r && y > SIZE - 1 - r && (x - (SIZE - 1 - r)) ** 2 + (y - (SIZE - 1 - r)) ** 2 > r * r)
    if (inCorner) {
      raw[px] = 0; raw[px + 1] = 0; raw[px + 2] = 0; raw[px + 3] = 0
      continue
    }
    // 渐变：左上紫 #8b7bff → 右下青 #5ec8e8
    const t = (x + y) / (2 * (SIZE - 1))
    raw[px] = Math.round(0x8b + (0x5e - 0x8b) * t)
    raw[px + 1] = Math.round(0x7b + (0xc8 - 0x7b) * t)
    raw[px + 2] = Math.round(0xff + (0xe8 - 0xff) * t)
    raw[px + 3] = 255
    // 中心白色圆环（r 从 56 到 72）
    const dx = x - SIZE / 2
    const dy = y - SIZE / 2
    const dist = Math.sqrt(dx * dx + dy * dy)
    if (dist > 56 && dist < 72) {
      raw[px] = 255; raw[px + 1] = 255; raw[px + 2] = 255
    }
    // 圆环内白色竖条（类似播放/剧集标记）
    if (dist < 48 && Math.abs(dx) < 8 && Math.abs(dy) < 40) {
      raw[px] = 255; raw[px + 1] = 255; raw[px + 2] = 255
    }
  }
}

const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(SIZE, 0)
ihdr.writeUInt32BE(SIZE, 4)
ihdr[8] = 8  // bit depth
ihdr[9] = 6  // color type RGBA
ihdr[10] = 0 // compression
ihdr[11] = 0 // filter
ihdr[12] = 0 // interlace

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
])

fs.mkdirSync(OUT_DIR, { recursive: true })
fs.writeFileSync(path.join(OUT_DIR, 'icon.png'), png)
console.log(`图标已生成：${path.join(OUT_DIR, 'icon.png')} (${png.length} 字节)`)
