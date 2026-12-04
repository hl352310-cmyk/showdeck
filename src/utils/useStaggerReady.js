import { useEffect, useState } from 'react'

/**
 * 数据首次到达后才开启列表 stagger。
 *
 * keyed 路由重挂载后列表可能为空（数据由 useEffect 异步读取），
 * 若一开始就把 stagger 类挂上，后续插入的每一项都会重新播放动画。
 * 这里记一个「首次有数据」标志，只让第一屏数据 stagger 一次。
 *
 * @param {number} count 当前列表项数量
 * @returns {boolean} 是否可以播放 stagger
 */
export default function useStaggerReady(count) {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (!ready && count > 0) {
      setReady(true)
    }
  }, [count, ready])

  return ready
}
