import React, { useLayoutEffect, useRef } from 'react'
import { announceStatus } from '../utils/announcer.js'
import { pageLabel, readScroll, writeScroll } from '../utils/navigationState.js'

/**
 * 每次 pathname 变化都重挂载的路由视图容器。
 *
 * - PUSH / REPLACE：滚顶、焦点落新页 h1、播放带位移的入场动画；
 * - POP：恢复该路径上次离开时的 scrollY，播放纯淡入（无位移），避免同帧抖动；
 *   焦点同样落到新页 h1（preventScroll，不干扰滚动恢复），避免键盘 / 读屏留在旧页。
 * - 滚动位置持续写入 sessionStorage，离开时再补写一次，保证后退恢复准确。
 *
 * 用 useLayoutEffect 在浏览器绘制前完成滚动与焦点，避免顶部闪烁。
 */
export default function RouteView({ children, pathname = '', navigationType = 'PUSH' }) {
  const rootRef = useRef(null)
  const isPop = navigationType === 'POP'

  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) {
      return undefined
    }

    if (isPop) {
      const saved = readScroll(pathname)
      if (saved !== null) {
        window.scrollTo({ top: saved, behavior: 'auto' })
      }
    } else {
      // PUSH 与 REPLACE 都视为新页面：REPLACE 绝不能套用 POP 的历史位置恢复。
      try {
        window.scrollTo({ top: 0, behavior: 'instant' })
      } catch (error) {
        window.scrollTo(0, 0)
      }
    }

    // 无论前进还是后退，活动元素都必须属于当前页；后退时 preventScroll 保住恢复的滚动位置。
    const heading = root.querySelector('h1') || root.querySelector('.page')
    if (heading) {
      if (!heading.hasAttribute('tabindex')) {
        heading.setAttribute('tabindex', '-1')
      }
      if (typeof heading.focus === 'function') {
        heading.focus({ preventScroll: true })
      }
    }

    announceStatus(`已进入${pageLabel(pathname)}。`)

    let frame = null
    function handleScroll() {
      if (frame !== null) {
        return
      }
      frame = window.requestAnimationFrame(() => {
        frame = null
        writeScroll(pathname, window.scrollY)
      })
    }
    window.addEventListener('scroll', handleScroll, { passive: true })

    return () => {
      window.removeEventListener('scroll', handleScroll)
      if (frame !== null) {
        window.cancelAnimationFrame(frame)
      }
      writeScroll(pathname, window.scrollY)
    }
  }, [pathname, isPop])

  return (
    <div ref={rootRef} className={`route-view${isPop ? ' is-pop' : ''}`}>
      {children}
    </div>
  )
}
