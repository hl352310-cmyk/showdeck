import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseProgressKey,
  save,
  get,
  getByEpisode,
  listByDrama,
  listRecent,
  getRecent,
  markFollowing,
  unmarkFollowing,
  toggleFollowing,
  isFollowing,
  listFollowing,
  getFollowingArchive,
  isRememberProgress,
  clear,
} from '../src/services/progressService.js'

const originalWindow = globalThis.window

/** 用内存 Map 模拟 localStorage，settings 默认「记住进度」。 */
function installStorage(seed = {}, { remember = true } = {}) {
  const map = new Map(Object.entries(seed))
  map.set('drama_hub:settings', JSON.stringify({ rememberProgress: remember }))
  globalThis.window = {
    localStorage: {
      getItem: (key) => (map.has(key) ? map.get(key) : null),
      setItem: (key, value) => { map.set(key, String(value)) },
      removeItem: (key) => { map.delete(key) },
      clear: () => map.clear(),
    },
  }
  return map
}

function restoreGlobals() {
  if (originalWindow === undefined) {
    delete globalThis.window
  } else {
    globalThis.window = originalWindow
  }
}

describe('parseProgressKey', () => {
  it('从右往左解析季与集，dramaId 自身含冒号也不丢', () => {
    assert.deepEqual(parseProgressKey('d1:2:3'), { dramaId: 'd1', season: 2, episode: 3 })
    assert.deepEqual(parseProgressKey('http:d1:S2:E3'.replace('S2', '2').replace('E3', '3')), {
      dramaId: 'http:d1', season: 2, episode: 3,
    })
  })

  it('非法键返回空结构', () => {
    assert.deepEqual(parseProgressKey(''), { dramaId: '', season: 0, episode: 0 })
    assert.deepEqual(parseProgressKey('d1:2'), { dramaId: '', season: 0, episode: 0 })
    assert.deepEqual(parseProgressKey('d1:x:3'), { dramaId: '', season: 0, episode: 0 })
    assert.deepEqual(parseProgressKey(null), { dramaId: '', season: 0, episode: 0 })
  })

  it('小数、零与带空白的季集号不作为合法进度键', () => {
    assert.deepEqual(parseProgressKey('d1:1.5:2'), { dramaId: '', season: 0, episode: 0 })
    assert.deepEqual(parseProgressKey('d1:0:2'), { dramaId: '', season: 0, episode: 0 })
    assert.deepEqual(parseProgressKey('d1:1: 2 '), { dramaId: '', season: 0, episode: 0 })
    assert.deepEqual(parseProgressKey('d1:1:Infinity'), { dramaId: '', season: 0, episode: 0 })
  })
})

describe('进度存取', () => {
  afterEach(() => {
    restoreGlobals()
  })

  it('保存后按 key 与季集都能读回，百分比与完成态自动推导', () => {
    installStorage()
    const ok = save({
      dramaId: 'd1', season: 1, episode: 3, positionSeconds: 270, durationSeconds: 300,
      title: '测试剧', coverUrl: 'https://example.com/c.jpg',
    })
    assert.equal(ok, true)
    const progress = get('d1:1:3')
    assert.equal(progress.percent, 90)
    assert.equal(progress.completed, false)
    assert.equal(getByEpisode('d1', 1, 3).positionSeconds, 270)
  })

  it('观看超过 95% 自动视为已看完', () => {
    installStorage()
    save({ dramaId: 'd1', season: 1, episode: 1, positionSeconds: 96, durationSeconds: 100 })
    assert.equal(get('d1:1:1').completed, true)
  })

  it('缺少 dramaId 或集数时拒绝保存', () => {
    installStorage()
    assert.equal(save({ season: 1, episode: 1, positionSeconds: 10, durationSeconds: 100 }), false)
    assert.equal(save({ dramaId: 'd1', season: 1, episode: 0, positionSeconds: 10, durationSeconds: 100 }), false)
  })

  it('关闭「记住进度」后 save 返回 false 且不写盘，get 返回 null', () => {
    const map = installStorage({}, { remember: false })
    assert.equal(save({ dramaId: 'd1', season: 1, episode: 1, positionSeconds: 10, durationSeconds: 100 }), false)
    assert.equal(map.has('drama_hub:progress'), false)
    assert.equal(get('d1:1:1'), null)
    assert.equal(isRememberProgress(), false)
  })

  it('从头播放时沿用上次总时长与完成态', () => {
    installStorage()
    save({ dramaId: 'd1', season: 1, episode: 2, positionSeconds: 100, durationSeconds: 200, completed: true })
    save({ dramaId: 'd1', season: 1, episode: 2, positionSeconds: 0, durationSeconds: 0 })
    const progress = get('d1:1:2')
    assert.equal(progress.durationSeconds, 200)
    assert.equal(progress.completed, true)
  })

  it('脏进度数据读取时安全回退', () => {
    installStorage({ 'drama_hub:progress': '{"d1:1:1":"坏数据"}' })
    assert.equal(get('d1:1:1'), null)
    assert.deepEqual(listByDrama('d1'), [])
  })
})

describe('最近观看与历史', () => {
  afterEach(() => {
    restoreGlobals()
  })

  it('一部剧只保留最新一条，按观看时间倒序', () => {
    installStorage()
    save({ dramaId: 'd1', season: 1, episode: 1, positionSeconds: 10, durationSeconds: 100, title: '剧甲', updatedAt: '2026-01-01T00:00:00.000Z' })
    save({ dramaId: 'd2', season: 1, episode: 1, positionSeconds: 10, durationSeconds: 100, title: '剧乙', updatedAt: '2026-01-02T00:00:00.000Z' })
    save({ dramaId: 'd1', season: 1, episode: 2, positionSeconds: 20, durationSeconds: 100, title: '剧甲', updatedAt: '2026-01-03T00:00:00.000Z' })
    const recent = listRecent()
    assert.equal(recent.length, 2)
    assert.equal(recent[0].dramaId, 'd1')
    assert.equal(recent[0].episode, 2)
    assert.equal(recent[1].dramaId, 'd2')
    assert.equal(getRecent('d1').episode, 2)
  })

  it('listByDrama 只返回指定剧的记录', () => {
    installStorage()
    save({ dramaId: 'd1', season: 1, episode: 1, positionSeconds: 10, durationSeconds: 100 })
    save({ dramaId: 'd2', season: 1, episode: 1, positionSeconds: 10, durationSeconds: 100 })
    assert.equal(listByDrama('d1').length, 1)
    assert.deepEqual(listByDrama('不存在的剧'), [])
  })

  it('保存时携带的播放上下文写入历史，供首页续看', () => {
    installStorage()
    save({
      dramaId: 'd1', season: 1, episode: 1, positionSeconds: 10, durationSeconds: 100,
      context: { ruleId: 'r1', drama: { title: '剧甲' } },
    })
    assert.equal(getRecent('d1').context.ruleId, 'r1')
  })
})

describe('我在追', () => {
  afterEach(() => {
    restoreGlobals()
  })

  it('标记、判断、切换与取消', () => {
    installStorage()
    assert.equal(isFollowing('d1'), false)
    assert.equal(markFollowing('d1', { title: '剧甲', year: 2020 }), true)
    assert.equal(isFollowing('d1'), true)
    assert.equal(listFollowing()[0].title, '剧甲')
    // 重复标记只补全信息，不产生重复条目
    markFollowing('d1', { coverUrl: 'https://example.com/c.jpg' })
    assert.equal(listFollowing().length, 1)
    assert.equal(listFollowing()[0].coverUrl, 'https://example.com/c.jpg')
    assert.equal(toggleFollowing('d1'), false)
    assert.equal(isFollowing('d1'), false)
  })

  it('兼容旧格式的字符串 id 数组', () => {
    installStorage({ 'drama_hub:following': JSON.stringify(['d1', 'd2']) })
    assert.equal(isFollowing('d1'), true)
    assert.equal(listFollowing().length, 2)
  })

  it('追剧档案自包含详情地址与季集，脱离搜索缓存仍可读取', () => {
    installStorage()
    const seasons = [{ index: 1, episodes: [{ index: 1, title: '第1集', detailUrl: 'https://example.com/e1' }] }]
    markFollowing('d1', {
      title: '剧甲', year: 2020, ruleId: 'r1',
      detailUrl: 'https://example.com/detail/1', seasons,
    })
    const archive = getFollowingArchive('d1')
    assert.equal(archive.detailUrl, 'https://example.com/detail/1')
    assert.equal(archive.seasons.length, 1)
    assert.equal(archive.seasons[0].index, 1)
    assert.equal(archive.ruleId, 'r1')
  })

  it('重复标记不覆盖已存档案，旧格式档案缺省字段安全', () => {
    installStorage()
    const seasons = [{ index: 2, episodes: [] }]
    markFollowing('d1', { title: '剧甲', detailUrl: 'https://example.com/detail/1', seasons })
    markFollowing('d1', { title: '剧甲（改名）' })
    const archive = getFollowingArchive('d1')
    assert.equal(archive.title, '剧甲（改名）')
    assert.equal(archive.detailUrl, 'https://example.com/detail/1')
    assert.equal(archive.seasons[0].index, 2)
    // 老数据（无 detailUrl/seasons）读取不报错，字段安全缺省
    installStorage({ 'drama_hub:following': JSON.stringify([{ dramaId: 'old', title: '老剧' }]) })
    const old = getFollowingArchive('old')
    assert.equal(old.detailUrl, '')
    assert.deepEqual(old.seasons, [])
  })

  it('未追的剧查询档案返回 null', () => {
    installStorage()
    assert.equal(getFollowingArchive('nope'), null)
    assert.equal(getFollowingArchive(''), null)
  })

  it('缺少 dramaId 时抛中文错误', () => {
    installStorage()
    assert.throws(() => markFollowing(''), /[\u4e00-\u9fa5]/)
    assert.throws(() => unmarkFollowing(''), /[\u4e00-\u9fa5]/)
  })

  it('clear 按类型清理数据', () => {
    installStorage()
    save({ dramaId: 'd1', season: 1, episode: 1, positionSeconds: 10, durationSeconds: 100 })
    markFollowing('d1', { title: '剧甲' })
    assert.equal(clear('progress'), true)
    assert.equal(get('d1:1:1'), null)
    assert.equal(isFollowing('d1'), true)
    assert.equal(clear('all'), true)
    assert.equal(isFollowing('d1'), false)
  })
})
