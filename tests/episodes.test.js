import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { findEpisode, flattenEpisodes } from '../src/utils/episodes.js'

/** 构造一季测试数据。 */
function makeSeason(index, episodes) {
  return { index, title: `第 ${index} 季`, episodes }
}

describe('findEpisode', () => {
  it('按季号与集号精确命中', () => {
    const seasons = [
      makeSeason(1, [{ index: 1, title: '第一集' }, { index: 2, title: '第二集' }]),
      makeSeason(2, [{ index: 1, title: '第二季第一集' }]),
    ]
    assert.deepEqual(findEpisode(seasons, 2, 1), { index: 1, title: '第二季第一集' })
    assert.deepEqual(findEpisode(seasons, 1, 2), { index: 2, title: '第二集' })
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
