/**
 * 规则体检离线测试：只覆盖纯函数与注入式 API 编排，不发任何网络请求。
 * 通过 createRuleDiagnosisService({ getData }) 注入桩，证明结论构造、
 * example.com 拦截、fixHint 映射、错误文案与 reqToken 防竞态。
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildConclusion,
  buildDetailConclusion,
  buildErrorConclusion,
  buildPlayConclusion,
  buildSearchConclusion,
  classifyError,
  createRuleDiagnosisService,
  finalizeDiagnosis,
  isPlaceholderSiteUrl,
  resolveFixTarget,
} from '../src/services/ruleDiagnosisService.js'

const REAL_RULE = {
  id: 'rule_test',
  name: '测试规则',
  siteUrl: 'https://real-site.test',
  enabled: true,
  selectors: {
    search: {
      urlTemplate: '{site}/search?q={keyword}',
      list: '.result',
      title: 'h3 a',
      link: 'h3 a@href',
    },
    detail: { seasons: '.season', episodes: '.episode', episodeTitle: 'a@text', episodeLink: 'a@href' },
    play: { videoSrc: 'video@src' },
  },
}

const PLACEHOLDER_RULE = { ...REAL_RULE, siteUrl: 'https://example.com' }

function normalData(path) {
  if (path === '/api/search') {
    return [
      { title: '剧集甲', detailUrl: 'https://real-site.test/detail/1' },
      { title: '剧集乙', detailUrl: 'https://real-site.test/detail/2' },
    ]
  }
  if (path === '/api/detail') {
    return [
      {
        index: 1,
        title: '第 1 季',
        episodes: [{ index: 1, title: '第 1 集', detailUrl: 'https://real-site.test/play/1' }],
      },
    ]
  }
  if (path === '/api/play') {
    return 'https://real-site.test/video.mp4'
  }
  throw new Error(`意外的 API 路径：${path}`)
}

function recordingApi(overrides = {}) {
  const calls = []
  return {
    calls,
    getData: async (path, params) => {
      calls.push({ path, params })
      if (typeof overrides[path] === 'function') {
        return overrides[path](params)
      }
      return normalData(path)
    },
  }
}

describe('结论构造纯函数', () => {
  it('buildConclusion 返回固定六字段与中文阶段标题', () => {
    const result = buildConclusion('search', true, '命中 2 条结果。')
    assert.deepEqual(Object.keys(result), ['stage', 'ok', 'title', 'detail', 'fixHint', 'fixTarget'])
    assert.equal(result.stage, 'search')
    assert.equal(result.ok, true)
    assert.equal(result.title, '搜索页解析')
    assert.equal(result.detail, '命中 2 条结果。')
    assert.equal(result.fixHint, '')
    assert.equal(result.fixTarget, '')
  })

  it('搜索阶段：命中数写入结论，空结果定位到 search.list', () => {
    const hit = buildSearchConclusion(3)
    assert.equal(hit.ok, true)
    assert.equal(hit.detail, '命中 3 条结果。')

    const empty = buildSearchConclusion(0)
    assert.equal(empty.ok, false)
    assert.match(empty.fixHint, /search\.list/)
    assert.equal(empty.fixTarget, 'selectors.search.list')
  })

  it('详情与播放阶段都能给出数量 / 定位结论', () => {
    const seasons = [{ episodes: [{}, {}] }, { episodes: [{}] }]
    assert.equal(buildDetailConclusion(seasons).detail, '解析出 2 季、3 集。')
    const emptyDetail = buildDetailConclusion([])
    assert.equal(emptyDetail.ok, false)
    assert.equal(emptyDetail.fixTarget, 'selectors.detail.episodes')

    assert.equal(buildPlayConclusion('https://real-site.test/a.mp4').ok, true)
    const emptyPlay = buildPlayConclusion('')
    assert.equal(emptyPlay.fixTarget, 'selectors.play.videoSrc')
    assert.match(emptyPlay.fixHint, /play\.videoSrc/)
  })

  it('分集列表只有脏数据时体检结论不误报成功', () => {
    const broken = [{ episodes: [null, '坏数据', 42] }, null, { episodes: 'oops' }]
    const conclusion = buildDetailConclusion(broken)
    assert.equal(conclusion.ok, false)
    assert.match(conclusion.detail, /没有解析出分集/)
    assert.equal(conclusion.fixTarget, 'selectors.detail.episodes')

    const mixed = [{ episodes: [null, { index: 1, detailUrl: 'https://example.com/play/1' }] }]
    assert.equal(buildDetailConclusion(mixed).detail, '解析出 1 季、1 集。')
  })

  it('finalizeDiagnosis 全通过时给出 done 顶层结论并保留三段', () => {
    const stages = [
      buildConclusion('search', true, '命中 1 条结果。'),
      buildConclusion('detail', true, '解析出 1 季、1 集。'),
      buildConclusion('play', true, '已解析到播放地址。'),
    ]
    const final = finalizeDiagnosis(stages)
    assert.equal(final.stage, 'done')
    assert.equal(final.ok, true)
    assert.equal(final.title, '体检完成')
    assert.equal(final.stages.length, 3)
  })

  it('resolveFixTarget 给出各阶段建议字段', () => {
    assert.equal(resolveFixTarget('search'), 'siteUrl')
    assert.equal(resolveFixTarget('detail'), 'selectors.detail.episodes')
    assert.equal(resolveFixTarget('play'), 'selectors.play.videoSrc')
    assert.equal(resolveFixTarget('done'), '')
  })
})

describe('占位域名与错误文案', () => {
  it('isPlaceholderSiteUrl 识别 example.com 及其子域，不误伤真实域名', () => {
    assert.equal(isPlaceholderSiteUrl('https://example.com'), true)
    assert.equal(isPlaceholderSiteUrl('https://www.example.com/path'), true)
    assert.equal(isPlaceholderSiteUrl('https://real-site.test'), false)
    assert.equal(isPlaceholderSiteUrl(''), false)
    assert.equal(isPlaceholderSiteUrl(null), false)
  })

  it('classifyError 将现有中文错误归类', () => {
    assert.equal(classifyError(new Error('请求超时，请稍后重试。')).detail, '请求超时，本次体检未完成。')
    assert.equal(classifyError(new Error('无法连接本地服务，请确认已运行 npm run dev。')).target, '')
    assert.match(classifyError(new Error('站点地址没有通过安全检查。')).hint, /http\(s\)/)
    assert.match(classifyError(new Error('选择器写法不正确：.x。')).hint, /选择器/)
    assert.equal(classifyError(new Error('未知错误')).detail, '体检请求失败，本次体检未完成。')
  })

  it('buildErrorConclusion 不把英文底层报错直接展示给用户', () => {
    const result = buildErrorConclusion('search', new Error('ECONNRESET boom'))
    assert.equal(result.ok, false)
    assert.equal(result.detail, '体检请求失败，本次体检未完成。')
    assert.match(result.fixHint, /中文|\p{Script=Han}/u)
    assert.equal(result.stage, 'search')
  })

  it('解析器空结果错误按阶段给出具体字段', () => {
    const result = buildErrorConclusion('detail', new Error('没有解析到任何分集，请检查规则的 detail.episodes 选择器。'))
    assert.equal(result.fixTarget, 'selectors.detail.episodes')
    assert.match(result.fixHint, /detail\.episodes/)
  })
})

describe('体检编排（注入式 API，不发网络请求）', () => {
  it('example.com 直接拦截，不调用 API', async () => {
    let called = 0
    const api = {
      getData: async () => {
        called += 1
        throw new Error('不应该发出请求')
      },
    }
    const service = createRuleDiagnosisService(api)
    const result = await service.diagnose(PLACEHOLDER_RULE, '测试剧')
    assert.equal(called, 0)
    assert.equal(result.stage, 'search')
    assert.equal(result.ok, false)
    assert.match(result.detail, /example\.com/)
    assert.match(result.detail, /没有发出任何网络请求/)
    assert.equal(result.fixTarget, 'siteUrl')
    assert.equal(result.stages.length, 1)
  })

  it('空关键词直接给出中文提示，不调用 API', async () => {
    let called = 0
    const service = createRuleDiagnosisService({
      getData: async () => {
        called += 1
        return []
      },
    })
    const result = await service.diagnose(REAL_RULE, '   ')
    assert.equal(called, 0)
    assert.match(result.detail, /测试关键词/)
    assert.match(result.fixHint, /测试关键词/)
  })

  it('三段全通过时按顺序调用 search / detail / play', async () => {
    const api = recordingApi()
    const service = createRuleDiagnosisService(api)
    const result = await service.diagnose(REAL_RULE, '测试剧')
    assert.deepEqual(api.calls.map((call) => call.path), ['/api/search', '/api/detail', '/api/play'])
    assert.deepEqual(api.calls[0].params, { q: '测试剧', rule: REAL_RULE })
    assert.equal(api.calls[1].params.url, 'https://real-site.test/detail/1')
    assert.equal(api.calls[2].params.url, 'https://real-site.test/play/1')
    assert.equal(result.stage, 'done')
    assert.equal(result.ok, true)
    assert.equal(result.stages[0].detail, '命中 2 条结果。')
    assert.equal(result.stages[1].detail, '解析出 1 季、1 集。')
    assert.equal(result.stages[2].detail, '已解析到播放地址。')
  })

  it('搜索 0 结果时停止，并给出 search.list 定位', async () => {
    const api = recordingApi({ '/api/search': async () => [] })
    const service = createRuleDiagnosisService(api)
    const result = await service.diagnose(REAL_RULE, '测试剧')
    assert.equal(api.calls.length, 1)
    assert.equal(result.stage, 'search')
    assert.equal(result.ok, false)
    assert.equal(result.fixTarget, 'selectors.search.list')
    assert.match(result.fixHint, /search\.list/)
  })

  it('详情请求失败时返回中文结论，不抛异常', async () => {
    const api = recordingApi({
      '/api/detail': async () => {
        throw new Error('没有解析到任何分集，请检查规则的 detail.episodes 选择器。')
      },
    })
    const service = createRuleDiagnosisService(api)
    const result = await service.diagnose(REAL_RULE, '测试剧')
    assert.equal(api.calls.length, 2)
    assert.equal(result.stage, 'detail')
    assert.equal(result.ok, false)
    assert.equal(result.fixTarget, 'selectors.detail.episodes')
    assert.equal(result.stages.length, 2)
  })

  it('reqToken 让重复点击只有最后一次结果生效', async () => {
    // 旧请求先挂起，等新请求完成后再放行：此时旧结果必须被判为过期。
    let releaseOldRequest = () => {}
    const oldRequestGate = new Promise((resolve) => {
      releaseOldRequest = resolve
    })
    const api = {
      getData: async (path, params) => {
        if (params.q === '旧请求') {
          await oldRequestGate
        }
        return normalData(path)
      },
    }
    const service = createRuleDiagnosisService(api)
    const stalePromise = service.diagnose(REAL_RULE, '旧请求')
    const freshPromise = service.diagnose(REAL_RULE, '新请求')
    const freshResult = await freshPromise
    releaseOldRequest()
    const staleResult = await stalePromise
    assert.equal(staleResult, null)
    assert.equal(freshResult.ok, true)
    assert.equal(freshResult.stage, 'done')
  })

  it('返回数据形状异常时也只给中文结论', async () => {
    const api = recordingApi({ '/api/search': async () => ({ unexpected: true }) })
    const service = createRuleDiagnosisService(api)
    const result = await service.diagnose(REAL_RULE, '测试剧')
    assert.equal(result.stage, 'search')
    assert.equal(result.ok, false)
    assert.match(result.detail, /\p{Script=Han}/u)
  })
})
