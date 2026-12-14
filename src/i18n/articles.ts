/** Strings of the technical articles: the list (/articles/) and each article. */
import type { Locale } from './ui';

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
    updated: string;
    toc: string;
    read: string;
    try: string;
    paper: string;
    arxiv: string;
    code: string;
    video: string;
    slides: string;
    demo: string;
    author: string;
    authorLine: string;
    coAuthor: string;
    coAuthorLine: string;
    all: string;
    empty: string;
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
    updated: 'Updated',
    toc: 'On this page',
    read: 'Read',
    try: 'Try it in the AI Lab',
    paper: 'Paper',
    arxiv: 'arXiv',
    code: 'Code',
    video: 'Talk video',
    slides: 'Slides',
    demo: 'Hugging Face demo',
    author: 'Written by',
    authorLine: 'AI R&D engineer at ASUS, working on computer vision.',
    coAuthor: 'Claude Opus 5.5',
    coAuthorLine: 'AI model by Anthropic. Helped write this article.',
    all: 'All articles',
    empty: 'No articles yet.',
  },
  'zh-tw': {
    nav: '文章',
    title: '技術文章',
    kicker: '實驗室筆記',
    lead: '解讀我的論文與模型，以及實作過程中的筆記：動機、架構、訓練方法和實驗結果。',
    meta: {
      title: '技術文章 · 范植貿 Jonathan Fan',
      description: '范植貿（Jonathan Fan）的技術文章：影像修復、Transformer、模型量化，以及用 WebGPU 在瀏覽器執行深度學習模型的實作筆記。',
    },
    minutes: (n) => `閱讀約 ${n} 分鐘`,
    published: '發布於',
    updated: '更新於',
    toc: '本文目錄',
    read: '閱讀',
    try: '在 AI 實驗室試用',
    paper: '論文',
    arxiv: 'arXiv',
    code: '程式碼',
    video: '講解影片',
    slides: '簡報',
    demo: 'Hugging Face 試用',
    author: '作者',
    authorLine: '華碩 AI 研發工程師，專注於電腦視覺。',
    coAuthor: 'Claude Opus 5.5',
    coAuthorLine: 'Anthropic 的 AI 模型，協助撰寫本文。',
    all: '所有文章',
    empty: '還沒有文章。',
  },
  'zh-cn': {
    nav: '文章',
    title: '技术文章',
    kicker: '实验室笔记',
    lead: '解读我的论文与模型，以及实践过程中的笔记：动机、架构、训练方法和实验结果。',
    meta: {
      title: '技术文章 · 范植贸 Jonathan Fan',
      description: '范植贸（Jonathan Fan）的技术文章：图像修复、Transformer、模型量化，以及用 WebGPU 在浏览器运行深度学习模型的实践笔记。',
    },
    minutes: (n) => `阅读约 ${n} 分钟`,
    published: '发布于',
    updated: '更新于',
    toc: '本文目录',
    read: '阅读',
    try: '在 AI 实验室试用',
    paper: '论文',
    arxiv: 'arXiv',
    code: '代码',
    video: '讲解视频',
    slides: '演示文稿',
    demo: 'Hugging Face 试用',
    author: '作者',
    authorLine: '华硕 AI 研发工程师，专注于计算机视觉。',
    coAuthor: 'Claude Opus 5.5',
    coAuthorLine: 'Anthropic 的 AI 模型，协助撰写本文。',
    all: '所有文章',
    empty: '还没有文章。',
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
    updated: '更新',
    toc: '目次',
    read: '読む',
    try: 'AI ラボで試す',
    paper: '論文',
    arxiv: 'arXiv',
    code: 'コード',
    video: '解説動画',
    slides: 'スライド',
    demo: 'Hugging Face デモ',
    author: '著者',
    authorLine: 'ASUS の AI 研究開発エンジニア。コンピュータビジョンに取り組んでいます。',
    coAuthor: 'Claude Opus 5.5',
    coAuthorLine: 'Anthropic の AI モデル。本記事の執筆を手伝いました。',
    all: 'すべての記事',
    empty: 'まだ記事はありません。',
  },
};
