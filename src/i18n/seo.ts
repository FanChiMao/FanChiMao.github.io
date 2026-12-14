/**
 * Search titles and descriptions for the personal world's pages: the <title> (before
 * " · 52Hz Fan") and the meta description, written with the words people search for. The
 * pages' own headings and blurbs stay in personal.ts.
 */
import type { Locale } from './ui';

type Seo = {
  gallery: { title: string; description: (photos: number, films: number) => string };
  album: { title: (name: string) => string; description: (name: string, photos: number, camera: string) => string };
  journey: { title: string; description: (n: number) => string };
  /** `title` only if Ajie's diary has no name (data/ajie.ts `archive`, as on Instagram). */
  ajie: { title: string; description: (n: number) => string; about: string };
  achievements: { title: string; description: string };
};

export const seoUi: Record<Locale, Seo> = {
  en: {
    gallery: {
      title: 'Gallery: Starry Skies, Night Cities, Ramen and Drone Films',
      description: (n, f) =>
        `Photography by Chi-Mao (Jonathan) Fan: starry skies, city nightscapes, bowls of ramen and drone films from around Taiwan. ${n} photos${f ? ` and ${f} aerial films` : ''}, with the date and camera settings of each shot.`,
    },
    album: {
      title: (name) => `${name} Photography`,
      description: (name, n, cam) => `${name} album: ${n} photos by Chi-Mao (Jonathan) Fan${cam ? `, shot on ${cam}` : ''}.`,
    },
    journey: {
      title: 'Journey: First Times Worth Remembering',
      description: (n) =>
        `${n} first times of Chi-Mao (Jonathan) Fan: half marathons, mountain hikes, concerts, a first trip to Japan, a night ride to photograph the Milky Way and more, on a map and a timeline with photos and clips.`,
    },
    ajie: {
      title: 'Ajie: Life and Care Diary of an Orange Tabby Cat',
      description: (n) =>
        `Ajie is an orange tabby cat born in 2018. ${n} posts about his everyday life and his care: eye treatment, periodontal disease and recovery from tooth extractions, and a pet sitter's visits. Also on Instagram @ajie.archive.`,
      about: 'An orange tabby cat born in 2018, the real owner of the house.',
    },
    achievements: {
      title: 'Achievements: Explorer Badges',
      description: 'Explore the personal side of 52Hz Fan and find its hidden easter eggs to collect achievement badges.',
    },
  },
  'zh-tw': {
    gallery: {
      title: '相簿｜星空、夜景、拉麵與空拍攝影',
      description: (n, f) => `范植貿（Jonathan）的攝影作品：星空、城市夜景、一碗碗拉麵，以及台灣各地的空拍影片。共 ${n} 張照片${f ? `、${f} 部空拍影片` : ''}，附拍攝日期與相機參數。`,
    },
    album: {
      title: (name) => `${name}攝影`,
      description: (name, n, cam) => `${name}相簿：范植貿（Jonathan）拍的 ${n} 張${name}照片${cam ? `，使用 ${cam} 拍攝` : ''}。`,
    },
    journey: {
      title: '旅程｜人生中的第一次',
      description: (n) => `范植貿（Jonathan）的 ${n} 個人生第一次：半程馬拉松、登山、演唱會、第一次去日本、夜衝拍銀河等，排在地圖與時間軸上，附照片與影片。`,
    },
    ajie: {
      title: '阿桔｜橘色虎斑貓的日常與照護日記',
      description: (n) => `阿桔是一隻 2018 年出生的橘色虎斑貓。這裡有 ${n} 篇他的日常與照護紀錄：眼睛治療、牙周病與拔牙後的復原、到府保母照顧，同步更新在 Instagram @ajie.archive。`,
      about: '2018 年出生的橘色虎斑貓，家裡真正的主人。',
    },
    achievements: {
      title: '成就｜網站探索徽章',
      description: '在 52Hz Fan 的個人世界裡四處探索、找出隱藏彩蛋，就能收集成就徽章。',
    },
  },
  'zh-cn': {
    gallery: {
      title: '相册｜星空、夜景、拉面与航拍摄影',
      description: (n, f) => `范植贸（Jonathan）的摄影作品：星空、城市夜景、一碗碗拉面，以及台湾各地的航拍视频。共 ${n} 张照片${f ? `、${f} 部航拍视频` : ''}，附拍摄日期与相机参数。`,
    },
    album: {
      title: (name) => `${name}摄影`,
      description: (name, n, cam) => `${name}相册：范植贸（Jonathan）拍的 ${n} 张${name}照片${cam ? `，使用 ${cam} 拍摄` : ''}。`,
    },
    journey: {
      title: '旅程｜人生中的第一次',
      description: (n) => `范植贸（Jonathan）的 ${n} 个人生第一次：半程马拉松、登山、演唱会、第一次去日本、夜骑拍银河等，排在地图与时间轴上，附照片与视频。`,
    },
    ajie: {
      title: '阿桔｜橘色虎斑猫的日常与照护日记',
      description: (n) => `阿桔是一只 2018 年出生的橘色虎斑猫。这里有 ${n} 篇他的日常与照护记录：眼睛治疗、牙周病与拔牙后的恢复、上门宠物保姆照顾，同步更新在 Instagram @ajie.archive。`,
      about: '2018 年出生的橘色虎斑猫，家里真正的主人。',
    },
    achievements: {
      title: '成就｜网站探索徽章',
      description: '在 52Hz Fan 的个人世界里四处探索、找出隐藏彩蛋，就能收集成就徽章。',
    },
  },
  ja: {
    gallery: {
      title: 'ギャラリー｜星空・夜景・ラーメン・ドローン空撮',
      description: (n, f) => `范植貿（Jonathan）の写真作品：星空、街の夜景、ラーメン、そして台湾各地のドローン空撮。写真 ${n} 枚${f ? `、空撮映像 ${f} 本` : ''}、撮影日とカメラ設定つき。`,
    },
    album: {
      title: (name) => `${name}の写真`,
      description: (name, n, cam) => `${name}アルバム：范植貿（Jonathan）が撮った${name}の写真 ${n} 枚${cam ? `（${cam} で撮影）` : ''}。`,
    },
    journey: {
      title: 'ジャーニー｜人生の「はじめて」の記録',
      description: (n) => `范植貿（Jonathan）の人生の「はじめて」${n} 件：ハーフマラソン、登山、ライブ、初めての日本旅行、天の川を撮りに行った夜のツーリングなど。地図とタイムラインに、写真と動画つきで。`,
    },
    ajie: {
      title: 'アジエ｜茶トラ猫の日常とケア日記',
      description: (n) => `アジエは 2018 年生まれの茶トラ猫。日々の様子と、目の治療、歯周病と抜歯後の回復、ペットシッターさんのお世話など、${n} 件の記録。Instagram @ajie.archive でも更新中。`,
      about: '2018 年生まれの茶トラ猫。家の本当の主。',
    },
    achievements: {
      title: '実績｜サイト探索バッジ',
      description: '52Hz Fan のパーソナルな世界を探索し、隠されたイースターエッグを見つけて実績バッジを集めよう。',
    },
  },
};
