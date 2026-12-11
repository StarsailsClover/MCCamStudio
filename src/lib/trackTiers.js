/* 姿态模型的两档精度。放在单独的文件里是为了能被 node 直接 import ——
 * videoTrack.js 顶层用 import.meta.env.BASE_URL 拼路径，node 里跑不了，
 * 但「档位 → 文件名 / CDN 地址」这张表本身该有单测。
 *
 * lite：5.6 MB，帧率友好，四肢在大画面里够用；
 * full：9.4 MB，小画面/侧身/蹲下时的关节明显更稳。
 * 两份都本地化（public/models），因为 storage.googleapis.com 在国内基本不可达 ——
 * CDN 那一栏只在本地文件缺了时兜底。
 */
export const TRACK_TIERS = [
  {
    id: 'lite',
    label: '轻量',
    note: '快，站着/全身在画面里够用',
    file: 'pose_landmarker_lite.task',
    cdn: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  },
  {
    id: 'full',
    label: 'Full',
    note: '准，小画面/侧身/蹲姿更稳，慢一点',
    file: 'pose_landmarker_full.task',
    cdn: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
  },
];

export const tierById = (id) => TRACK_TIERS.find((t) => t.id === id) || TRACK_TIERS[0];

/** 相对路径（不含 BASE_URL）：<base>/models/<file> */
export const modelRelPath = (id) => `models/${tierById(id).file}`;

export const isTier = (id) => TRACK_TIERS.some((t) => t.id === id);
