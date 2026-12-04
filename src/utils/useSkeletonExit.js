import { useEffect, useState } from 'react'

/** 骨架淡出时长，与 styles.css 的 --duration-quick 同值。 */
const SKELETON_FADE_MS = 120

/**
 * 让骨架在数据到达后保留一帧再淡出，避免骨架 → 真实内容的硬切。
 * 骨架与真实内容由各页面自行同格叠放，这里只负责“是否还在”和“是否正在淡出”。
 *
 * @param {boolean} loading 当前是否处于加载中
 * @returns {{skeletonVisible: boolean, skeletonLeaving: boolean}}
 */
export default function useSkeletonExit(loading) {
  const [skeletonVisible, setSkeletonVisible] = useState(Boolean(loading))
  const [skeletonLeaving, setSkeletonLeaving] = useState(false)

  useEffect(() => {
    if (loading) {
      setSkeletonVisible(true)
      setSkeletonLeaving(false)
      return undefined
    }
    if (!skeletonVisible) {
      return undefined
    }
    setSkeletonLeaving(true)
    const timer = window.setTimeout(() => {
      setSkeletonVisible(false)
      setSkeletonLeaving(false)
    }, SKELETON_FADE_MS)
    return () => window.clearTimeout(timer)
  }, [loading, skeletonVisible])

  return { skeletonVisible, skeletonLeaving }
}
