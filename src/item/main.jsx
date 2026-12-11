/* ItemStudio 入口：不套 StrictMode，一张 canvas 只绑一个 GL 上下文 */
import React from 'react';
import './item.css';
import { createRoot } from 'react-dom/client';
import ItemStudio from './ItemStudio.jsx';

createRoot(document.getElementById('root')).render(<ItemStudio />);
