import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { leavingAfterPause, shouldAutoDismiss } from '../src/utils/statusDismiss.js'

describe('shouldAutoDismiss', () => {
  it('普通成功 / 信息提示开启计时', () => {
    assert.equal(shouldAutoDismiss({ autoDismiss: true }), true)
    assert.equal(shouldAutoDismiss({ autoDismiss: true, variant: 'info' }), true)
    assert.equal(shouldAutoDismiss({ autoDismiss: true, variant: 'success' }), true)
  })

  it('未开启、空状态、警告、已隐藏与暂停时不启动计时', () => {
    assert.equal(shouldAutoDismiss({}), false)
    assert.equal(shouldAutoDismiss({ autoDismiss: true, isEmpty: true }), false)
    assert.equal(shouldAutoDismiss({ autoDismiss: true, variant: 'warning' }), false)
    assert.equal(shouldAutoDismiss({ autoDismiss: true, dismissed: true }), false)
    assert.equal(shouldAutoDismiss({ autoDismiss: true, paused: true }), false)
  })

  it('默认参数与非法输入不抛错', () => {
    assert.equal(shouldAutoDismiss(), false)
    assert.equal(shouldAutoDismiss(null), false)
    assert.equal(shouldAutoDismiss({ autoDismiss: 'yes' }), true)
  })
})

describe('leavingAfterPause', () => {
  it('暂停时撤销淡出，避免提示停在半透明', () => {
    assert.equal(leavingAfterPause(true, true), false)
    assert.equal(leavingAfterPause(true, false), false)
  })

  it('未暂停时保留原来的淡出状态', () => {
    assert.equal(leavingAfterPause(false, true), true)
    assert.equal(leavingAfterPause(false, false), false)
    assert.equal(leavingAfterPause(false, undefined), false)
  })
})
