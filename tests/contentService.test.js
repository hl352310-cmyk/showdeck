import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import apiClient from '../src/api/client.js'
import contentService, {
  search,
  getCachedDrama,
  getCachedRule,
  getCachedRules,
  getCachedSourceDetail,
  rememberDetail,
  rememberSourceDetail,
  resolvePlayUrl,
} from '../src/services/contentService.js'

const CACHE_KEY = 'drama_hub:catalog-cache'
const originalWindow = globalThis.window
const originalGetData = apiClient.getData
let store

/** 内存版 localStorage，隔离每个用例，不发请求也不碰真实浏览器数据。 */
beforeEach(() => {
  store = new Map()
  globalThis.window = {
    localStorage: {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, value),
      removeItem: (key) => store.delete(key),
    },
  }
  apiClient.getData = async () => { throw new Error('未配置的请求') }
})

afterEach(() => {
  globalThis.window = originalWindow
  apiClient.getData = originalGetData
})

function readCache() {
  const raw = store.get(CACHE_KEY)
  return raw ? JSON.parse(raw) : {}
}

function rule(id, name = `规则${id}`) {
  return {
    id,
    name,
    siteUrl: 'https://example.com',
    enabled: true,
    selectors: { search: { list: '.item' } },
  }
}

describe('search 多来源聚合', () => {
  it('空关键词与无启用规则都给出中文反馈且不发请求', async () => {
    assert.deepEqual(await search('   ', [rule('r1')]), [])
    const empty = await search('剧名', [{ ...rule('r1'), enabled: false }])
    assert.equal(empty.length, 0)
    assert.equal(empty.failedRules, 0)
    assert.match(empty.warnings[0], /没有启用的规则/)
  })

  it('同剧多来源合并为一张卡，坏规则走 warnings 不算整体失败', async () => {
    apiClient.getData = async (path, params) => {
      if (params.rule.id === 'r1') {
        return [
          { id: 'd1', title: '同名剧', year: 2020, detailUrl: '/a', region: '' },
          { id: 'd2', detailUrl: '/b-no-title' },
        ]
      }
      if (params.rule.id === 'r2') {
        return [{ id: 'd1-copy', title: '同名剧', year: 2020, detailUrl: '/c', region: '美国' }]
      }
      throw new Error('规则已失效')
    }
    const rules = [rule('r1'), rule('r2'), rule('r3')]
    const result = await search('同名剧', rules)
    assert.equal(result.length, 2)
    assert.equal(result[0].title, '同名剧')
    assert.equal(result[0].region, '美国')
    assert.equal(result[0].sourceCount, 2)
    assert.equal(result[0].sources.length, 2)
    assert.equal(result[1].detailUrl, '/b-no-title')
    assert.equal(result.failedRules, 1)
    assert.equal(result.allFailed, false)
    assert.match(result.warnings[0], /规则「规则r3」解析失败/)
  })

  it('全部规则失败时整体失败标记为真并保留中文错误', async () => {
    apiClient.getData = async () => { throw new Error('无法连接本地服务') }
    const result = await search('剧名', [rule('r1'), rule('r2')])
    assert.equal(result.length, 0)
    assert.equal(result.allFailed, true)
    assert.equal(result.failedRules, 2)
    assert.equal(result.warnings.length, 2)
  })

  it('无标题结果按 id 区分，不会被合并成一张卡', async () => {
    apiClient.getData = async (path, params) => (
      params.rule.id === 'r1'
        ? [{ id: 'd1', detailUrl: '/a' }]
        : [{ id: 'd2', detailUrl: '/b' }]
    )
    const result = await search('关键词', [rule('r1'), rule('r2')])
    assert.equal(result.length, 2)
  })
})

describe('搜索缓存容错', () => {
  it('无合法 id 的结果不写入缓存，也不覆盖其它剧', async () => {
    apiClient.getData = async (path, params) => (
      params.rule.id === 'r1'
        ? [
            { id: 'd1', title: '正常剧', detailUrl: '/a' },
            { title: '无 id 剧', detailUrl: '/b' },
            { id: '', title: '空 id 剧', detailUrl: '/c' },
          ]
        : []
    )
    await search('关键词', [rule('r1')])
    const cache = readCache()
    assert.equal(Object.prototype.hasOwnProperty.call(cache, 'd1'), true)
    assert.equal(Object.prototype.hasOwnProperty.call(cache, 'undefined'), false)
    assert.equal(Object.prototype.hasOwnProperty.call(cache, ''), false)
  })

  it('危险键名一律拒绝，不能篡改缓存对象原型', async () => {
    apiClient.getData = async () => [
      { id: '__proto__', title: '坏数据', detailUrl: '/x' },
      { id: 'constructor', title: '坏数据2', detailUrl: '/y' },
    ]
    await search('关键词', [rule('r1')])
    const cache = readCache()
    assert.equal(Object.prototype.hasOwnProperty.call(cache, '__proto__'), false)
    assert.equal(Object.prototype.hasOwnProperty.call(cache, 'constructor'), false)
    assert.equal({}.hacked, undefined)
    for (const bad of [null, undefined, '', '__proto__', 'constructor', 'undefined']) {
      assert.equal(getCachedDrama(bad), null)
      assert.equal(getCachedRule(bad), null)
      assert.deepEqual(getCachedRules(bad), [])
      assert.equal(getCachedSourceDetail(bad, 'r1'), null)
      assert.equal(rememberDetail({ id: bad, seasons: [] }), false)
      assert.equal(rememberSourceDetail(bad, 'r1', []), false)
    }
  })

  it('详情与来源结构可回填读取，缺缓存时静默跳过', async () => {
    apiClient.getData = async () => [{ id: 'd1', title: '剧名', detailUrl: '/a' }]
    await search('关键词', [rule('r1'), rule('r2')])
    const seasons = [{ index: 1, episodes: [] }]
    assert.equal(rememberDetail({ id: 'd1', seasons }), true)
    assert.equal(rememberDetail({ id: '不存在', seasons }), false)
    assert.equal(rememberSourceDetail('d1', 'r1', seasons), true)
    assert.deepEqual(getCachedDrama('d1').seasons, seasons)
    assert.deepEqual(getCachedRules('d1').map((item) => item.id), ['r1', 'r2'])
    assert.deepEqual(getCachedSourceDetail('d1', 'r1').seasons, seasons)
    assert.equal(getCachedSourceDetail('d1', 'r3'), null)
  })
})

describe('搜索缓存容错', () => {
  it('写坏的规则缓存不会把字符串或 null 交给详情页', () => {
    store.set(CACHE_KEY, JSON.stringify({
      d1: {
        drama: { id: 'd1', title: '剧名' },
        rule: '坏规则',
        rules: [null, '坏规则', 42, { id: 'r2', name: '可用规则' }],
      },
      d2: { drama: { id: 'd2' }, rule: null, rules: [null, { name: '缺少 id' }] },
    }))
    assert.equal(getCachedRule('d1'), null)
    assert.deepEqual(getCachedRules('d1').map((item) => item.id), ['r2'])
    assert.deepEqual(getCachedRules('d2'), [])
  })
})

describe('resolvePlayUrl 安全边界', () => {
  it('集内直链直接返回规范化地址，不安全地址拒绝', async () => {
    const safe = await resolvePlayUrl({ playUrl: 'https://Example.com:443/video.mp4' }, null)
    assert.equal(safe, 'https://example.com/video.mp4')
    await assert.rejects(
      resolvePlayUrl({ playUrl: 'http://127.0.0.1/video.mp4' }, null),
      /播放地址不符合安全要求/,
    )
    await assert.rejects(
      resolvePlayUrl({ playUrl: 'file:///C:/video.mp4' }, null),
      /播放地址不符合安全要求/,
    )
  })

  it('缺失集 / 规则 / 解析结果都给中文提示', async () => {
    await assert.rejects(resolvePlayUrl(null, null), /没有找到这一集/)
    await assert.rejects(resolvePlayUrl({ detailUrl: '/ep' }, null), /没有找到对应的规则/)
    apiClient.getData = async () => ''
    await assert.rejects(resolvePlayUrl({ detailUrl: '/ep' }, rule('r1')), /没有找到可播放的视频地址/)
  })
})
