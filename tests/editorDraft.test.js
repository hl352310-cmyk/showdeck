import test from 'node:test'
import assert from 'node:assert/strict'
import {
  describePreviewTestDisabled,
  describeSampleLoad,
  isEditorFormDirty,
} from '../src/utils/editorDraft.js'

/** 与页面里的 createEmptyForm() 等价的空白表单。 */
function emptyForm() {
  return {
    name: '',
    siteUrl: '',
    description: '',
    version: '1.0.0',
    selectors: {
      search: { urlTemplate: '', list: '', title: '', link: '' },
      detail: { seasons: '', episodes: '', episodeTitle: '', episodeLink: '' },
      play: { videoSrc: '' },
    },
  }
}

test('空白表单与缺省字段都不算已填写', () => {
  assert.equal(isEditorFormDirty(emptyForm(), emptyForm()), false)
  assert.equal(isEditorFormDirty({}, emptyForm()), false)
  assert.equal(isEditorFormDirty(null, emptyForm()), false)
})

test('基本信息与 selectors 任一非空都算已填写', () => {
  const nameChanged = emptyForm()
  nameChanged.name = '  我的规则  '
  assert.equal(isEditorFormDirty(nameChanged, emptyForm()), true)

  const selectorChanged = emptyForm()
  selectorChanged.selectors.search.urlTemplate = '  '
  assert.equal(isEditorFormDirty(selectorChanged, emptyForm()), false)
  selectorChanged.selectors.search.list = '.item'
  assert.equal(isEditorFormDirty(selectorChanged, emptyForm()), true)

  const playChanged = emptyForm()
  playChanged.selectors.play.videoSrc = 'video@src'
  assert.equal(isEditorFormDirty(playChanged, emptyForm()), true)
})

test('版本保持默认 1.0.0 不算填写，改成其他值算填写', () => {
  const form = emptyForm()
  form.version = ' 1.0.0 '
  assert.equal(isEditorFormDirty(form, emptyForm()), false)
  form.version = '2.0.0'
  assert.equal(isEditorFormDirty(form, emptyForm()), true)
})

test('测试解析按钮在未粘贴 HTML 时说明原因', () => {
  assert.equal(describePreviewTestDisabled(true), '')
  assert.match(describePreviewTestDisabled(false), /请先粘贴一段 HTML/)
})

test('载入示例的中文提示区分首次点击与确认态', () => {
  assert.equal(describeSampleLoad(false, false), '')
  assert.match(describeSampleLoad(true, false), /再点一次/)
  assert.match(describeSampleLoad(true, true), /覆盖/)
})
