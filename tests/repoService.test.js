import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { sourceLabel, parseManifest } from '../src/services/repoService.js'

const REPO_URL = 'https://example.com/repo/index.json'
const SITE_URL = 'https://example.com'

/** 构造一组能通过 validateRule 的选择器（全部占位域名，不含真实站点）。 */
function makeSelectors() {
  return {
    search: {
      urlTemplate: 'https://example.com/search?q={keyword}',
      list: '.result-list',
      title: '.result-title',
      link: 'a.result-link',
    },
    detail: {
      seasons: '.season-list',
      episodes: '.episode-list',
      episodeTitle: '.episode-title',
      episodeLink: 'a.episode-link',
    },
    play: { videoSrc: 'video@src' },
  }
}

/** 构造一条 manifest 规则条目。 */
function makeEntry(overrides = {}) {
  return {
    name: '示例规则',
    version: '1.0.0',
    siteUrl: SITE_URL,
    selectors: makeSelectors(),
    ...overrides,
  }
}

/** 构造 manifest。 */
function makeManifest(rules, overrides = {}) {
  return {
    name: '示例仓库',
    version: '2026-01-01',
    rules: Array.isArray(rules) ? rules : [makeEntry()],
    ...overrides,
  }
}

describe('sourceLabel', () => {
  it('识别 GitHub Raw 与 Gist 来源', () => {
    assert.equal(sourceLabel('https://raw.githubusercontent.com/u/r/main/index.json'), 'GitHub Raw')
    assert.equal(sourceLabel('https://gist.githubusercontent.com/u/abc/raw/index.json'), 'GitHub Gist')
    assert.equal(sourceLabel('https://gist.github.com/u/abc'), 'GitHub Gist')
  })

  it('普通域名返回小写主机名', () => {
    assert.equal(sourceLabel('https://Example.COM/repo/index.json'), 'example.com')
  })

  it('空值或非法地址回退「用户订阅」', () => {
    assert.equal(sourceLabel(''), '用户订阅')
    assert.equal(sourceLabel(null), '用户订阅')
    assert.equal(sourceLabel('不是地址'), '用户订阅')
  })
})

describe('parseManifest', () => {
  let originalWarn

  beforeEach(() => {
    originalWarn = console.warn
    console.warn = () => {}
  })

  afterEach(() => {
    console.warn = originalWarn
  })

  it('正常解析：返回名称 / 版本 / 规则，规则默认停用', () => {
    const parsed = parseManifest(makeManifest([makeEntry({ name: '规则甲' })]), REPO_URL)
    assert.equal(parsed.name, '示例仓库')
    assert.equal(parsed.version, '2026-01-01')
    assert.equal(parsed.url, REPO_URL)
    assert.equal(parsed.rules.length, 1)
    assert.equal(parsed.rules[0].name, '规则甲')
    assert.equal(parsed.rules[0].enabled, false)
    assert.equal(parsed.rules[0].source, `repo:${REPO_URL}`)
    assert.deepEqual(parsed.skipped, [])
    assert.deepEqual(parsed.warnings, [])
    assert.match(parsed.fetchedAt, /^\d{4}-\d{2}-\d{2}T/)
  })

  it('规则 id 稳定：重复解析同一 manifest 得到相同 id', () => {
    const manifest = makeManifest([makeEntry({ name: '规则甲' })])
    const first = parseManifest(manifest, REPO_URL)
    const second = parseManifest(manifest, REPO_URL)
    assert.equal(first.rules[0].id, second.rules[0].id)
    assert.match(first.rules[0].id, /^repo_/)
  })

  it('同一仓库内重复规则生成不同 id 并给出中文提醒', () => {
    const parsed = parseManifest(makeManifest([makeEntry({ name: '同名规则' }), makeEntry({ name: '同名规则' })]), REPO_URL)
    assert.equal(parsed.rules.length, 2)
    assert.notEqual(parsed.rules[0].id, parsed.rules[1].id)
    assert.match(parsed.rules[1].id, /_2$/)
    assert.ok(parsed.warnings.some((text) => /同名同版本规则/.test(text)))
    assert.deepEqual(parsed.skipped, [])
  })

  it('hash 与键顺序无关：字段顺序不同仍视为同一版本', () => {
    const entryA = { version: '1.0.0', name: '规则甲', siteUrl: SITE_URL, selectors: makeSelectors() }
    const entryB = { name: '规则甲', siteUrl: SITE_URL, version: '1.0.0', selectors: makeSelectors() }
    const manifestA = { version: 'v1', name: '仓库', rules: [entryA] }
    const manifestB = { name: '仓库', rules: [entryB], version: 'v1' }
    assert.equal(parseManifest(manifestA, REPO_URL).hash, parseManifest(manifestB, REPO_URL).hash)
  })

  it('坏条目逐个跳过并给出中文原因，不影响合法条目', () => {
    const manifest = makeManifest([
      makeEntry({ name: '合法规则' }),
      { version: '1.0.0', siteUrl: SITE_URL, selectors: makeSelectors() },
      makeEntry({ name: '缺版本', version: '' }),
      makeEntry({ name: '缺站点', siteUrl: '' }),
      makeEntry({ name: '内网站点', siteUrl: 'http://127.0.0.1' }),
      null,
      makeEntry({ name: '坏选择器', selectors: { ...makeSelectors(), search: { list: '.x' } } }),
    ])
    const parsed = parseManifest(manifest, REPO_URL)
    assert.equal(parsed.rules.length, 1)
    assert.equal(parsed.rules[0].name, '合法规则')
    assert.equal(parsed.skipped.length, 6)
    parsed.skipped.forEach((reason) => assert.match(reason, /[\u4e00-\u9fa5]/))
    assert.ok(parsed.skipped.some((reason) => /缺少 name/.test(reason)))
    assert.ok(parsed.skipped.some((reason) => /不安全或格式不正确/.test(reason)))
    assert.ok(parsed.skipped.some((reason) => /未通过校验/.test(reason)))
  })

  it('超过 50 条时只保留前 50 条并给出中文警告', () => {
    const rules = Array.from({ length: 51 }, (_, index) => makeEntry({ name: `规则${index}` }))
    const parsed = parseManifest(makeManifest(rules), REPO_URL)
    assert.equal(parsed.rules.length, 50)
    assert.equal(parsed.skipped.length, 0)
    assert.equal(parsed.warnings.length, 1)
    assert.match(parsed.warnings[0], /只展示前 50 条/)
  })

  it('manifest 结构错误时抛中文错误', () => {
    assert.throws(() => parseManifest(null, REPO_URL), /必须是一个 JSON 对象/)
    assert.throws(() => parseManifest([], REPO_URL), /必须是一个 JSON 对象/)
    assert.throws(() => parseManifest(makeManifest(), ''), /缺少仓库地址/)
    assert.throws(() => parseManifest({ version: 'v', rules: [] }, REPO_URL), /缺少 name/)
    assert.throws(() => parseManifest({ name: '仓库', rules: [] }, REPO_URL), /缺少 version/)
    assert.throws(() => parseManifest({ name: '仓库', version: 'v' }, REPO_URL), /缺少 rules/)
  })
})
