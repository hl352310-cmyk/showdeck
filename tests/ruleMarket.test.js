import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import ruleService from '../src/services/ruleService.js'
import {
  hostnameOf,
  normalizeSite,
  countSelectorGroups,
  findLocalMatch,
  pickMatchingRule,
  buildMarketItems,
  parseSkipped,
  filterMarketItems,
  countMarketStates,
  describeRefreshDisabled,
  describeConfirmDisabled,
  describeMarketEmpty,
  describeMarketSearchHint,
  originText,
  safeLinkHref,
} from '../src/utils/ruleMarket.js'

describe('搜索防抖说明', () => {
  it('区分等待中与可输入状态', () => {
    assert.match(describeMarketSearchHint(true), /正在等待输入结束/)
    assert.match(describeMarketSearchHint(false), /自动筛选规则/)
    assert.match(describeMarketSearchHint(null), /自动筛选规则/)
  })
})

describe('describeMarketEmpty', () => {
  it('按当前筛选给出具体原因与下一步', () => {
    const installed = describeMarketEmpty('installed', '')
    assert.match(installed.title, /还没有已安装/)
    assert.match(installed.description, /默认停用/)
    const updatable = describeMarketEmpty('updatable', '')
    assert.match(updatable.title, /没有可更新/)
    assert.match(updatable.description, /新版本/)
    const all = describeMarketEmpty('all', '')
    assert.match(all.title, /没有符合条件/)
    assert.match(all.description, /不内置规则/)
  })

  it('有关键词时点名关键词，超长输入截断', () => {
    const empty = describeMarketEmpty('installed', '  仙剑  ')
    assert.match(empty.title, /仙剑/)
    assert.equal(empty.title.length < 60, true)
    const long = describeMarketEmpty('all', 'x'.repeat(200))
    assert.equal(long.title.length, 40 + '没有找到与「」匹配的规则'.length)
    assert.match(long.description, /清空筛选/)
  })
})

describe('describeRefreshDisabled', () => {
  it('有订阅且未在刷新时给出空原因，按钮可点', () => {
    assert.equal(describeRefreshDisabled(1, false), '')
    assert.equal(describeRefreshDisabled('3', false), '')
  })

  it('无订阅或刷新中给出中文原因', () => {
    assert.match(describeRefreshDisabled(0, false), /还没有订阅仓库/)
    assert.match(describeRefreshDisabled(0, false), /[\u4e00-\u9fff]/)
    assert.match(describeRefreshDisabled(2, true), /正在刷新仓库/)
  })

  it('脏数据按 0 处理，不会让按钮变成可点', () => {
    assert.match(describeRefreshDisabled(null, false), /还没有订阅仓库/)
    assert.match(describeRefreshDisabled(undefined, false), /还没有订阅仓库/)
  })
})

describe('describeConfirmDisabled', () => {
  it('勾选后才允许确认，未勾选时给中文原因', () => {
    assert.equal(describeConfirmDisabled(false, false), '请先勾选上方的确认项。')
    assert.equal(describeConfirmDisabled(true, false), '')
  })

  it('写入过程中区分安装与更新文案', () => {
    assert.match(describeConfirmDisabled(true, true, false), /正在安装/)
    assert.match(describeConfirmDisabled(true, true, true), /正在更新/)
  })
})

describe('safeLinkHref', () => {
  it('只放行 http(s)，并保留规范化后的地址', () => {
    assert.equal(safeLinkHref('https://Example.com/rules/index.json'), 'https://example.com/rules/index.json')
    assert.equal(safeLinkHref(' http://example.com '), 'http://example.com/')
  })

  it('危险协议与非法地址返回空串，展示层降级为纯文本', () => {
    assert.equal(safeLinkHref('javascript:alert(1)'), '')
    assert.equal(safeLinkHref('data:text/html,<script>alert(1)</script>'), '')
    assert.equal(safeLinkHref('file:///C:/Windows/win.ini'), '')
    assert.equal(safeLinkHref('about:blank'), '')
    assert.equal(safeLinkHref('不是地址'), '')
    assert.equal(safeLinkHref(''), '')
    assert.equal(safeLinkHref(null), '')
  })
})

describe('hostnameOf', () => {
  it('提取小写主机名并去掉端口与路径', () => {
    assert.equal(hostnameOf('https://Example.COM:8443/path?x=1'), 'example.com')
    assert.equal(hostnameOf('  http://EXAMPLE.org  '), 'example.org')
  })

  it('空值与非法地址安全回退', () => {
    assert.equal(hostnameOf(''), '站点地址未提供')
    assert.equal(hostnameOf(null), '站点地址未提供')
    assert.equal(hostnameOf('不是地址'), '不是地址')
  })

  it('超长坏地址截断展示，避免撑破规则卡片', () => {
    const longText = 'x'.repeat(120)
    assert.equal(hostnameOf(longText), `${'x'.repeat(60)}…`)
    assert.equal(hostnameOf(longText).length, 61)
    assert.equal(hostnameOf('a'.repeat(60)), 'a'.repeat(60))
  })
})

describe('normalizeSite', () => {
  it('去掉末尾斜杠、查询串与端口用于匹配', () => {
    assert.equal(normalizeSite('https://Example.COM:8443/a/b/?x=1'), 'https://example.com/a/b')
    assert.equal(normalizeSite('http://example.org/'), 'http://example.org')
    assert.equal(normalizeSite('  https://example.com/a//  '), 'https://example.com/a')
  })

  it('非法地址只做小写与去尾斜杠，空值返回空串', () => {
    assert.equal(normalizeSite('NotAUrl/'), 'notaurl')
    assert.equal(normalizeSite(''), '')
    assert.equal(normalizeSite(undefined), '')
  })
})

describe('countSelectorGroups', () => {
  it('只统计有非空字符串字段的选择器组', () => {
    assert.equal(countSelectorGroups({
      search: { list: '.item', title: '' },
      detail: { episodes: '   ', seasonTitle: '' },
      play: { videoSrc: 'video@src' },
    }), 2)
    assert.equal(countSelectorGroups({ search: { list: '.item' } }), 1)
  })

  it('非法输入返回 0', () => {
    assert.equal(countSelectorGroups({}), 0)
    assert.equal(countSelectorGroups(null), 0)
    assert.equal(countSelectorGroups([]), 0)
    assert.equal(countSelectorGroups({ search: 'not-an-object', detail: [], play: null }), 0)
  })
})

describe('parseSkipped', () => {
  it('解析服务层生成的中文跳过说明', () => {
    const parsed = parseSkipped('第 2 条规则「测试规则」缺少 version（版本），已跳过。', 0)
    assert.equal(parsed.number, 2)
    assert.equal(parsed.name, '测试规则')
    assert.match(parsed.reason, /缺少 version（版本）/)
  })

  it('无规则名时使用序号兜底', () => {
    const parsed = parseSkipped('第 3 条规则不是 JSON 对象，已跳过。', 9)
    assert.equal(parsed.number, 3)
    assert.equal(parsed.name, '第 3 条规则')
    assert.match(parsed.reason, /不是 JSON 对象/)
  })

  it('非标准文案回退为原文与传入序号', () => {
    const parsed = parseSkipped('未知原因', 4)
    assert.deepEqual(parsed, {
      number: 5,
      name: '第 5 条规则',
      reason: '未知原因',
    })
  })
})

/** 构造卡片数据。 */
function makeItem(overrides) {
  return {
    id: 'r1',
    name: '示例规则',
    siteUrl: 'https://example.com',
    siteHost: 'example.com',
    source: '示例仓库',
    author: 'alice',
    repoName: '公开仓库',
    state: 'new',
    ...overrides,
  }
}

describe('filterMarketItems', () => {
  const items = [
    makeItem({ id: 'r1', state: 'installed' }),
    makeItem({ id: 'r2', name: '更新规则', state: 'updatable', siteHost: 'mirror.example.org' }),
    makeItem({ id: 'r3', name: '失效规则', state: 'invalid', reason: '校验失败' }),
  ]

  it('按状态筛选', () => {
    assert.deepEqual(filterMarketItems(items, 'installed', '').map((item) => item.id), ['r1'])
    assert.deepEqual(filterMarketItems(items, 'updatable', '').map((item) => item.id), ['r2'])
    assert.equal(filterMarketItems(items, 'all', '').length, 3)
  })

  it('搜索词命中名称、站点、来源、作者与仓库名且不区分大小写', () => {
    assert.deepEqual(filterMarketItems(items, '', '更新').map((item) => item.id), ['r2'])
    assert.deepEqual(filterMarketItems(items, '', 'MIRROR').map((item) => item.id), ['r2'])
    assert.deepEqual(filterMarketItems(items, '', 'alice').map((item) => item.id), ['r1', 'r2', 'r3'])
    assert.deepEqual(filterMarketItems(items, '', '示例仓库').map((item) => item.id), ['r1', 'r2', 'r3'])
    assert.deepEqual(filterMarketItems(items, '', '不存在的词'), [])
  })

  it('搜索词也能命中规则描述，空态说明与输入框保持一致', () => {
    const described = [
      ...items,
      makeItem({ id: 'r4', description: '按季展开的练习规则' }),
    ]
    assert.deepEqual(filterMarketItems(described, '', '按季展开').map((item) => item.id), ['r4'])
  })

  it('非法输入返回空数组', () => {
    assert.deepEqual(filterMarketItems(null, 'all', ''), [])
    assert.deepEqual(filterMarketItems('oops', 'all', ''), [])
  })
})

describe('countMarketStates', () => {
  it('统计总数、已安装与可更新', () => {
    assert.deepEqual(countMarketStates([
      makeItem({ state: 'installed' }),
      makeItem({ state: 'installed' }),
      makeItem({ state: 'updatable' }),
      makeItem({ state: 'invalid' }),
    ]), { total: 4, installed: 2, updatable: 1 })
    assert.deepEqual(countMarketStates([]), { total: 0, installed: 0, updatable: 0 })
    assert.deepEqual(countMarketStates(null), { total: 0, installed: 0, updatable: 0 })
  })
})

describe('originText', () => {
  it('只展示来源与版本', () => {
    assert.equal(originText({ source: '示例仓库', version: '1.2.3' }), '来源：示例仓库 · 版本 1.2.3')
    assert.equal(originText({}), '来源：用户订阅 · 版本 未标注')
    assert.equal(originText({ source: '   ', version: null, createdAt: '2024-01-01' }), '来源：用户订阅 · 版本 未标注')
  })
})

/* ------------------------------------------------------------------ *
 * 规则市场匹配与卡片构建：fixture 全部使用 example.com 占位域名
 * ------------------------------------------------------------------ */

const REPO_URL = 'https://example.com/repo/index.json'
const SITE_URL = 'https://example.com'
const CREATED_AT = '2024-01-01T00:00:00.000Z'

/** 构造一组能通过 ruleService.validate() 的选择器。 */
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

/** 构造合法规则 fixture；构造时即断言校验通过，避免测试用例建立在无效数据上。 */
function makeRule(overrides = {}) {
  const rule = {
    id: 'repo_placeholder',
    name: '示例规则甲',
    version: '1.0.0',
    siteUrl: SITE_URL,
    enabled: false,
    source: `repo:${REPO_URL}`,
    createdAt: CREATED_AT,
    selectors: makeSelectors(),
    ...overrides,
  }
  const check = ruleService.validate(rule)
  assert.equal(check.ok, true, `fixture 未通过校验：${check.msg}`)
  return rule
}

/** 构造一条查询用的仓库规则，不写入任何存储。 */
function makeQueryRule(overrides = {}) {
  return {
    id: '',
    name: '示例规则甲',
    version: '1.0.0',
    siteUrl: SITE_URL,
    ...overrides,
  }
}

describe('pickMatchingRule', () => {
  it('id 非空时优先精确命中，不受同名干扰', () => {
    const ruleA = makeRule({ id: 'repo_rule_a', name: '规则甲' })
    const ruleB = makeRule({ id: 'repo_rule_b', name: '规则乙' })
    assert.equal(pickMatchingRule({ id: 'repo_rule_a', name: '规则乙' }, [ruleA, ruleB]), ruleA)
  })

  it('id 未命中时按名称消歧，恰好一条才采用', () => {
    const ruleA = makeRule({ id: 'repo_rule_a_v1', name: '规则甲' })
    const ruleB = makeRule({ id: 'repo_rule_b_v1', name: '规则乙' })
    assert.equal(
      pickMatchingRule({ id: 'repo_rule_a_v2', name: '规则甲' }, [ruleB, ruleA]),
      ruleA,
    )
  })

  it('多候选无法唯一定位时返回 null', () => {
    const ruleA = makeRule({ id: 'repo_rule_a', name: '规则甲' })
    const ruleB = makeRule({ id: 'repo_rule_b', name: '规则甲' })
    assert.equal(pickMatchingRule({ id: 'repo_rule_v2', name: '规则甲' }, [ruleA, ruleB]), null)
    assert.equal(pickMatchingRule({ id: '', name: '' }, [ruleA, ruleB]), null)
  })

  it('唯一候选两侧名称都非空且不同时返回 null，不误指另一条规则', () => {
    const only = makeRule({ id: 'repo_rule_b', name: '规则乙' })
    assert.equal(
      pickMatchingRule({ id: '', name: '规则甲' }, [only]),
      null,
    )
    assert.equal(
      pickMatchingRule({ id: 'repo_rule_a_v2', name: '规则甲' }, [only]),
      null,
    )
  })

  it('唯一候选有一侧名称为空时仍兼容返回', () => {
    const only = makeRule({ id: 'repo_rule_only', name: '规则甲' })
    assert.equal(pickMatchingRule({ id: '', name: '' }, [only]), only)
    assert.equal(pickMatchingRule({ id: '', name: '规则甲' }, [{ ...only, name: '' }]).id, 'repo_rule_only')
  })

  it('候选仅一条时兼容旧行为，非法输入返回 null', () => {
    const only = makeRule({ id: 'repo_rule_only', name: '规则甲' })
    assert.equal(pickMatchingRule({ id: '', name: '' }, [only]), only)
    assert.equal(pickMatchingRule(null, [only]), null)
    assert.equal(pickMatchingRule({ id: '', name: '' }, null), null)
    assert.equal(pickMatchingRule({ id: '', name: '' }, 'not-an-array'), null)
    assert.equal(pickMatchingRule({ id: '', name: '' }, [null, 'bad']), null)
  })
})

describe('findLocalMatch', () => {
  it('同源同站多条规则时优先按精确 id 命中，不受名称干扰', () => {
    const localA = makeRule({ id: 'repo_rule_a', name: '规则甲' })
    const localB = makeRule({ id: 'repo_rule_b', name: '规则乙' })
    const match = findLocalMatch(
      makeQueryRule({ id: 'repo_rule_a', name: '规则乙' }),
      REPO_URL,
      [localA, localB],
    )
    assert.equal(match.localRule.id, 'repo_rule_a')
    assert.equal(match.versionMatches, true)
  })

  it('版本升级导致 id 变化后用名称消歧，并标记版本不一致', () => {
    const localA = makeRule({ id: 'repo_rule_a_v1', name: '规则甲', version: '1.0.0' })
    const localB = makeRule({ id: 'repo_rule_b_v1', name: '规则乙', version: '1.0.0' })
    const match = findLocalMatch(
      makeQueryRule({ id: 'repo_rule_a_v2', name: '规则甲', version: '2.0.0' }),
      REPO_URL,
      [localA, localB],
    )
    assert.equal(match.localRule.id, 'repo_rule_a_v1')
    assert.equal(match.versionMatches, false)
  })

  it('同源同站同名且 id 无法命中时返回 null，不误指任意一条', () => {
    const localA = makeRule({ id: 'repo_rule_a', name: '规则甲' })
    const localB = makeRule({ id: 'repo_rule_b', name: '规则甲' })
    assert.equal(
      findLocalMatch(makeQueryRule({ id: 'repo_rule_v2', name: '规则甲' }), REPO_URL, [localA, localB]),
      null,
    )
    assert.equal(
      findLocalMatch(makeQueryRule({ id: '', name: '规则甲' }), REPO_URL, [localA, localB]),
      null,
    )
    assert.equal(
      findLocalMatch(makeQueryRule({ id: '', name: '' }), REPO_URL, [localA, localB]),
      null,
    )
  })

  it('来源或站点不一致时不匹配，名称不能跨来源命中', () => {
    const local = makeRule({ id: 'repo_rule_a', name: '规则甲' })
    assert.equal(
      findLocalMatch(makeQueryRule({ id: 'repo_rule_a' }), 'https://example.com/other/index.json', [local]),
      null,
    )
    assert.equal(
      findLocalMatch(makeQueryRule({ id: 'repo_rule_a', siteUrl: 'https://example.org' }), REPO_URL, [local]),
      null,
    )
  })

  it('空输入安全返回 null；候选仅一条时兼容旧行为', () => {
    const local = makeRule({ id: 'repo_rule_a', version: '1.0.0' })
    assert.equal(findLocalMatch(null, REPO_URL, [local]), null)
    assert.equal(findLocalMatch(makeQueryRule(), '', [local]), null)
    assert.equal(findLocalMatch(makeQueryRule(), '   ', [local]), null)
    assert.equal(findLocalMatch(makeQueryRule(), REPO_URL, null), null)
    assert.equal(findLocalMatch(makeQueryRule(), REPO_URL, 'not-an-array'), null)
    const match = findLocalMatch(
      makeQueryRule({ id: '', name: '', version: '1.0.0' }),
      REPO_URL,
      [local],
    )
    assert.equal(match.localRule.id, 'repo_rule_a')
    assert.equal(match.versionMatches, true)
  })
})

describe('buildMarketItems', () => {
  it('同源同站两条规则分别为已安装与可更新，校验失败给出中文原因且跳过说明只显示一次', () => {
    const cachedA = makeRule({ id: 'repo_rule_a_v1', name: '规则甲', version: '1.0.0' })
    const cachedB = makeRule({ id: 'repo_rule_b_v2', name: '规则乙', version: '2.0.0' })
    const invalidRule = {
      ...makeRule({ id: 'repo_rule_invalid', name: '规则丙' }),
      selectors: { ...makeSelectors(), search: { list: '.result-list' } },
    }
    const localA = makeRule({ id: 'repo_rule_a_v1', name: '规则甲', enabled: true })
    const localB = makeRule({ id: 'repo_rule_b_v1', name: '规则乙', version: '1.0.0' })
    const repeatedSkip = '第 3 条规则「无效规则」缺少 version（版本），已跳过。'

    const items = buildMarketItems(
      [{ url: REPO_URL, name: '示例仓库', source: '示例来源' }],
      {
        [REPO_URL]: {
          rules: [cachedA, cachedB, invalidRule],
          skipped: [repeatedSkip, repeatedSkip],
        },
      },
      [localA, localB],
    )

    const byName = new Map(items.map((item) => [item.name, item]))
    assert.equal(byName.get('规则甲').state, 'installed')
    assert.equal(byName.get('规则甲').localRuleId, 'repo_rule_a_v1')
    assert.equal(byName.get('规则乙').state, 'updatable')
    assert.equal(byName.get('规则乙').localRuleId, 'repo_rule_b_v1')

    assert.equal(byName.get('规则丙').state, 'invalid')
    assert.match(byName.get('规则丙').reason, /缺少 search\.urlTemplate/)
    assert.match(byName.get('规则丙').reason, /[\u4e00-\u9fa5]/)

    const skippedItems = items.filter((item) => item.id === '' && item.state === 'invalid')
    assert.equal(skippedItems.length, 1)
    assert.match(skippedItems[0].reason, /[\u4e00-\u9fa5]/)
  })

  it('同源同站两条不同名规则各自按 id 命中，不受本地顺序影响', () => {
    const cachedA = makeRule({ id: 'repo_rule_a', name: '规则甲', version: '1.0.0' })
    const cachedB = makeRule({ id: 'repo_rule_b', name: '规则乙', version: '1.0.0' })
    const localA = makeRule({ id: 'repo_rule_a', name: '规则甲', version: '1.0.0' })
    const localB = makeRule({ id: 'repo_rule_b', name: '规则乙', version: '1.0.0' })
    assert.equal(normalizeSite(cachedA.siteUrl), normalizeSite(cachedB.siteUrl))
    assert.notEqual(cachedA.name, cachedB.name)

    const items = buildMarketItems(
      [{ url: REPO_URL }],
      { [REPO_URL]: { rules: [cachedA, cachedB] } },
      [localB, localA],
    )
    const byName = new Map(items.map((item) => [item.name, item]))
    assert.equal(items.length, 2)
    assert.equal(byName.get('规则甲').state, 'installed')
    assert.equal(byName.get('规则甲').localRuleId, 'repo_rule_a')
    assert.equal(byName.get('规则乙').state, 'installed')
    assert.equal(byName.get('规则乙').localRuleId, 'repo_rule_b')
  })

  it('非法输入不崩且返回空列表', () => {
    assert.deepEqual(buildMarketItems(null, null, null), [])
    assert.deepEqual(buildMarketItems('oops', {}, [null, 'x']), [])
    assert.deepEqual(buildMarketItems([{ url: '' }, null], null, null), [])
    assert.deepEqual(buildMarketItems(
      [{ url: REPO_URL }],
      { [REPO_URL]: { rules: [null, 7, 'bad', []] } },
      null,
    ), [])
  })
})
