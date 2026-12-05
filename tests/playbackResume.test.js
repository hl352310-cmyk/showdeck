import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { buildResumeNotice, MAX_RESUME_SECONDS, resolveResumePosition } from '../src/utils/playbackResume.js'

describe('resolveResumePosition 续看位置还原', () => {
  it('正常进度按整秒还原', () => {
    assert.equal(resolveResumePosition({ positionSeconds: 125.8 }, 1200), 125)
    assert.equal(resolveResumePosition('96', 1200), 96)
  })

  it('缺失、负数、非数字的进度从头播放', () => {
    assert.equal(resolveResumePosition(null, 1200), 0)
    assert.equal(resolveResumePosition({}, 1200), 0)
    assert.equal(resolveResumePosition({ positionSeconds: 'abc' }, 1200), 0)
    assert.equal(resolveResumePosition({ positionSeconds: -3 }, 1200), 0)
  })

  it('片尾 5 秒内和超出时长的位置都从头播放', () => {
    assert.equal(resolveResumePosition({ positionSeconds: 1195 }, 1200), 0)
    assert.equal(resolveResumePosition({ positionSeconds: 1500 }, 1200), 0)
    assert.equal(resolveResumePosition({ positionSeconds: 4 }, 8), 0)
    assert.equal(resolveResumePosition({ positionSeconds: 3 }, 8), 0)
    assert.equal(resolveResumePosition({ positionSeconds: 2 }, 8), 2)
  })

  it('不足 5 秒的短片只在最后一秒判定片尾', () => {
    assert.equal(resolveResumePosition({ positionSeconds: 1 }, 4), 1)
    assert.equal(resolveResumePosition({ positionSeconds: 2 }, 4), 2)
    assert.equal(resolveResumePosition({ positionSeconds: 3 }, 4), 0)
    assert.equal(resolveResumePosition({ positionSeconds: 1 }, 3), 1)
    assert.equal(resolveResumePosition({ positionSeconds: 2 }, 3), 0)
  })

  it('时长未知或无效时按已记录秒数还原', () => {
    for (const total of [0, undefined, null, Infinity, NaN, -10]) {
      assert.equal(resolveResumePosition({ positionSeconds: 42 }, total), 42)
    }
  })

  it('超过一天的坏进度不跳转到荒谬位置', () => {
    for (const total of [undefined, 0, 1e15]) {
      assert.equal(resolveResumePosition({ positionSeconds: 1e15 }, total), 0)
      assert.equal(resolveResumePosition({ positionSeconds: MAX_RESUME_SECONDS }, total), 0)
    }
    assert.equal(resolveResumePosition({ positionSeconds: MAX_RESUME_SECONDS - 100 }, undefined), MAX_RESUME_SECONDS - 100)
  })
})

describe('buildResumeNotice 续看提示文案', () => {
  it('不足一分钟给出秒数，不再说「第 0 分钟」', () => {
    assert.equal(buildResumeNotice(42), '已从 00:42 继续播放。')
    assert.equal(buildResumeNotice(5.9), '已从 00:05 继续播放。')
  })

  it('超过一分钟按时分秒格式显示', () => {
    assert.equal(buildResumeNotice(125), '已从 02:05 继续播放。')
    assert.equal(buildResumeNotice(3725), '已从 1:02:05 继续播放。')
  })

  it('零与脏数据不产生提示', () => {
    for (const value of [0, -1, null, undefined, NaN, 'abc', {}]) {
      assert.equal(buildResumeNotice(value), '')
    }
  })
})
