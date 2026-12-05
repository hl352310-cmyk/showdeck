import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  sanitizeFileName,
  toExportRule,
  toExportJson,
  buildExport,
  readFileText,
} from '../src/services/ruleShareService.js'

describe('readFileText', () => {
  it('正常读取文本文件并保留原文', async () => {
    const file = { size: 20, text: async () => '{"name":"规则"}' }
    assert.equal(await readFileText(file), '{"name":"规则"}')
  })

  it('size 被写成字符串或超大时提前拦截', async () => {
    let called = false
    const file = { size: '3000000', text: async () => { called = true; return 'x' } }
    await assert.rejects(() => readFileText(file), /文件超过 2 MB/)
    assert.equal(called, false)
    assert.equal(file.size, '3000000')
  })

  it('size 缺失或造假时按实际文本长度拦截', async () => {
    const big = 'x'.repeat(2 * 1024 * 1024 + 1)
    await assert.rejects(
      () => readFileText({ text: async () => big }),
      /文件内容超过 2 MB/,
    )
    await assert.rejects(
      () => readFileText({ size: 1, text: async () => big }),
      /文件内容超过 2 MB/,
    )
  })

  it('没有选择文件时给出中文提示', async () => {
    await assert.rejects(() => readFileText(null), /没有选择文件/)
  })
})

/** 构造一条带内部字段与扩展字段的规则。 */
function makeRule() {
  return {
    id: 'rule-1',
    name: '示例规则',
    siteUrl: 'https://example.com',
    enabled: false,
    source: 'repo:https://example.com/index.json',
    createdAt: '2024-01-01T00:00:00.000Z',
    version: '1.2.3',
    description: '不应导出的描述',
    localPath: 'C:\\secret',
    selectors: {
      search: {
        urlTemplate: '/search?q={keyword}',
        list: '.item',
        title: 'h3',
        link: 'a@href',
        cover: 'img@src',
        year: '.year',
        region: '.region',
        version: '.version',
        secret: '不应导出',
      },
      detail: {
        seasons: '.season',
        seasonTitle: 'h2',
        episodes: '.ep',
        episodeTitle: 'a',
        episodeLink: 'a@href',
        internal: 123,
      },
      play: { videoSrc: 'video@src', debug: true },
      extraGroup: { foo: 'bar' },
    },
  }
}

describe('sanitizeFileName', () => {
  it('移除 Windows / macOS 非法字符与连续空白', () => {
    assert.equal(sanitizeFileName('a/b:c*d?e"f<g>h|i'), 'abcdefghi')
    assert.equal(sanitizeFileName('  规则  名称  '), '规则 名称')
    assert.equal(sanitizeFileName('line\u0000break'), 'linebreak')
  })

  it('限制长度为 60 个字符', () => {
    assert.equal(sanitizeFileName('x'.repeat(100)).length, 60)
    assert.equal(sanitizeFileName('x'.repeat(60)), 'x'.repeat(60))
  })

  it('去掉首尾点与空格，避免 Windows 下载时自动改名或隐藏文件', () => {
    assert.equal(sanitizeFileName('  规则.json  '), '规则.json')
    assert.equal(sanitizeFileName('规则...'), '规则')
    assert.equal(sanitizeFileName('..规则'), '规则')
    assert.equal(sanitizeFileName('...'), '未命名规则')
  })

  it('Windows 保留设备名加前缀，带扩展名也同样处理', () => {
    for (const reserved of ['CON', 'prn', 'AUX', 'nul', 'com1', 'LPT9']) {
      assert.equal(sanitizeFileName(reserved), `_${reserved}`)
      assert.equal(sanitizeFileName(`${reserved}.json`), `_${reserved}.json`)
    }
    assert.equal(sanitizeFileName('com10'), 'com10')
    assert.equal(sanitizeFileName('控制台 CON'), '控制台 CON')
    // Windows 先吃掉点号前的空格，「CON .json」仍是保留设备名。
    assert.equal(sanitizeFileName('CON .json'), '_CON .json')
    assert.equal(sanitizeFileName(' lpt1 .txt '), '_lpt1 .txt')
  })

  it('空值回退为中文默认名', () => {
    assert.equal(sanitizeFileName(''), '未命名规则')
    assert.equal(sanitizeFileName('   '), '未命名规则')
    assert.equal(sanitizeFileName(null), '未命名规则')
    assert.equal(sanitizeFileName(123), '未命名规则')
    assert.equal(sanitizeFileName('///'), '未命名规则')
  })
})

describe('toExportRule', () => {
  it('只保留白名单字段，丢弃 source/createdAt/扩展字段', () => {
    const result = toExportRule(makeRule())
    assert.deepEqual(Object.keys(result), ['id', 'name', 'siteUrl', 'enabled', 'selectors'])
    assert.deepEqual(Object.keys(result.selectors), ['search', 'detail', 'play'])
    assert.equal(result.id, 'rule-1')
    assert.equal(result.name, '示例规则')
    assert.equal(result.siteUrl, 'https://example.com')
    assert.equal(result.enabled, false)
    assert.deepEqual(result.selectors.search, {
      urlTemplate: '/search?q={keyword}',
      list: '.item',
      title: 'h3',
      link: 'a@href',
      cover: 'img@src',
      year: '.year',
      region: '.region',
      version: '.version',
    })
    assert.deepEqual(result.selectors.detail, {
      seasons: '.season',
      seasonTitle: 'h2',
      episodes: '.ep',
      episodeTitle: 'a',
      episodeLink: 'a@href',
    })
    assert.deepEqual(result.selectors.play, { videoSrc: 'video@src' })
    const serialized = JSON.stringify(result)
    for (const leaked of ['source', 'createdAt', 'secret', 'localPath', 'internal', 'debug', 'extraGroup', '1.2.3']) {
      assert.equal(serialized.includes(leaked), false, `不应导出字段或值：${leaked}`)
    }
  })

  it('非字符串选择器字段补空串，缺失字段给默认值', () => {
    const result = toExportRule({
      id: 7,
      enabled: null,
      selectors: { search: { list: 42, title: 'h3' }, detail: [], play: null },
    })
    assert.equal(result.id, '')
    assert.equal(result.name, '未命名规则')
    assert.equal(result.siteUrl, '')
    assert.equal(result.enabled, true)
    assert.equal(result.selectors.search.list, '')
    assert.equal(result.selectors.search.title, 'h3')
    assert.equal(result.selectors.detail.episodes, '')
    assert.equal(result.selectors.play.videoSrc, '')
  })

  it('非法规则对象抛中文错误', () => {
    for (const invalid of [null, undefined, [], 'rule', 42]) {
      assert.throws(() => toExportRule(invalid), /规则内容异常/)
    }
  })
})

describe('toExportJson', () => {
  it('单条与多条规则都输出漂亮格式的白名单 JSON', () => {
    const single = toExportJson(makeRule())
    assert.equal(single, JSON.stringify(toExportRule(makeRule()), null, 2))
    assert.match(single, /\n  "id": "rule-1"/)

    const many = toExportJson([makeRule(), makeRule()])
    const parsed = JSON.parse(many)
    assert.equal(Array.isArray(parsed), true)
    assert.equal(parsed.length, 2)
    assert.deepEqual(parsed[0], toExportRule(makeRule()))
    assert.equal(many.includes('createdAt'), false)
  })

  it('空数组输出 []，非法输入抛错', () => {
    assert.equal(toExportJson([]), '[]')
    assert.throws(() => toExportJson(null), /规则内容异常/)
  })
})

describe('buildExport', () => {
  it('生成经过清洗的文件名与导出内容，不触碰浏览器对象', () => {
    const exported = buildExport([{ ...makeRule(), name: 'a/b:c' }])
    assert.equal(exported.filename, 'drama-hub-rule-abc.json')
    assert.equal(JSON.parse(exported.json).name, 'a/b:c')
  })
})
