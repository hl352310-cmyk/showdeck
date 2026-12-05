import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { findEpisode, findSeason, flattenEpisodes, getSeasonEpisodes } from '../src/utils/episodes.js'

/** 构造一季测试数据。 */
function makeSeason(index, episodes) {
  return { index, title: `第 ${index} 季`, episodes }
}

describe('findSeason', () => {
  it('季号为字符串或带空白时仍能命中同一季', () => {
    const seasons = [makeSeason(1, []), makeSeason(2, [])]
    assert.deepEqual(findSeason(seasons, '2'), seasons[1])
    assert.deepEqual(findSeason(seasons, ' 01 '), seasons[0])
  })

  it('找不到与脏数据安静返回 null', () => {
    assert.equal(findSeason([makeSeason(1, [])], 9), null)
    assert.equal(findSeason(null, 1), null)
    assert.equal(findSeason([null], 1), null)
  })
})

describe('findEpisode', () => {
  it('按季号与集号精确命中', () => {
    const seasons = [
      makeSeason(1, [{ index: 1, title: '第一集' }, { index: 2, title: '第二集' }]),
      makeSeason(2, [{ index: 1, title: '第二季第一集' }]),
    ]
    assert.deepEqual(findEpisode(seasons, 2, 1), { index: 1, title: '第二季第一集' })
    assert.deepEqual(findEpisode(seasons, 1, 2), { index: 2, title: '第二集' })
  })

  it('季号与集号是字符串时也能命中（URL 参数与恢复的进度）', () => {
    const seasons = [
      makeSeason(1, [{ index: 1, title: '第一集' }, { index: 2, title: '第二集' }]),
      makeSeason(2, [{ index: 3, title: '第二季第三集' }]),
    ]
    assert.deepEqual(findEpisode(seasons, '2', '3'), { index: 3, title: '第二季第三集' })
    assert.deepEqual(findEpisode(seasons, ' 1 ', 2), { index: 2, title: '第二集' })
    assert.deepEqual(findEpisode(seasons, 2, '03'), { index: 3, title: '第二季第三集' })
  })

  it('季号与集号非法时不误命中无序号数据', () => {
    const seasons = [
      { index: 1, episodes: [{ title: '没有集号' }] },
      makeSeason(2, [{ index: 1, title: '有集号' }]),
    ]
    assert.equal(findEpisode(seasons, 1, undefined), null)
    assert.equal(findEpisode(seasons, 'abc', 1), null)
  })

  it('季号不存在时回退到第一季', () => {
    const seasons = [
      makeSeason(1, [{ index: 1, title: '兜底集' }]),
      makeSeason(3, [{ index: 1, title: '第三季集' }]),
    ]
    assert.deepEqual(findEpisode(seasons, 99, 1), { index: 1, title: '兜底集' })
  })

  it('集号不存在或季数据非法时返回 null', () => {
    const seasons = [makeSeason(1, [{ index: 1, title: '第一集' }])]
    assert.equal(findEpisode(seasons, 1, 999), null)
    assert.equal(findEpisode([makeSeason(1, null)], 1, 1), null)
    assert.equal(findEpisode([null, undefined], 1, 1), null)
  })

  it('空数据与非法输入返回 null', () => {
    assert.equal(findEpisode([], 1, 1), null)
    assert.equal(findEpisode(null, 1, 1), null)
    assert.equal(findEpisode(undefined, 1, 1), null)
    assert.equal(findEpisode({}, 1, 1), null)
  })
})

describe('flattenEpisodes', () => {
  it('按季顺序拍平并写入季号', () => {
    const seasons = [
      makeSeason(1, [{ index: 1, title: 'A' }, { index: 2, title: 'B' }]),
      makeSeason(2, [{ index: 1, title: 'C' }]),
    ]
    assert.deepEqual(flattenEpisodes(seasons), [
      { index: 1, title: 'A', season: 1 },
      { index: 2, title: 'B', season: 1 },
      { index: 1, title: 'C', season: 2 },
    ])
    assert.equal(flattenEpisodes(seasons).length, 3)
    assert.equal(seasons[0].episodes[0].season, undefined)
  })

  it('季号为 0 时回退为 1，且不修改原分集对象', () => {
    const episode = { index: 1, title: 'X', season: 99 }
    const flattened = flattenEpisodes([makeSeason(0, [episode])])
    assert.deepEqual(flattened, [{ index: 1, title: 'X', season: 1 }])
    assert.equal(episode.season, 99)
  })

  it('分集倒序或乱序时按季号集号升序排列', () => {
    const seasons = [
      makeSeason(2, [{ index: 2, title: 'S2E2' }, { index: 1, title: 'S2E1' }]),
      makeSeason(1, [{ index: 3, title: 'S1E3' }, { index: 1, title: 'S1E1' }]),
    ]
    assert.deepEqual(flattenEpisodes(seasons).map((item) => `${item.season}-${item.index}`), [
      '1-1', '1-3', '2-1', '2-2',
    ])
  })

  it('同一季重复集号只保留第一次出现，缺集号的异常项不丢失', () => {
    const seasons = [makeSeason(1, [
      { index: 2, title: '先出现的重复项' },
      { index: 2, title: '后出现的重复项' },
      { title: '缺集号' },
      { index: 1, title: '第一集' },
    ])]
    const flattened = flattenEpisodes(seasons)
    assert.equal(flattened.filter((item) => item.index === 2).length, 1)
    assert.deepEqual(flattened.map((item) => item.title), ['第一集', '先出现的重复项', '缺集号'])
  })

  it('字符串集号归一为数字，上一集下一集比较不再失配', () => {
    const flattened = flattenEpisodes([makeSeason(1, [{ index: '2', title: 'B' }, { index: '1', title: 'A' }])])
    assert.deepEqual(flattened, [
      { index: 1, title: 'A', season: 1 },
      { index: 2, title: 'B', season: 1 },
    ])
  })

  it('读取分集列表时坏数据统一回退空数组，避免详情页白屏', () => {
    assert.deepEqual(getSeasonEpisodes(makeSeason(1, 'not-an-array')), [])
    assert.deepEqual(getSeasonEpisodes({ index: 2, episodes: [null, { index: 1 }, false, 'oops'] }), [{ index: 1 }])
    assert.deepEqual(getSeasonEpisodes(null), [])
    assert.deepEqual(getSeasonEpisodes({}), [])
    assert.deepEqual(getSeasonEpisodes('oops'), [])
  })

  it('跳过空季、空分集与非数组数据', () => {
    assert.deepEqual(flattenEpisodes([
      null,
      undefined,
      {},
      makeSeason(1, 'not-an-array'),
      makeSeason(2, [null, { index: 1, title: '有效' }, false]),
    ]), [{ index: 1, title: '有效', season: 2 }])
    assert.deepEqual(flattenEpisodes(null), [])
    assert.deepEqual(flattenEpisodes({}), [])
    assert.deepEqual(flattenEpisodes('oops'), [])
  })
})
