import test from 'node:test'
import assert from 'node:assert/strict'
import { describeAddDisabled, describeCalendarImportDisabled, describeEditorClearDisabled, describeEpisodeNavDisabled, describeExportAllDisabled, describeHealthInputDisabled, describeHealthStartDisabled, describeImportDisabled, describeInstallBusyDisabled, describeMetaRefreshDisabled, describeSourceSwitchDisabled, describeOnboardingSubmitDisabled, describePlayerControlsDisabled, describeRepoActionDisabled, describeRepoImportDisabled, describeRepoRuleDisabled, describeRuleFileDisabled, describeRuleImportDisabled, describeNoticeDisabled, describeSearchDisabled, describeSeekDisabled, describeTemplateEnableDisabled, describeTokenActionDisabled } from '../src/utils/controlHints.js'

test('导入按钮只在读取中说明禁用原因', () => {
  assert.equal(describeImportDisabled(false), '')
  assert.match(describeImportDisabled(true), /正在读取/)
})

test('规则编辑器清空 HTML 按钮在没有内容时说明禁用原因', () => {
  assert.match(describeEditorClearDisabled(''), /无需清空/)
  assert.match(describeEditorClearDisabled('  \n '), /无需清空/)
  assert.match(describeEditorClearDisabled(null), /无需清空/)
  assert.equal(describeEditorClearDisabled('<div>示例</div>'), '')
})

test('添加按钮在空白输入时说明禁用原因', () => {
  assert.match(describeAddDisabled(''), /请先粘贴/)
  assert.match(describeAddDisabled('   '), /请先粘贴/)
  assert.match(describeAddDisabled(null), /请先粘贴/)
  assert.equal(describeAddDisabled('  https://example.com/a.vtt  '), '')
})

test('规则导入按钮在空白输入与满额时说明原因', () => {
  assert.match(describeRuleImportDisabled('', 0, 5), /请先粘贴规则 JSON/)
  assert.match(describeRuleImportDisabled(null, 0, 5), /请先粘贴规则 JSON/)
  assert.equal(describeRuleImportDisabled('{"name":"规则"}', 2, 5), '')
  assert.match(describeRuleImportDisabled('{"name":"规则"}', 5, 5), /规则已满（5\/5）/)
  assert.match(describeRuleImportDisabled('', 5, 5), /规则已满/)
})

test('规则文件按钮区分读取中与满额原因', () => {
  assert.equal(describeRuleFileDisabled(false, 1, 5), '')
  assert.match(describeRuleFileDisabled(true, 1, 5), /正在读取规则文件/)
  assert.match(describeRuleFileDisabled(false, 5, 5), /规则已满/)
  assert.equal(describeRuleFileDisabled(null, 0, 5), '')
})

test('Token 三个按钮分别给出中文禁用原因', () => {
  assert.match(describeTokenActionDisabled('save', { draft: '  ' }), /请先填写 Token/)
  assert.equal(describeTokenActionDisabled('save', { draft: 'token' }), '')
  assert.match(describeTokenActionDisabled('clear', { draft: '', configured: false }), /没有已保存的 Token/)
  assert.equal(describeTokenActionDisabled('clear', { draft: '', configured: true }), '')
  assert.match(describeTokenActionDisabled('test', { draft: '' }), /填写 Token 再测试/)
  assert.match(describeTokenActionDisabled('test', { draft: 'token', testing: true }), /正在测试连接/)
  assert.equal(describeTokenActionDisabled('test', { draft: 'token' }), '')
  assert.match(describeTokenActionDisabled('save', null), /请先填写 Token/)
})

test('首页搜索按钮在空白输入与搜索中给出中文禁用原因', () => {
  assert.match(describeSearchDisabled(''), /请先输入剧名/)
  assert.match(describeSearchDisabled('   '), /请先输入剧名/)
  assert.match(describeSearchDisabled(null), /请先输入剧名/)
  assert.equal(describeSearchDisabled('  某某剧  '), '')
  assert.match(describeSearchDisabled('某某剧', true), /正在搜索/)
})


test('日程导入按钮在导入中与无追剧时给出中文原因', () => {
  assert.equal(describeCalendarImportDisabled(false, 2), '')
  assert.match(describeCalendarImportDisabled(false, 0), /先在详情页标记/)
  assert.match(describeCalendarImportDisabled(false, null), /先在详情页标记/)
  assert.match(describeCalendarImportDisabled(true, 2), /正在导入/)
})

test('提醒按钮在授权中、拒绝与不支持时说明原因', () => {
  assert.equal(describeNoticeDisabled(false, 'default'), '')
  assert.match(describeNoticeDisabled(true, 'default'), /正在等待/)
  assert.match(describeNoticeDisabled(false, 'denied'), /站点设置/)
  assert.match(describeNoticeDisabled(false, 'unsupported'), /不支持/)
})


test('体检按钮在忙碌与空白关键词时说明原因', () => {
  assert.equal(describeHealthStartDisabled(false, '某某剧'), '')
  assert.match(describeHealthStartDisabled(false, '  '), /先输入/)
  assert.match(describeHealthStartDisabled(false, null), /先输入/)
  assert.match(describeHealthStartDisabled(true, '某某剧'), /正在体检/)
})


test('详情页元数据刷新按钮只在加载中说明原因', () => {
  assert.equal(describeMetaRefreshDisabled(false), '')
  assert.match(describeMetaRefreshDisabled(true), /正在获取/)
})


test('播放器切集按钮在首尾集说明原因', () => {
  assert.equal(describeEpisodeNavDisabled('prev', true), '')
  assert.equal(describeEpisodeNavDisabled('next', true), '')
  assert.match(describeEpisodeNavDisabled('prev', false), /第一集/)
  assert.match(describeEpisodeNavDisabled('next', false), /最后一集/)
})

test('播放器核心控件按失败、解析中与无地址给出中文禁用原因', () => {
  assert.equal(describePlayerControlsDisabled({ loading: false, playUrl: 'https://example.com/a.mp4' }), '')
  assert.match(describePlayerControlsDisabled({ error: '视频加载失败' }), /加载失败/)
  assert.match(describePlayerControlsDisabled({ loading: true }), /正在解析/)
  assert.match(describePlayerControlsDisabled({ playUrl: '' }), /没有可播放的地址/)
  assert.match(describePlayerControlsDisabled(), /没有可播放的地址/)
})

test('进度条在无地址时沿用核心原因，时长未知时单独说明', () => {
  assert.equal(describeSeekDisabled('', 120), '')
  assert.match(describeSeekDisabled('', 0), /时长尚未加载/)
  assert.match(describeSeekDisabled('正在解析播放地址，请稍候。', 0), /正在解析/)
})

test('内置模板启用按钮在规则已满时说明原因', () => {
  assert.equal(describeTemplateEnableDisabled(2, 5), '')
  const full = describeTemplateEnableDisabled(5, 5)
  assert.match(full, /规则已满（5\/5）/)
  // 停用不会释放名额，提示不能引导用户去做无效操作。
  assert.doesNotMatch(full, /停用/)
  assert.equal(describeTemplateEnableDisabled(null, 5), '')
  assert.equal(describeTemplateEnableDisabled(2, null), '')
})

test('体检关键词输入框在体检中说明禁用原因', () => {
  assert.equal(describeHealthInputDisabled(false), '')
  assert.match(describeHealthInputDisabled(true), /完成后才能修改关键词/)
})

test('详情页来源切换按钮区分切换中与首次加载原因', () => {
  assert.equal(describeSourceSwitchDisabled(false, false), '')
  assert.match(describeSourceSwitchDisabled(true, false), /正在切换来源/)
  assert.match(describeSourceSwitchDisabled(false, true), /正在加载这部剧的分集/)
  assert.match(describeSourceSwitchDisabled(true, true), /正在切换来源/)
})

test('安装弹层忙碌时关闭与勾选框说明原因', () => {
  assert.equal(describeInstallBusyDisabled(false), '')
  assert.match(describeInstallBusyDisabled(true), /正在安装规则/)
  assert.match(describeInstallBusyDisabled(true, true), /正在更新规则/)
})

test('首次引导按钮在写入模板时说明原因', () => {
  assert.equal(describeOnboardingSubmitDisabled(false), '')
  assert.match(describeOnboardingSubmitDisabled(true), /正在保存选择/)
})

test('仓库拉取按钮忙碌时说明原因', () => {
  assert.equal(describeRepoActionDisabled(false), '')
  assert.match(describeRepoActionDisabled(true), /正在拉取仓库内容/)
})

test('导出全部按钮在没有规则时说明原因', () => {
  assert.equal(describeExportAllDisabled(1), '')
  assert.match(describeExportAllDisabled(0), /还没有可导出的规则/)
  assert.match(describeExportAllDisabled(null), /还没有可导出的规则/)
})

test('仓库导入按钮在没勾选与满额时说明原因', () => {
  assert.equal(describeRepoImportDisabled(2, 1, 5), '')
  assert.match(describeRepoImportDisabled(0, 1, 5), /勾选至少一条/)
  assert.match(describeRepoImportDisabled(2, 5, 5), /规则已满/)
  assert.match(describeRepoImportDisabled(0, 5, 5), /规则已满/)
})

test('仓库预览勾选框分别说明已导入、满额与勾选上限', () => {
  assert.equal(describeRepoRuleDisabled(false, 1, 5, false, 0), '')
  assert.match(describeRepoRuleDisabled(true, 1, 5, false, 0), /已经导入/)
  assert.match(describeRepoRuleDisabled(false, 5, 5, false, 0), /规则已满/)
  assert.match(describeRepoRuleDisabled(false, 2, 5, false, 3), /最多还能勾选 3 条/)
  assert.equal(describeRepoRuleDisabled(false, 2, 5, true, 3), '')
  assert.equal(describeRepoRuleDisabled(false, null, null, false, 0), '')
})
