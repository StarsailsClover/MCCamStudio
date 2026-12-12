/* WebGPU UBO 布局静态校验：struct 字段偏移 vs UBO_BYTES vs writeUniform 写的下标
 * 云端没有 adapter，WGSL 跑不起来；这类「字段加了但大小没跟上」的错只能静态抓。
 */
import fs from 'node:fs';
import { BONE_COUNT } from '../src/lib/charGeom.js';

const src = fs.readFileSync('src/world/backends/webgpu.js', 'utf8');
let pass = 0, fail = 0;
const ok = (n, c, extra = '') => { if (c) { pass++; console.log('  ok   ' + n); } else { fail++; console.log('  FAIL ' + n + (extra ? '  ' + extra : '')); } };

/* UBO 尺寸现在由 BONE_COUNT 和尾部 vec4 个数推出来（加骨头时不用再手改数字） */
const bones = BONE_COUNT;
const tail = +/const UBO_TAIL_VEC4 = (\d+);/.exec(src)[1];
const ubo = 128 + bones * 64 + tail * 16;
const rawStruct = /const U_STRUCT = `([\s\S]*?)`;/.exec(src)[1];
/* U_STRUCT 自带到 `var<uniform> u`。哪个 WGSL 模块再手写一遍，整个模块会以
 * “redeclaration of 'u'” 直接创建失败，后端静默回退 WebGL2 —— 这里静态拦住。 */
const uDecls = [...src.matchAll(/var<uniform>\s+u:\s*U;/g)].length;
ok('uniform u 只声明一次（模块内重复会整块编译失败）', uDecls === 1, `decls=${uDecls}`);
/* 只有 struct U { ... } 里面才是字段；模板变量 BONE_COUNT 换成真值 */
const boneCount = bones;
const structBody = /struct U \{([\s\S]*?)\};/.exec(rawStruct)[1].replace(/\$\{BONE_COUNT\}/g, String(boneCount));

const SIZE = { 'mat4x4f': 64, 'vec4f': 16, 'vec3f': 12, 'vec2f': 8, 'f32': 4, 'u32': 4 };
let off = 0;
const fields = [];
for (const raw of structBody.split('\n')) {
  const l = raw.trim().replace(/,$/, '').replace(/\/\*[\s\S]*?\*\//g, '').trim();
  if (!l || !l.includes(':')) continue;
  const name = l.split(':')[0].trim();
  const type = l.split(':').slice(1).join(':').trim();
  let size, align = 4;
  const arr = /^array<(\w+),\s*(\d+)>$/.exec(type);
  if (arr) { size = SIZE[arr[1]] * +arr[2]; align = SIZE[arr[1]]; }
  else { size = SIZE[type]; align = size; }
  off = Math.ceil(off / align) * align;
  fields.push({ name, type, off, size });
  off += size;
}
const total = Math.ceil(off / 16) * 16;

console.log('struct 字段');
for (const f of fields) console.log(`  ${String(f.off).padStart(4)}  ${f.name.padEnd(8)} ${f.type}  ${f.size}B`);

ok('struct 总大小（16 对齐）等于 UBO_BYTES', total === ubo, `struct=${total} UBO_BYTES=${ubo}`);
ok('UBO_BYTES 是 16 的倍数', ubo % 16 === 0, String(ubo));

/* writeUniform 里写的最大下标。尾部字段写成 u[t + n]，t = 32 + BONE_COUNT×16，
 * 所以下标要么是字面量，要么是 t 加偏移 —— 两种都要算进来 */
const tailStart = 32 + bones * 16;
const idx = [
  ...[...src.matchAll(/u\[(\d+)\]\s*=/g)].map((m) => +m[1]),
  ...[...src.matchAll(/u\[t \+ (\d+)\]\s*=/g)].map((m) => tailStart + +m[1]),
];
const maxIdx = Math.max(...idx);
console.log('writeUniform 最大下标', maxIdx, '→', (maxIdx + 1) * 4, 'B');
ok('写的下标都在 UBO 内', (maxIdx + 1) * 4 <= ubo, `${(maxIdx + 1) * 4} > ${ubo}`);
ok('写的下标覆盖到 UBO 末尾', (maxIdx + 1) * 4 === ubo, `${(maxIdx + 1) * 4} vs ${ubo}`);

/* u[t + n] 全靠 t 指到尾部起点；t 少写一行，读出来就是 ReferenceError，
 * 而且要等到真机第一次 draw 才炸（云端没有 adapter，跑不出来）。这里按方法体扫一遍 */
const methods = src.split(/\n  (?=[A-Za-z_$][\w$]*\s*\([^)]*\)\s*\{)/).slice(1);
const missingT = methods
  .filter((body) => /\bu\[t \+ /.test(body))
  .filter((body) => !/const t = 32 \+ BONE_COUNT \* 16;/.test(body))
  .map((body) => body.slice(0, body.indexOf('(')));
ok('每个写 u[t + n] 的方法都声明了 t', missingT.length === 0, JSON.stringify(missingT));

/* 反向：声明了 t 却没用到（改名/holdover 留下的死行） */
const deadT = methods
  .filter((body) => /const t = 32 \+ BONE_COUNT \* 16;/.test(body))
  .filter((body) => !/\bu\[t \+ /.test(body))
  .map((body) => body.slice(0, body.indexOf('(')));
ok('没有只声明不用的 t', deadT.length === 0, JSON.stringify(deadT));

/* 反向检查：struct 里每个字段都得被 shader 用到，写了不用的字段等于白占 uniform
 * （u.set 是 Float32Array 的方法，不是 uniform 字段） */
const used = new Set([...src.matchAll(/\bu\.(\w+)/g)].map((m) => m[1]));
const unused = fields.filter((f) => !used.has(f.name)).map((f) => f.name);
ok('struct 每个字段都被 WGSL 用到', unused.length === 0, JSON.stringify(unused));

/* bendv 是 vec4f，对应 [rarm,larm,rleg,lleg]；bendy.x/y 是臂/腿折点 */
const bv = fields.find((f) => f.name === 'bendv');
const by = fields.find((f) => f.name === 'bendy');
ok('bendv / bendy 都是 vec4f', bv && by && bv.size === 16 && by.size === 16);
/* 尾部是固定序列：bendv → bendy → ghost（洋葱皮染色）→ ovl（原版 overlay 混合）
 * → lma → lms → lmb → lmf（光照贴图的环境光/天光色/方块光色/三个系数）。
 * 这段顺序被两个后端和 writeUniform 的下标硬编码，错一位就是错色/错折角/该闪白的不闪 */
const gh = fields.find((f) => f.name === 'ghost');
const ov = fields.find((f) => f.name === 'ovl');
ok('bendv 紧跟在衣服之后、bendy 紧跟 bendv', bv && by && bv.off + 16 === by.off);
ok('ghost 紧跟 bendy', gh && by.off + 16 === gh.off);
ok('ovl 紧跟 ghost', ov && gh.off + 16 === ov.off);
/* 光照贴图四格 + 云三格：顺序错了就是拿环境光当天光色用、或云画到原点去 */
const lma = fields.find((f) => f.name === 'lma');
const lms = fields.find((f) => f.name === 'lms');
const lmb = fields.find((f) => f.name === 'lmb');
const lmf = fields.find((f) => f.name === 'lmf');
const clo = fields.find((f) => f.name === 'clo');
const clc = fields.find((f) => f.name === 'clc');
const clx = fields.find((f) => f.name === 'clx');
ok('lma→lms→lmb→lmf 依次紧跟 ovl',
  lma && lms && lmb && lmf && ov.off + 16 === lma.off && lma.off + 16 === lms.off
  && lms.off + 16 === lmb.off && lmb.off + 16 === lmf.off);
ok('clo→clc→clx 紧跟 lmf 并收在 UBO 末尾',
  clo && clc && clx && lmf.off + 16 === clo.off && clo.off + 16 === clc.off
  && clc.off + 16 === clx.off && total === clx.off + 16);

/* 同一个 render pass 里，一块 buffer 的同一段只能写一次。
 * queue.writeBuffer 是「立即入队」，pass 里的每个 draw 看到的都是提交前最后一次写入的内容——
 * 日月共用 extBuf[0] 时，太阳就吃到了星野那份 cut（黄昏 ≈0），整块被 alpha 抹掉。
 * 这条在云端跑不出来（无 adapter），只能靠静态扫描兜住 */
const renderBody = methods.find((b) => b.startsWith('render(')) || '';
const writes = [...renderBody.matchAll(/writeBuffer\(\s*([^,]+?)\s*,\s*([^,]+?),/g)]
  .map((m) => `${m[1].trim()} @ ${m[2].trim()}`);
const twice = [...new Set(writes.filter((v, i, arr) => arr.indexOf(v) !== i))];
ok('render pass 内没有重复写同一 buffer 的同一段', renderBody !== '' && twice.length === 0, JSON.stringify(twice));
/* 日月是同一个 pass 里连着画的两笔：uniform 各一份，顶点靠 offset 分格 */
ok('日月各用一份 UBO', /this\.celU = \[0, 1\]\.map\(/.test(src));
ok('日月顶点缓冲按两格开', /size: 2 \* CEL_STRIDE/.test(src));

/* 云：缓冲由 setCloudMesh 懒建，绘制段绝不能先判 cloudBuf 存在，否则第一帧永远不建 */
ok('云绘制不以 cloudBuf 存在为前置条件', !/if \(this\.cloudBuf && this\.bgCloud/.test(src));
ok('云缓冲扩容不拿未初始化的容量算倍数', /this\.cloudCap \|\| 0/.test(src));

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
