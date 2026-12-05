import React, { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import ConfirmButton from '../components/ConfirmButton.jsx'
import ErrorNotice from '../components/ErrorNotice.jsx'
import RuleHealthCheck from '../components/RuleHealthCheck.jsx'
import StatusMessage from '../components/StatusMessage.jsx'
import TemplatePreview from '../components/TemplatePreview.jsx'
import { announceStatus } from '../utils/announcer.js'
import { describeExportAllDisabled, describeRepoActionDisabled, describeRepoImportDisabled, describeRepoRuleDisabled, describeRuleFileDisabled, describeRuleImportDisabled, describeTemplateEnableDisabled } from '../utils/controlHints.js'
import { describeFixTargetHint } from '../utils/ruleEditHint.js'
import useStaggerReady from '../utils/useStaggerReady.js'
import sampleRule from '../data/sampleRule.json'
import {
  BUILTIN_RULES_DISCLAIMER_TEXT,
  DISCLAIMER_TEXT,
  MAX_RULES,
  RULE_HEALTH_BADGE_DONE,
  RULE_HEALTH_BADGE_FAILED,
  RULE_HEALTH_BADGE_IDLE,
  RULE_HEALTH_BADGE_OK,
  RULE_HEALTH_CLOSE,
  RULE_HEALTH_OPEN,
  RULE_REPOSITORY_DISCLAIMER_TEXT,
  RULE_SHARE_DISCLAIMER_TEXT,
} from '../models/schemas.js'
import { enableTemplate, isBuiltinRule, listTemplates } from '../services/builtinTemplateService.js'
import repoService from '../services/repoService.js'
import ruleService from '../services/ruleService.js'
import ruleShareService from '../services/ruleShareService.js'

// 把示例规则格式化成方便阅读、也方便修改的文本
const SAMPLE_TEXT = JSON.stringify(sampleRule, null, 2)

/** 规则管理：导入（粘贴 / 文件）、编辑、启停、导出文件、复制 JSON、删除。 */
export default function RulesPage() {
  const location = useLocation()
  // 从可视化编辑器保存后跳回时，显示一次中文结果提示；刷新页面不会残留。
  const [editorMessage] = useState(() => {
    const state = location.state
    return state && typeof state.editorMessage === 'string' ? state.editorMessage : ''
  })
  // 从「规则仓库」页跳转过来时，聚焦对应的输入框，键盘用户可以立即继续操作。
  const [focusTarget] = useState(() => {
    const state = location.state
    if (!state || typeof state !== 'object') {
      return ''
    }
    if (state.focusRepoUrl) {
      return 'repo-url'
    }
    if (state.focusRuleJson) {
      return 'rule-json'
    }
    return ''
  })
  const [rules, setRules] = useState([])
  const [inputText, setInputText] = useState('')
  const [message, setMessage] = useState({ type: 'info', text: '' })
  const [shareMessage, setShareMessage] = useState({ type: 'info', text: '' })
  const [templates, setTemplates] = useState([])
  const [templateError, setTemplateError] = useState('')
  const [preview, setPreview] = useState(null)
  // 体检面板与结果都只存在内存里：刷新即回到「未体检」，不持久化、不误导。
  const [healthRuleId, setHealthRuleId] = useState('')
  const [healthStatus, setHealthStatus] = useState({})
  const [editingId, setEditingId] = useState('')
  const [editText, setEditText] = useState('')
  const [editOriginal, setEditOriginal] = useState('')
  const [editError, setEditError] = useState('')
  // 从体检面板带过来的建议字段，只提示不自动改 JSON，避免误改用户规则。
  const [editFixTarget, setEditFixTarget] = useState('')
  const [manualCopyText, setManualCopyText] = useState('')
  const [fileBusy, setFileBusy] = useState(false)
  // 规则仓库：订阅只存地址，预览与勾选状态只在本地维护，默认没有任何勾选
  const [repos, setRepos] = useState([])
  const [repoUrl, setRepoUrl] = useState('')
  const [repoBusyUrl, setRepoBusyUrl] = useState('')
  const [repoMessage, setRepoMessage] = useState({ type: 'info', text: '' })
  const [repoPreviews, setRepoPreviews] = useState({})
  const [repoSelected, setRepoSelected] = useState({})
  const [pendingUpdates, setPendingUpdates] = useState({})
  const fileInputRef = useRef(null)
  const manualCopyRef = useRef(null)
  const editTextRef = useRef(null)
  const editTriggerRef = useRef(null)

  /** 从本地重新读取规则列表，保证界面和存储一致。 */
  function refreshRules() {
    try {
      setRules(ruleService.list())
    } catch (error) {
      setMessage({ type: 'error', text: `读取规则失败：${error.message || '请刷新页面重试。'}` })
    }
  }

  /** 从随包静态数据读取内置模板；个别损坏时给出中文降级提示。 */
  function refreshTemplates() {
    try {
      const result = listTemplates()
      setTemplates(result.templates)
      setTemplateError(result.error)
    } catch (error) {
      setTemplates([])
      setTemplateError('内置模板读取失败，暂时无法显示。你仍可导入自己的规则，已有数据不受影响。')
      console.warn('内置模板读取失败：', error)
    }
  }

  /** 从本地重新读取仓库订阅列表；损坏数据由服务层跳过，不报错白屏。 */
  function refreshRepos() {
    try {
      setRepos(repoService.listRepos())
    } catch (error) {
      setRepoMessage({ type: 'error', text: `读取仓库订阅失败：${error.message || '请刷新页面重试。'}` })
    }
  }

  /** 统一设置仓库区提示并播报，成功与错误都有中文反馈。 */
  function setRepoNotice(type, text) {
    setRepoMessage({ type, text })
    if (text) {
      announceStatus(text)
    }
  }

  /** 把服务层解析结果转换成预览状态；已导入标记由本地规则实时计算。 */
  function buildRepoPreview(parsed) {
    const source = parsed && typeof parsed === 'object' ? parsed : {}
    return {
      rules: repoService.listPreviewRules(source.url || ''),
      skipped: Array.isArray(source.skipped) ? source.skipped : [],
      warnings: Array.isArray(source.warnings) ? source.warnings : [],
      version: source.version || '未标注',
      fetchedAt: source.fetchedAt || '',
    }
  }

  /** 已导入规则按来源分类显示：内置 / 仓库 / 自定义。 */
  function ruleSourceInfo(rule) {
    if (isBuiltinRule(rule)) {
      return { label: '内置', className: 'is-builtin' }
    }
    if (typeof rule.source === 'string' && rule.source.startsWith('repo:')) {
      return { label: '仓库', className: 'is-repo' }
    }
    return { label: '自定义', className: 'is-custom' }
  }

  /** ISO 时间转本地可读格式；坏数据不抛错。 */
  function formatRepoTime(iso) {
    const date = new Date(iso)
    if (Number.isNaN(date.getTime())) {
      return '时间未知'
    }
    return date.toLocaleString('zh-CN', { hour12: false })
  }

  // 页面一打开就加载已有规则、内置模板与用户自己的仓库订阅
  useEffect(() => {
    refreshRules()
    refreshTemplates()
    refreshRepos()
  }, [])

  /** 从「规则仓库」页进入时，把焦点与视口交给指定的输入框。 */
  useEffect(() => {
    if (!focusTarget) {
      return
    }
    const node = document.getElementById(focusTarget)
    if (!node || typeof node.focus !== 'function') {
      return
    }
    if (typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({ block: 'center' })
    }
    node.focus({ preventScroll: true })
  }, [focusTarget])

  /**
   * 从体检面板「去修改」跳回时，直接展开这条规则的编辑框并聚焦。
   * 只依赖 location.key，避免同页其他状态变化反复抢占焦点。
   */
  useEffect(() => {
    const state = location.state
    if (!state || typeof state !== 'object' || !state.focusRuleId) {
      return
    }
    const id = String(state.focusRuleId)
    let target = null
    try {
      target = ruleService.list().find((item) => item.id === id) || null
    } catch (error) {
      console.warn('定位待修改规则失败：', error)
      return
    }
    if (!target) {
      return
    }
    setHealthRuleId('')
    const text = JSON.stringify(target, null, 2)
    setEditingId(id)
    setEditText(text)
    setEditOriginal(text)
    setEditError('')
    setEditFixTarget(typeof state.fixTarget === 'string' ? state.fixTarget.trim() : '')
  }, [location.key])

  /** 进入编辑态后把焦点放进文本框，键盘用户可以立即修改。 */
  useEffect(() => {
    if (editingId && editTextRef.current) {
      editTextRef.current.focus({ preventScroll: true })
      if (typeof editTextRef.current.scrollIntoView === 'function') {
        editTextRef.current.scrollIntoView({ block: 'center' })
      }
    }
  }, [editingId])

  /** 保存 / 取消后把焦点还给该条规则的「编辑」按钮。 */
  function restoreEditFocus() {
    const trigger = editTriggerRef.current
    if (trigger && typeof trigger.focus === 'function' && document.contains(trigger)) {
      trigger.focus({ preventScroll: true })
    }
    editTriggerRef.current = null
  }

  /** 展开 / 收起某条规则的体检面板；同屏只展开一个，避免误读别人的结论。 */
  function handleOpenHealth(id) {
    setHealthRuleId((previous) => (previous === id ? '' : id))
  }

  /** 接收体检结论，只记内存中的一次性标记；规则内容不变。 */
  function handleHealthResult(id, final) {
    if (!id || !final) {
      return
    }
    const stages = Array.isArray(final.stages) ? final.stages : []
    const searchPassed = stages.some((item) => item && item.stage === 'search' && item.ok === true)
    const status = final.ok === true ? 'done' : searchPassed ? 'ok' : 'failed'
    setHealthStatus((previous) => ({ ...previous, [id]: status }))
  }

  /** 规则被改动后，旧结论不再可信，立即清掉标记。 */
  function invalidateHealth(id) {
    setHealthStatus((previous) => {
      if (!Object.prototype.hasOwnProperty.call(previous, id)) {
        return previous
      }
      const next = { ...previous }
      delete next[id]
      return next
    })
  }

  /** 当前规则的一次性健康标记文案。 */
  function healthBadgeText(id) {
    const status = healthStatus[id]
    if (status === 'done') {
      return RULE_HEALTH_BADGE_DONE
    }
    if (status === 'ok') {
      return RULE_HEALTH_BADGE_OK
    }
    if (status === 'failed') {
      return RULE_HEALTH_BADGE_FAILED
    }
    return RULE_HEALTH_BADGE_IDLE
  }

  /** 导入一段 JSON（单条或多条）；失败时只显示中文提示，绝不写入本地。 */
  function importText(text) {
    try {
      const imported = ruleService.importAnyFromJson(text)
      refreshRules()
      setMessage({
        type: 'success',
        text:
          imported.length === 1
            ? `已导入 1 条规则：${imported[0].name}`
            : `已导入 ${imported.length} 条规则（文件导入）。`,
      })
      return true
    } catch (error) {
      setMessage({ type: 'error', text: error.message || '导入失败，请检查规则内容。' })
      return false
    }
  }

  function handleImport() {
    importText(inputText)
  }

  /** 载入示例：把示例文本放进输入框，同时立即导入，方便直接看到效果。 */
  function handleLoadSample() {
    setInputText(SAMPLE_TEXT)
    importText(SAMPLE_TEXT)
  }

  /** 选择 .json 文件导入：复用同一套校验与中文错误，同一文件可重复选择。 */
  async function handleFileChange(event) {
    const file = event.target.files && event.target.files[0]
    if (!file) {
      return
    }
    setFileBusy(true)
    try {
      const text = await ruleShareService.readFileText(file)
      const ok = importText(text)
      if (ok) {
        setShareMessage({ type: 'success', text: `已从文件「${file.name}」导入规则。` })
      } else {
        setShareMessage({ type: 'error', text: `文件「${file.name}」导入失败，请查看下方提示。` })
      }
    } catch (error) {
      setShareMessage({ type: 'error', text: error.message || '文件读取失败，请重试。' })
    } finally {
      setFileBusy(false)
      event.target.value = ''
    }
  }

  /** 导出单条规则：只含解析配置，文件名清洗后不含非法字符。 */
  function handleExport(rule) {
    try {
      const { filename, json } = ruleShareService.buildExport(rule)
      ruleShareService.downloadJsonFile(filename, json)
      setShareMessage({ type: 'success', text: `已导出「${rule.name}」：${filename}` })
    } catch (error) {
      setShareMessage({ type: 'error', text: error.message || '导出失败，请重试。' })
    }
  }

  /** 导出全部规则为一个 JSON 数组文件，可再整包导入。 */
  function handleExportAll() {
    if (rules.length === 0) {
      setShareMessage({ type: 'error', text: '当前没有可导出的规则，请先导入或启用一条规则。' })
      return
    }
    try {
      const { filename, json } = ruleShareService.buildExportAll(rules)
      ruleShareService.downloadJsonFile(filename, json)
      setShareMessage({ type: 'success', text: `已导出全部 ${rules.length} 条规则：${filename}` })
    } catch (error) {
      setShareMessage({ type: 'error', text: error.message || '导出失败，请重试。' })
    }
  }

  /** 复制单条规则 JSON；剪贴板不可用时展示可手动选中的文本框。 */
  async function handleCopy(rule) {
    let json = ''
    try {
      json = ruleShareService.toExportJson(rule)
      await ruleShareService.copyText(json)
      setManualCopyText('')
      setShareMessage({ type: 'success', text: `已复制「${rule.name}」的规则 JSON，可直接粘贴分享。` })
    } catch (error) {
      setManualCopyText(json)
      setShareMessage({ type: 'error', text: error.message || '复制失败，请在下方文本框中手动复制。' })
      window.setTimeout(() => {
        if (manualCopyRef.current) {
          manualCopyRef.current.focus()
          manualCopyRef.current.select()
        }
      }, 0)
    }
  }

  /** 启用内置模板：复制成一条普通用户规则，之后可在下方列表编辑/停用/删除。 */
  function handleEnableTemplate(template) {
    try {
      const rule = enableTemplate(template)
      refreshRules()
      setMessage({
        type: 'success',
        text: `已启用模板「${rule.name}」，可在下方列表编辑、停用或删除。请填入你有权限访问的站点地址。`,
      })
    } catch (error) {
      setMessage({ type: 'error', text: error.message || '模板启用失败，请重试。' })
    }
  }

  /** 添加仓库：先拉取解析，成功后才写入订阅；规则默认全部不勾选。 */
  async function handleAddRepo(event) {
    event.preventDefault()
    const url = repoUrl.trim()
    if (!url) {
      setRepoNotice('error', '请先填写仓库 index.json 的地址。')
      return
    }
    setRepoBusyUrl(url)
    setRepoNotice('info', '')
    try {
      const parsed = await repoService.fetchManifest(url)
      const repo = repoService.subscribe(parsed)
      refreshRepos()
      setRepoUrl('')
      setRepoPreviews((previous) => ({ ...previous, [repo.url]: buildRepoPreview(parsed) }))
      setRepoSelected((previous) => ({ ...previous, [repo.url]: [] }))
      const skipped = parsed.skipped.length > 0 ? `，已跳过 ${parsed.skipped.length} 条不合规规则` : ''
      setRepoNotice(
        'success',
        `已订阅仓库「${repo.name}」，可用规则 ${parsed.rules.length} 条${skipped}。默认未勾选任何规则，请逐条确认后再导入。`,
      )
    } catch (error) {
      setRepoNotice('error', error.message || '添加仓库失败，请检查地址后重试。')
    } finally {
      setRepoBusyUrl('')
    }
  }

  /** 预览本地缓存中的仓库规则；没有缓存时才重新拉取。 */
  async function handlePreviewRepo(repo) {
    setRepoNotice('info', '')
    const cached = repoService.getCached(repo.url)
    if (cached) {
      setRepoPreviews((previous) => ({ ...previous, [repo.url]: buildRepoPreview(cached) }))
      setRepoSelected((previous) => ({ ...previous, [repo.url]: [] }))
      return
    }
    setRepoBusyUrl(repo.url)
    try {
      const parsed = await repoService.fetchManifest(repo.url)
      const result = repoService.checkUpdate(parsed)
      if (result.changed) {
        setPendingUpdates((previous) => ({ ...previous, [repo.url]: { parsed, reasons: result.reasons } }))
        setRepoNotice('warning', `发现仓库更新：${result.reasons.join('；')}。请确认后再更新本地预览。`)
        return
      }
      // 内容与订阅记录一致，只是本地预览缓存丢了：静默恢复缓存不改变订阅版本
      repoService.saveFetched(parsed)
      setRepoPreviews((previous) => ({ ...previous, [repo.url]: buildRepoPreview(parsed) }))
      setRepoSelected((previous) => ({ ...previous, [repo.url]: [] }))
      setRepoNotice('success', `已重新读取仓库「${repo.name}」的内容。`)
    } catch (error) {
      setRepoNotice('error', error.message || '预览失败，请稍后重试。')
    } finally {
      setRepoBusyUrl('')
    }
  }

  /** 刷新仓库：发现变化只记录待确认内容，绝不自动覆盖本地缓存。 */
  async function handleRefreshRepo(repo) {
    setRepoBusyUrl(repo.url)
    setRepoNotice('info', '')
    try {
      const parsed = await repoService.fetchManifest(repo.url)
      const result = repoService.checkUpdate(parsed)
      if (result.changed) {
        setPendingUpdates((previous) => ({ ...previous, [repo.url]: { parsed, reasons: result.reasons } }))
        setRepoNotice('warning', `发现仓库更新：${result.reasons.join('；')}。请确认后再更新本地预览。`)
        return
      }
      setRepoNotice('success', `仓库「${repo.name}」已是最新版本，无需更新。`)
    } catch (error) {
      setRepoNotice('error', error.message || '刷新失败，请稍后重试。')
    } finally {
      setRepoBusyUrl('')
    }
  }

  /** 用户确认更新后才写回本地预览；已导入的本地规则不受影响。 */
  function handleConfirmRepoUpdate(repo) {
    const pending = pendingUpdates[repo.url]
    const parsed = pending && pending.parsed
    if (!parsed) {
      return
    }
    try {
      repoService.saveFetched(parsed)
      setPendingUpdates((previous) => {
        const next = { ...previous }
        delete next[repo.url]
        return next
      })
      setRepoPreviews((previous) => ({ ...previous, [repo.url]: buildRepoPreview(parsed) }))
      setRepoSelected((previous) => ({ ...previous, [repo.url]: [] }))
      refreshRepos()
      setRepoNotice('success', `已更新仓库「${repo.name}」到版本 ${parsed.version}，请重新勾选要导入的规则。`)
    } catch (error) {
      setRepoNotice('error', error.message || '更新失败，请重试。')
    }
  }

  /** 取消更新：丢弃待确认内容，本地订阅与缓存保持原样。 */
  function handleCancelRepoUpdate(repo) {
    setPendingUpdates((previous) => {
      const next = { ...previous }
      delete next[repo.url]
      return next
    })
    setRepoNotice('info', '已取消本次仓库更新，原有内容保持不变。')
  }

  /** 删除订阅与本地缓存，不影响已经导入到本地的规则。 */
  function handleRemoveRepo(repo) {
    try {
      repoService.removeRepo(repo.url)
      setRepoPreviews((previous) => {
        const next = { ...previous }
        delete next[repo.url]
        return next
      })
      setRepoSelected((previous) => {
        const next = { ...previous }
        delete next[repo.url]
        return next
      })
      setPendingUpdates((previous) => {
        const next = { ...previous }
        delete next[repo.url]
        return next
      })
      refreshRepos()
      const text = `已取消订阅仓库「${repo.name}」，已导入的规则不受影响。`
      setRepoNotice('success', text)
    } catch (error) {
      setRepoNotice('error', error.message || '删除失败，请重试。')
    }
  }

  /** 勾选/取消一条仓库规则；已导入的规则不允许重复勾选。 */
  function handleToggleRepoRule(url, id) {
    setRepoSelected((previous) => {
      const current = Array.isArray(previous[url]) ? previous[url] : []
      const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
      return { ...previous, [url]: next }
    })
  }

  /** 只导入用户勾选项；走 ruleService 的统一校验与 5 条上限。 */
  function handleImportRepoRules(repo) {
    const preview = repoPreviews[repo.url]
    const selectedIds = Array.isArray(repoSelected[repo.url]) ? repoSelected[repo.url] : []
    if (!preview || selectedIds.length === 0) {
      setRepoNotice('warning', '请先勾选至少一条规则，再点击导入。')
      return
    }
    const selected = preview.rules.filter((rule) => selectedIds.includes(rule.id))
    try {
      const result = repoService.importRules(repo.url, selected)
      refreshRules()
      setRepoPreviews((previous) => ({ ...previous, [repo.url]: buildRepoPreview(repoService.getCached(repo.url)) }))
      setRepoSelected((previous) => ({ ...previous, [repo.url]: [] }))
      const skipped = result.skipped.length > 0 ? `，跳过 ${result.skipped.length} 条` : ''
      setRepoNotice('success', `已从仓库导入 ${result.imported.length} 条规则${skipped}。规则默认停用，请确认站点与选择器后再启用。`)
    } catch (error) {
      setRepoNotice('error', error.message || '导入失败，请检查规则内容。')
    }
  }

  function handleToggle(id) {
    try {
      const rule = ruleService.toggle(id)
      refreshRules()
      invalidateHealth(id)
      setMessage({ type: 'success', text: `规则「${rule.name}」已${rule.enabled ? '启用' : '停用'}。` })
    } catch (error) {
      setMessage({ type: 'error', text: error.message || '操作失败，请重试。' })
    }
  }

  /**
   * 进入编辑：把当前规则完整 JSON 放进文本框。
   * 已有未保存修改时拦截切换，避免静默覆盖（修复 R7）。
   */
  function handleEdit(rule, event) {
    if (editingId && editText !== editOriginal) {
      setMessage({ type: 'warning', text: '当前规则有未保存修改，请先保存或取消。' })
      if (editTextRef.current) {
        editTextRef.current.focus({ preventScroll: true })
      }
      return
    }
    if (event && event.currentTarget) {
      editTriggerRef.current = event.currentTarget
    }
    const text = JSON.stringify(rule, null, 2)
    setEditingId(rule.id)
    setEditText(text)
    setEditOriginal(text)
    setEditError('')
    // 手动进入编辑时不能沿用上一条规则体检带来的建议字段。
    setEditFixTarget('')
  }

  /** 保存编辑：校验失败时保留输入并把焦点还给文本框。 */
  function handleSaveEdit(id) {
    try {
      const rule = ruleService.updateFromJson(id, editText)
      setEditingId('')
      setEditText('')
      setEditOriginal('')
      setEditError('')
      setEditFixTarget('')
      refreshRules()
      invalidateHealth(id)
      const text = `规则「${rule.name}」已保存。`
      setMessage({ type: 'success', text })
      announceStatus(text)
      restoreEditFocus()
    } catch (error) {
      const text = error.message || '保存失败，请检查规则内容。'
      setEditError(text)
      setMessage({ type: 'error', text })
      if (editTextRef.current) {
        editTextRef.current.focus({ preventScroll: true })
      }
    }
  }

  /** 取消编辑：丢弃文本框内容，不写本地。 */
  function handleCancelEdit() {
    setEditingId('')
    setEditText('')
    setEditOriginal('')
    setEditError('')
    setEditFixTarget('')
    restoreEditFocus()
  }

  /** 删除：两步确认由 ConfirmButton 承担，这里只执行真正删除。 */
  function handleRemove(rule) {
    try {
      ruleService.remove(rule.id)
      if (editingId === rule.id) {
        handleCancelEdit()
      }
      refreshRules()
      const text = `已删除规则「${rule.name}」。`
      setMessage({ type: 'success', text })
      announceStatus(text)
    } catch (error) {
      setMessage({ type: 'error', text: error.message || '删除失败，请重试。' })
    }
  }

  // 启用内置模板、粘贴导入与仓库导入共用 5 条上限；满额时提前禁用，避免无效点击
  const rulesFull = rules.length >= MAX_RULES
  const selectionLimit = Math.max(0, MAX_RULES - rules.length)
  const editFixHint = describeFixTargetHint(editFixTarget)
  const importHint = describeRuleImportDisabled(inputText, rules.length, MAX_RULES)
  const sampleHint = describeRuleImportDisabled(SAMPLE_TEXT, rules.length, MAX_RULES)
  const fileHint = describeRuleFileDisabled(fileBusy, rules.length, MAX_RULES)
  const exportHint = describeExportAllDisabled(rules.length)
  const templateEnableHint = describeTemplateEnableDisabled(rules.length, MAX_RULES)
  const repoAddBusyHint = describeRepoActionDisabled(Boolean(repoBusyUrl))

  const templateStagger = useStaggerReady(templates.length)
  const ruleStagger = useStaggerReady(rules.length)

  // 同屏只展示一条阻断错误，由全局唯一 assertive live region 播报。
  const blockingError =
    templateError || (message.type === 'error' ? message.text : '') ||
    (shareMessage.type === 'error' ? shareMessage.text : '') ||
    (repoMessage.type === 'error' ? repoMessage.text : '')

  return (
    <div className="page rules-page">
      <header className="page-header rules-page-header">
        <div>
          <h1>规则管理</h1>
          <p className="page-subtitle">规则由你自带，应用不内置任何站点或片源。</p>
        </div>
        <div className="rules-header-actions">
          <Link className="btn btn-small btn-secondary rules-editor-entry" to="/rules/market">
            规则仓库
          </Link>
          <Link className="btn btn-small btn-secondary rules-editor-entry" to="/rules/editor">
            新建规则（可视化）
          </Link>
        </div>
      </header>

      <div className="disclaimer-banner" role="note">
        {DISCLAIMER_TEXT}
      </div>

      {editorMessage ? (
        <StatusMessage variant="success" description={editorMessage} autoDismiss />
      ) : null}

      {/* 校验失败时焦点必须留在编辑文本框，故此处不自动抢焦点 */}
      {blockingError ? <ErrorNotice message={blockingError} /> : null}

      <section className="panel builtin-panel">
        <div className="builtin-head">
          <div>
            <h2>内置规则模板</h2>
            <p className="builtin-subtitle">只读 · 随应用附带 · 默认不启用</p>
          </div>
          <span className="builtin-badge">内置 · 只读</span>
        </div>

        <div className="disclaimer-banner builtin-notice" role="note">
          {BUILTIN_RULES_DISCLAIMER_TEXT}
        </div>

        {templates.length === 0 && !templateError ? (
          <StatusMessage
            variant="empty"
            compact
            title="内置模板暂时不可用"
            description="你仍可使用下方「导入规则」功能，已有规则不受影响。"
            primary={{ label: '导入规则', onClick: () => document.getElementById('rule-json') && document.getElementById('rule-json').focus({ preventScroll: true }) }}
          />
        ) : (
          <ul className={`template-list${templateStagger ? ' stagger-list' : ''}`}>
            {templates.map((template, templateIndex) => (
              <li className="template-option" key={template.id}>
                <div className="template-option-text">
                  <strong>{template.name}</strong>
                  <span>{template.description}</span>
                </div>
                <div className="template-actions">
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => setPreview(template)}
                  >
                    预览
                  </button>
                  <button
                    type="button"
                    className="btn btn-small btn-secondary"
                    onClick={() => handleEnableTemplate(template)}
                    disabled={rulesFull}
                    aria-describedby={templateEnableHint ? `template-enable-hint-${templateIndex}` : undefined}
                    title={templateEnableHint || undefined}
                  >
                    启用
                  </button>
                  {templateEnableHint ? (
                    <span id={`template-enable-hint-${templateIndex}`} className="sr-only">{templateEnableHint}</span>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}

        <p className="builtin-hint">
          提示：模板不含真实站点，启用后请在下方列表填入你有权限访问的站点地址。
          启用后计入规则上限（当前 {rules.length}/{MAX_RULES}）；满额时请先删除不需要的规则。
        </p>
      </section>

      <section className="panel repo-panel" aria-labelledby="repo-panel-title">
        <div className="home-section-header">
          <h2 id="repo-panel-title">规则仓库</h2>
          <Link className="market-entry-link" to="/rules/market">进入仓库浏览 →</Link>
          <span className="section-hint">由你自行订阅 · 默认不启用任何规则</span>
        </div>

        <div className="disclaimer-banner repo-notice" role="note">
          {RULE_REPOSITORY_DISCLAIMER_TEXT}
        </div>

        <form className="repo-add-form" onSubmit={handleAddRepo}>
          <label className="field-label" htmlFor="repo-url">
            仓库地址（index.json 的公开 http(s) 地址）
          </label>
          <div className="repo-add-row">
            <input
              id="repo-url"
              className="repo-url-input"
              type="url"
              value={repoUrl}
              onChange={(event) => setRepoUrl(event.target.value)}
              placeholder="https://example.com/my-rules/index.json"
              spellCheck={false}
              autoComplete="off"
            />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={Boolean(repoBusyUrl)}
              aria-describedby={repoAddBusyHint ? 'repo-add-busy-hint' : undefined}
              title={repoAddBusyHint || undefined}
            >
              {repoBusyUrl ? '正在拉取…' : '添加并预览'}
            </button>
            {repoAddBusyHint ? <span id="repo-add-busy-hint" className="sr-only">{repoAddBusyHint}</span> : null}
          </div>
          <p className="import-hint">
            支持 GitHub Raw、Gist 或你自己的静态托管；只读取你提供的文件，应用不内置、不推荐任何仓库。
            格式见 docs/rule-repository-spec.md。
          </p>
        </form>

        {repoMessage.text && repoMessage.type !== 'error' ? (
          <StatusMessage
            variant={repoMessage.type}
            description={repoMessage.text}
            autoDismiss={repoMessage.type === 'success'}
          />
        ) : null}

        {repos.length === 0 ? (
          <StatusMessage
            variant="empty"
            compact
            title="还没有订阅仓库"
            description="你可以按格式规范自己维护一个 index.json，再把地址填到上方；也可以继续使用下方的粘贴导入。"
          />
        ) : (
          <ul className="repo-list">
            {repos.map((repo, repoIndex) => {
              const preview = repoPreviews[repo.url]
              const selectedIds = Array.isArray(repoSelected[repo.url]) ? repoSelected[repo.url] : []
              const pending = pendingUpdates[repo.url]
              const busy = repoBusyUrl === repo.url
              const busyHint = describeRepoActionDisabled(busy)
              const repoImportHint = describeRepoImportDisabled(selectedIds.length, rules.length, MAX_RULES)
              return (
                <li className="repo-item" key={repo.url}>
                  <div className="repo-item-head">
                    <div className="repo-item-text">
                      <strong>{repo.name}</strong>
                      <span className="repo-item-meta">
                        版本 {repo.version} · {repo.ruleCount} 条规则 · 上次更新 {formatRepoTime(repo.fetchedAt)}
                      </span>
                      {repo.description ? <span className="repo-item-desc">{repo.description}</span> : null}
                    </div>
                    <span className="repo-source-badge" title={repo.url}>{repo.source}</span>
                  </div>

                  <div className="button-row repo-actions">
                    <button
                      type="button"
                      className="btn btn-small"
                      onClick={() => handlePreviewRepo(repo)}
                      disabled={busy}
                      aria-describedby={busyHint ? `repo-busy-hint-${repoIndex}` : undefined}
                      title={busyHint || undefined}
                    >
                      预览规则
                    </button>
                    <button
                      type="button"
                      className="btn btn-small"
                      onClick={() => handleRefreshRepo(repo)}
                      disabled={busy}
                      aria-describedby={busyHint ? `repo-busy-hint-${repoIndex}` : undefined}
                      title={busyHint || undefined}
                    >
                      {busy ? '拉取中…' : '刷新'}
                    </button>
                    {busyHint ? <span id={`repo-busy-hint-${repoIndex}`} className="sr-only">{busyHint}</span> : null}
                    <ConfirmButton
                      message={`确认取消订阅仓库「${repo.name}」？已导入的规则不会被删除。`}
                      ariaLabel={`取消订阅仓库「${repo.name}」`}
                      onConfirm={() => handleRemoveRepo(repo)}
                    />
                  </div>

                  {pending ? (
                    <div className="repo-update" role="status">
                      <p>发现仓库更新：{pending.reasons.join('；')}。确认后只更新本地预览，不会覆盖已导入的规则。</p>
                      <div className="button-row">
                        <button type="button" className="btn btn-small btn-primary" onClick={() => handleConfirmRepoUpdate(repo)}>
                          确认更新
                        </button>
                        <button type="button" className="btn btn-small" onClick={() => handleCancelRepoUpdate(repo)}>
                          暂不更新
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {preview ? (
                    <div className="repo-preview">
                      <div className="repo-preview-head">
                        <strong>预览：{preview.version}</strong>
                        <span>{preview.rules.length} 条可用规则 · 默认全部未勾选</span>
                      </div>
                      {preview.warnings.length > 0 ? (
                        <ul className="repo-skipped">
                          {preview.warnings.map((warning, index) => <li key={`warn-${index}-${warning}`}>{warning}</li>)}
                        </ul>
                      ) : null}
                      {preview.skipped.length > 0 ? (
                        <ul className="repo-skipped">
                          {preview.skipped.map((messageText, index) => <li key={`skip-${index}-${messageText}`}>{messageText}</li>)}
                        </ul>
                      ) : null}
                      {preview.rules.length === 0 ? (
                        <p className="repo-hint">这个仓库没有通过校验的规则，请检查仓库文件或换一个地址。</p>
                      ) : (
                        <>
                          <ul className="repo-rule-list">
                            {preview.rules.map((rule, ruleIndex) => {
                              const checked = selectedIds.includes(rule.id)
                              const ruleHint = describeRepoRuleDisabled(
                                rule.alreadyImported,
                                rules.length,
                                MAX_RULES,
                                checked,
                                selectedIds.length,
                              )
                              const hintId = `repo-rule-hint-${repoIndex}-${ruleIndex}`
                              return (
                              <li className={`repo-rule-option${rule.alreadyImported ? ' is-imported' : ''}`} key={rule.id}>
                                <label className="repo-rule-label">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={Boolean(ruleHint)}
                                    aria-describedby={ruleHint ? hintId : undefined}
                                    title={ruleHint || undefined}
                                    onChange={() => handleToggleRepoRule(repo.url, rule.id)}
                                  />
                                  {ruleHint ? <span id={hintId} className="sr-only">{ruleHint}</span> : null}
                                  <span className="repo-rule-info">
                                    <strong>{rule.name}</strong>
                                    <span className="repo-rule-meta">版本 {rule.version} · {rule.siteUrl}</span>
                                    {rule.description ? <span className="repo-rule-desc">{rule.description}</span> : null}
                                  </span>
                                </label>
                                <span className={`repo-rule-status${rule.alreadyImported ? ' is-imported' : ''}`}>
                                  {rule.alreadyImported ? '已导入' : '未导入'}
                                </span>
                              </li>
                              )
                            })}
                          </ul>
                          <div className="button-row">
                            <button
                              type="button"
                              className="btn btn-small btn-primary"
                              onClick={() => handleImportRepoRules(repo)}
                              disabled={Boolean(repoImportHint)}
                              aria-describedby={repoImportHint ? `repo-import-hint-${repoIndex}` : undefined}
                              title={repoImportHint || undefined}
                            >
                              导入选中规则{selectedIds.length > 0 ? `（${selectedIds.length}）` : ''}
                            </button>
                            {repoImportHint
                              ? <span id={`repo-import-hint-${repoIndex}`} className="sr-only">{repoImportHint}</span>
                              : null}
                            <span className="repo-hint">
                              勾选后才会写入本地规则列表；当前还可选 {selectionLimit} 条（最多 {MAX_RULES} 条）。
                            </span>
                          </div>
                        </>
                      )}
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="panel">
        <h2>导入规则</h2>
        <label className="field-label" htmlFor="rule-json">
          粘贴规则 JSON（单条或导出的规则数组）
        </label>
        <textarea
          id="rule-json"
          className="rule-input"
          value={inputText}
          onChange={(event) => setInputText(event.target.value)}
          placeholder='{ "name": "我的规则", "siteUrl": "https://example.com", ... }'
          spellCheck={false}
        />
        <div className="button-row">
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleImport}
            disabled={Boolean(importHint)}
            aria-describedby={importHint ? 'rule-import-hint' : undefined}
            title={importHint || undefined}
          >
            导入规则
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleLoadSample}
            disabled={Boolean(sampleHint)}
            aria-describedby={sampleHint ? 'rule-sample-hint' : undefined}
            title={sampleHint || undefined}
          >
            载入示例规则
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => fileInputRef.current && fileInputRef.current.click()}
            disabled={Boolean(fileHint)}
            aria-describedby={fileHint ? 'rule-file-hint' : undefined}
            title={fileHint || undefined}
          >
            {fileBusy ? '正在读取文件…' : '选择文件导入'}
          </button>
          <input
            ref={fileInputRef}
            className="file-input-hidden"
            type="file"
            accept=".json,application/json"
            onChange={handleFileChange}
            tabIndex={-1}
            aria-label="选择规则 JSON 文件"
          />
        </div>
        {importHint ? <p id="rule-import-hint" className="sr-only">{importHint}</p> : null}
        {sampleHint ? <p id="rule-sample-hint" className="sr-only">{sampleHint}</p> : null}
        {fileHint ? <p id="rule-file-hint" className="sr-only">{fileHint}</p> : null}
        <p className="import-hint">支持单条规则或「导出全部」生成的 JSON 数组；导入前会逐条校验。</p>
        {message.text && message.type !== 'error' ? (
          <StatusMessage variant={message.type} description={message.text} autoDismiss={message.type !== 'warning'} />
        ) : null}
      </section>

      <section className="panel rules-share-panel">
        <div className="home-section-header">
          <h2>已导入的规则（{rules.length}）</h2>
          <Link className="market-entry-link" to="/rules/market">规则仓库 →</Link>
          <button
            type="button"
            className="btn btn-small btn-secondary"
            onClick={handleExportAll}
            disabled={Boolean(exportHint)}
            aria-describedby={exportHint ? 'rule-export-hint' : undefined}
            title={exportHint || undefined}
          >
            导出全部
          </button>
          {exportHint ? <span id="rule-export-hint" className="sr-only">{exportHint}</span> : null}
        </div>

        <div className="disclaimer-banner share-notice" role="note">
          {RULE_SHARE_DISCLAIMER_TEXT}
        </div>

        {shareMessage.text && shareMessage.type !== 'error' ? (
          <StatusMessage variant={shareMessage.type} description={shareMessage.text} autoDismiss={shareMessage.type !== 'warning'} />
        ) : null}

        {manualCopyText ? (
          <div className="manual-copy">
            <label className="field-label" htmlFor="manual-copy-text">
              自动复制不可用，请手动选中下方内容并复制
            </label>
            <textarea
              id="manual-copy-text"
              ref={manualCopyRef}
              className="rule-input manual-copy-input"
              value={manualCopyText}
              readOnly
              onFocus={(event) => event.target.select()}
            />
          </div>
        ) : null}

        {rules.length === 0 ? (
          <StatusMessage
            variant="empty"
            title="还没有规则"
            description="点「载入示例规则」看看格式，再改成你自己的站点。"
            primary={{ label: '载入示例规则', onClick: handleLoadSample }}
          />
        ) : (
          <ul className={`rule-list${ruleStagger ? ' stagger-list' : ''}${rules.length > 30 ? ' long-list' : ''}`}>
            {rules.map((rule) => (
              <li
                className={`rule-item${editingId === rule.id ? ' is-editing' : ''}`}
                aria-current={editingId === rule.id ? 'true' : undefined}
                key={rule.id}
              >
                {/* 规则名 / 站点 / 状态留在原位，编辑态只在下方展开文本框 */}
                <div className="rule-main">
                  <strong className="rule-name">{rule.name}</strong>
                  <span className={`rule-source ${ruleSourceInfo(rule).className}`}>
                    {ruleSourceInfo(rule).label}
                  </span>
                  <span className="rule-site">{rule.siteUrl}</span>
                  <span className={`rule-status ${rule.enabled ? 'is-on' : 'is-off'}`}>
                    {rule.enabled ? '已启用' : '已停用'}
                  </span>
                  {editingId === rule.id ? <span className="editing-badge">编辑中</span> : null}
                  <span className={`rule-health-badge is-${healthStatus[rule.id] || 'idle'}`}>
                    {healthBadgeText(rule.id)}
                  </span>
                </div>

                <div className="rule-actions">
                  {editingId === rule.id ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-small btn-primary"
                        onClick={() => handleSaveEdit(rule.id)}
                      >
                        保存
                      </button>
                      <button type="button" className="btn btn-small" onClick={handleCancelEdit}>
                        取消
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn btn-small"
                        aria-expanded={healthRuleId === rule.id}
                        onClick={() => handleOpenHealth(rule.id)}
                      >
                        {healthRuleId === rule.id ? RULE_HEALTH_CLOSE : RULE_HEALTH_OPEN}
                      </button>
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={(event) => handleEdit(rule, event)}
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={() => handleToggle(rule.id)}
                      >
                        {rule.enabled ? '停用' : '启用'}
                      </button>
                      <button type="button" className="btn btn-small" onClick={() => handleCopy(rule)}>
                        复制 JSON
                      </button>
                      <button type="button" className="btn btn-small" onClick={() => handleExport(rule)}>
                        导出
                      </button>
                      <ConfirmButton
                        message={`确认删除规则「${rule.name}」？`}
                        ariaLabel={`删除规则「${rule.name}」`}
                        onConfirm={() => handleRemove(rule)}
                      />
                    </>
                  )}
                </div>

                {editingId === rule.id ? (
                  <div className="rule-edit">
                    <label className="field-label" htmlFor={`rule-edit-${rule.id}`}>
                      编辑规则 JSON（可修改站点地址与选择器）
                    </label>
                    {editFixHint ? (
                      <p className="health-edit-hint" role="status">
                        {editFixHint}
                      </p>
                    ) : null}
                    <textarea
                      ref={editTextRef}
                      id={`rule-edit-${rule.id}`}
                      className="rule-input rule-edit-input"
                      value={editText}
                      onChange={(event) => {
                        setEditText(event.target.value)
                        setEditError('')
                      }}
                      spellCheck={false}
                    />
                    {editError ? (
                      <p className="message message-error">{editError}</p>
                    ) : null}
                  </div>
                ) : null}

                {healthRuleId === rule.id ? (
                  <RuleHealthCheck
                    rule={rule}
                    onClose={() => setHealthRuleId('')}
                    onResult={handleHealthResult}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {preview ? (
        <TemplatePreview template={preview} onClose={() => setPreview(null)} />
      ) : null}
    </div>
  )
}
