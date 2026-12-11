/* 村民变体：26.4 VillagerProfessionLayer 的分层贴图来源。
 *
 * 原版不是一张“职业皮肤”，而是 base villager.png + type/<type>.png
 * + profession/<profession>.png + profession_level/<level>.png 逐层叠上去。
 * 这里只保存数据与叠层顺序；几何由 EntityView / EntityStudio 共用。
 */
//    GitHub@StarsailsClover
import { VILLAGER, BABY_VILLAGER } from './parts.js';

export const VILLAGER_TYPES = [
  { id: 'plains', name: '平原', hat: 'none' },
  { id: 'desert', name: '沙漠', hat: 'full' },
  { id: 'jungle', name: '丛林', hat: 'none' },
  { id: 'savanna', name: '热带草原', hat: 'none' },
  { id: 'snow', name: '雪原', hat: 'full' },
  { id: 'swamp', name: '沼泽', hat: 'none' },
  { id: 'taiga', name: '针叶林', hat: 'none' },
];

/* hat 来自每个 png.mcmeta 的 villager.hat；没有 mcmeta 的原版默认 none。 */
export const VILLAGER_PROFESSIONS = [
  { id: 'none', name: '无职业', hat: 'none' },
  { id: 'armorer', name: '盔甲匠', hat: 'none' },
  { id: 'butcher', name: '屠夫', hat: 'partial' },
  { id: 'cartographer', name: '制图师', hat: 'none' },
  { id: 'cleric', name: '牧师', hat: 'none' },
  { id: 'farmer', name: '农民', hat: 'full' },
  { id: 'fisherman', name: '渔夫', hat: 'full' },
  { id: 'fletcher', name: '制箭师', hat: 'full' },
  { id: 'leatherworker', name: '皮匠', hat: 'none' },
  { id: 'librarian', name: '图书管理员', hat: 'full' },
  { id: 'mason', name: '石匠', hat: 'none' },
  { id: 'nitwit', name: '傻子', hat: 'none' },
  { id: 'shepherd', name: '牧羊人', hat: 'full' },
  { id: 'toolsmith', name: '工具匠', hat: 'none' },
  { id: 'weaponsmith', name: '武器匠', hat: 'none' },
];

export const VILLAGER_LEVELS = [
  { id: 'stone', name: '石头', n: 1 },
  { id: 'iron', name: '铁', n: 2 },
  { id: 'gold', name: '金', n: 3 },
  { id: 'emerald', name: '绿宝石', n: 4 },
  { id: 'diamond', name: '钻石', n: 5 },
];

export const VILLAGER_DEFAULT = { type: 'plains', profession: 'none', level: 1, baby: false };

const meta = (list, id) => list.find((x) => x.id === id) || list[0];

/* 原版 VillagerProfessionLayer.submit 的 hat 判定：
 * profession 不是 none，且不是“partial + type 已经 full”时才用有帽模型画 type 层；
 * profession / level 层永远用有帽模型。 */
export function villagerOverlaySpecs(v = VILLAGER_DEFAULT) {
  const type = meta(VILLAGER_TYPES, v.type);
  const prof = meta(VILLAGER_PROFESSIONS, v.profession);
  const level = meta(VILLAGER_LEVELS, v.level);
  const useHat = prof.hat !== 'none' && !(prof.hat === 'partial' && type.hat === 'full');
  const out = [{
    key: 'type',
    src: v.baby ? `/entity/villager_baby_${type.id}.png` : `/entity/villager_type_${type.id}.png`,
    grow: 0.02,
    tw: 64,
    th: 64,
    noHat: !useHat,
    baby: !!v.baby,
  }];
  /* 26.4 VillagerProfessionLayer 对幼年直接跳过 profession / profession_level，
   * 只剩 base + baby/<type> 两层。 */
  if (v.baby) return out;
  if (prof.id !== 'none') {
    out.push({
      key: 'profession',
      src: `/entity/villager_profession_${prof.id}.png`,
      grow: 0.04,
      tw: 64,
      th: 64,
      noHat: false,
    });
    if (prof.id !== 'nitwit') {
      out.push({
        key: 'level',
        src: `/entity/villager_level_${level.id}.png`,
        grow: 0.06,
        tw: 64,
        th: 64,
        noHat: false,
      });
    }
  }
  return out;
}

/* VillagerModel 的 NO_HAT 烘焙层：去掉 head 的第二个盒子（hat）和 hat_rim。
 * head 的第一个盒子是真正的头，必须保留。 */
export const VILLAGER_NO_HAT = [
  { ...VILLAGER[0], boxes: VILLAGER[0].boxes.slice(0, 1) },
  ...VILLAGER.slice(1).filter((p) => p.name !== 'hat_rim'),
];

/* 幼年无帽层：只去掉 head 里的 hat / hat_rim，保留真头和鼻子。 */
export const BABY_VILLAGER_NO_HAT = BABY_VILLAGER.map((p) => (
  p.name === 'head'
    ? { ...p, boxes: p.boxes.filter((b) => b.tag !== 'hat' && b.tag !== 'hat_rim') }
    : p
));

