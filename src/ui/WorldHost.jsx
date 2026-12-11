/* WorldHost · 世界工作区
 *
 * 原生 WorldNative 直接挂 WorldScene；旧 world.html 已停止支持，
 * 只保留给引擎回归脚本当夹具，不再作为产品入口。
 */
//    GitHub@StarsailsClover
import React from 'react';
import WorldNative from './WorldNative.jsx';

export default function WorldHost({ node, ctx }) {
  return <WorldNative node={node} ctx={ctx} />;
}
