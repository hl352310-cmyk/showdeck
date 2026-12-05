import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  PreviewError,
  splitExpression,
  validateSelectorExpression,
  extractSearch,
} from '../src/utils/selectorPreview.js'

const originalWindow = globalThis.window
const originalDocument = globalThis.document
const originalDomParser = globalThis.DOMParser

/** 足够预览逻辑使用的最小 DOM 桩：不发网络请求、不注入页面。 */
function installDom({ badSelector = false } = {}) {
  const body = {
    querySelectorAll: () => [],
    matches: () => false,
    childNodes: [],
    textContent: '示例标题',
    getAttribute: () => null,
  }
  globalThis.DOMParser = class {
    parseFromString() {
      return { body, documentElement: body, querySelectorAll: () => [] }
    }
  }
  globalThis.document = {
    createElement: () => ({
      querySelector: (selector) => {
        if (badSelector && selector.includes('[') && !selector.includes(']')) {
          throw new Error('invalid selector')
        }
        return null
      },
    }),
  }
  globalThis.window = {}
}

beforeEach(() => installDom())

afterEach(() => {
  for (const [key, value] of [['window', originalWindow], ['document', originalDocument], ['DOMParser', originalDomParser]]) {
    if (value === undefined) {
      delete globalThis[key]
    } else {
      globalThis[key] = value
    }
  }
})

describe('选择器表达式拆分与校验', () => {
  it('正确拆分 CSS 选择器与属性', () => {
    assert.deepEqual(splitExpression('  a.result@href '), { css: 'a.result', attr: 'href' })
    assert.deepEqual(splitExpression('h3@text'), { css: 'h3', attr: 'text' })
    assert.deepEqual(splitExpression('.item'), { css: '.item', attr: '' })
  })

  it('属性名非法时整段按 CSS 选择器处理', () => {
    assert.deepEqual(splitExpression('a@not-valid!'), { css: 'a@not-valid!', attr: '' })
  })

  it('合法的特殊写法直接放行', () => {
    for (const expression of ['text', ':self', '*', '']) {
      assert.equal(validateSelectorExpression(expression), true)
    }
  })

  it('非法 CSS 选择器给中文提示', () => {
    installDom({ badSelector: true })
    assert.throws(
      () => validateSelectorExpression('.item[', '列表项'),
      (error) => error instanceof PreviewError && /列表项/.test(error.message) && /[\u4e00-\u9fff]/.test(error.message),
    )
  })
})

describe('搜索预览的边界', () => {
  it('列表项写 :self 时不再抛英文异常，而是给出中文结果说明', () => {
    const result = extractSearch('<div>示例</div>', {
      list: ':self',
      title: 'h3',
      link: 'a@href',
    })
    assert.deepEqual(result.rows, [])
    assert.match(result.notice, /剧名|详情链接/)
  })

  it('选择器运行时报错时统一转成中文预览错误', () => {
    globalThis.DOMParser = class {
      parseFromString() {
        const body = { querySelectorAll: () => { throw new Error('boom') } }
        return { body, documentElement: body }
      }
    }
    assert.throws(
      () => extractSearch('<div>示例</div>', { list: '.item', title: 'h3', link: 'a@href' }),
      (error) => error instanceof PreviewError && /列表项/.test(error.message) && /[\u4e00-\u9fff]/.test(error.message),
    )
  })
})
