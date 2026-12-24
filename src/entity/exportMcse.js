/* 实体 ModelDoc → MCSE 出口（B3）
 *
 * 26.4.1 的 Java 版实体模型只有 Java 类（`ModelPart` / `PartDefinition` / `CubeListBuilder`），
 * 没有模型 JSON；所以这里产出：
 *   java/<package path>/<Class>.java                        生成的实体模型类（PartPose + CubeListBuilder）
 *   assets/<ns>/textures/entity/<name>.png                 贴图（doc.textures[0].source 的 PNG data URL）
 *   assets/<ns>/entity/<name>_animations.json              动画关键帧表（rotation/position/scale + 插值/手柄/loop）
 *   pack.mcmeta / README.txt / patch-lines.txt (+ MCSE 的 resource-copy 行，仅覆盖 assets/ 条目)
 * zip 复用 src/item/pack.js 的 zipStore。
 *
 * Java 坐标换算：
 *   - 组 = ModelPart，`origin` 是 PartPose 枢轴（嵌套组换算成相对父枢轴的偏移），`rotation` 是静态旋转；
 *   - 立方体绝对坐标 from/to 减去所属组枢轴 = `CubeListBuilder.addBox()` 的局部 x/y/z/w/h/d；
 *   - 盒子的 UV 尺寸（w,h,d）从面的 boxUV 矩形反推（north 宽 = w、north 高 = h、up 高 = d），
 *     几何比 UV 盒大出来的量作为 `inflate`（盔甲外层/村民帽/马铠 0.1 等），对应 `addBox(..., inflate, mirror)`；
 *   - 带自身 rotation 的立方体（宝宝村民 preRot）包一层 `_r` 子骨骼，枢轴 = 立方体 origin。
 */
//    GitHub@StarsailsClover

import { zipStore, safeName } from '../item/pack.js';
import { dataUrlToBytes, isPngBytes, exportBBModelText } from '../model/exportPack.js';
import { outlinerGroups } from '../model/doc.js';

const enc = new TextEncoder();
const NUM = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : (Number.isFinite(Number(v)) ? Number(v) : d));
const r5 = (v) => Math.round(NUM(v) * 100000) / 100000;
const fmt = (v) => {
  const x = r5(v);
  return Number.isInteger(x) ? `${x}.0` : String(x);
};
const rad = (deg) => `(float)Math.toRadians(${fmt(deg)})`;

const JAVA_KEYWORDS = new Set(['abstract', 'assert', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class', 'const', 'continue', 'default', 'do', 'double', 'else', 'enum', 'extends', 'final', 'finally', 'float', 'for', 'goto', 'if', 'implements', 'import', 'instanceof', 'int', 'interface', 'long', 'native', 'new', 'package', 'private', 'protected', 'public', 'return', 'short', 'static', 'strictfp', 'super', 'switch', 'synchronized', 'this', 'throw', 'throws', 'transient', 'try', 'void', 'volatile', 'while', 'record', 'sealed', 'permits', 'var', 'yield']);

export function javaIdent(name, { upper = false } = {}) {
  let s = String(name || 'part').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  if (!s) s = 'part';
  if (/^[0-9]/.test(s)) s = `_${s}`;
  if (JAVA_KEYWORDS.has(s)) s = `${s}_`;
  if (upper) s = s[0].toUpperCase() + s.slice(1);
  return s;
}

export function entityClassName(name) {
  const words = String(name || 'entity').split(/[^A-Za-z0-9]+/).filter(Boolean);
  let base = words.map((w) => w[0].toUpperCase() + w.slice(1)).join('');
  if (!base) base = 'Entity';
  if (!/[Ee]ntity|[Mm]odel/.test(base)) base += 'Entity';
  return `${base}Model`;
}

/* 从立方体的 north/up 面 UV 矩形反推实体 boxUV 的 (u,v,w,h,d) 与 inflate */
export function cubeUvBox(cube) {
  const { from, to } = { from: cube.from, to: cube.to };
  const gw = to[0] - from[0], gh = to[1] - from[1], gd = to[2] - from[2];
  const north = cube.faces?.north?.uv || [0, 0, 0, 0];
  const up = cube.faces?.up?.uv || [0, 0, 0, 0];
  let w = Math.abs(north[2] - north[0]);
  let h = Math.abs(north[3] - north[1]);
  let d = Math.abs(up[3] - up[1]);
  if (!(w > 0)) w = gw;
  if (!(h > 0)) h = gh;
  if (!(d > 0)) d = gd;
  const u = Math.round(Math.min(north[0], north[2]) - d);
  const v = Math.round(Math.min(north[1], north[3]) - d);
  const ix = (gw - w) / 2, iy = (gh - h) / 2, iz = (gd - d) / 2;
  const uniform = Math.abs(ix - iy) < 1e-4 && Math.abs(ix - iz) < 1e-4;
  const inflate = uniform ? ix : 0;
  const cx = (from[0] + to[0]) / 2, cy = (from[1] + to[1]) / 2, cz = (from[2] + to[2]) / 2;
  /* UV 盒（未膨胀）的绝对起点：不统一时直接用几何盒（inflate 0） */
  const base = uniform
    ? [cx - w / 2, cy - h / 2, cz - d / 2]
    : [from[0], from[1], from[2]];
  return { u, v, w: uniform ? w : gw, h: uniform ? h : gh, d: uniform ? d : gd, inflate: r5(inflate > 1e-6 || inflate < -1e-6 ? inflate : 0), base };
}

/* 构建 Java 源码（同步、纯字符串） */
export function exportEntityJavaClass(doc, options = {}) {
  const packageName = options.packageName || 'com.sails.client.model';
  const name = safeName(options.name || doc.name || 'entity');
  const className = options.className || entityClassName(name);
  const layerName = options.layerName || `${name}_entity`;
  const namespace = options.namespace || 'sails';
  const texW = Math.max(1, Math.round(doc.textures?.[0]?.uv_width || doc.resolution?.width || 64));
  const texH = Math.max(1, Math.round(doc.textures?.[0]?.uv_height || doc.resolution?.height || 64));
  const warnings = [];
  const cubeByUuid = new Map((doc.elements || []).map((e) => [e.uuid, e]));
  const groups = [];
  const fields = []; // { name, parentName|null }
  const usedFields = new Set();
  const fieldName = (g, parent) => {
    let base = javaIdent(g.name);
    if (usedFields.has(base)) base = `${parent ? javaIdent(parent.name) + '_' : ''}${base}`;
    let out = base, n = 2;
    while (usedFields.has(out)) out = `${base}_${n++}`;
    usedFields.add(out);
    return out;
  };
  const usedLayerNames = new Set();
  const layerIdent = (nameStr) => {
    let out = javaIdent(nameStr); let n = 2;
    while (usedLayerNames.has(out)) out = `${javaIdent(nameStr)}_${n++}`;
    usedLayerNames.add(out);
    return out;
  };

  const lines = [];
  const addPart = (g, parent, parentOrigin, isTop) => {
    const fname = fieldName(g, parent);
    const absOrigin = g.origin || [0, 0, 0];
    const rel = parent ? [absOrigin[0] - parentOrigin[0], absOrigin[1] - parentOrigin[1], absOrigin[2] - parentOrigin[2]] : absOrigin;
    const hasRot = (g.rotation || []).some((v) => Math.abs(NUM(v)) > 1e-9);
    const layer = layerIdent(g.name);
    const cubeLines = [];
    const subParts = [];
    for (const c of g.children || []) {
      if (typeof c !== 'string') continue;
      const cube = cubeByUuid.get(c);
      if (!cube || cube.export === false) continue;
      const box = cubeUvBox(cube);
      const cRot = cube.rotation || [0, 0, 0];
      const hasCrot = cRot.some((v) => Math.abs(NUM(v)) > 1e-9);
      const buildCube = (originAbs) => {
        const lx = box.base[0] - originAbs[0], ly = box.base[1] - originAbs[1], lz = box.base[2] - originAbs[2];
        const parts = [`.texOffs(${box.u}, ${box.v})`, `.addBox(${fmt(lx)}, ${fmt(ly)}, ${fmt(lz)}, ${fmt(box.w)}, ${fmt(box.h)}, ${fmt(box.d)}`];
        if (Math.abs(box.inflate) > 1e-9 || cube.mirror_uv) parts.push(`, ${fmt(box.inflate)}`);
        if (cube.mirror_uv) parts.push(', true');
        parts.push(')');
        return `CubeListBuilder.create()${parts.join('')}`;
      };
      if (hasCrot) {
        const subName = (cube.name && cube.name.startsWith(g.name)) ? cube.name : `${g.name}_${cube.name || 'cube'}`;
        const subId = layerIdent(subName);
        const subField = fieldName({ name: subName }, g);
        subParts.push({ type: 'rotcube', subName, subId, subField, cube, box, originAbs: cube.origin || [0, 0, 0], parentFname: fname, parentAbs: absOrigin });
        warnings.push(`立方体 ${cube.name} 带自身旋转，已包成子骨骼 ${subName}（r 组）导出`);
      } else {
        cubeLines.push(buildCube(absOrigin));
      }
    }
    fields.push({ name: fname, parentName: parent ? fieldNameCache.get(parent) : null, isTop });
    fieldNameCache.set(g, fname);
    layerByGroup.set(g, layer);
    for (const sp of subParts) fields.push({ name: sp.subField, parentName: fname, isTop: false });
    lines.push({
      g, fname, layer, rel, hasRot, cubeLines, subParts, parent, isTop, absOrigin,
    });
    for (const c of g.children || []) {
      if (c && typeof c === 'object' && Array.isArray(c.children)) addPart(c, g, absOrigin, false);
    }
  };
  const fieldNameCache = new Map();
  const layerByGroup = new Map();
  for (const item of doc.outliner || []) {
    if (item && typeof item === 'object' && Array.isArray(item.children)) addPart(item, null, [0, 0, 0], true);
  }
  /* 没有进组的立方体：丢进 bb_main 组 */
  const loose = (doc.elements || []).filter((e) => !(doc.outliner || []).some((g) => g && typeof g === 'object' && (g.children || []).includes(e.uuid)));
  if (loose.length) {
    const g = { uuid: '_loose', name: 'bb_main', origin: [0, 0, 0], rotation: [0, 0, 0], children: loose.map((e) => e.uuid) };
    addPart(g, null, [0, 0, 0], true);
  }

  const out = [];
  out.push('// Generated by MCCamStudio · EntityStudio (B3) · GitHub@StarsailsClover');
  out.push(`package ${packageName};`);
  out.push('');
  out.push('import net.minecraft.client.model.geom.ModelLayerLocation;');
  out.push('import net.minecraft.client.model.geom.ModelPart;');
  out.push('import net.minecraft.client.model.geom.PartPose;');
  out.push('import net.minecraft.client.model.geom.builders.CubeDeformation;');
  out.push('import net.minecraft.client.model.geom.builders.CubeListBuilder;');
  out.push('import net.minecraft.client.model.geom.builders.LayerDefinition;');
  out.push('import net.minecraft.client.model.geom.builders.MeshDefinition;');
  out.push('import net.minecraft.client.model.geom.builders.PartDefinition;');
  out.push('import net.minecraft.resources.ResourceLocation;');
  out.push('');
  out.push(`/** ${doc.name} 实体模型（由实体骨架 ModelDoc 生成；贴图 ${texW}×${texH}，MCSE 命名空间 ${namespace}） */`);
  out.push(`public class ${className} {`);
  out.push(`    public static final ModelLayerLocation LAYER_LOCATION = new ModelLayerLocation(ResourceLocation.fromNamespaceAndPath("${namespace}", "${layerName}"), "main");`);
  out.push('');
  out.push('    private final ModelPart root;');
  for (const f of fields) out.push(`    private final ModelPart ${f.name};`);
  out.push('');
  out.push(`    public ${className}(ModelPart root) {`);
  out.push('        this.root = root;');
  for (const p of lines) {
    if (p.isTop) out.push(`        this.${p.fname} = root.getChild("${p.g.name}");`);
    else out.push(`        this.${p.fname} = this.${fieldNameCache.get(p.parent)}.getChild("${p.g.name}");`);
    for (const sp of p.subParts) {
      out.push(`        this.${sp.subField} = this.${sp.parentFname}.getChild("${sp.subName}");`);
    }
  }
  out.push('    }');
  out.push('');
  out.push('    public ModelPart root() {');
  out.push('        return this.root;');
  out.push('    }');
  for (const f of fields) {
    out.push('');
    out.push(`    public ModelPart ${f.name}() {`);
    out.push(`        return this.${f.name};`);
    out.push('    }');
  }
  out.push('');
  out.push('    public static LayerDefinition createBodyLayer() {');
  out.push('        MeshDefinition mesh = new MeshDefinition();');
  out.push('        PartDefinition root = mesh.getRoot();');
  const poseExpr = (rel, rot) => {
    const args = [fmt(rel[0]), fmt(rel[1]), fmt(rel[2])];
    if (rot && rot.some((v) => Math.abs(NUM(v)) > 1e-9)) args.push(rad(rot[0]), rad(rot[1]), rad(rot[2]));
    return args.length > 3 ? `PartPose.offsetAndRotation(${args.join(', ')})` : `PartPose.offset(${args.join(', ')})`;
  };
  for (const p of lines) {
    const parentVar = p.isTop ? 'root' : layerByGroup.get(p.parent);
    const rot = p.g.rotation || [0, 0, 0];
    let stmt = `        PartDefinition ${p.layer} = ${parentVar}.addOrReplaceChild("${p.g.name}", CubeListBuilder.create()`;
    for (const c of p.cubeLines) stmt += `\n                ${c.replace(/^CubeListBuilder\.create\(\)/, '')}`;
    stmt += `,\n                ${poseExpr(p.rel, rot)});`;
    out.push(stmt);
    for (const sp of p.subParts) {
      const box = sp.box;
      const cube = sp.cube;
      const rel = [sp.originAbs[0] - p.absOrigin[0], sp.originAbs[1] - p.absOrigin[1], sp.originAbs[2] - p.absOrigin[2]];
      const lx = box.base[0] - sp.originAbs[0], ly = box.base[1] - sp.originAbs[1], lz = box.base[2] - sp.originAbs[2];
      const opt = (Math.abs(box.inflate) > 1e-9 || cube.mirror_uv) ? `, ${fmt(box.inflate)}` : '';
      const mir = cube.mirror_uv ? ', true' : '';
      const addBox = `.texOffs(${box.u}, ${box.v}).addBox(${fmt(lx)}, ${fmt(ly)}, ${fmt(lz)}, ${fmt(box.w)}, ${fmt(box.h)}, ${fmt(box.d)}${opt}${mir})`;
      out.push(`        PartDefinition ${sp.subId} = ${p.layer}.addOrReplaceChild("${sp.subName}", CubeListBuilder.create()\n                ${addBox},\n                ${poseExpr(rel, sp.cube.rotation || [0, 0, 0])});`);
    }
  }
  out.push(`        return LayerDefinition.create(mesh, ${texW}, ${texH});`);
  out.push('    }');
  out.push('}');
  out.push('');
  const path = `java/${packageName.replace(/\./g, '/')}/${className}.java`;
  return { className, packageName, path, source: out.join('\n'), warnings };
}

/* 动画关键帧表（JSON 可序列化对象）：保留通道、插值、bezier 手柄、循环模式 */
export function exportAnimationTable(doc, options = {}) {
  const namespace = options.namespace || 'sails';
  const name = safeName(options.name || doc.name || 'entity');
  const animations = (doc.animations || []).map((a) => {
    const bones = {};
    const effects = {};
    for (const bone of Object.keys(a.animators || {})) {
      const isEffects = bone === 'effects' || a.animators[bone].type === 'effect';
      if (isEffects) {
        for (const k of [...(a.animators[bone].keyframes || [])].sort((x, y) => x.time - y.time)) {
          if (!['sound', 'particle', 'timeline'].includes(k.channel)) continue;
          const p = k.data_points?.[0] || {};
          const kf = { time: r5(k.time), interpolation: k.interpolation || 'linear' };
          if (typeof p.effect === 'string' && p.effect) kf.effect = p.effect;
          if (typeof p.locator === 'string' && p.locator) kf.locator = p.locator;
          if (typeof p.script === 'string' && p.script) kf.script = p.script;
          if (typeof p.file === 'string' && p.file) kf.file = p.file;
          if (k.channel === 'particle') kf.bind_to_actor = p.bind_to_actor !== false;
          if (!effects[k.channel]) effects[k.channel] = [];
          effects[k.channel].push(kf);
        }
        continue;
      }
      const byCh = { rotation: [], position: [], scale: [] };
      for (const k of [...(a.animators[bone].keyframes || [])].sort((x, y) => x.time - y.time)) {
        if (!byCh[k.channel]) byCh[k.channel] = [];
        const p = k.data_points?.[0] || { x: 0, y: 0, z: 0 };
        const kf = { time: r5(k.time), interpolation: k.interpolation || 'linear', value: [NUM(p.x), NUM(p.y), NUM(p.z)] };
        if (kf.interpolation === 'bezier') {
          kf.bezier_linked = k.bezier_linked !== false;
          kf.bezier_left_time = k.bezier_left_time || [-0.1, -0.1, -0.1];
          kf.bezier_left_value = k.bezier_left_value || [0, 0, 0];
          kf.bezier_right_time = k.bezier_right_time || [0.1, 0.1, 0.1];
          kf.bezier_right_value = k.bezier_right_value || [0, 0, 0];
        }
        byCh[k.channel].push(kf);
      }
      const clean = {};
      for (const ch of ['rotation', 'position', 'scale']) if (byCh[ch].length) clean[ch] = byCh[ch];
      if (Object.keys(clean).length) bones[bone] = clean;
    }
    const out = { name: a.name, loop: a.loop || 'once', length: r5(a.length), snapping: NUM(a.snapping, 24), bones };
    for (const key of ['anim_time_update', 'blend_weight', 'start_delay', 'loop_delay']) {
      if (typeof a[key] === 'string' && a[key]) out[key] = a[key];
    }
    if (Object.keys(effects).length) out.effects = effects;
    return out;
  });
  const table = {
    format: 'sails:entity_animation@1',
    entity: name,
    namespace,
    units: { time: 'seconds', rotation: 'degrees', position: 'texels', scale: 'multiplier' },
    coordinateSpace: 'java_modelpart_y_down',
    animations,
  };
  const controllers = (doc.animation_controllers || []).map((c) => {
    const stateName = (ref) => c.states.find((s) => s.uuid === ref)?.name || ref || '';
    return {
      name: c.name,
      initial_state: stateName(c.initial_state),
      states: c.states.map((s) => ({
        name: s.name,
        animations: s.animations.map((a) => ({ key: a.key, animation: a.animation, blend_value: a.blend_value })),
        transitions: s.transitions.map((t) => ({ target: stateName(t.target), condition: t.condition })),
        sounds: s.sounds.map((x) => ({ effect: x.effect })),
        particles: s.particles.map((x) => ({
          effect: x.effect, locator: x.locator, bind_to_actor: x.bind_to_actor !== false, pre_effect_script: x.pre_effect_script,
        })),
        on_entry: s.on_entry,
        on_exit: s.on_exit,
        blend_transition: s.blend_transition,
        blend_transition_curve: s.blend_transition_curve,
        blend_via_shortest_path: s.blend_via_shortest_path,
      })),
    };
  });
  if (controllers.length) table.controllers = controllers;
  return table;
}

export { exportBBModelText };

/* 实体 MCSE 整包（同步）：{ zip, entries, files, warnings, name, namespace, className, patchLines } */
export function buildEntityMcsePack(doc, options = {}) {
  const ns = safeName(options.namespace || 'sails');
  const name = safeName(options.name || doc.name || 'entity');
  const packageName = options.packageName || 'com.sails.client.model';
  const entries = [];
  const warnings = [];
  const files = [];
  const put = (p, data) => { entries.push({ path: p, data }); files.push(p); };
  const putJson = (p, obj) => put(p, enc.encode(JSON.stringify(obj, null, 2)));

  putJson('pack.mcmeta', { pack: { pack_format: options.packFormat || 104, description: `MCCS EntityStudio · ${name} · MCSE ${ns}` } });

  /* 贴图：data URL PNG；没有内嵌就只留告警（UI 导出前会先把 public 贴图转成 data URL 塞回 doc.textures[0].source） */
  const tex = doc.textures?.[0];
  const decoded = tex?.source ? dataUrlToBytes(tex.source) : null;
  let texPath = `assets/${ns}/textures/entity/${name}.png`;
  if (decoded && decoded.mime === 'image/png' && isPngBytes(decoded.bytes)) {
    put(texPath, decoded.bytes);
  } else {
    warnings.push(`贴图 ${tex?.name || name + '.png'} 没有内嵌 PNG（只写出路径 ${texPath}；导出前先在 UI 里加载当前实体贴图）`);
  }

  const animPath = `assets/${ns}/entity/${name}_animations.json`;
  putJson(animPath, exportAnimationTable(doc, { namespace: ns, name }));

  const java = exportEntityJavaClass(doc, { namespace: ns, name, packageName, className: options.className, layerName: options.layerName });
  warnings.push(...java.warnings);
  put(java.path, enc.encode(java.source));

  let patchLines = '';
  if (options.mcse !== false) {
    const lines = entries
      .filter((e) => e.path.startsWith('assets/'))
      .map((e) => `resource-copy\tresources/${e.path}\t${e.path}`);
    patchLines = lines.join('\n') + '\n';
    put('patch-lines.txt', enc.encode(patchLines));
  }

  const animNames = (doc.animations || []).map((a) => a.name).join(', ') || '（无）';
  const readme = [
    `MCCS EntityStudio 导出 · ${name}（${ns}）· GitHub@StarsailsClover`,
    '',
    `Java 模型类：${java.path}（package ${packageName}；类 ${java.className}）`,
    `贴图：${texPath}`,
    `动画表：${animPath}（动画：${animNames}）`,
    '',
    'MCSE 接入：',
    `  1. 把 assets/ 下文件放进 patchset 的 resources/ 对应位置（或把 patch-lines.txt 的 resource-copy 行追加到 patches/client.patch；带上 --copy 进 jar）。`,
    `  2. 把 ${java.className}.java 放进 MCSE client 源集，注册 LayerDefinition：${java.className}.createBodyLayer() / LAYER_LOCATION。`,
    `  3. 角色渲染层用 ${java.className}(root) 取骨骼；动画表按秒/角度读取，坐标是原版 ModelPart 的 y 向下口径。`,
    ...warnings.map((w) => `注意：${w}`),
    '',
  ].join('\n');
  put('README.txt', enc.encode(readme));
  return { zip: zipStore(entries), entries, files, warnings, name, namespace: ns, className: java.className, javaPath: java.path, patchLines };
}