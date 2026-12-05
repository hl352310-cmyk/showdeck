import { describe, it, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  createDefaultDanmakuSettings,
  normalizeDanmakuSettings,
  parseKeywords,
  shouldCommitKeywords,
  filterDanmakuItems,
  parseDanmakuJson,
  parseDanmakuXml,
  parseDanmakuText,
  sortAndLimitDanmakuItems,
  fetchSourceItems,
  labelFromUrl,
} from '../src/services/danmakuService.js'

const originalDomParser = globalThis.DOMParser
const originalFetch = globalThis.fetch

/** 仅测试用的极简 XML 节点，不依赖浏览器 DOM 实现。 */
class FakeNode {
  constructor(attributes, text) {
    this.attributes = attributes
    this.textContent = text
  }

  getAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null
  }
}

/** 注入一个只提供 <p> 节点的 DOMParser，让 XML 解析分支可在 node:test 中真实执行。 */
function installDomParser(entries) {
  globalThis.DOMParser = class {
    parseFromString() {
      return {
        getElementsByTagName: (tag) => (tag === 'p' ? entries.map((entry) => new FakeNode(entry.attrs || {}, entry.text || '')) : []),
        querySelector: () => null,
      }
    }
  }
}

afterEach(() => {
  if (originalDomParser === undefined) {
    delete globalThis.DOMParser
  } else {
    globalThis.DOMParser = originalDomParser
  }
  if (originalFetch === undefined) {
    delete globalThis.fetch
  } else {
    globalThis.fetch = originalFetch
  }
})

describe('弹幕设置归一化', () => {
  it('默认关闭，且缺省字段全部补齐', () => {
    const settings = createDefaultDanmakuSettings()
    assert.equal(settings.enabled, false)
    assert.deepEqual(normalizeDanmakuSettings(null), settings)
    assert.deepEqual(normalizeDanmakuSettings([]), settings)
  })

  it('脏数据按上下限收敛，非法主题式取值回退默认值', () => {
    const settings = normalizeDanmakuSettings({
      enabled: 'yes',
      opacity: 9,
      fontSize: 1,
      area: 'middle',
      blockedKeywords: 123,
      maxCount: Infinity,
    })
    assert.equal(settings.enabled, false)
    assert.equal(settings.opacity, 1)
    assert.equal(settings.fontSize, 14)
    assert.equal(settings.area, 'scroll')
    assert.equal(settings.blockedKeywords, '')
    assert.equal(settings.maxCount, 60)
  })
})

describe('屏蔽词提交去重', () => {
  it('值变化才提交，回车后失焦不会重复写入', () => {
    assert.equal(shouldCommitKeywords('剧透，广告', '剧透'), true)
    assert.equal(shouldCommitKeywords('剧透，广告', '剧透，广告'), false)
    assert.equal(shouldCommitKeywords('  剧透，广告  ', '剧透，广告'), false)
  })

  it('空值与脏数据按空字符串比较', () => {
    assert.equal(shouldCommitKeywords('', ''), false)
    assert.equal(shouldCommitKeywords(null, undefined), false)
    assert.equal(shouldCommitKeywords('广告', null), true)
    assert.equal(shouldCommitKeywords('', '广告'), true)
  })
})

describe('屏蔽词过滤', () => {
  it('中英文逗号都可分隔，大小写与空白不影响匹配', () => {
    assert.deepEqual(parseKeywords(' 广告，AD， 剧透 '), ['广告', 'ad', '剧透'])
    assert.deepEqual(parseKeywords('广告，广告, AD，ad'), ['广告', 'ad'])
    const items = [
      { text: '这段广告太长' },
      { text: '刚刚 AD 太多了' },
      { text: '好看' },
    ]
    const filtered = filterDanmakuItems(items, { blockedKeywords: '广告，ad' })
    assert.deepEqual(filtered, [{ text: '好看' }])
  })

  it('没有关键词时原样返回', () => {
    const items = [{ text: '广告' }]
    assert.equal(filterDanmakuItems(items, {}), items)
  })
})

describe('JSON 弹幕解析', () => {
  it('识别 time / t 与 text / content，按秒排序并给出中文结果', () => {
    const result = parseDanmakuJson(JSON.stringify([
      { t: '3.5', content: '第三秒' },
      { time: 1, text: '第一秒', color: '#fff' },
      { time: -1, text: '非法时间' },
    ]))
    assert.equal(result.ok, true)
    assert.deepEqual(result.items.map((item) => item.text), ['第一秒', '第三秒'])
    assert.equal(result.items[0].color, '#fff')
    assert.match(result.message, /已解析 2 条弹幕，忽略 1 条无效弹幕/)
    assert.match(result.message, /[\u4e00-\u9fff]/)
  })

  it('格式错误与非数组结构返回中文提示，不抛错', () => {
    assert.equal(parseDanmakuJson('{').ok, false)
    assert.equal(parseDanmakuJson('{"a":1}').ok, false)
    assert.match(parseDanmakuJson('[]').message, /没有解析出有效弹幕/)
  })

  it('荒唐时间点视为无效条目，不会让弹幕时间变成无穷大', () => {
    const result = parseDanmakuJson(JSON.stringify([
      { time: 3599.99, text: '正常弹幕' },
      { time: 90000, text: '超过一天' },
      { time: '1e308', text: '超大数字' },
      { time: '1e999', text: '无穷大' },
    ]))
    assert.equal(result.ok, true)
    assert.deepEqual(result.items.map((item) => item.time), [3599.99])
    assert.match(result.message, /忽略 3 条无效弹幕/)
  })
})

describe('XML 弹幕解析', () => {
  it('t 属性给出秒数，贪吃蛇式 p 属性作为回退', () => {
    installDomParser([
      { attrs: { t: '2' }, text: '按 t 秒数' },
      { attrs: { p: '5,1,25,16777215,0' }, text: '按 p 秒数' },
    ])
    const result = parseDanmakuXml('<i><p>占位</p></i>')
    assert.equal(result.ok, true)
    assert.deepEqual(result.items.map((item) => [item.time, item.text, item.color]), [
      [2, '按 t 秒数', ''],
      [5, '按 p 秒数', '#ffffff'],
    ])
  })

  it('颜色字段为空 / 非法 / 超范围时不再误标成黑色', () => {
    installDomParser([
      { attrs: { t: '1', p: '1,1,25,,0' }, text: '空颜色' },
      { attrs: { t: '2', p: '2,1,25,-1,0' }, text: '负颜色' },
      { attrs: { t: '3', p: '3,1,25,99999999,0' }, text: '超范围' },
      { attrs: { t: '4', p: '4,1,25,255,0' }, text: '合法颜色' },
    ])
    const result = parseDanmakuXml('<i><p>占位</p></i>')
    assert.equal(result.ok, true)
    assert.deepEqual(result.items.map((item) => item.color), ['', '', '', '#0000ff'])
  })

  it('支持十六进制颜色与独立 color 属性，p[3] 优先', () => {
    installDomParser([
      { attrs: { t: '1', p: '1,1,25,#00ff00,0' }, text: '十六进制' },
      { attrs: { t: '2', color: '#FF0000' }, text: '独立属性' },
      { attrs: { t: '3', p: '3,1,25,255,0', color: '#0000ff' }, text: '优先 p 字段' },
    ])
    const result = parseDanmakuXml('<i><p>占位</p></i>')
    assert.equal(result.ok, true)
    assert.deepEqual(result.items.map((item) => item.color), ['#00ff00', '#ff0000', '#0000ff'])
  })

  it('没有 p 节点时给出中文提示', () => {
    installDomParser([])
    const result = parseDanmakuXml('<i></i>')
    assert.equal(result.ok, false)
    assert.match(result.message, /没有找到/)
  })
})

describe('自动识别格式', () => {
  it('带文件名的解析结果包含名称，空内容给出中文提示', () => {
    installDomParser([{ attrs: { t: '1' }, text: '内容' }])
    assert.match(parseDanmakuText('<i><p t="1">内容</p></i>', 'list.xml').message, /list\.xml/)
    assert.equal(parseDanmakuText('   ').ok, false)
  })

  it('自动识别 JSON 时不丢掉被忽略的坏条目数', () => {
    const result = parseDanmakuText(
      '[{"time":1,"text":"正常"},{"time":"坏数据","text":"无效"}]',
      'list.json',
    )
    assert.equal(result.ok, true)
    assert.equal(result.items.length, 1)
    assert.equal(result.rejected, 1)
    assert.match(result.message, /list\.json/)
    assert.match(result.message, /忽略 1 条无效弹幕/)
  })
})

describe('弹幕排序与限量', () => {
  it('先按时间排序再截断，保留最早的弹幕且不修改原数组', () => {
    const items = [
      { time: 9, text: '较晚' },
      { time: 1, text: '最早' },
      { time: 5, text: '居中' },
    ]
    assert.deepEqual(sortAndLimitDanmakuItems(items, 2).map((item) => item.text), ['最早', '居中'])
    assert.equal(items[0].text, '较晚')
  })

  it('非法输入安静返回空数组', () => {
    assert.deepEqual(sortAndLimitDanmakuItems(null), [])
    assert.deepEqual(sortAndLimitDanmakuItems('x'), [])
  })
})

describe('远程弹幕缓存', () => {
  it('加载失败不缓存，用户重试时可以重新拉取', async () => {
    let calls = 0
    globalThis.fetch = async () => {
      calls += 1
      if (calls === 1) {
        throw new Error('offline')
      }
      return { ok: true, text: async () => '[{"time":1,"text":"恢复成功"}]' }
    }
    const url = 'https://example.com/danmaku/retry-once.xml'
    const failed = await fetchSourceItems(url)
    assert.equal(failed.ok, false)
    assert.match(failed.message, /[\u4e00-\u9fff]/)
    const recovered = await fetchSourceItems(url)
    assert.equal(recovered.ok, true)
    assert.equal(recovered.items[0].text, '恢复成功')
    assert.equal(calls, 2)
  })

  it('加载成功只请求一次，重复读取复用内存缓存', async () => {
    let calls = 0
    globalThis.fetch = async () => {
      calls += 1
      return { ok: true, text: async () => '[{"time":2,"text":"缓存命中"}]' }
    }
    const url = 'https://example.com/danmaku/cache-hit.xml'
    const first = await fetchSourceItems(url)
    const second = await fetchSourceItems(url)
    assert.equal(first.ok, true)
    assert.equal(second.items[0].text, '缓存命中')
    assert.equal(calls, 1)
  })
})

describe('弹幕来源名称', () => {
  it('残缺百分号编码保留原文，不再抛出 URIError 打断来源列表', () => {
    assert.equal(labelFromUrl('https://example.com/d/%E4%B8%AD.xml'), '中.xml')
    assert.equal(labelFromUrl('https://example.com/d/%ZZ.xml'), '%ZZ.xml')
    assert.equal(labelFromUrl('https://example.com/d/%E0%A4%A.xml'), '%E0%A4%A.xml')
    assert.equal(labelFromUrl('https://example.com/d/100%done.xml'), '100%done.xml')
    assert.equal(labelFromUrl('bad-url'), '弹幕地址')
  })
})
