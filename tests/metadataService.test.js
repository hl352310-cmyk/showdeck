import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeTitle,
  parseAirDate,
  decorateDramas,
  getStatusHint,
  findCached,
  clearCache,
} from '../src/services/metadataService.js'

const originalWindow = globalThis.window

/** 用内存 Map 模拟 localStorage，读写都走 JSON 字符串，全程不联网。 */
function installStorage(seed = {}) {
  const map = new Map(Object.entries(seed))
  globalThis.window = {
    localStorage: {
      getItem: (key) => (map.has(key) ? map.get(key) : null),
      setItem: (key, value) => { map.set(key, String(value)) },
      removeItem: (key) => { map.delete(key) },
      clear: () => map.clear(),
    },
  }
  return map
}

function restoreGlobals() {
  if (originalWindow === undefined) {
    delete globalThis.window
  } else {
    globalThis.window = originalWindow
  }
}

/** 生成「无 Token」设置（应用完全离线）。 */
function offlineSettings() {
  return JSON.stringify({ metadata: { token: '' } })
}

/** 生成「已配置 Token」设置。 */
function onlineSettings() {
  return JSON.stringify({ metadata: { token: 'unit-test-token' } })
}

/** 生成一条未过期的缓存条目（占位域名海报，不含真实站点）。 */
function makeCacheEntry(overrides = {}) {
  return {
    tmdbId: 123,
    title: '老友记',
    year: 1994,
    posterUrl: 'https://example.com/poster.jpg',
    fetchedAt: new Date().toISOString(),
    ...overrides,
  }
}

/** 预置一条能被 findCached 命中的缓存索引 + 条目。 */
function seedWithCache(map, entry = makeCacheEntry()) {
  const key = normalizeTitle(entry.title)
  map.set('drama_hub:meta:index', JSON.stringify({
    [key]: { tmdbId: entry.tmdbId, fetchedAt: entry.fetchedAt, year: entry.year },
  }))
  map.set(`drama_hub:meta:${entry.tmdbId}`, JSON.stringify(entry))
}

describe('normalizeTitle', () => {
  it('去括注、去标点并统一大小写', () => {
    assert.equal(normalizeTitle('Friends (1994)'), 'friends')
    assert.equal(normalizeTitle('老友记（美版）'), '老友记')
    assert.equal(normalizeTitle('ER · 急诊室的故事'), 'er急诊室的故事')
  })

  it('空值与非法输入安全回退为空串', () => {
    assert.equal(normalizeTitle(''), '')
    assert.equal(normalizeTitle(null), '')
    assert.equal(normalizeTitle(undefined), '')
    assert.equal(normalizeTitle(123), '123')
  })
})

describe('decorateDramas', () => {
  afterEach(() => {
    restoreGlobals()
  })

  it('无 Token 时原样返回，并保留数组上的附加字段', () => {
    installStorage({ 'drama_hub:settings': offlineSettings() })
    const list = [{ title: '老友记', year: 1994, coverUrl: '' }]
    list.warnings = ['某条规则失败']
    list.failedRules = ['rule-a']
    list.allFailed = false
    const result = decorateDramas(list)
    assert.equal(result, list)
    assert.deepEqual(result.warnings, ['某条规则失败'])
    assert.deepEqual(result.failedRules, ['rule-a'])
    assert.equal(result.allFailed, false)
  })

  it('有缓存且剧集无封面时补 coverUrl 与 tmdbId', () => {
    const map = installStorage({ 'drama_hub:settings': onlineSettings() })
    seedWithCache(map)
    const result = decorateDramas([{ title: '老友记', year: 1994, coverUrl: '' }])
    assert.equal(result[0].coverUrl, 'https://example.com/poster.jpg')
    assert.equal(result[0].tmdbId, 123)
  })

  it('已有封面时不覆盖，也不改其它字段', () => {
    const map = installStorage({ 'drama_hub:settings': onlineSettings() })
    seedWithCache(map)
    const drama = { title: '老友记', year: 1994, coverUrl: 'https://example.com/own.jpg' }
    const result = decorateDramas([drama])
    assert.equal(result[0], drama)
    assert.equal(result[0].coverUrl, 'https://example.com/own.jpg')
  })

  it('有 Token 但缓存未命中时原样返回且保留附加字段', () => {
    installStorage({ 'drama_hub:settings': onlineSettings() })
    const list = [{ title: '未缓存的剧', year: 2000, coverUrl: '' }]
    list.warnings = ['提示']
    const result = decorateDramas(list)
    assert.equal(result[0].coverUrl, '')
    assert.deepEqual(result.warnings, ['提示'])
  })

  it('非法输入返回空数组', () => {
    installStorage({ 'drama_hub:settings': offlineSettings() })
    assert.deepEqual(decorateDramas(null), null)
  })
})

describe('getStatusHint', () => {
  afterEach(() => {
    restoreGlobals()
  })

  it('无 Token 时返回中文提示', () => {
    installStorage({ 'drama_hub:settings': offlineSettings() })
    const hint = getStatusHint()
    assert.match(hint, /TMDB/)
    assert.match(hint, /[\u4e00-\u9fa5]/)
  })

  it('已配置 Token 时无提示', () => {
    installStorage({ 'drama_hub:settings': onlineSettings() })
    assert.equal(getStatusHint(), '')
  })
})

describe('findCached', () => {
  afterEach(() => {
    restoreGlobals()
  })

  it('标题与年份匹配时返回缓存条目', () => {
    const map = installStorage({ 'drama_hub:settings': onlineSettings() })
    seedWithCache(map)
    const entry = findCached('老友记', 1994)
    assert.equal(entry.tmdbId, 123)
    assert.equal(entry.title, '老友记')
  })

  it('年份相差过大时返回 null', () => {
    const map = installStorage({ 'drama_hub:settings': onlineSettings() })
    seedWithCache(map)
    assert.equal(findCached('老友记', 2010), null)
  })

  it('空标题返回 null', () => {
    installStorage({ 'drama_hub:settings': onlineSettings() })
    assert.equal(findCached('', 1994), null)
  })

  it('未来时间戳的坏缓存被清除，不会永久命中', () => {
    const map = installStorage({ 'drama_hub:settings': onlineSettings() })
    const future = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
    seedWithCache(map, makeCacheEntry({ fetchedAt: future }))
    assert.equal(findCached('老友记', 1994), null)
    assert.equal(map.has('drama_hub:meta:123'), false)
    assert.deepEqual(JSON.parse(map.get('drama_hub:meta:index')), {})
  })
})

describe('parseAirDate', () => {
  it('合法的播出日期按本地时间解析', () => {
    const date = parseAirDate('2026-12-07')
    assert.equal(date.getFullYear(), 2026)
    assert.equal(date.getMonth(), 11)
    assert.equal(date.getDate(), 7)
  })

  it('超出范围的月份与日期不再被 Date 自动进位', () => {
    for (const bad of ['2026-13-45', '2026-02-30', '2025-02-29', '2026-00-10', '2026-04-00', '0999-12-01', '']) {
      assert.equal(parseAirDate(bad), null, `${bad} 应视为无效日期`)
    }
  })
})

describe('clearCache', () => {
  afterEach(() => {
    restoreGlobals()
  })

  it('清除缓存条目与索引', () => {
    const map = installStorage({ 'drama_hub:settings': onlineSettings() })
    seedWithCache(map)
    assert.ok(map.has('drama_hub:meta:123'))
    assert.ok(map.has('drama_hub:meta:index'))
    clearCache()
    assert.equal(map.has('drama_hub:meta:123'), false)
    assert.equal(map.has('drama_hub:meta:index'), false)
  })
})
