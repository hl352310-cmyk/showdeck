import React, { useEffect, useState } from 'react'
import sampleRule from '../data/sampleRule.json'
import { DISCLAIMER_TEXT } from '../models/schemas.js'
import ruleService from '../services/ruleService.js'

// 把示例规则格式化成方便阅读、也方便修改的文本
const SAMPLE_TEXT = JSON.stringify(sampleRule, null, 2)

export default function RulesPage() {
  const [rules, setRules] = useState([])
  const [inputText, setInputText] = useState('')
  const [message, setMessage] = useState({ type: 'info', text: '' })

  /** 从本地重新读取规则列表，保证界面和存储一致。 */
  function refreshRules() {
    try {
      setRules(ruleService.list())
    } catch (error) {
      setMessage({ type: 'error', text: `读取规则失败：${error.message || '请刷新页面重试。'}` })
    }
  }

  // 页面一打开就加载已有规则
  useEffect(() => {
    refreshRules()
  }, [])

  /** 导入一段 JSON；失败时只显示中文提示，绝不写入本地。 */
  function importText(text) {
    try {
      const rule = ruleService.importFromJson(text)
      refreshRules()
      setMessage({ type: 'success', text: `已导入 1 条规则：${rule.name}` })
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

  function handleToggle(id) {
    try {
      const rule = ruleService.toggle(id)
      refreshRules()
      setMessage({ type: 'success', text: `规则「${rule.name}」已${rule.enabled ? '启用' : '停用'}。` })
    } catch (error) {
      setMessage({ type: 'error', text: error.message || '操作失败，请重试。' })
    }
  }

  function handleRemove(id) {
    try {
      ruleService.remove(id)
      refreshRules()
      setMessage({ type: 'success', text: '规则已删除。' })
    } catch (error) {
      setMessage({ type: 'error', text: error.message || '删除失败，请重试。' })
    }
  }

  return (
    <div className="page rules-page">
      <header className="page-header">
        <h1>规则管理</h1>
        <p className="page-subtitle">规则由你自带，应用不内置任何站点或片源。</p>
      </header>

      <div className="disclaimer-banner" role="note">
        {DISCLAIMER_TEXT}
      </div>

      <section className="panel">
        <h2>导入规则</h2>
        <label className="field-label" htmlFor="rule-json">
          粘贴规则 JSON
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
        </div>
        {message.text ? (
          <p className={`message message-${message.type}`} role="status">
            {message.text}
          </p>
        ) : null}
      </section>

      <section className="panel">
        <h2>已导入的规则（{rules.length}）</h2>
        {rules.length === 0 ? (
          <div className="empty-state">
            <p>还没有规则。</p>
            <p>点「载入示例规则」看看格式，再改成你自己的站点。</p>
          </div>
        ) : (
          <ul className="rule-list">
            {rules.map((rule) => (
              <li className="rule-item" key={rule.id}>
                <div className="rule-main">
                  <strong className="rule-name">{rule.name}</strong>
                  <span className="rule-site">{rule.siteUrl}</span>
                  <span className={`rule-status ${rule.enabled ? 'is-on' : 'is-off'}`}>
                    {rule.enabled ? '已启用' : '已停用'}
                  </span>
                </div>
                <div className="rule-actions">
                  <button type="button" className="btn btn-small" onClick={() => handleToggle(rule.id)}>
                    {rule.enabled ? '停用' : '启用'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-small btn-danger"
                    onClick={() => handleRemove(rule.id)}
                  >
                    删除
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
