import React, { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import ErrorNotice from '../components/ErrorNotice.jsx'
import StatusMessage from '../components/StatusMessage.jsx'
import sampleRule from '../data/sampleRule.json'
import {
  DISCLAIMER_TEXT,
  RULE_SHARE_DISCLAIMER_TEXT,
  createDefaultDetailSelector,
  createDefaultPlaySelector,
  createDefaultSearchSelector,
} from '../models/schemas.js'
import ruleService from '../services/ruleService.js'
import ruleShareService from '../services/ruleShareService.js'
import { describeEditorClearDisabled } from '../utils/controlHints.js'
import { describePreviewTestDisabled, describeSampleLoad, isEditorFormDirty } from '../utils/editorDraft.js'
import { validateMediaUrl } from '../utils/mediaUrl.js'
import { runPreview, validateSelectorExpression } from '../utils/selectorPreview.js'

/** 选择器写法的通用小抄：新手每填一个字段都能看到。 */
const SELECTOR_TIP =
  '小抄：.名字 选 class，#名字 选 id，标签名直接写；@href 取链接、@src 取图片、@text 取文字。'

/** 用大白话解释 CSS 选择器，避免英文术语。 */
const SELECTOR_HELP =
  'CSS 选择器就是“在网页里找东西的写法”。比如 .card 表示找所有叫 card 的卡片，#main 表示找 id 叫 main 的那一块，a 表示找所有链接。写 a@href 就是“先找到链接，再取出链接里的网址”。不需要写脚本，照着页面结构填这几行就够了。'

const BASIC_FIELDS = [
  {
    key: 'name',
    label: '规则名称',
    description: '给自己看的名字，方便以后在规则列表里找到它。',
    placeholder: '我的规则（示例）',
    required: true,
    help: '随便起一个好记的中文名字，例如“我的示例规则”。这个名字只显示在你自己的应用里。',
    tip: '',
  },
  {
    key: 'siteUrl',
    label: '站点首页地址',
    description: '这个规则对应哪个网站，填它的首页网址。',
    placeholder: 'https://example.com',
    required: true,
    help: '只接受 http:// 或 https:// 开头的公开网址，不能填本机、内网地址，也不能带账号密码。应用不会自动访问这个地址，它只是规则里的一个记录。',
    tip: '填 https://example.com 这样的完整地址；127.0.0.1、localhost、192.168.x.x 会被拒绝。',
  },
  {
    key: 'description',
    label: '描述（选填）',
    description: '一句话说明这条规则是做什么的，方便以后回忆。',
    placeholder: '仅用于练习填写，不是真实站点规则。',
    required: false,
    multiline: true,
    help: '描述只用于自己查看和导出时说明，不影响解析。请只写你有权限使用的站点。',
    tip: '',
  },
  {
    key: 'version',
    label: '规则版本（选填）',
    description: '放进规则仓库时需要；每次修改后加大数字即可。',
    placeholder: '1.0.0',
    required: false,
    help: '版本就是一个编号。复制到规则仓库的 index.json 时需要它，自己单独用可以留空，默认按 1.0.0 处理。',
    tip: '',
  },
]

const SEARCH_FIELDS = [
  {
    key: 'urlTemplate',
    label: '搜索地址模板',
    description: '搜索页的网址，把关键词的位置写成 {keyword}。',
    placeholder: 'https://example.com/search?q={keyword}',
    required: true,
    kind: 'template',
    help: '先打开网站的搜索页，复制浏览器地址栏里的网址，再把搜的词替换成 {keyword}。例如 https://example.com/search?q={keyword}。少了这个占位符，规则就不能搜索。',
    tip: '{keyword} 必须原样保留，花括号和英文都不能改。',
  },
  {
    key: 'list',
    label: '列表项',
    description: '搜索结果里每个剧卡片的选择器。',
    placeholder: '.search-result',
    required: true,
    help: SELECTOR_HELP,
    tip: SELECTOR_TIP,
  },
  {
    key: 'title',
    label: '剧名',
    description: '在每个列表项里，剧名放在哪个位置。',
    placeholder: 'h3 a',
    required: true,
    help: SELECTOR_HELP,
    tip: SELECTOR_TIP,
  },
  {
    key: 'link',
    label: '详情链接',
    description: '在每个列表项里，点进去看详情的链接在哪里。',
    placeholder: 'a@href',
    required: true,
    help: SELECTOR_HELP,
    tip: SELECTOR_TIP,
  },
  {
    key: 'cover',
    label: '封面图（选填）',
    description: '在每个列表项里，剧集海报图片在哪里。',
    placeholder: 'img@src',
    required: false,
    help: SELECTOR_HELP,
    tip: SELECTOR_TIP,
  },
  {
    key: 'year',
    label: '年份（选填）',
    description: '在每个列表项里，播出年份文字在哪里。',
    placeholder: '.meta .year',
    required: false,
    help: SELECTOR_HELP,
    tip: SELECTOR_TIP,
  },
  {
    key: 'region',
    label: '地区（选填）',
    description: '在每个列表项里，地区文字在哪里。',
    placeholder: '.meta .region',
    required: false,
    help: SELECTOR_HELP,
    tip: SELECTOR_TIP,
  },
  {
    key: 'version',
    label: '版本（选填）',
    description: '在每个列表项里，版本文字在哪里。',
    placeholder: '.meta .version',
    required: false,
    help: SELECTOR_HELP,
    tip: SELECTOR_TIP,
  },
]

const DETAIL_FIELDS = [
  {
    key: 'seasons',
    label: '季列表',
    description: '详情页里每一季的标签或按钮，每个季都要能被选中。',
    placeholder: '.season-tab',
    required: true,
    help: SELECTOR_HELP,
    tip: SELECTOR_TIP,
  },
  {
    key: 'seasonTitle',
    label: '季名称（选填）',
    description: '在每个季里面，显示“第 1 季”这类文字的位置。',
    placeholder: 'a@text',
    required: false,
    help: '填 a@text 表示取链接上的文字。不填也能用，应用会自动写成“第 1 季、第 2 季”。',
    tip: SELECTOR_TIP,
  },
  {
    key: 'episodes',
    label: '分集列表',
    description: '每一集所在的条目，一个条目代表一集。',
    placeholder: '.episode-item',
    required: true,
    help: SELECTOR_HELP,
    tip: SELECTOR_TIP,
  },
  {
    key: 'episodeTitle',
    label: '分集标题',
    description: '在每个分集条目里，集数标题放在哪里。',
    placeholder: 'a@text',
    required: true,
    help: '写 a@text 就是取这个链接上显示的文字。如果集数文字直接写在条目里，也可以写 text。',
    tip: SELECTOR_TIP,
  },
  {
    key: 'episodeLink',
    label: '分集链接',
    description: '在每个分集条目里，点进播放页的链接在哪里。',
    placeholder: 'a@href',
    required: true,
    help: SELECTOR_HELP,
    tip: SELECTOR_TIP,
  },
]

const PLAY_FIELDS = [
  {
    key: 'videoSrc',
    label: '播放地址',
    description: '播放页里，视频文件地址放在哪个标签或属性上。',
    placeholder: 'video@src',
    required: true,
    help: '常见写法有 video@src（视频标签自带地址）和 video source@src（地址写在 source 子标签上）。只写地址提取规则，不填任何真实片源。',
    tip: SELECTOR_TIP,
  },
]

const PREVIEW_TABS = [
  { key: 'search', label: '搜索选择器', hint: '测搜索结果列表' },
  { key: 'detail', label: '详情选择器', hint: '测季与分集列表' },
  { key: 'play', label: '播放选择器', hint: '测视频地址' },
]

const PREVIEW_COLUMNS = {
  search: [
    { key: 'title', label: '剧名' },
    { key: 'link', label: '详情链接' },
    { key: 'cover', label: '封面图' },
    { key: 'year', label: '年份' },
    { key: 'region', label: '地区' },
    { key: 'version', label: '版本' },
  ],
  detail: [
    { key: 'season', label: '季' },
    { key: 'episode', label: '集' },
    { key: 'episodeTitle', label: '分集标题' },
    { key: 'episodeLink', label: '分集链接' },
  ],
  play: [{ key: 'videoSrc', label: '播放地址' }],
}

/** 字段中文名，供保存前逐项校验时生成中文提示。 */
const FIELD_LABELS = {
  search: Object.fromEntries(SEARCH_FIELDS.map((field) => [field.key, field.label])),
  detail: Object.fromEntries(DETAIL_FIELDS.map((field) => [field.key, field.label])),
  play: Object.fromEntries(PLAY_FIELDS.map((field) => [field.key, field.label])),
}

/** 生成一份空白表单数据，三组选择器字段与规则规范完全一致。 */
function createEmptyForm() {
  return {
    name: '',
    siteUrl: '',
    description: '',
    version: '1.0.0',
    selectors: {
      search: createDefaultSearchSelector(),
      detail: createDefaultDetailSelector(),
      play: createDefaultPlaySelector(),
    },
  }
}

/** 把示例规则铺进表单；示例本身是 example.com 占位，不含真实站点。 */
function formFromSample() {
  const source = sampleRule && typeof sampleRule === 'object' ? sampleRule : {}
  const sourceSelectors = source.selectors && typeof source.selectors === 'object' ? source.selectors : {}
  const merge = (defaults, groupName) => {
    const group = sourceSelectors[groupName] && typeof sourceSelectors[groupName] === 'object'
      ? sourceSelectors[groupName]
      : {}
    const result = { ...defaults }
    Object.keys(defaults).forEach((key) => {
      result[key] = typeof group[key] === 'string' ? group[key] : ''
    })
    return result
  }
  return {
    name: typeof source.name === 'string' ? source.name : '示例规则',
    siteUrl: typeof source.siteUrl === 'string' ? source.siteUrl : 'https://example.com',
    description: '只用于填写参考的占位示例，不是真实站点规则。',
    version: '1.0.0',
    selectors: {
      search: merge(createDefaultSearchSelector(), 'search'),
      detail: merge(createDefaultDetailSelector(), 'detail'),
      play: merge(createDefaultPlaySelector(), 'play'),
    },
  }
}

/**
 * 单个输入项：中文标签 + 一句话说明 + 输入提示 + 「这是什么？」折叠解释。
 * 所有输入框都有显式 aria-label，且 aria-describedby 指向说明与帮助。
 */
function EditorField({
  id,
  label,
  description,
  placeholder,
  value,
  onChange,
  required = false,
  multiline = false,
  help = '',
  tip = '',
}) {
  const describedBy = [`${id}-desc`, `${id}-help`, tip ? `${id}-tip` : ''].filter(Boolean).join(' ')
  const commonProps = {
    id,
    className: 'editor-input',
    value,
    onChange: (event) => onChange(event.target.value),
    placeholder,
    'aria-label': `${label}：${description}`,
    'aria-describedby': describedBy,
    'aria-required': required,
    spellCheck: false,
    autoComplete: 'off',
  }
  return (
    <div className="editor-field">
      <div className="editor-field-head">
        <label className="editor-field-label" htmlFor={id}>{label}</label>
        <span className={`editor-badge${required ? ' is-required' : ''}`}>
          {required ? '必填' : '选填'}
        </span>
      </div>
      <p className="editor-field-desc" id={`${id}-desc`}>{description}</p>
      {multiline ? (
        <textarea {...commonProps} rows={3} />
      ) : (
        <input {...commonProps} type="text" />
      )}
      {tip ? <p className="editor-field-tip" id={`${id}-tip`}>{tip}</p> : null}
      <details className="editor-help" id={`${id}-help`}>
        <summary>这是什么？</summary>
        <p className="editor-help-body">{help}</p>
      </details>
    </div>
  )
}

/** 规则可视化编辑器：填表 → 用粘贴的 HTML 本地测试 → 保存或导出。 */
export default function RuleEditorPage() {
  const navigate = useNavigate()
  const [form, setForm] = useState(createEmptyForm)
  const [activeGroup, setActiveGroup] = useState('search')
  const [htmlText, setHtmlText] = useState('')
  const [previewResult, setPreviewResult] = useState(null)
  const [previewError, setPreviewError] = useState('')
  const [formError, setFormError] = useState('')
  const [notice, setNotice] = useState({ type: 'info', text: '' })
  const [manualCopyText, setManualCopyText] = useState('')
  // 表单有内容时「载入示例」需二次确认，避免误点把用户填的一半覆盖掉。
  const [confirmSample, setConfirmSample] = useState(false)
  const manualCopyRef = useRef(null)

  /**
   * 输入发生变化时清掉上一次的测试结论，避免页面显示的结果与实际表单不符。
   * 只清结果区，不碰 formError（保存校验的错误仍要留在原地供用户修改）。
   */
  function invalidatePreview() {
    setPreviewResult(null)
    setPreviewError('')
    setConfirmSample(false)
    setNotice((previous) => (previous.type === 'success' || previous.type === 'warning'
      ? { type: 'info', text: '' }
      : previous))
  }

  /** 修改基本信息字段。 */
  function updateBasic(key, value) {
    invalidatePreview()
    setForm((previous) => ({ ...previous, [key]: value }))
  }

  /** 修改某个选择器组里的字段。 */
  function updateSelector(group, key, value) {
    invalidatePreview()
    setForm((previous) => ({
      ...previous,
      selectors: {
        ...previous.selectors,
        [group]: { ...previous.selectors[group], [key]: value },
      },
    }))
  }

  /** 表单内容转成一条默认停用的规则草稿（保存时由 ruleService 补 id 与时间）。 */
  function buildDraftRule() {
    const trim = (value) => (typeof value === 'string' ? value.trim() : '')
    const cleanGroup = (group) => {
      const result = {}
      Object.keys(form.selectors[group]).forEach((key) => {
        result[key] = trim(form.selectors[group][key])
      })
      return result
    }
    return {
      id: '',
      name: trim(form.name),
      siteUrl: trim(form.siteUrl),
      description: trim(form.description),
      version: trim(form.version) || '1.0.0',
      enabled: false,
      selectors: {
        search: cleanGroup('search'),
        detail: cleanGroup('detail'),
        play: cleanGroup('play'),
      },
    }
  }

  /**
   * 保存前的中文校验：先查站点地址安全，再用现有 validateRule 查必填项，
   * 最后逐项检查 CSS 选择器语法。任何一项不过都不写入本地。
   */
  function validateDraft(draft) {
    if (draft.siteUrl) {
      const urlCheck = validateMediaUrl(draft.siteUrl)
      if (!urlCheck.ok) {
        return `站点地址不安全：${urlCheck.message}`
      }
    }
    const check = ruleService.validate({ ...draft, id: 'draft' })
    if (!check.ok) {
      return check.msg
    }
    for (const group of ['search', 'detail', 'play']) {
      for (const [key, expression] of Object.entries(draft.selectors[group])) {
        // urlTemplate 是网址模板，不是 CSS 选择器，不能按选择器语法校验。
        if (!expression || key === 'urlTemplate') {
          continue
        }
        try {
          validateSelectorExpression(expression, FIELD_LABELS[group][key] || key)
        } catch (error) {
          return error.message || '选择器写法不正确，请检查后重试。'
        }
      }
    }
    return ''
  }

  /** 保存为本地规则：沿用 ruleService 的唯一写入口，成功后回规则页并显示中文提示。 */
  function handleSave() {
    const draft = buildDraftRule()
    const error = validateDraft(draft)
    if (error) {
      setFormError(error)
      setNotice({ type: 'info', text: '' })
      return
    }
    try {
      const saved = ruleService.importFromJson(JSON.stringify(draft))
      setFormError('')
      navigate('/rules', {
        state: {
          editorMessage: `已保存规则「${saved.name}」，默认停用。请确认站点与选择器后再到规则列表启用。`,
        },
      })
    } catch (saveError) {
      setFormError(saveError.message || '保存失败，请检查规则内容后重试。')
    }
  }

  /** 导出规则 JSON：复用规则页的导出服务，只包含解析配置。 */
  function handleExport() {
    const draft = buildDraftRule()
    const error = validateDraft(draft)
    if (error) {
      setFormError(error)
      return
    }
    try {
      const { filename, json } = ruleShareService.buildExport(draft)
      ruleShareService.downloadJsonFile(filename, json)
      setFormError('')
      setNotice({ type: 'success', text: `已导出规则文件：${filename}` })
    } catch (exportError) {
      setFormError(exportError.message || '导出失败，请重试。')
    }
  }

  /** 复制规则仓库格式：输出可直接粘贴进 index.json 的 rules[] 条目。 */
  async function handleCopyRepo() {
    const draft = buildDraftRule()
    const error = validateDraft(draft)
    if (error) {
      setFormError(error)
      return
    }
    const entry = {
      name: draft.name,
      version: draft.version,
      siteUrl: draft.siteUrl,
      description: draft.description,
      selectors: draft.selectors,
    }
    const json = JSON.stringify(entry, null, 2)
    try {
      await ruleShareService.copyText(json)
      setManualCopyText('')
      setFormError('')
      setNotice({ type: 'success', text: '已复制规则条目 JSON，可粘贴进 index.json 的 rules 数组。' })
    } catch (copyError) {
      setManualCopyText(json)
      setFormError('')
      setNotice({ type: 'warning', text: copyError.message || '复制失败，请在下方文本框中手动复制。' })
      window.setTimeout(() => {
        if (manualCopyRef.current) {
          manualCopyRef.current.focus()
          manualCopyRef.current.select()
        }
      }, 0)
    }
  }

  /** 载入占位示例，作为填写参考；表单已有内容时须再点一次确认。 */
  function handleLoadSample() {
    const dirty = isEditorFormDirty(form, createEmptyForm())
    const hint = describeSampleLoad(dirty, confirmSample)
    if (hint && !confirmSample) {
      setConfirmSample(true)
      setNotice({ type: 'warning', text: hint })
      return
    }
    setForm(formFromSample())
    setPreviewResult(null)
    setPreviewError('')
    setFormError('')
    setManualCopyText('')
    setConfirmSample(false)
    setNotice({ type: 'info', text: '已载入占位示例，可以照着修改；它只使用 example.com，不是真实站点规则。' })
  }

  /** 用当前表单的选择器解析用户粘贴的 HTML；结果只在当前页面内存中。 */
  function handleTest() {
    setPreviewError('')
    setPreviewResult(null)
    const group = activeGroup
    const selectors = form.selectors[group]
    const baseUrl = form.siteUrl.trim()
    try {
      const result = runPreview(group, htmlText, selectors, baseUrl)
      setPreviewResult(result)
      if (result.rows.length === 0) {
        setNotice({ type: 'warning', text: '这次没有提取到结果，请看下方中文原因。' })
      } else {
        setNotice({ type: 'success', text: `提取到 ${result.rows.length} 条结果。` })
      }
    } catch (testError) {
      const message = testError.message || '解析失败，请检查 HTML 和选择器后重试。'
      setPreviewError(message)
      setNotice({ type: 'info', text: '' })
    }
  }

  /** 清空测试用的 HTML 与结果；不触碰表单内容。 */
  function handleClearHtml() {
    setHtmlText('')
    setPreviewResult(null)
    setPreviewError('')
    setNotice({ type: 'info', text: '已清空粘贴的 HTML 与测试结果。' })
  }

  /** 标签页支持左右方向键与 Home / End 切换。 */
  function handleTabKeyDown(event, index) {
    let nextIndex = index
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % PREVIEW_TABS.length
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + PREVIEW_TABS.length) % PREVIEW_TABS.length
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = PREVIEW_TABS.length - 1
    } else {
      return
    }
    event.preventDefault()
    setActiveGroup(PREVIEW_TABS[nextIndex].key)
    invalidatePreview()
    const nextTab = document.getElementById(`editor-tab-${PREVIEW_TABS[nextIndex].key}`)
    if (nextTab && typeof nextTab.focus === 'function') {
      nextTab.focus({ preventScroll: true })
    }
  }

  const columns = PREVIEW_COLUMNS[activeGroup] || []
  const activeTab = PREVIEW_TABS.find((tab) => tab.key === activeGroup) || PREVIEW_TABS[0]
  const htmlReady = htmlText.trim().length > 0
  const previewTestHint = describePreviewTestDisabled(htmlReady)
  const clearHtmlHint = describeEditorClearDisabled(htmlText)
  const sampleHint = describeSampleLoad(isEditorFormDirty(form, createEmptyForm()), confirmSample)

  return (
    <div className="page rule-editor-page">
      <header className="page-header">
        <h1>规则可视化编辑器</h1>
        <p className="page-subtitle">不写代码也能做规则：填中文表单，粘贴一段网页 HTML 当场验证。</p>
      </header>

      <div className="disclaimer-banner" role="note">
        {DISCLAIMER_TEXT}
      </div>

      {formError ? <ErrorNotice message={formError} to="/rules" toLabel="返回规则页" /> : null}
      {notice.text && notice.type !== 'error' ? (
        <StatusMessage
          variant={notice.type}
          description={notice.text}
          autoDismiss={notice.type !== 'warning'}
        />
      ) : null}

      <form className="editor-form" onSubmit={(event) => event.preventDefault()}>
        <fieldset className="editor-fieldset">
          <legend className="editor-legend">
            <span className="editor-legend-index">第 1 步</span> 基本信息
          </legend>
          <p className="editor-legend-desc">先给规则起名字、写下它属于哪个网站。</p>
          <div className="editor-field-grid">
            {BASIC_FIELDS.map((field) => (
              <EditorField
                key={field.key}
                id={`editor-basic-${field.key}`}
                label={field.label}
                description={field.description}
                placeholder={field.placeholder}
                value={form[field.key]}
                onChange={(value) => updateBasic(field.key, value)}
                required={field.required}
                multiline={Boolean(field.multiline)}
                help={field.help}
                tip={field.tip}
              />
            ))}
          </div>
        </fieldset>

        <fieldset className="editor-fieldset">
          <legend className="editor-legend">
            <span className="editor-legend-index">第 2 步</span> 搜索选择器
          </legend>
          <p className="editor-legend-desc">告诉应用：搜索结果页里，剧卡片、剧名和链接分别在哪。</p>
          <div className="editor-field-grid">
            {SEARCH_FIELDS.map((field) => (
              <EditorField
                key={field.key}
                id={`editor-search-${field.key}`}
                label={field.label}
                description={field.description}
                placeholder={field.placeholder}
                value={form.selectors.search[field.key]}
                onChange={(value) => updateSelector('search', field.key, value)}
                required={field.required}
                help={field.help}
                tip={field.tip}
              />
            ))}
          </div>
        </fieldset>

        <fieldset className="editor-fieldset">
          <legend className="editor-legend">
            <span className="editor-legend-index">第 3 步</span> 详情选择器
          </legend>
          <p className="editor-legend-desc">告诉应用：详情页里，季和每一集分别在哪。</p>
          <div className="editor-field-grid">
            {DETAIL_FIELDS.map((field) => (
              <EditorField
                key={field.key}
                id={`editor-detail-${field.key}`}
                label={field.label}
                description={field.description}
                placeholder={field.placeholder}
                value={form.selectors.detail[field.key]}
                onChange={(value) => updateSelector('detail', field.key, value)}
                required={field.required}
                help={field.help}
                tip={field.tip}
              />
            ))}
          </div>
        </fieldset>

        <fieldset className="editor-fieldset">
          <legend className="editor-legend">
            <span className="editor-legend-index">第 4 步</span> 播放选择器
          </legend>
          <p className="editor-legend-desc">告诉应用：播放页里，视频地址放在哪里。</p>
          <div className="editor-field-grid">
            {PLAY_FIELDS.map((field) => (
              <EditorField
                key={field.key}
                id={`editor-play-${field.key}`}
                label={field.label}
                description={field.description}
                placeholder={field.placeholder}
                value={form.selectors.play[field.key]}
                onChange={(value) => updateSelector('play', field.key, value)}
                required={field.required}
                help={field.help}
                tip={field.tip}
              />
            ))}
          </div>
        </fieldset>
      </form>

      <section className="panel editor-test-panel" aria-labelledby="editor-test-title">
        <div className="home-section-header">
          <h2 id="editor-test-title">粘贴 HTML 测一测</h2>
          <span className="section-hint">不联网 · 只在当前页面内存里解析</span>
        </div>

        <div className="disclaimer-banner editor-compliance" role="note">
          HTML 由你自行粘贴，应用不抓取网页、不上传、不保存这段 HTML；测试只在当前页面内存中进行。
        </div>

        <div className="editor-tabs" role="tablist" aria-label="选择要测试的选择器组">
          {PREVIEW_TABS.map((tab, index) => (
            <button
              key={tab.key}
              type="button"
              id={`editor-tab-${tab.key}`}
              className={`editor-tab${activeGroup === tab.key ? ' is-active' : ''}`}
              role="tab"
              aria-selected={activeGroup === tab.key}
              aria-controls="editor-preview-panel"
              tabIndex={activeGroup === tab.key ? 0 : -1}
              onClick={() => {
                setActiveGroup(tab.key)
                invalidatePreview()
              }}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <p className="editor-tab-hint">{activeTab.hint}。切换标签后点「测试解析」，只看这一组的结果。</p>

        <label className="field-label" htmlFor="editor-html">
          粘贴一段目标网页的 HTML 来测试
        </label>
        <textarea
          id="editor-html"
          className="editor-html-input"
          value={htmlText}
          onChange={(event) => {
            invalidatePreview()
            setHtmlText(event.target.value)
          }}
          placeholder={'<div class="search-result">\n  <h3><a href="/detail/1">示例剧名</a></h3>\n</div>'}
          aria-label="粘贴一段目标网页的 HTML 来测试，应用不会抓取、上传或保存这段内容"
          spellCheck={false}
          rows={8}
        />
        <p className="editor-field-tip" id="editor-html-hint">
          怎么拿 HTML：在浏览器打开你有权限访问的页面 → 右键「查看网页源代码」→ 全选复制；或按 F12 在元素面板里复制外层 HTML。粘贴后才能点「测试解析」。
        </p>

        <div className="button-row">
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleTest}
            disabled={!htmlReady}
            aria-describedby={previewTestHint ? 'editor-preview-test-hint editor-html-hint' : 'editor-html-hint'}
            title={previewTestHint || undefined}
          >
            测试解析
          </button>
          {previewTestHint ? <span id="editor-preview-test-hint" className="sr-only">{previewTestHint}</span> : null}
          <button
            type="button"
            className="btn"
            onClick={handleClearHtml}
            disabled={Boolean(clearHtmlHint)}
            aria-describedby={clearHtmlHint ? 'editor-clear-html-hint' : undefined}
            title={clearHtmlHint || undefined}
          >
            清空 HTML
          </button>
          {clearHtmlHint ? <span id="editor-clear-html-hint" className="sr-only">{clearHtmlHint}</span> : null}
        </div>

        <div
          id="editor-preview-panel"
          className="editor-result"
          role="tabpanel"
          aria-labelledby={`editor-tab-${activeGroup}`}
          aria-live="polite"
          aria-atomic="true"
        >
          {previewError ? <p className="message message-error">{previewError}</p> : null}
          {previewResult ? (
            <>
              <p className="editor-result-count">提取到 {previewResult.rows.length} 条结果</p>
              {previewResult.notice ? (
                <p className="message message-info">{previewResult.notice}</p>
              ) : null}
              {previewResult.rows.length > 0 ? (
                <div className="editor-result-table-wrap">
                  <table className="editor-result-table">
                    <caption className="sr-only">{activeTab.label}的测试结果</caption>
                    <thead>
                      <tr>
                        <th scope="col">#</th>
                        {columns.map((column) => (
                          <th scope="col" key={column.key}>{column.label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {previewResult.rows.map((row, index) => (
                        <tr key={`${row.title || row.episodeTitle || row.videoSrc || 'row'}-${index}`}>
                          <td>{index + 1}</td>
                          {columns.map((column) => (
                            <td key={column.key}>{row[column.key] || '—'}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </>
          ) : null}
          {!previewError && !previewResult ? (
            <p className="editor-result-empty">还没有测试结果。填好上面的选择器、粘贴 HTML 后点「测试解析」。</p>
          ) : null}
        </div>
      </section>

      <section className="panel editor-save-panel" aria-labelledby="editor-save-title">
        <div className="home-section-header">
          <h2 id="editor-save-title">保存与分享</h2>
          <span className="section-hint">新规则默认停用，确认后再启用</span>
        </div>

        <div className="disclaimer-banner editor-notice" role="note">
          {RULE_SHARE_DISCLAIMER_TEXT}
        </div>

        <div className="button-row editor-actions">
          <button type="button" className="btn btn-primary" onClick={handleSave}>
            保存为规则
          </button>
          <button type="button" className="btn btn-secondary" onClick={handleExport}>
            导出 JSON
          </button>
          <button type="button" className="btn" onClick={handleCopyRepo}>
            复制到仓库格式
          </button>
          <button
            type="button"
            className="btn"
            onClick={handleLoadSample}
            aria-describedby={sampleHint ? 'editor-sample-hint' : undefined}
            title={sampleHint || undefined}
          >
            {confirmSample ? '确认覆盖并载入示例' : '载入示例'}
          </button>
          <Link className="btn" to="/rules">返回规则页</Link>
        </div>
        {sampleHint ? <p id="editor-sample-hint" className="sr-only">{sampleHint}</p> : null}

        <p className="editor-field-tip">
          保存会写入本机的规则列表，默认停用；导出与复制只处理你填的解析配置，不含任何内容数据。
        </p>

        {manualCopyText ? (
          <div className="editor-manual-copy">
            <label className="field-label" htmlFor="editor-manual-copy-text">
              自动复制不可用，请手动选中下方内容并复制
            </label>
            <textarea
              id="editor-manual-copy-text"
              ref={manualCopyRef}
              className="rule-input manual-copy-input"
              value={manualCopyText}
              readOnly
              onFocus={(event) => event.target.select()}
            />
          </div>
        ) : null}
      </section>
    </div>
  )
}
