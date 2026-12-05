import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildDramaCardLabel,
  buildContinueCardLabel,
  buildSearchWarningAnnouncement,
  buildSearchAnnouncement,
} from '../src/utils/accessibility.js'

describe('buildDramaCardLabel', () => {
  it('完整字段按剧名、年份、地区、版本、季集、进度顺序拼接', () => {
    const label = buildDramaCardLabel(
      { title: '剧名', year: 2021, region: '美国', version: '原版' },
      { season: 2, episode: 3, percent: 45 },
    )
    assert.equal(label, '查看《剧名》详情，2021 年，美国，原版，S2E3，已观看 45%')
  })

  it('多来源卡片在读屏名称里播报来源数量，单来源不播报', () => {
    assert.equal(
      buildDramaCardLabel({ title: '同名剧', sourceCount: 3 }, null),
      '查看《同名剧》详情，3 个来源',
    )
    assert.equal(buildDramaCardLabel({ title: '同名剧', sourceCount: 1 }, null), '查看《同名剧》详情')
    assert.equal(buildDramaCardLabel({ title: '同名剧', sourceCount: '2' }, null), '查看《同名剧》详情，2 个来源')
    assert.equal(buildDramaCardLabel({ title: '同名剧', sourceCount: NaN }, null), '查看《同名剧》详情')
  })

  it('没有 sourceCount 但有 sources 时按视觉角标的来源数播报', () => {
    const sources = [{ ruleId: 'a' }, { ruleId: 'b' }, { ruleId: 'c' }]
    assert.equal(
      buildDramaCardLabel({ title: '多来源剧', sources }, null),
      '查看《多来源剧》详情，3 个来源',
    )
    assert.equal(
      buildDramaCardLabel({ title: '单来源剧', sources: [{ ruleId: 'a' }] }, null),
      '查看《单来源剧》详情',
    )
  })

  it('sources 与旧缓存 sourceCount 不一致时以 sources 为准', () => {
    assert.equal(
      buildDramaCardLabel({ title: '缓存剧', sources: [{ ruleId: 'a' }], sourceCount: 4 }, null),
      '查看《缓存剧》详情',
    )
    assert.equal(
      buildDramaCardLabel({ title: '缓存剧', sources: [], sourceCount: 4 }, null),
      '查看《缓存剧》详情',
    )
  })

  it('缺少可选字段时只返回剧名，且文案为中文', () => {
    const label = buildDramaCardLabel({ title: '只有名字' }, null)
    assert.equal(label, '查看《只有名字》详情')
    assert.match(label, /[\u4e00-\u9fa5]/)
  })

  it('无标题时使用「未命名剧集」', () => {
    assert.equal(buildDramaCardLabel({}, null), '查看《未命名剧集》详情')
    assert.equal(buildDramaCardLabel({ title: '   ' }, null), '查看《未命名剧集》详情')
  })

  it('completed 时朗读「已看完」且不追加百分比', () => {
    const label = buildDramaCardLabel(
      { title: '完结剧' },
      { season: 1, episode: 12, percent: 100, completed: true },
    )
    assert.equal(label, '查看《完结剧》详情，S1E12，已看完')
  })

  it('进度为 0 时不追加百分比', () => {
    const label = buildDramaCardLabel({ title: '新剧' }, { season: 1, episode: 1, percent: 0 })
    assert.equal(label, '查看《新剧》详情，S1E1')
  })

  it('百分比越界时按 formatPercent 钳制到 0–100', () => {
    assert.equal(
      buildDramaCardLabel({ title: '越界' }, { percent: 999 }),
      '查看《越界》详情，已观看 100%',
    )
    assert.equal(
      buildDramaCardLabel({ title: '越界' }, { percent: -50 }),
      '查看《越界》详情',
    )
  })

  it('脏数据不抛错且自动忽略无效字段', () => {
    assert.equal(buildDramaCardLabel(null, null), '查看《未命名剧集》详情')
    assert.equal(buildDramaCardLabel([], []), '查看《未命名剧集》详情')
    assert.equal(buildDramaCardLabel('字符串', 42), '查看《未命名剧集》详情')
    assert.equal(buildDramaCardLabel({ title: 123, year: -2021 }, []), '查看《未命名剧集》详情')
    assert.equal(
      buildDramaCardLabel({ title: '负年份', year: -5, region: '', version: null }, {}),
      '查看《负年份》详情',
    )
  })
})

describe('buildSearchWarningAnnouncement', () => {
  it('部分失败时把多条提示合并成一句中文播报', () => {
    assert.equal(
      buildSearchWarningAnnouncement(['规则「A」解析失败，已跳过：超时。', '规则「B」没有结果。']),
      '部分规则没有返回结果：规则「A」解析失败，已跳过：超时。；规则「B」没有结果。',
    )
  })

  it('整体失败时先播报降级状态再附上原因', () => {
    assert.equal(
      buildSearchWarningAnnouncement(['无法连接本地服务'], true),
      '搜索未完成，已保留上次结果，请稍后重试。无法连接本地服务',
    )
    assert.equal(buildSearchWarningAnnouncement([], true), '搜索未完成，已保留上次结果，请稍后重试。')
  })

  it('没有提示且未降级时不播报，脏数据自动忽略', () => {
    assert.equal(buildSearchWarningAnnouncement([]), '')
    assert.equal(buildSearchWarningAnnouncement(null), '')
    assert.equal(buildSearchWarningAnnouncement(['  ', null, 42]), '')
  })
})

describe('buildSearchAnnouncement', () => {
  it('正常结果只播报数量', () => {
    assert.equal(buildSearchAnnouncement({ count: 3 }), '找到 3 部剧。')
    assert.equal(buildSearchAnnouncement({ count: 0 }), '没有找到相关剧集。')
  })

  it('部分失败把数量与原因合成一句，避免 polite 区域互相覆盖', () => {
    const text = buildSearchAnnouncement({ count: 2, warnings: ['规则「A」失败。'] })
    assert.equal(text, '找到 2 部剧。部分规则没有返回结果：规则「A」失败。')
  })

  it('整体失败不播报旧结果数量，只播报降级说明', () => {
    const text = buildSearchAnnouncement({ count: 9, degraded: true, warnings: ['无法连接本地服务'] })
    assert.equal(text, '搜索未完成，已保留上次结果，请稍后重试。无法连接本地服务')
    assert.equal(text.includes('找到 9 部剧'), false)
  })
})

describe('buildContinueCardLabel', () => {
  it('完整字段按剧名、季集、时间点、进度顺序拼接', () => {
    const label = buildContinueCardLabel({
      title: '老友记', season: 2, episode: 3, positionSeconds: 125, durationSeconds: 1500, percent: 8,
    })
    assert.equal(label, '继续观看《老友记》，S2E3，看到 02:05 / 25:00，已观看 8%')
  })

  it('已看完时朗读「已看完」且不追加时间点与百分比', () => {
    const label = buildContinueCardLabel({
      title: '完结剧', season: 1, episode: 12, positionSeconds: 100, percent: 100, completed: true,
    })
    assert.equal(label, '继续观看《完结剧》，S1E12，已看完')
  })

  it('缺少可选字段时只有剧名，且文案为中文', () => {
    const label = buildContinueCardLabel({ title: '只有名字' })
    assert.equal(label, '继续观看《只有名字》')
    assert.match(label, /[\u4e00-\u9fa5]/)
  })

  it('仅有时间点时不含总时长', () => {
    const label = buildContinueCardLabel({ title: '短剧', positionSeconds: 65 })
    assert.equal(label, '继续观看《短剧》，看到 01:05')
  })

  it('无标题时使用「未命名剧集」', () => {
    assert.equal(buildContinueCardLabel({}), '继续观看《未命名剧集》')
    assert.equal(buildContinueCardLabel({ title: '  ' }), '继续观看《未命名剧集》')
  })

  it('脏数据不抛错且自动忽略无效字段', () => {
    assert.equal(buildContinueCardLabel(null), '继续观看《未命名剧集》')
    assert.equal(buildContinueCardLabel([]), '继续观看《未命名剧集》')
    assert.equal(buildContinueCardLabel('字符串'), '继续观看《未命名剧集》')
    assert.equal(
      buildContinueCardLabel({ title: '越界', season: -1, episode: 0, positionSeconds: -5, percent: 999 }),
      '继续观看《越界》，已观看 100%',
    )
  })
})
