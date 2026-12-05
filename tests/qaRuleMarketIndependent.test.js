/**
 * QA 独立验证用例（严过关）。
 *
 * 目标：不复用开发同学的断言路径，独立证明「同源同站多条规则」消歧在
 * 卡片状态（buildMarketItems）与更新动作（RuleMarketPage.updateItem）上真的成立。
 * updateItem 藏在 React 组件内部，这里用 esbuild 转译 + 极简 hooks 桩把它
 * 真实执行一遍，而不是只做源码文本匹配。
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as esbuild from 'esbuild'
import ruleService from '../src/services/ruleService.js'
import {
  buildMarketItems,
  findLocalMatch,
  normalizeSite,
  pickMatchingRule,
  safeLinkHref,
  describeRefreshDisabled,
  describeConfirmDisabled,
  describeMarketEmpty,
  describeMarketSearchHint,
} from '../src/utils/ruleMarket.js'

const REPO_URL = 'https://example.com/repo/index.json'
const SITE_URL = 'https://example.com'
const CREATED_AT = '2024-01-01T00:00:00.000Z'

function makeSelectors(listClass = '.result-list') {
  return {
    search: {
      urlTemplate: 'https://example.com/search?q={keyword}',
      list: listClass,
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

function makeRule(overrides = {}) {
  const rule = {
    id: 'repo_placeholder',
    name: '规则甲',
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

/* ------------------------------------------------------------------ *
 * 一、卡片状态分流：buildMarketItems 是状态机的真实入口
 * ------------------------------------------------------------------ */

describe('QA 独立验证 · 卡片状态分流', () => {
  it('同源同站两条不同名规则且本地两条都在：各自按 id 命中，不串到对方', () => {
    const repoA = makeRule({ id: 'id_a', name: '规则甲', version: '1.0.0' })
    const repoB = makeRule({ id: 'id_b', name: '规则乙', version: '1.0.0' })
    const localA = makeRule({ id: 'id_a', name: '规则甲', version: '1.0.0', enabled: true })
    const localB = makeRule({ id: 'id_b', name: '规则乙', version: '1.0.0', enabled: false })
    assert.equal(normalizeSite(repoA.siteUrl), normalizeSite(repoB.siteUrl))

    const items = buildMarketItems(
      [{ url: REPO_URL }],
      { [REPO_URL]: { rules: [repoA, repoB] } },
      [localB, localA], // 反序，验证不靠「取第一条」
    )
    const byName = new Map(items.map((item) => [item.name, item]))

    assert.equal(items.length, 2)
    assert.equal(byName.get('规则甲').state, 'installed')
    assert.equal(byName.get('规则甲').localRuleId, 'id_a')
    assert.equal(byName.get('规则乙').state, 'installed')
    assert.equal(byName.get('规则乙').localRuleId, 'id_b')
  })

  it('本地仅一条同源同站候选且名称不同：另一条卡片保持未安装，不误指该候选', () => {
    const repoA = makeRule({ id: 'id_a', name: '规则甲', version: '1.0.0' })
    const repoB = makeRule({ id: 'id_b', name: '规则乙', version: '1.0.0' })
    const localA = makeRule({ id: 'id_a', name: '规则甲', version: '1.0.0' })

    const items = buildMarketItems(
      [{ url: REPO_URL }],
      { [REPO_URL]: { rules: [repoA, repoB] } },
      [localA],
    )
    const byName = new Map(items.map((item) => [item.name, item]))

    assert.equal(byName.get('规则甲').state, 'installed')
    assert.equal(byName.get('规则甲').localRuleId, 'id_a')
    assert.equal(byName.get('规则乙').state, 'new')
    assert.equal(byName.get('规则乙').localRuleId, '', '名称不同不落到唯一候选')
  })

  it('本地候选来源不匹配时只剩一条同站异名规则：卡片保持 new，绝不落到别的规则', () => {
    // 复现我此前真实触发过的误指路径：本地 A 的 source 与仓库不一致被过滤，
    // 只剩本地 B 一个候选；修复后名称不同必须返回 null。
    const repoA = makeRule({ id: 'id_a', name: '规则甲', version: '2.0.0' })
    const localA = makeRule({
      id: 'id_a', name: '规则甲', version: '1.0.0', source: '手动导入',
    })
    const localB = makeRule({ id: 'id_b', name: '规则乙', version: '1.0.0' })

    const items = buildMarketItems(
      [{ url: REPO_URL }],
      { [REPO_URL]: { rules: [repoA] } },
      [localA, localB],
    )

    assert.equal(items.length, 1)
    assert.equal(items[0].state, 'new')
    assert.equal(items[0].localRuleId, '')
  })

  it('版本升级后 id 变化但名称相同：同站两条规则中升级的那条=updatable，另一条仍=installed', () => {
    // 仓库缓存：A 已是新版本 id（id_a_v2），B 还是旧 id
    const repoA = makeRule({ id: 'id_a_v2', name: '规则甲', version: '2.0.0' })
    const repoB = makeRule({ id: 'id_b_v1', name: '规则乙', version: '1.0.0' })
    // 本地：A 的 id 仍是 v1（版本升级会改变仓库侧 id）
    const localA = makeRule({ id: 'id_a_v1', name: '规则甲', version: '1.0.0', enabled: true })
    const localB = makeRule({ id: 'id_b_v1', name: '规则乙', version: '1.0.0', enabled: false })

    const items = buildMarketItems(
      [{ url: REPO_URL }],
      { [REPO_URL]: { rules: [repoB, repoA] } }, // 故意反序，验证不靠「取第一条」
      [localB, localA],
    )
    const byName = new Map(items.map((item) => [item.name, item]))

    assert.equal(byName.get('规则甲').state, 'updatable')
    assert.equal(byName.get('规则甲').localRuleId, 'id_a_v1')
    assert.equal(byName.get('规则乙').state, 'installed')
    assert.equal(byName.get('规则乙').localRuleId, 'id_b_v1')
  })

  it('同源同站两条同名规则且 id 都不命中：有两条本地候选时返回 null，两张卡片都=new', () => {
    const repoX = makeRule({ id: 'id_x', name: '重名规则', version: '2.0.0' })
    const repoY = makeRule({ id: 'id_y', name: '重名规则', version: '2.0.0' })
    const localX = makeRule({ id: 'id_local_x', name: '重名规则', version: '1.0.0' })
    const localY = makeRule({ id: 'id_local_y', name: '重名规则', version: '1.0.0' })

    const items = buildMarketItems(
      [{ url: REPO_URL }],
      { [REPO_URL]: { rules: [repoX, repoY] } },
      [localX, localY],
    )

    assert.equal(items.length, 2)
    assert.deepEqual(items.map((item) => item.state), ['new', 'new'])
    assert.deepEqual(items.map((item) => item.localRuleId), ['', ''])
    // 同一入口的直接断言：歧义必须返回 null，绝不随便指一条
    assert.equal(findLocalMatch(repoX, REPO_URL, [localX, localY]), null)
  })

  it('pickMatchingRule：id 命中优先于同名干扰项，且对 null/非数组/脏数组不崩', () => {
    const target = makeRule({ id: 'id_a', name: '规则甲' })
    const sameName = makeRule({ id: 'id_b', name: '规则甲' })
    assert.equal(pickMatchingRule(target, [sameName, target]), target)

    assert.equal(pickMatchingRule(null, [target]), null)
    assert.equal(pickMatchingRule(target, null), null)
    assert.equal(pickMatchingRule(target, 'oops'), null)
    assert.equal(pickMatchingRule(target, [null, 'x', [], target]), target)
    assert.equal(pickMatchingRule(target, [null, 'x', []]), null)

    // 新增守卫：唯一候选两侧名称都非空且不同 → null；一侧为空才兼容返回
    const otherName = makeRule({ id: 'id_other', name: '规则乙' })
    assert.equal(pickMatchingRule({ id: 'id_v2', name: '规则甲' }, [otherName]), null)
    assert.equal(pickMatchingRule({ id: 'id_v2', name: '  规则甲  ' }, [otherName]), null)
    assert.equal(pickMatchingRule({ id: 'id_v2', name: '' }, [otherName]), otherName)
    const nameless = { ...makeRule({ id: 'id_nameless' }), name: '' }
    assert.equal(pickMatchingRule({ id: 'id_v2', name: '规则甲' }, [nameless]), nameless)
  })
})

/* ------------------------------------------------------------------ *
 * 二、updateItem 真实执行：用 esbuild + 极简 hooks 桩驱动组件内部函数
 * ------------------------------------------------------------------ */

const pageSource = readFileSync(
  fileURLToPath(new URL('../src/pages/RuleMarketPage.jsx', import.meta.url)),
  'utf8',
)
const compiled = esbuild.transformSync(pageSource, {
  loader: 'jsx',
  format: 'cjs',
  jsx: 'transform',
  target: 'node22',
}).code

/**
 * 构造一个可控的组件运行环境。
 * 返回 render()（重跑函数组件以读取最新 useState 值）、walk() 与依赖桩。
 */
function mountMarketPage(scenario) {
  const states = []
  let stateCursor = 0
  const refs = []
  let refCursor = 0

  const fakeReact = {
    createElement(type, props, ...children) {
      const next = { type, props: { ...(props || {}) } }
      if (children.length > 0) next.props.children = children
      return next
    },
    Fragment: Symbol('Fragment'),
    useState(initial) {
      const index = stateCursor++
      if (!(index in states)) {
        states[index] = typeof initial === 'function' ? initial() : initial
      }
      const set = (value) => {
        states[index] = typeof value === 'function' ? value(states[index]) : value
      }
      return [states[index], set]
    },
    useMemo(factory) {
      return factory()
    },
    useRef(initial) {
      const index = refCursor++
      if (!(index in refs)) refs[index] = { current: initial }
      return refs[index]
    },
    useEffect() {},
  }

  const DialogStub = function DialogStub() { return null }
  const calls = { updateRule: [], saveFetched: [], notices: [] }
  const repoService = {
    listRepos: () => [{ url: REPO_URL, name: '示例仓库' }],
    getCached: () => ({ rules: scenario.cachedRules, skipped: [] }),
    fetchManifest: async () => scenario.manifest,
    saveFetched: (parsed) => { calls.saveFetched.push(parsed) },
    checkUpdate: () => ({ changed: false, reasons: [] }),
    importRules: async () => {},
  }
  const ruleServiceStub = {
    list: () => scenario.localRules,
    validate: (rule) => ruleService.validate(rule),
    updateRule: (id, patch) => { calls.updateRule.push({ id, patch }) },
  }

  const stubs = {
    react: { __esModule: true, default: fakeReact, ...fakeReact },
    'react-router-dom': {
      __esModule: true,
      Link: function Link() { return null },
      useNavigate: () => () => {},
    },
    '../components/ErrorNotice.jsx': { __esModule: true, default: () => null },
    '../components/RuleInstallDialog.jsx': { __esModule: true, default: DialogStub },
    '../components/StatusMessage.jsx': { __esModule: true, default: () => null },
    '../models/schemas.js': {
      __esModule: true,
      MAX_RULES: 5,
      RULE_REPOSITORY_DISCLAIMER_TEXT: '声明占位',
    },
    '../services/repoService.js': { __esModule: true, default: repoService },
    '../services/ruleService.js': { __esModule: true, default: ruleServiceStub },
    '../utils/announcer.js': {
      __esModule: true,
      announceStatus: (text) => { calls.notices.push(text) },
    },
    '../utils/ruleMarket.js': { __esModule: true, ...ruleMarketModule },
    '../utils/controlHints.js': {
      __esModule: true,
      describeTemplateEnableDisabled: (count, max = 5) => (
        Number(count) >= Number(max)
          ? `规则已满（${count}/${max}），请先删除不需要的规则再启用模板。`
          : ''
      ),
    },
    '../utils/useStaggerReady.js': { __esModule: true, default: () => false },
  }

  const moduleObject = { exports: {} }
  new Function('require', 'module', 'exports', compiled)(
    (name) => {
      if (!(name in stubs)) throw new Error(`未预期的依赖：${name}`)
      return stubs[name]
    },
    moduleObject,
    moduleObject.exports,
  )
  const Page = moduleObject.exports.default

  function render() {
    stateCursor = 0
    refCursor = 0
    return Page()
  }

  function walk(node, out = []) {
    if (Array.isArray(node)) {
      node.forEach((child) => walk(child, out))
      return out
    }
    if (!node || typeof node !== 'object') return out
    out.push(node)
    if (node.props && node.props.children) walk(node.props.children, out)
    return out
  }

  /** 点击卡片上的「更新」→ 打开确认弹层 → 点「确认」→ 真实执行 updateItem。 */
  async function confirmUpdate() {
    const before = render()
    const updateButton = walk(before).find((node) => (
      node.type === 'button' && String(node.props.className || '').includes('is-update')
    ))
    assert.ok(updateButton, '场景中应当存在一张 updatable 卡片')
    updateButton.props.onClick()

    const after = render()
    const dialog = walk(after).find((node) => node.type === DialogStub)
    assert.ok(dialog, '点击更新后应出现确认弹层')
    return dialog.props.onConfirm()
  }

  return { render, walk, calls, confirmUpdate }
}

// 把真实 ruleMarket 导出注入桩（在 mountMarketPage 之前完成绑定）
const ruleMarketModule = {
  buildMarketItems,
  findLocalMatch,
  normalizeSite,
  pickMatchingRule,
  toText: (value) => (typeof value === 'string' ? value.trim() : ''),
  countMarketStates: (items) => ({
    total: items.length,
    installed: items.filter((item) => item.state === 'installed').length,
    updatable: items.filter((item) => item.state === 'updatable').length,
  }),
  filterMarketItems: (items) => items,
  originText: () => '来源占位',
  safeLinkHref,
  describeRefreshDisabled,
  describeConfirmDisabled,
  describeMarketEmpty,
  describeMarketSearchHint,
}

describe('QA 独立验证 · updateItem 真实执行', () => {
  it('更新 A 卡片时只取 A 的新版本，不会把 B 的新内容写进 A 的本地规则；enabled/source/createdAt 沿用', async () => {
    const cachedA = makeRule({ id: 'id_a_v1', name: '规则甲', version: '2.0.0' })
    const cachedB = makeRule({ id: 'id_b_v1', name: '规则乙', version: '1.0.0' })
    const localA = makeRule({
      id: 'id_a_v1', name: '规则甲', version: '1.0.0',
      enabled: true, createdAt: '2023-01-01T00:00:00.000Z',
    })
    const localB = makeRule({ id: 'id_b_v1', name: '规则乙', version: '1.0.0', enabled: false })

    const freshA = makeRule({
      id: 'id_a_v2', name: '规则甲', version: '2.0.0',
      source: 'repo:仓库侧来源', // 与本地来源不同，用来验证 updateItem 沿用本地 source
      selectors: makeSelectors('.fresh-a'),
    })
    const freshB = makeRule({
      id: 'id_b_v2', name: '规则乙', version: '1.0.0',
      selectors: makeSelectors('.fresh-b'),
    })

    const harness = mountMarketPage({
      cachedRules: [cachedA, cachedB],
      localRules: [localA, localB],
      manifest: { url: REPO_URL, rules: [freshB, freshA] }, // 反序，防止靠「第一条」
    })
    await harness.confirmUpdate()

    assert.equal(harness.calls.updateRule.length, 1)
    const written = harness.calls.updateRule[0]
    assert.equal(written.id, 'id_a_v1', '必须写回 A 对应的本地规则')
    assert.equal(written.patch.id, 'id_a_v2', '必须取 A 的新版本 id')
    assert.equal(written.patch.version, '2.0.0')
    assert.equal(written.patch.selectors.search.list, '.fresh-a', '不能把 B 的选择器写进 A')
    assert.notEqual(written.patch.selectors.search.list, '.fresh-b')
    assert.equal(written.patch.enabled, true, '启用状态必须沿用本地')
    assert.equal(written.patch.source, `repo:${REPO_URL}`, '来源必须沿用本地而非仓库新规则')
    assert.equal(written.patch.createdAt, '2023-01-01T00:00:00.000Z', '观看记录时间必须沿用本地')
    assert.equal(harness.calls.saveFetched.length, 1)
    assert.match(harness.calls.notices.join(' '), /已更新规则「规则甲」/)
  })

  it('仓库里已没有该规则：拒绝更新并给出中文文案，不写本地规则', async () => {
    const cachedA = makeRule({ id: 'id_a_v1', name: '规则甲', version: '2.0.0' })
    const localA = makeRule({ id: 'id_a_v1', name: '规则甲', version: '1.0.0' })
    const harness = mountMarketPage({
      cachedRules: [cachedA],
      localRules: [localA],
      manifest: { url: REPO_URL, rules: [] },
    })

    await assert.rejects(
      harness.confirmUpdate(),
      /仓库里已经没有这条规则，可能已被移除，请刷新后重试。/,
    )
    assert.equal(harness.calls.updateRule.length, 0)
    assert.equal(harness.calls.saveFetched.length, 0)
  })

  it('仓库里只剩一条同站异名规则：fresh 定位拒绝匹配，不把异名规则写进本地', async () => {
    const cachedA = makeRule({ id: 'id_a_v1', name: '规则甲', version: '2.0.0' })
    const localA = makeRule({ id: 'id_a_v1', name: '规则甲', version: '1.0.0' })
    const renamedFresh = makeRule({ id: 'id_other_v2', name: '规则乙', version: '3.0.0' })
    const harness = mountMarketPage({
      cachedRules: [cachedA],
      localRules: [localA],
      manifest: { url: REPO_URL, rules: [renamedFresh] },
    })

    await assert.rejects(
      harness.confirmUpdate(),
      /无法确认仓库里要更新的是哪一条规则，请刷新后重试。/,
    )
    assert.equal(harness.calls.updateRule.length, 0)
    assert.equal(harness.calls.saveFetched.length, 0)
  })

  it('仓库内同站同名且 id 都不命中：歧义时拒绝更新并给出中文文案', async () => {
    const cachedA = makeRule({ id: 'id_a_v1', name: '规则甲', version: '2.0.0' })
    const localA = makeRule({ id: 'id_a_v1', name: '规则甲', version: '1.0.0' })
    const freshX = makeRule({ id: 'id_x_v2', name: '规则甲', version: '2.0.0' })
    const freshY = makeRule({ id: 'id_y_v2', name: '规则甲', version: '2.0.0' })
    const harness = mountMarketPage({
      cachedRules: [cachedA],
      localRules: [localA],
      manifest: { url: REPO_URL, rules: [freshX, freshY] },
    })

    await assert.rejects(
      harness.confirmUpdate(),
      /无法确认仓库里要更新的是哪一条规则，请刷新后重试。/,
    )
    assert.equal(harness.calls.updateRule.length, 0)
    assert.equal(harness.calls.saveFetched.length, 0)
  })
})
