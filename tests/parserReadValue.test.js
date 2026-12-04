import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { load } from 'cheerio'
import { ParserError, readValue } from '../server/parser.js'

const BASE_URL = 'https://example.com/list/index.html'

/** 加载一段固定 HTML，返回 cheerio 实例与指定节点，全部离线。 */
function makeScope(html, selector) {
  const $ = load(html)
  return { $, scope: $(selector).first()[0] }
}

describe('readValue 的 text 表达式', () => {
  it('有直属文本时只取直属文本，不吞子元素文字', () => {
    const { $, scope } = makeScope(
      '<div id="item">剧名文字<span class="ep">第1集 第2集</span></div>',
      '#item',
    )
    assert.equal(readValue($, scope, 'text'), '剧名文字')
  })

  it('直属文本为空时退回完整文本（含子元素）', () => {
    const { $, scope } = makeScope(
      '<div id="item"><span class="title">标题在子标签</span><em>补充</em></div>',
      '#item',
    )
    assert.equal(readValue($, scope, 'text'), '标题在子标签补充')
  })

  it('直属文本为纯空白时也退回完整文本并压掉多余空白', () => {
    const { $, scope } = makeScope(
      '<div id="item">   \n  <span>子标签文字</span>  </div>',
      '#item',
    )
    assert.equal(readValue($, scope, 'text'), '子标签文字')
  })
})

describe('readValue 的自身取值表达式', () => {
  it(':self 取 scope 节点自身的完整文本', () => {
    const { $, scope } = makeScope('<div id="item">剧名<span>分集</span></div>', '#item')
    assert.equal(readValue($, scope, ':self'), '剧名分集')
  })

  it('* 取 scope 节点自身的完整文本', () => {
    const { $, scope } = makeScope('<div id="item">剧名<span>分集</span></div>', '#item')
    assert.equal(readValue($, scope, '*'), '剧名分集')
  })

  it('没有 scope 时退到 body 节点取值', () => {
    const $ = load('<html><body><p>整页文本</p></body></html>')
    assert.equal(readValue($, null, ':self'), '整页文本')
  })
})

describe('readValue 的空表达式', () => {
  it('空串、纯空白与非字符串表达式返回空串且不抛错', () => {
    const { $, scope } = makeScope('<div id="item">剧名</div>', '#item')
    assert.equal(readValue($, scope, ''), '')
    assert.equal(readValue($, scope, '   '), '')
    assert.equal(readValue($, scope, '\t\n'), '')
    assert.equal(readValue($, scope, null), '')
    assert.equal(readValue($, scope, undefined), '')
    assert.equal(readValue($, scope, 123), '')
    assert.equal(readValue($, scope, {}), '')
    assert.equal(readValue($, scope, []), '')
  })
})

describe('readValue 的属性表达式', () => {
  it('@href 相对地址按 baseUrl 补全为绝对地址', () => {
    const $ = load('<a class="link" href="/detail/1.html">详情</a>')
    assert.equal(readValue($, null, 'a@href', BASE_URL), 'https://example.com/detail/1.html')
    assert.equal(
      readValue($, null, 'a@href', 'https://example.com/list/index.html'),
      'https://example.com/detail/1.html',
    )
  })

  it('@class 等非 URL 属性不做地址补全', () => {
    const $ = load('<div class="alpha beta">内容</div>')
    assert.equal(readValue($, null, 'div@class', BASE_URL), 'alpha beta')
  })

  it('属性不存在时返回空串', () => {
    const $ = load('<a id="plain">没有链接</a><img id="img" />')
    assert.equal(readValue($, null, 'a@href', BASE_URL), '')
    assert.equal(readValue($, null, '#img@src', BASE_URL), '')
  })

  it('节点不存在时返回空串', () => {
    const $ = load('<div id="item">剧名</div>')
    assert.equal(readValue($, null, '.not-exist'), '')
    assert.equal(readValue($, null, '.not-exist@href', BASE_URL), '')
  })
})

describe('readValue 的错误与开关分支', () => {
  it('非法 CSS 选择器抛中文 ParserError', () => {
    const $ = load('<div class="item">内容</div>')
    for (const selector of ['[[', 'div:bad(']) {
      assert.throws(
        () => readValue($, null, selector, BASE_URL),
        (error) =>
          error instanceof ParserError && error.message.includes('选择器写法不正确'),
      )
    }
  })

  it('allowData 开启时放行 data:video 直链，关闭时返回空串', () => {
    const $ = load('<video id="v" src="data:video/mp4;base64,AAAA"></video>')
    assert.equal(readValue($, null, 'video@src', BASE_URL, false), '')
    assert.equal(
      readValue($, null, 'video@src', BASE_URL, true),
      'data:video/mp4;base64,AAAA',
    )
  })

  it('allowData 不放行非视频的 data: 地址', () => {
    const $ = load('<video id="v" src="data:text/html,<b>x</b>"></video>')
    assert.equal(readValue($, null, 'video@src', BASE_URL, true), '')
  })
})
