import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  readScroll,
  writeScroll,
  readSearchState,
  writeSearchState,
  clearSearchState,
  pageLabel,
} from '../src/utils/navigationState.js'

const originalWindow = globalThis.window
let map
let failing

beforeEach(() => {
  map = new Map()
  failing = false
  globalThis.window = {
    sessionStorage: {
      getItem: (key) => {
        if (failing) throw new Error('denied')
        return map.has(key) ? map.get(key) : null
      },
      setItem: (key, value) => {
        if (failing) throw new Error('denied')
        map.set(key, String(value))
      },
      removeItem: (key) => {
        if (failing) throw new Error('denied')
        map.delete(key)
      },
    },
  }
})

afterEach(() => {
  if (originalWindow === undefined) {
    delete globalThis.window
  } else {
    globalThis.window = originalWindow
  }
})

describe('路由滚动位置', () => {
  it('没有记录或数据异常时返回 null', () => {
    assert.equal(readScroll('/'), null)
    map.set('drama_hub:nav:scroll:/', 'abc')
    assert.equal(readScroll('/'), null)
    map.set('drama_hub:nav:scroll:/', '-12')
    assert.equal(readScroll('/'), null)
  })

  it('按路径分别保存整数位置，后退时各自恢复', () => {
    writeScroll('/', 120.9)
    writeScroll('/rules', 45)
    assert.equal(readScroll('/'), 120)
    assert.equal(readScroll('/rules'), 45)
    assert.equal(readScroll('/settings'), null)
  })

  it('非法位置不写入；存储不可用时静默降级', () => {
    writeScroll('/', Number.NaN)
    writeScroll('/', -1)
    assert.equal(readScroll('/'), null)
    failing = true
    assert.equal(readScroll('/'), null)
    assert.doesNotThrow(() => writeScroll('/', 30))
  })
})

describe('首页搜索状态', () => {
  it('缺失、损坏、数组与非对象数据都回退空对象', () => {
    assert.deepEqual(readSearchState(), {})
    map.set('drama_hub:nav:search', '{bad')
    assert.deepEqual(readSearchState(), {})
    map.set('drama_hub:nav:search', '[]')
    assert.deepEqual(readSearchState(), {})
    map.set('drama_hub:nav:search', '"oops"')
    assert.deepEqual(readSearchState(), {})
    map.set('drama_hub:nav:search', 'null')
    assert.deepEqual(readSearchState(), {})
  })

  it('正常对象原样保存，可清空；空值按空对象落盘', () => {
    const state = { query: '剧名', results: [{ id: 'd1' }], scrollY: 80 }
    writeSearchState(state)
    assert.deepEqual(readSearchState(), state)
    clearSearchState()
    assert.deepEqual(readSearchState(), {})
    writeSearchState(null)
    assert.deepEqual(readSearchState(), {})
  })

  it('隐私模式下读写与清空都不抛异常', () => {
    failing = true
    assert.deepEqual(readSearchState(), {})
    assert.doesNotThrow(() => writeSearchState({ query: 'x' }))
    assert.doesNotThrow(() => clearSearchState())
  })
})

describe('切页读屏名称', () => {
  it('规则编辑器与规则仓库不再被误报成规则页', () => {
    assert.equal(pageLabel('/'), '首页')
    assert.equal(pageLabel('/calendar'), '日程页')
    assert.equal(pageLabel('/rules'), '规则页')
    assert.equal(pageLabel('/rules/market'), '规则仓库页')
    assert.equal(pageLabel('/rules/editor'), '规则编辑器页')
    assert.equal(pageLabel('/settings'), '设置页')
    assert.equal(pageLabel('/detail/d1'), '详情页')
    assert.equal(pageLabel('/play/d1/1/2'), '播放页')
    assert.equal(pageLabel('/unknown'), '页面')
  })

  it('非字符串路径回退为通用页面名，不抛异常打断播报', () => {
    for (const raw of [undefined, null, 42, {}, [], '/rules?x=1']) {
      assert.doesNotThrow(() => pageLabel(raw))
      assert.equal(typeof pageLabel(raw), 'string')
    }
    assert.equal(pageLabel(undefined), '页面')
    assert.equal(pageLabel('/rules?x=1'), '规则页')
  })
})
