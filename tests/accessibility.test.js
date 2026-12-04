import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { buildDramaCardLabel } from '../src/utils/accessibility.js'

describe('buildDramaCardLabel', () => {
  it('完整字段按剧名、年份、地区、版本、季集、进度顺序拼接', () => {
    const label = buildDramaCardLabel(
      { title: '剧名', year: 2021, region: '美国', version: '原版' },
      { season: 2, episode: 3, percent: 45 },
    )
    assert.equal(label, '查看《剧名》详情，2021 年，美国，原版，S2E3，已观看 45%')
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
