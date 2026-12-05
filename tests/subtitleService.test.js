import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_MANUAL_URLS,
  buildSubtitleKey,
  labelFromUrl,
  trackFromUrl,
  listManualUrls,
  addManualUrl,
  removeManualUrl,
  getSelection,
  saveSelection,
  normalizeSubtitleTracks,
} from '../src/services/subtitleService.js'

const originalWindow = globalThis.window
const originalWarn = console.warn
let map

function installStorage(seed = {}, overrides = {}) {
  map = new Map(Object.entries(seed))
  globalThis.window = {
    localStorage: {
      getItem: (key) => (map.has(key) ? map.get(key) : null),
      setItem: (key, value) => { map.set(key, String(value)) },
      removeItem: (key) => { map.delete(key) },
      ...overrides,
    },
  }
}

beforeEach(() => {
  console.warn = () => {}
  installStorage()
})

afterEach(() => {
  console.warn = originalWarn
  if (originalWindow === undefined) {
    delete globalThis.window
  } else {
    globalThis.window = originalWindow
  }
})

describe('字幕键与标签', () => {
  it('存储键包含剧集与季集，缺省值补 0', () => {
    assert.equal(buildSubtitleKey('d1', 2, 3), 'subtitle:d1:2:3')
    assert.equal(buildSubtitleKey('', '', ''), 'subtitle::0:0')
  })

  it('从地址末尾取标签，异常地址回退中文', () => {
    assert.equal(labelFromUrl('https://example.com/sub/%E4%B8%AD%E5%AD%97.vtt'), '中字.vtt')
    assert.equal(labelFromUrl('bad-url'), '手动字幕')
  })

  it('超长文件名截断后保留省略号，避免多条轨道标签看起来一样', () => {
    const longName = 'x'.repeat(80)
    const label = labelFromUrl(`https://example.com/sub/${longName}.vtt`)
    assert.equal(label.length, 60)
    assert.equal(label.slice(-1), '…')
    assert.equal(label.startsWith('x'.repeat(59)), true)
  })

  it('文件名含残缺百分号编码时保留原文，不退化成「手动字幕」', () => {
    assert.equal(labelFromUrl('https://example.com/sub/%E0%A4%A.vtt'), '%E0%A4%A.vtt')
    assert.equal(labelFromUrl('https://example.com/sub/100%done.vtt'), '100%done.vtt')
    assert.equal(labelFromUrl('https://example.com/sub/%ZZ.vtt'), '%ZZ.vtt')
  })

  it('轨道结构保留来源与可选语言', () => {
    assert.deepEqual(trackFromUrl('  https://example.com/a.vtt  ', { label: '中字', lang: 'zh', source: 'manual' }), {
      id: 'https://example.com/a.vtt',
      url: 'https://example.com/a.vtt',
      label: '中字',
      lang: 'zh',
      source: 'manual',
    })
  })
})

describe('手动字幕地址', () => {
  it('新增成功并给出中文提示，非法地址被拒绝', () => {
    const result = addManualUrl('https://example.com/a.vtt')
    assert.equal(result.ok, true)
    assert.match(result.message, /[\u4e00-\u9fff]/)
    assert.deepEqual(listManualUrls(), ['https://example.com/a.vtt'])
    assert.equal(addManualUrl('http://127.0.0.1/a.vtt').ok, false)
  })

  it('同一地址只记一次，达到上限后拒绝新增', () => {
    assert.equal(addManualUrl('https://example.com/a.vtt').ok, true)
    const duplicate = addManualUrl('HTTPS://EXAMPLE.COM:443/a.vtt')
    assert.equal(duplicate.ok, false)
    assert.match(duplicate.message, /已经添加过/)
    for (let index = 1; index < MAX_MANUAL_URLS; index += 1) {
      assert.equal(addManualUrl(`https://example.com/${index}.vtt`).ok, true)
    }
    assert.equal(listManualUrls().length, MAX_MANUAL_URLS)
    assert.equal(addManualUrl('https://example.com/extra.vtt').ok, false)
  })

  it('删除时忽略大小写，找不到时给中文提示', () => {
    addManualUrl('https://example.com/a.vtt')
    assert.equal(removeManualUrl('HTTPS://EXAMPLE.COM:443/a.vtt').ok, true)
    assert.deepEqual(listManualUrls(), [])
    assert.match(removeManualUrl('https://example.com/a.vtt').message, /没有找到/)
  })

  it('读取时跳过坏条目；写盘失败给出中文提示', () => {
    installStorage({ 'drama_hub:subtitleUrls': JSON.stringify(['http://localhost/a.vtt', 42, 'https://example.com/ok.vtt']) })
    assert.deepEqual(listManualUrls(), ['https://example.com/ok.vtt'])

    installStorage({}, { setItem: () => { throw new Error('quota') } })
    const failed = addManualUrl('https://example.com/a.vtt')
    assert.equal(failed.ok, false)
    assert.match(failed.message, /保存失败/)
  })
})

describe('每集字幕选择', () => {
  it('规范化大小写与默认端口，选中项不会因 URL 写法而失效', () => {
    installStorage({ 'drama_hub:subtitle:d1:1:2': JSON.stringify('HTTPS://EXAMPLE.COM:443/a.vtt') })
    assert.equal(getSelection('d1', 1, 2), 'https://example.com/a.vtt')

    installStorage({ 'drama_hub:subtitle:d1:1:2': JSON.stringify({ url: 'HTTPS://EXAMPLE.COM:443/a.vtt' }) })
    assert.equal(getSelection('d1', 1, 2), 'https://example.com/a.vtt')
  })

  it('不安全地址与脏数据回退为空字符串', () => {
    installStorage({ 'drama_hub:subtitle:d1:1:2': JSON.stringify('http://192.168.1.1/a.vtt') })
    assert.equal(getSelection('d1', 1, 2), '')
    installStorage({ 'drama_hub:subtitle:d1:1:2': JSON.stringify(123) })
    assert.equal(getSelection('d1', 1, 2), '')
  })

  it('保存时写入规范化地址，非法地址拒绝，空串清除选择', () => {
    assert.equal(saveSelection('d1', 1, 2, ' HTTPS://EXAMPLE.COM/a.vtt '), true)
    const saved = JSON.parse(map.get('drama_hub:subtitle:d1:1:2'))
    assert.equal(saved.url, 'https://example.com/a.vtt')
    assert.ok(saved.selectedAt)
    assert.equal(saveSelection('d1', 1, 2, 'file:///tmp/a.vtt'), false)
    assert.equal(saveSelection('d1', 1, 2, ''), true)
    assert.equal(getSelection('d1', 1, 2), '')
  })
})

describe('轨道合并', () => {
  it('兼容三种字幕字段，去重并拒绝不安全地址', () => {
    const episode = {
      subtitles: [{ url: 'https://example.com/a.vtt', label: '中字' }],
      subtitleTracks: 'https://example.com/b.vtt',
      subtitle: [{ src: 'http://localhost/unsafe.vtt' }],
    }
    const result = normalizeSubtitleTracks(episode, ['https://example.com/a.vtt', 'https://example.com/c.vtt'])
    assert.deepEqual(result.tracks.map((track) => track.url), [
      'https://example.com/a.vtt',
      'https://example.com/b.vtt',
      'https://example.com/c.vtt',
    ])
    assert.equal(result.tracks[0].source, 'episode')
    assert.equal(result.tracks[2].source, 'manual')
    assert.equal(result.rejected, 1)
  })
})
