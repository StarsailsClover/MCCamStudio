/* 版本只在 package.json 维护：UI 标题跟发布版本走，避免其他线 bump
 * package.json 后外壳还显示旧 alpha。 */
import pkg from '../../package.json';

export const VERSION = pkg.version;
