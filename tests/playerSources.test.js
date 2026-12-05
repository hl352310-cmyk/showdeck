import test from 'node:test'
import assert from 'node:assert/strict'
import { describeSourceSwitch } from '../src/utils/playerSources.js'

test('多来源提示只在有两个以上来源时出现', () => {
  assert.equal(describeSourceSwitch(false, 1), '')
  assert.equal(describeSourceSwitch(false, 0), '')
  assert.match(describeSourceSwitch(false, 2), /规则提供/)
})

test('切换中优先显示忙碌原因，读屏与视觉口径一致', () => {
  const text = describeSourceSwitch(true, 3)
  assert.match(text, /正在切换来源/)
  assert.equal(describeSourceSwitch(true, 0), text)
})
