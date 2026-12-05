import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { resolveResumePosition } from '../src/utils/playbackResume.js'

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

  it('时长未知或无效时按已记录秒数还原', () => {
    for (const total of [0, undefined, null, Infinity, NaN, -10]) {
      assert.equal(resolveResumePosition({ positionSeconds: 42 }, total), 42)
    }
  })
})
