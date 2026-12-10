/* 标志组件：几何来自 src/brand/mark.js，颜色吃 currentColor */
import React from 'react';
import { MARK_PATH, MARK_VIEWBOX } from './mark.js';

export default function BrandMark({ size = 18, title = 'BlockConnect', style }) {
  return (
    <svg viewBox={MARK_VIEWBOX} width={size} height={size} style={style} role="img" aria-label={title}>
      <title>{title}</title>
      <path d={MARK_PATH} fill="currentColor" />
    </svg>
  );
}
