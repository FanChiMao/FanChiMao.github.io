/** Strings of the technical articles: the list (/articles/) and each article. */
import type { Locale } from './ui';
import type { ArticleTopic } from '../content.config';

export const articlesUi: Record<
  Locale,
  {
    /** Nav link. */
    nav: string;
    title: string;
    kicker: string;
    lead: string;
    meta: { title: string; description: string };
    minutes: (n: number) => string;
    published: string;
    /** The list page's topic filter. */
    filter: string;
    allTopics: string;
    topics: Record<ArticleTopic, string>;
    /** Before the date the article was written. */
    written: string;
    updated: string;
    toc: string;
    read: string;
    try: string;
    paper: string;
    arxiv: string;
    code: string;
    video: string;
    slides: string;
    /** A written technical report, e.g. a competition write-up. */
    report: string;
    patent: string;
    demo: string;
    author: string;
    authorLine: string;
    /** AI models credited after the author, by the article's coAuthor. */
    coAuthors: Record<'claude' | 'gpt', { name: string; line: string }>;
    all: string;
    empty: string;
    /** The list page's search box. */
    search: string;
    clear: string;
    noMatch: string;
    /** Views of an article, with {n}. */
    views: string;
  }
> = {
  en: {
    nav: 'Articles',
    title: 'Articles',
    kicker: 'Notes from the lab',
    lead: 'My papers and models explained, and notes from building them: the ideas, the architecture, the training and the results.',
    meta: {
      title: 'Articles · Chi-Mao (Jonathan) Fan',
      description: 'Technical articles by Chi-Mao (Jonathan) Fan on image restoration, Transformers, model quantization and running deep learning models in the browser with WebGPU.',
    },
    minutes: (n) => `${n} min read`,
    published: 'Published',
    filter: 'Filter by topic',
    allTopics: 'All',
    topics: { denoising: 'Denoising', restoration: 'Image Restoration', 'low-light': 'Low-Light Enhancement', tracking: 'Object Tracking', video: 'Video Understanding', audio: 'Audio', 'on-device': 'On-Device Inference' },
    written: 'Written',
    updated: 'Updated',
    toc: 'On this page',
    read: 'Read',
    try: 'Try it in the AI Lab',
    paper: 'Paper',
    arxiv: 'arXiv',
    code: 'Code',
    video: 'Talk video',
    slides: 'Slides',
    report: 'Report',
    patent: 'Patent',
    demo: 'Hugging Face demo',
    author: 'Written by',
    authorLine: 'AI R&D engineer at ASUS, working on computer vision.',
    coAuthors: {
      claude: { name: 'Claude Opus 5.5', line: 'AI model by Anthropic. Helped write this article.' },
      gpt: { name: 'Codex Sol 6.2', line: 'AI model by OpenAI. Helped write this article.' },
    },
    all: 'All articles',
    empty: 'No articles yet.',
    search: 'Search articles',
    clear: 'Clear search',
    noMatch: 'No articles match.',
    views: '{n} views',
  },
  'zh-tw': {
    nav: '技術文章',
    title: '技術文章',
    kicker: '實驗室筆記',
    lead: '解讀我的論文與模型，以及實作過程中的筆記：動機、架構、訓練方法和實驗結果。',
    meta: {
      title: '技術文章 · 范植貿 Jonathan Fan',
      description: '范植貿（Jonathan Fan）的技術文章：影像修復、Transformer、模型量化，以及用 WebGPU 在瀏覽器執行深度學習模型的實作筆記。',
    },
    minutes: (n) => `閱讀約 ${n} 分鐘`,
    published: '發布於',
    filter: '依主題篩選',
    allTopics: '全部',
    topics: { denoising: '影像去噪', restoration: '影像修復', 'low-light': '低光增強', tracking: '物件追蹤', video: '影片理解', audio: '音訊處理', 'on-device': '裝置端推論' },
    written: '撰寫於',
    updated: '更新於',
    toc: '本文目錄',
    read: '閱讀',
    try: '在 AI 實驗室試用',
    paper: '論文',
    arxiv: 'arXiv',
    code: '程式碼',
    video: '講解影片',
    slides: '簡報',
    report: '技術報告',
    patent: '專利',
    demo: 'Hugging Face 試用',
    author: '作者',
    authorLine: '華碩 AI 研發工程師，專注於電腦視覺。',
    coAuthors: {
      claude: { name: 'Claude Opus 5.5', line: 'Anthropic 的 AI 模型，協助撰寫本文。' },
      gpt: { name: 'Codex Sol 6.2', line: 'OpenAI 的 AI 模型，協助撰寫本文。' },
    },
    all: '所有文章',
    empty: '還沒有文章。',
    search: '搜尋文章',
    clear: '清除搜尋',
    noMatch: '找不到符合的文章。',
    views: '{n} 次瀏覽',
  },
  'zh-cn': {
    nav: '技术文章',
    title: '技术文章',
    kicker: '实验室笔记',
    lead: '解读我的论文与模型，以及实践过程中的笔记：动机、架构、训练方法和实验结果。',
    meta: {
      title: '技术文章 · 范植贸 Jonathan Fan',
      description: '范植贸（Jonathan Fan）的技术文章：图像修复、Transformer、模型量化，以及用 WebGPU 在浏览器运行深度学习模型的实践笔记。',
    },
    minutes: (n) => `阅读约 ${n} 分钟`,
    published: '发布于',
    filter: '按主题筛选',
    allTopics: '全部',
    topics: { denoising: '图像去噪', restoration: '图像修复', 'low-light': '暗光增强', tracking: '目标跟踪', video: '视频理解', audio: '音频处理', 'on-device': '端侧推理' },
    written: '撰写于',
    updated: '更新于',
    toc: '本文目录',
    read: '阅读',
    try: '在 AI 实验室试用',
    paper: '论文',
    arxiv: 'arXiv',
    code: '代码',
    video: '讲解视频',
    slides: '演示文稿',
    report: '技术报告',
    patent: '专利',
    demo: 'Hugging Face 试用',
    author: '作者',
    authorLine: '华硕 AI 研发工程师，专注于计算机视觉。',
    coAuthors: {
      claude: { name: 'Claude Opus 5.5', line: 'Anthropic 的 AI 模型，协助撰写本文。' },
      gpt: { name: 'Codex Sol 6.2', line: 'OpenAI 的 AI 模型，协助撰写本文。' },
    },
    all: '所有文章',
    empty: '还没有文章。',
    search: '搜索文章',
    clear: '清除搜索',
    noMatch: '没有符合的文章。',
    views: '{n} 次浏览',
  },
  ja: {
    nav: '記事',
    title: '技術記事',
    kicker: 'ラボノート',
    lead: '自分の論文とモデルを解説し、実装のメモも残しています：研究の動機、アーキテクチャ、学習方法、実験結果。',
    meta: {
      title: '技術記事 · 范植貿 Jonathan Fan',
      description: '范植貿（Jonathan Fan）の技術記事：画像復元、Transformer、モデルの量子化、WebGPU によるブラウザでの深層学習モデル実行。',
    },
    minutes: (n) => `約 ${n} 分で読めます`,
    published: '公開',
    filter: 'トピックで絞り込む',
    allTopics: 'すべて',
    topics: { denoising: 'ノイズ除去', restoration: '画像復元', 'low-light': '低照度補正', tracking: '物体追跡', video: '動画理解', audio: '音声処理', 'on-device': 'オンデバイス推論' },
    written: '執筆',
    updated: '更新',
    toc: '目次',
    read: '読む',
    try: 'AI ラボで試す',
    paper: '論文',
    arxiv: 'arXiv',
    code: 'コード',
    video: '解説動画',
    slides: 'スライド',
    report: '技術レポート',
    patent: '特許',
    demo: 'Hugging Face デモ',
    author: '著者',
    authorLine: 'ASUS の AI 研究開発エンジニア。コンピュータビジョンに取り組んでいます。',
    coAuthors: {
      claude: { name: 'Claude Opus 5.5', line: 'Anthropic の AI モデル。本記事の執筆を手伝いました。' },
      gpt: { name: 'Codex Sol 6.2', line: 'OpenAI の AI モデル。本記事の執筆を手伝いました。' },
    },
    all: 'すべての記事',
    empty: 'まだ記事はありません。',
    search: '記事を検索',
    clear: '検索をクリア',
    noMatch: '該当する記事はありません。',
    views: '{n} 回閲覧',
  },
};
