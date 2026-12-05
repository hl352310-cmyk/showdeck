import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import storage, { fullKey, get, set, remove } from '../src/services/storage.js'

const originalWindow = globalThis.window
const originalWarn = console.warn
const CHINESE = /[\u4e00-\u9fff]/

let map
let warnCalls

/** 内存版 localStorage：可注入抛错的 getItem / setItem / removeItem。 */
function installStorage(overrides = {}) {
  map = new Map()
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
  warnCalls = []
  console.warn = (...args) => warnCalls.push(args.join(' '))
})

afterEach(() => {
  console.warn = originalWarn
  if (originalWindow === undefined) {
    delete globalThis.window
  } else {
    globalThis.window = originalWindow
  }
})

describe('fullKey', () => {
  it('统一补 drama_hub: 前缀，已有前缀不会重复添加', () => {
    assert.equal(fullKey('rules'), 'drama_hub:rules')
    assert.equal(fullKey('drama_hub:rules'), 'drama_hub:rules')
    assert.equal(fullKey('subtitle:d1:1:1'), 'drama_hub:subtitle:d1:1:1')
  })

  it('空键与非法键抛出中文提示', () => {
    for (const key of ['', '   ', null, 123]) {
      assert.throws(() => fullKey(key), CHINESE)
    }
  })
})

describe('本地读写与损坏数据降级', () => {
  it('读写 JSON 值，false 与 0 不会被误判为缺失', () => {
    installStorage()
    assert.equal(set('flag', false), true)
    assert.equal(set('count', 0), true)
    assert.equal(get('flag', true), false)
    assert.equal(get('count', 9), 0)
    assert.equal(map.get('drama_hub:flag'), 'false')
  })

  it('读取不存在或显式 null 的键时返回默认值', () => {
    installStorage()
    assert.equal(get('missing', '默认值'), '默认值')
    set('empty', null)
    assert.equal(get('empty', '默认值'), null)
  })

  it('内容损坏时清掉坏键并返回默认值，中文警告不中断主流程', () => {
    installStorage()
    map.set('drama_hub:broken', '{not json')
    assert.deepEqual(get('broken', []), [])
    assert.equal(map.has('drama_hub:broken'), false)
    assert.ok(warnCalls.some((text) => text.includes('本地数据读取失败') && CHINESE.test(text)))
  })

  it('坏键清不掉时也照常返回默认值', () => {
    installStorage({ removeItem: () => { throw new Error('denied') } })
    map.set('drama_hub:broken', '{not json')
    assert.equal(get('broken', 7), 7)
  })

  it('undefined 按 null 落盘，循环引用与超额写入安静失败', () => {
    installStorage()
    assert.equal(set('empty', undefined), true)
    assert.equal(map.get('drama_hub:empty'), 'null')

    const circular = {}
    circular.self = circular
    assert.equal(set('circular', circular), false)
    assert.equal(map.has('drama_hub:circular'), false)

    installStorage({ setItem: () => { const error = new Error('quota'); error.name = 'QuotaExceededError'; throw error } })
    assert.equal(set('large', 'x'.repeat(10)), false)
    assert.ok(warnCalls.some((text) => text.includes('本地数据保存失败')))
  })

  it('删除失败时返回 false 且给出中文警告', () => {
    installStorage({ removeItem: () => { throw new Error('denied') } })
    assert.equal(remove('rules'), false)
    assert.ok(warnCalls.some((text) => text.includes('本地数据删除失败')))
  })

  it('正常删除返回 true，删除不存在的键不报错', () => {
    installStorage()
    set('rules', ['a'])
    assert.equal(remove('rules'), true)
    assert.equal(map.has('drama_hub:rules'), false)
    assert.equal(remove('rules'), true)
  })
})

describe('非法存储键容错', () => {
  it('空键与非字符串键在读写删入口安静降级，不抛给页面', () => {
    installStorage()
    for (const key of ['', '   ', null, undefined, 123, {}]) {
      assert.equal(get(key, '默认值'), '默认值')
      assert.equal(set(key, 1), false)
      assert.equal(remove(key), false)
    }
    assert.equal(map.size, 0)
  })
})

describe('无浏览器环境与隐私模式降级', () => {
  it('没有 window 时全部安静降级，不写盘不抛错', () => {
    delete globalThis.window
    assert.equal(get('rules', 'fallback'), 'fallback')
    assert.equal(set('rules', []), false)
    assert.equal(remove('rules'), false)
    assert.equal(warnCalls.length, 0)
  })

  it('访问 localStorage 直接抛错时同样降级', () => {
    globalThis.window = {}
    Object.defineProperty(globalThis.window, 'localStorage', {
      get() { throw new Error('blocked by privacy mode') },
      configurable: true,
    })
    assert.equal(get('rules', 1), 1)
    assert.equal(set('rules', []), false)
    assert.equal(remove('rules'), false)
    assert.equal(warnCalls.length, 0)
  })
})

describe('默认导出', () => {
  it('提供一致的 get / set / remove 接口', () => {
    installStorage()
    assert.deepEqual(Object.keys(storage).sort(), ['get', 'remove', 'set'])
    assert.equal(storage.set('k', 1), true)
    assert.equal(storage.get('k'), 1)
    assert.equal(storage.remove('k'), true)
  })
})
