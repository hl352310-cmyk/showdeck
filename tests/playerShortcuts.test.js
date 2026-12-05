import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { shouldHandlePlayerShortcut } from '../src/utils/playerShortcuts.js'

/** 用最少字段模拟 keydown 目标。 */
function eventFor(target, extras = {}) {
  return { target, ...extras }
}

describe('播放器快捷键焦点守卫', () => {
  it('输入框、文本域、下拉框与可编辑区域让位给控件本身', () => {
    for (const tagName of ['INPUT', 'textarea', 'select', 'BUTTON', 'a']) {
      assert.equal(shouldHandlePlayerShortcut(eventFor({ tagName })), false, `${tagName} 应跳过`)
    }
    assert.equal(shouldHandlePlayerShortcut(eventFor({ tagName: 'DIV', isContentEditable: true })), false)
  })

  it('带按钮 / 链接等交互角色的自定义控件同样让位', () => {
    for (const role of [
      'button', 'link', 'slider', 'combobox', 'textbox',
      'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'spinbutton',
      'searchbox', 'tree', 'treeitem', 'grid', 'gridcell', 'row', 'table',
    ]) {
      const target = { tagName: 'DIV', getAttribute: (name) => (name === 'role' ? role : null) }
      assert.equal(shouldHandlePlayerShortcut(eventFor(target)), false, `${role} 应跳过`)
    }
  })

  it('修饰键组合交给浏览器与读屏软件', () => {
    for (const key of ['altKey', 'ctrlKey', 'metaKey']) {
      assert.equal(shouldHandlePlayerShortcut(eventFor({ tagName: 'BODY' }, { [key]: true })), false)
    }
  })

  it('视频画面与页面空白处正常响应快捷键', () => {
    assert.equal(shouldHandlePlayerShortcut(eventFor({ tagName: 'VIDEO' })), true)
    assert.equal(shouldHandlePlayerShortcut(eventFor({ tagName: 'BODY' })), true)
    assert.equal(shouldHandlePlayerShortcut({}), true)
    assert.equal(shouldHandlePlayerShortcut(null), false)
  })
})
