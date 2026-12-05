/**
 * 播放器浮层按钮禁用原因的纯文案工具。
 * 禁用按钮不会触发读屏点击反馈，原因必须同时出现在 title 与 aria-describedby 中。
 */

/** 本地弹幕文件读取中的禁用原因；空串表示可点击。 */
export function describeImportDisabled(busy) {
  return busy ? '正在读取本地弹幕文件，请稍候。' : ''
}

/** 添加地址按钮的禁用原因；空串表示可点击。 */
export function describeAddDisabled(rawValue) {
  return typeof rawValue === 'string' && rawValue.trim() !== '' ? '' : '请先粘贴一条直链再添加。'
}

/** 规则已满时的统一中文原因；脏数据按未满处理，避免误禁用所有按钮。 */
function ruleLimitReason(rulesCount, maxRules) {
  const count = Number(rulesCount)
  const limit = Number(maxRules)
  if (!Number.isFinite(count) || !Number.isFinite(limit) || count < limit) {
    return ''
  }
  return `规则已满（${Math.floor(count)}/${Math.floor(limit)}），请先删除不需要的规则。`
}

/** 粘贴导入 / 载入示例按钮的禁用原因；空串表示可点击。 */
export function describeRuleImportDisabled(rawValue, rulesCount, maxRules = 5) {
  return ruleLimitReason(rulesCount, maxRules) ||
    (typeof rawValue === 'string' && rawValue.trim() !== '' ? '' : '请先粘贴规则 JSON，或载入示例规则。')
}

/** 文件导入按钮的禁用原因：读取中或规则已满。 */
export function describeRuleFileDisabled(busy, rulesCount, maxRules = 5) {
  return busy ? '正在读取规则文件，请稍候。' : ruleLimitReason(rulesCount, maxRules)
}

/**
 * 设置页 Token 三个操作的禁用原因；空串表示按钮可点。
 * 原因必须同时出现在 title 与 aria-describedby 中，读屏用户才知道下一步做什么。
 */
export function describeTokenActionDisabled(action, options = {}) {
  const source = options !== null && typeof options === 'object' ? options : {}
  const draft = typeof source.draft === 'string' ? source.draft.trim() : ''
  const configured = Boolean(source.configured)
  if (action === 'test') {
    if (source.testing) {
      return '正在测试连接，请稍候。'
    }
    return draft ? '' : '请先填写 Token 再测试连接。'
  }
  if (action === 'clear') {
    return configured || draft ? '' : '当前没有已保存的 Token，也没有可清除的输入。'
  }
  return draft ? '' : '请先填写 Token；清空请点「清除」。'
}

/**
 * 首页搜索按钮在空白输入 / 搜索中的禁用原因；空串表示可点击。
 * 禁用按钮不会触发读屏反馈，原因要同时出现在 title 与 aria-describedby 中。
 */
export function describeSearchDisabled(rawValue, searching = false) {
  if (searching) {
    return '正在搜索，请稍候。'
  }
  return typeof rawValue === 'string' && rawValue.trim() !== ''
    ? ''
    : '请先输入剧名再搜索。'
}

/**
 * 日程页「从 TMDB 导入」按钮的禁用原因。
 * 没有在追的剧时按钮点不动，读屏用户需要知道下一步先去追剧。
 */
export function describeCalendarImportDisabled(importing, followingCount) {
  if (importing) {
    return '正在导入播出日期，请稍候。'
  }
  if (!Number(followingCount)) {
    return '还没有在追的剧，请先在详情页标记「我在追」。'
  }
  return ''
}

/**
 * 日程页「开启本地提醒」按钮的禁用原因；已开启时按钮不渲染，这里只处理禁用态。
 */
export function describeNoticeDisabled(requesting, permission) {
  if (requesting) {
    return '正在等待浏览器授权，请稍候。'
  }
  if (permission === 'denied') {
    return '通知已被拒绝，请在浏览器站点设置中允许后重试。'
  }
  if (permission === 'unsupported') {
    return '当前浏览器不支持本地通知。'
  }
  return ''
}

/**
 * 规则体检「开始体检」按钮的禁用原因；体检中或关键词为空时给出下一步。
 */
export function describeHealthStartDisabled(busy, keyword) {
  if (busy) {
    return '正在体检，请稍候。'
  }
  return typeof keyword === 'string' && keyword.trim() !== ''
    ? ''
    : '请先输入一个剧名或关键词再体检。'
}

/** 体检关键词输入框在体检进行中的禁用原因；读屏用户需要知道为什么暂时不能改词。 */
export function describeHealthInputDisabled(busy) {
  return busy ? '正在体检，完成后才能修改关键词。' : ''
}

/** 规则编辑器「清空 HTML」按钮在没有内容时的禁用原因；空白字符同样视为无需清空。 */
export function describeEditorClearDisabled(rawValue) {
  return typeof rawValue === 'string' && rawValue.trim() !== ''
    ? ''
    : '还没有粘贴 HTML，无需清空。'
}

/**
 * 播放器上一集 / 下一集按钮的禁用原因。
 * 边界集数处按钮点不动，读屏用户需要知道已经到头 / 到尾。
 */
export function describeEpisodeNavDisabled(direction, canMove) {
  if (canMove) {
    return ''
  }
  return direction === 'prev' ? '已经是第一集，没有上一集了。' : '已经是最后一集，没有下一集了。'
}

/** 详情页 TMDB 元数据刷新按钮的禁用原因。 */
export function describeMetaRefreshDisabled(loading) {
  return loading ? '正在获取 TMDB 简介与评分，请稍候。' : ''
}

/** 详情页来源切换按钮的禁用原因；切换中与首次解析中要让读屏用户知道按钮为何点不动。 */
export function describeSourceSwitchDisabled(switching, loading) {
  if (switching) {
    return '正在切换来源并重新解析分集，请稍候。'
  }
  if (loading) {
    return '正在加载这部剧的分集，请稍候。'
  }
  return ''
}

/**
 * 播放器核心控件（播放 / 静音 / 音量 / 倍速 / 画中画）的禁用原因。
 * 无地址、解析中、加载失败三种状态都要让读屏用户知道下一步做什么。
 */
export function describePlayerControlsDisabled({ loading = false, error = '', playUrl = '' } = {}) {
  if (typeof error === 'string' && error.trim()) {
    return '视频加载失败，请重试或返回详情页换一集。'
  }
  if (loading) {
    return '正在解析播放地址，请稍候。'
  }
  return typeof playUrl === 'string' && playUrl.trim()
    ? ''
    : '还没有可播放的地址，请返回详情页重新选择分集。'
}

/**
 * 规则仓库预览里单条勾选框的禁用原因。
 * 已导入、本地规则已满、本次勾选已达上限三种情况要分别说清楚。
 */
export function describeRepoRuleDisabled(
  alreadyImported,
  rulesCount,
  maxRules = 5,
  selected = false,
  selectedCount = 0,
) {
  if (alreadyImported) {
    return '这条规则已经导入过了。'
  }
  // 脏数据按「没有上限信息」处理，不能把 null 当 0 而误禁用所有勾选框。
  if (rulesCount === null || rulesCount === undefined || maxRules === null || maxRules === undefined) {
    return ''
  }
  const count = Number(rulesCount)
  const limit = Number(maxRules)
  if (!Number.isFinite(count) || !Number.isFinite(limit)) {
    return ''
  }
  if (count >= limit) {
    return `规则已满（${Math.floor(count)}/${Math.floor(limit)}），请先删除不需要的规则。`
  }
  const remaining = Math.max(0, Math.floor(limit) - Math.floor(count))
  if (!selected && Number(selectedCount) >= remaining) {
    return `本次最多还能勾选 ${remaining} 条，请先取消其他勾选。`
  }
  return ''
}

/**
 * 规则仓库「导入选中规则」按钮的禁用原因。
 * 没勾选与本地规则已满都要说清，避免读屏用户面对点不动的按钮无从下手。
 */
export function describeRepoImportDisabled(selectedCount, rulesCount, maxRules = 5) {
  const limitReason = typeof rulesCount === 'number' && Number.isFinite(rulesCount)
    ? ruleLimitReason(rulesCount, maxRules)
    : ''
  if (limitReason) {
    return limitReason
  }
  return Number(selectedCount) > 0 ? '' : '请先勾选至少一条规则再导入。'
}

/** 规则安装 / 更新弹层在写入期间关闭、取消与勾选框的禁用原因。 */
export function describeInstallBusyDisabled(busy, isUpdate = false) {
  return busy ? `正在${isUpdate ? '更新' : '安装'}规则，请稍候。` : ''
}

/** 首次引导里「进入应用」类按钮在写入模板时的禁用原因。 */
export function describeOnboardingSubmitDisabled(submitting) {
  return submitting ? '正在保存选择并进入应用，请稍候。' : ''
}

/** 仓库拉取类按钮忙碌时的禁用原因；刷新与预览共用同一口径。 */
export function describeRepoActionDisabled(busy) {
  return busy ? '正在拉取仓库内容，请稍候。' : ''
}

/** 「导出全部」按钮在没有规则时的禁用原因。 */
export function describeExportAllDisabled(rulesCount) {
  return Number(rulesCount) > 0 ? '' : '还没有可导出的规则，请先导入或新建一条规则。'
}

/** 内置模板「启用」按钮在规则已满时的禁用原因；脏数据按未满处理，避免误禁用。 */
export function describeTemplateEnableDisabled(rulesCount, maxRules = 5) {
  // null / undefined 表示没有上限信息，不能当成 0 而误禁用所有模板。
  if (rulesCount === null || rulesCount === undefined || maxRules === null || maxRules === undefined) {
    return ''
  }
  const count = Number(rulesCount)
  const limit = Number(maxRules)
  if (!Number.isFinite(count) || !Number.isFinite(limit) || count < limit) {
    return ''
  }
  return `规则已满（${Math.floor(count)}/${Math.floor(limit)}），请先删除不需要的规则再启用模板。`
}

/** 播放进度条禁用原因：核心控件原因优先，其次说明时长未知。 */
export function describeSeekDisabled(controlsReason, duration) {
  if (controlsReason) {
    return controlsReason
  }
  return Number(duration) > 0 ? '' : '视频时长尚未加载，暂时无法拖动进度。'
}

const controlHints = {
  describeImportDisabled,
  describeAddDisabled,
  describeRuleImportDisabled,
  describeRuleFileDisabled,
  describeTokenActionDisabled,
  describeSearchDisabled,
  describeCalendarImportDisabled,
  describeNoticeDisabled,
  describeHealthStartDisabled,
  describeHealthInputDisabled,
  describeEditorClearDisabled,
  describeInstallBusyDisabled,
  describeMetaRefreshDisabled,
  describeSourceSwitchDisabled,
  describeEpisodeNavDisabled,
  describeOnboardingSubmitDisabled,
  describeExportAllDisabled,
  describeTemplateEnableDisabled,
  describeRepoActionDisabled,
  describePlayerControlsDisabled,
  describeRepoImportDisabled,
  describeRepoRuleDisabled,
  describeSeekDisabled,
}
export default controlHints
