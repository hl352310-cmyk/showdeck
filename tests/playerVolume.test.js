import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_RESTORE_VOLUME,
  clampVolume,
  resolveMuteToggle,
  resolveVolumeDelta,
  resolveVolumeInput,
} from '../src/utils/playerVolume.js'

describe('clampVolume', () => {
  it('钳制到 0–1 并保留一位小数', () => {
    assert.equal(clampVolume(0.45), 0.5)
    assert.equal(clampVolume(1.9), 1)
    assert.equal(clampVolume(-3), 0)
    assert.equal(clampVolume(0.30000000000000004), 0.3)
  })

  it('脏数据回退为静音', () => {
    for (const value of [null, undefined, NaN, '', 'abc', {}, []]) {
      assert.equal(clampVolume(value), 0)
    }
  })
})

describe('resolveVolumeInput', () => {
  it('滑块归零自动静音，调高自动取消静音', () => {
    assert.deepEqual(resolveVolumeInput(0), { volume: 0, muted: true })
    assert.deepEqual(resolveVolumeInput('0.4'), { volume: 0.4, muted: false })
    assert.deepEqual(resolveVolumeInput(2), { volume: 1, muted: false })
  })
})

describe('resolveVolumeDelta', () => {
  it('从零音量按加键能真正恢复声音', () => {
    assert.deepEqual(resolveVolumeDelta(0, true, 0.1), { volume: 0.1, muted: false })
    assert.deepEqual(resolveVolumeDelta(0, false, 0.1), { volume: 0.1, muted: false })
  })

  it('静音状态下按加键先恢复原音量，再逐级上调', () => {
    assert.deepEqual(resolveVolumeDelta(0.6, true, 0.1), { volume: 0.7, muted: false })
  })

  it('下调到零自动静音，非静音状态微调不会误静音', () => {
    assert.deepEqual(resolveVolumeDelta(0.1, false, -0.1), { volume: 0, muted: true })
    assert.deepEqual(resolveVolumeDelta(0.5, false, -0.1), { volume: 0.4, muted: false })
    assert.deepEqual(resolveVolumeDelta(0.5, true, -0.1), { volume: 0.4, muted: true })
  })

  it('越界与无效步长不改变状态', () => {
    assert.deepEqual(resolveVolumeDelta(1, false, 0.1), { volume: 1, muted: false })
    assert.deepEqual(resolveVolumeDelta(0.2, false, 0), { volume: 0.2, muted: false })
    assert.deepEqual(resolveVolumeDelta(0.2, false, NaN), { volume: 0.2, muted: false })
  })
})

describe('resolveMuteToggle', () => {
  it('零音量点取消静音会恢复可听音量', () => {
    assert.deepEqual(resolveMuteToggle(0, true), { volume: DEFAULT_RESTORE_VOLUME, muted: false })
    assert.deepEqual(resolveMuteToggle(0, false), { volume: DEFAULT_RESTORE_VOLUME, muted: false })
  })

  it('正常音量静音 / 取消静音保留原音量', () => {
    assert.deepEqual(resolveMuteToggle(0.3, false), { volume: 0.3, muted: true })
    assert.deepEqual(resolveMuteToggle(0.3, true), { volume: 0.3, muted: false })
  })
})
