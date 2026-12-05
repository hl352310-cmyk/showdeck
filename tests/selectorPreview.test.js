import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  PreviewError,
  splitExpression,
  validateSelectorExpression,
  extractSearch,
  extractDetail,
  extractPlay,
  runPreview,
  MAX_PREVIEW_ROWS,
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

/** 构造只够预览逻辑使用的最小 DOM 树，不加载外部资源、不发请求。 */
function textNode(value) {
  return { nodeType: 3, nodeValue: value }
}

function matchesSimple(node, selector) {
  if (!node || node.nodeType === 3) {
    return false
  }
  if (selector.startsWith('.')) {
    return String(node.attrs.class || '').split(/\s+/).includes(selector.slice(1))
  }
  return node.tag === selector
}

function element(tag, attrs = {}, children = [], ownText = '') {
  const childNodes = [textNode(ownText), ...children]
  return {
    tag,
    attrs,
    childNodes,
    get textContent() {
      return childNodes.map((child) => (child.nodeType === 3 ? child.nodeValue : child.textContent)).join('')
    },
    getAttribute: (name) => (Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null),
    matches: (selector) => matchesSimple({ tag, attrs }, selector),
    querySelectorAll: (selector) => {
      const found = []
      const walk = (parent) => {
        parent.childNodes.forEach((child) => {
          if (matchesSimple(child, selector)) {
            found.push(child)
          }
          if (child.childNodes) {
            walk(child)
          }
        })
      }
      walk({ childNodes })
      return found
    },
  }
}

function installTree(body) {
  globalThis.DOMParser = class {
    parseFromString() {
      return { body, documentElement: body, querySelectorAll: body.querySelectorAll }
    }
  }
}

describe('选择器预览的详情与播放分支', () => {
  it('搜索相对链接按站点地址补全，并跳过重复链接', () => {
    const body = element('body', {}, [
      element('div', { class: 'item' }, [
        element('h3', {}, [], '老友记'),
        element('a', { href: '/detail/1' }, [], '详情'),
      ]),
      element('div', { class: 'item' }, [
        element('h3', {}, [], '老友记 重复'),
        element('a', { href: '/detail/1' }, [], '详情'),
      ]),
      element('div', { class: 'item' }, [
        element('h3', {}, [], '另一部剧'),
        element('a', { href: 'https://site.example/detail/2' }, [], '详情'),
      ]),
    ])
    installTree(body)
    const result = extractSearch('<html/>', {
      list: '.item', title: 'h3@text', link: 'a@href', cover: 'img@src', year: 'small@text',
    }, 'https://site.example/dir/page.html')
    assert.match(result.notice, /已跳过 1 条重复链接的结果/)
    assert.deepEqual(result.rows.map((row) => row.title), ['老友记', '另一部剧'])
    assert.equal(result.rows[0].link, 'https://site.example/detail/1')
    assert.equal(result.rows[0].cover, '')
  })

  it('详情选择器按季展开，并按标签文字兜底分集标题', () => {
    const body = element('body', {}, [
      element('section', { class: 'season' }, [
        element('h2', {}, [], '第 1 季'),
        element('li', { class: 'ep' }, [element('a', { href: '/e/1' })], '第一集'),
      ]),
      element('section', { class: 'season' }, [
        element('h2', {}, [], '第 2 季'),
        element('li', { class: 'ep' }, [element('a', { href: '/e/2' })], ''),
      ]),
    ])
    installTree(body)
    const selectors = {
      seasons: '.season', seasonTitle: 'h2@text', episodes: '.ep',
      episodeTitle: 'span@text', episodeLink: 'a@href',
    }
    const result = runPreview('detail', '<html/>', selectors, 'https://site.example/')
    assert.equal(result.notice, '')
    assert.deepEqual(result.rows, [
      { season: '第 1 季', episode: 1, episodeTitle: '第一集', episodeLink: 'https://site.example/e/1' },
      { season: '第 2 季', episode: 1, episodeTitle: '第 1 集', episodeLink: 'https://site.example/e/2' },
    ])
  })

  it('没有季标签时按单季解析，找不到分集给中文提示', () => {
    const body = element('body', {}, [
      element('li', { class: 'ep' }, [], '第一集'),
    ])
    installTree(body)
    const result = extractDetail('<html/>', { episodes: '.ep' }, 'https://site.example/')
    assert.deepEqual(result.rows, [{
      season: '第 1 季', episode: 1, episodeTitle: '第一集', episodeLink: '',
    }])
    assert.match(result.notice, /1 集没有分集链接/)
    const empty = extractDetail('<html/>', { episodes: '.missing' })
    assert.deepEqual(empty.rows, [])
    assert.match(empty.notice, /分集/)
  })

  it('部分分集缺链接时保留条目并说明数量', () => {
    const body = element('body', {}, [
      element('li', { class: 'ep' }, [element('a', { href: '/e/1' }, [], '第一集')]),
      element('li', { class: 'ep' }, [], '第二集'),
      element('li', { class: 'ep' }, [], '第三集'),
    ])
    installTree(body)
    const result = extractDetail('<html/>', {
      episodes: '.ep', episodeTitle: 'a@text', episodeLink: 'a@href',
    }, 'https://site.example/')
    assert.equal(result.rows.length, 3)
    assert.match(result.notice, /2 集没有分集链接/)
  })

  it('分集链接重复时只展示一次并说明跳过数量', () => {
    const body = element('body', {}, [
      element('li', { class: 'ep' }, [element('a', { href: '/e/1' }, [], '第一集')]),
      element('li', { class: 'ep' }, [element('a', { href: '/e/1' }, [], '重复的第一集')]),
      element('li', { class: 'ep' }, [element('a', { href: '/e/2' }, [], '第二集')]),
    ])
    installTree(body)
    const result = extractDetail('<html/>', {
      episodes: '.ep', episodeTitle: 'a@text', episodeLink: 'a@href',
    }, 'https://site.example/')
    assert.equal(result.rows.length, 2)
    assert.deepEqual(result.rows.map((row) => row.episodeTitle), ['第一集', '第二集'])
    assert.match(result.notice, /已跳过 1 条重复分集链接/)
  })

  it('播放地址支持相对地址与 data:video，其他协议给中文提示', () => {
    const video = element('video', { src: '/v/a.mp4' })
    installTree(element('body', {}, [video]))
    const selectors = { videoSrc: 'video@src' }
    assert.deepEqual(runPreview('play', '<html/>', selectors, 'https://site.example/dir/'), {
      rows: [{ videoSrc: 'https://site.example/v/a.mp4' }], notice: '',
    })
    video.attrs.src = 'data:video/mp4;base64,AAAA'
    assert.equal(extractPlay('<html/>', selectors).rows[0].videoSrc, 'data:video/mp4;base64,AAAA')
    video.attrs.src = 'javascript:alert(1)'
    const rejected = extractPlay('<html/>', selectors)
    assert.deepEqual(rejected.rows, [])
    assert.match(rejected.notice, /播放地址/)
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

  it('缺少剧名与重复链接分别给出中文跳过说明', () => {
    const body = element('body', {}, [
      element('div', { class: 'item' }, [element('a', { href: '/detail/1' }, [], '详情')]),
      element('div', { class: 'item' }, [
        element('h3', {}, [], '老友记'),
        element('a', { href: '/detail/1' }, [], '详情'),
      ]),
      element('div', { class: 'item' }, [
        element('h3', {}, [], '老友记 另一个入口'),
        element('a', { href: '/detail/1' }, [], '详情'),
      ]),
      element('div', { class: 'item' }, [
        element('h3', {}, [], '另一部剧'),
        element('a', { href: '/detail/2' }, [], '详情'),
      ]),
    ])
    installTree(body)
    const result = extractSearch('<html/>', {
      list: '.item', title: 'h3@text', link: 'a@href',
    }, 'https://site.example/')
    assert.deepEqual(result.rows.map((row) => row.title), ['老友记', '另一部剧'])
    assert.match(result.notice, /已跳过 1 条缺少剧名或详情链接的结果/)
    assert.match(result.notice, /已跳过 1 条重复链接的结果/)
  })

  it('搜索结果超过 200 条时只渲染前 200 条并给中文说明', () => {
    const count = MAX_PREVIEW_ROWS + 5
    const children = Array.from({ length: count }, (_, index) => element('div', { class: 'item' }, [
      element('h3', {}, [], `剧名${index}`),
      element('a', { href: `/detail/${index}` }, [], '详情'),
    ]))
    installTree(element('body', {}, children))
    const result = extractSearch('<html/>', {
      list: '.item', title: 'h3@text', link: 'a@href',
    }, 'https://site.example/')
    assert.equal(result.rows.length, MAX_PREVIEW_ROWS)
    assert.match(result.notice, /只展示前 200 条/)
    assert.match(result.notice, /共 205 条/)
  })

  it('详情分集超过 200 条时只渲染前 200 条并给中文说明', () => {
    const count = MAX_PREVIEW_ROWS + 5
    const children = Array.from({ length: count }, (_, index) => element('li', { class: 'ep' }, [
      element('a', { href: `/e/${index}` }, [], `第${index + 1}集`),
    ]))
    installTree(element('body', {}, children))
    const result = extractDetail('<html/>', {
      episodes: '.ep', episodeTitle: 'a@text', episodeLink: 'a@href',
    }, 'https://site.example/')
    assert.equal(result.rows.length, MAX_PREVIEW_ROWS)
    assert.match(result.notice, /只展示前 200 条/)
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
