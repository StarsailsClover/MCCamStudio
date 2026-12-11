/* WorldHost · 世界工作区
 *
 * 原生 WorldNative 直接挂 WorldScene；旧 WorldApp 保留在 world.html，
 * 只作为重型工具（视频追踪 / 语音 / 60fps 导出 / 贴结构）的完整入口。
 */
//    GitHub@StarsailsClover
import React from 'react';
import WorldNative from './WorldNative.jsx';

export default function WorldHost({ node, ctx }) {
  return <WorldNative node={node} ctx={ctx} />;
}
