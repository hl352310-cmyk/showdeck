import React, { useEffect, useRef, useState } from 'react'
import TemplatePreview from '../components/TemplatePreview.jsx'
import sampleRule from '../data/sampleRule.json'
import {
  BUILTIN_RULES_DISCLAIMER_TEXT,
  DISCLAIMER_TEXT,
  MAX_RULES,
  RULE_SHARE_DISCLAIMER_TEXT,
} from '../models/schemas.js'
import { enableTemplate, isBuiltinRule, listTemplates } from '../services/builtinTemplateService.js'
import ruleService from '../services/ruleService.js'
import ruleShareService from '../services/ruleShareService.js'

// 把示例规则格式化成方便阅读、也方便修改的文本
const SAMPLE_TEXT = JSON.stringify(sampleRule, null, 2)

/** 规则管理：导入（粘贴 / 文件）、编辑、启停、导出文件、复制 JSON、删除。 */
export default function RulesPage() {
  const [rules, setRules] = useState([])
  const [inputText, setInputText] = useState('')
  const [message, setMessage] = useState({ type: 'info', text: '' })
  const [shareMessage, setShareMessage] = useState({ type: 'info', text: '' })
  const [templates, setTemplates] = useState([])
  const [templateError, setTemplateError] = useState('')
  const [preview, setPreview] = useState(null)
  const [editingId, setEditingId] = useState('')
  const [editText, setEditText] = useState('')
  const [editError, setEditError] = useState('')
  const [manualCopyText, setManualCopyText] = useState('')
  const [fileBusy, setFileBusy] = useState(false)
  const fileInputRef = useRef(null)
  const manualCopyRef = useRef(null)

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

  // 页面一打开就加载已有规则与内置模板
  useEffect(() => {
    refreshRules()
    refreshTemplates()
  }, [])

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

  function handleToggle(id) {
    try {
      const rule = ruleService.toggle(id)
      refreshRules()
      setMessage({ type: 'success', text: `规则「${rule.name}」已${rule.enabled ? '启用' : '停用'}。` })
    } catch (error) {
      setMessage({ type: 'error', text: error.message || '操作失败，请重试。' })
    }
  }

  /** 进入编辑：把当前规则完整 JSON 放进文本框，用户可改 siteUrl 与选择器。 */
  function handleEdit(rule) {
    setEditingId(rule.id)
    setEditText(JSON.stringify(rule, null, 2))
    setEditError('')
  }

  /** 保存编辑：走 ruleService 的校验与写盘，失败时保留输入框并显示中文提示。 */
  function handleSaveEdit(id) {
    try {
      const rule = ruleService.updateFromJson(id, editText)
      setEditingId('')
      setEditText('')
      setEditError('')
      refreshRules()
      setMessage({ type: 'success', text: `规则「${rule.name}」已保存。` })
    } catch (error) {
      const text = error.message || '保存失败，请检查规则内容。'
      setEditError(text)
      setMessage({ type: 'error', text })
    }
  }

  /** 取消编辑：丢弃文本框内容，不写本地。 */
  function handleCancelEdit() {
    setEditingId('')
    setEditText('')
    setEditError('')
  }

  function handleRemove(id) {
    try {
      ruleService.remove(id)
      if (editingId === id) {
        handleCancelEdit()
      }
      refreshRules()
      setMessage({ type: 'success', text: '规则已删除。' })
    } catch (error) {
      setMessage({ type: 'error', text: error.message || '删除失败，请重试。' })
    }
  }

  // 启用内置模板与自定义规则共用 5 条上限；满额时提前禁用，避免无效点击
  const rulesFull = rules.length >= MAX_RULES

  return (
    <div className="page rules-page">
      <header className="page-header">
        <h1>规则管理</h1>
        <p className="page-subtitle">规则由你自带，应用不内置任何站点或片源。</p>
      </header>

      <div className="disclaimer-banner" role="note">
        {DISCLAIMER_TEXT}
      </div>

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

        {templateError ? (
          <p className="message message-error" role="alert">
            {templateError}
          </p>
        ) : null}

        {templates.length === 0 && !templateError ? (
          <div className="empty-state empty-compact">
            <p>内置模板暂时不可用。</p>
            <p>你仍可使用下方「导入规则」功能，已有规则不受影响。</p>
          </div>
        ) : (
          <ul className="template-list">
            {templates.map((template) => (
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
                    title={rulesFull ? `规则已满（${rules.length}/${MAX_RULES}），请先删除不需要的规则` : undefined}
                  >
                    启用
                  </button>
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
          <button type="button" className="btn btn-primary" onClick={handleImport}>
            导入规则
          </button>
          <button type="button" className="btn btn-secondary" onClick={handleLoadSample}>
            载入示例规则
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => fileInputRef.current && fileInputRef.current.click()}
            disabled={fileBusy}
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
        <p className="import-hint">支持单条规则或「导出全部」生成的 JSON 数组；导入前会逐条校验。</p>
        {message.text ? (
          <p
            className={`message message-${message.type}`}
            role={message.type === 'error' ? 'alert' : 'status'}
          >
            {message.text}
          </p>
        ) : null}
      </section>

      <section className="panel rules-share-panel">
        <div className="home-section-header">
          <h2>已导入的规则（{rules.length}）</h2>
          <button
            type="button"
            className="btn btn-small btn-secondary"
            onClick={handleExportAll}
            disabled={rules.length === 0}
          >
            导出全部
          </button>
        </div>

        <div className="disclaimer-banner share-notice" role="note">
          {RULE_SHARE_DISCLAIMER_TEXT}
        </div>

        {shareMessage.text ? (
          <p
            className={`message message-${shareMessage.type}`}
            role={shareMessage.type === 'error' ? 'alert' : 'status'}
          >
            {shareMessage.text}
          </p>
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
          <div className="empty-state">
            <p>还没有规则。</p>
            <p>点「载入示例规则」看看格式，再改成你自己的站点。</p>
          </div>
        ) : (
          <ul className="rule-list">
            {rules.map((rule) => (
              <li
                className={`rule-item${editingId === rule.id ? ' is-editing' : ''}`}
                key={rule.id}
              >
                {editingId === rule.id ? (
                  <div className="rule-edit">
                    <label className="field-label" htmlFor={`rule-edit-${rule.id}`}>
                      编辑规则 JSON（可修改站点地址与选择器）
                    </label>
                    <textarea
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
                      <p className="message message-error" role="alert">
                        {editError}
                      </p>
                    ) : null}
                    <div className="button-row">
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
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="rule-main">
                      <strong className="rule-name">{rule.name}</strong>
                      <span
                        className={`rule-source ${isBuiltinRule(rule) ? 'is-builtin' : 'is-custom'}`}
                      >
                        {isBuiltinRule(rule) ? '内置' : '自定义'}
                      </span>
                      <span className="rule-site">{rule.siteUrl}</span>
                      <span className={`rule-status ${rule.enabled ? 'is-on' : 'is-off'}`}>
                        {rule.enabled ? '已启用' : '已停用'}
                      </span>
                    </div>
                    <div className="rule-actions">
                      <button type="button" className="btn btn-small" onClick={() => handleEdit(rule)}>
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
                      <button
                        type="button"
                        className="btn btn-small btn-danger"
                        onClick={() => handleRemove(rule.id)}
                      >
                        删除
                      </button>
                    </div>
                  </>
                )}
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
