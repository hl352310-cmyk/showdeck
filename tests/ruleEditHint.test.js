import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { cleanFixTarget, describeFixTargetHint } from '../src/utils/ruleEditHint.js'

describe('规则编辑建议字段', () => {
  it('有字段名时给出中文建议并点名字段', () => {
    const hint = describeFixTargetHint('search.link')
    assert.match(hint, /体检建议/)
    assert.match(hint, /search\.link/)
    assert.match(hint, /重新体检/)
  })

  it('空白、非字符串与危险输入不生成提示', () => {
    for (const raw of ['', '   ', null, undefined, 42, {}, []]) {
      assert.equal(describeFixTargetHint(raw), '')
    }
  })

  it('先裁剪首尾空白，避免生成只有空格的字段名', () => {
    assert.equal(cleanFixTarget('  siteUrl  '), 'siteUrl')
    assert.equal(describeFixTargetHint('  siteUrl  '), describeFixTargetHint('siteUrl'))
  })
})
