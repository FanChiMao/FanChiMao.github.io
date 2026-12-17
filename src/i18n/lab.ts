import type { Locale } from './ui';

export type ToolKey = 'brighten' | 'dehaze' | 'denoise' | 'derain' | 'deblur' | 'retouch' | 'track' | 'music';
/** The tools whose models run in the page today. */
export type RunKey = 'brighten' | 'dehaze' | 'denoise' | 'derain' | 'deblur' | 'retouch';
/** Every model that runs; a tool can offer several. */
export type ModelId = 'hwmnet-lol' | 'cmfnet-dehaze' | 'cmfnet-deraindrop' | 'srmnet-real' | 'srmnet-awgn' | 'sunet-awgn'
  | 'cmfnet-deblur'
  | 'thesis-lowlight'
  | 'thesis-dehaze'
  | 'thesis-denoise-real'
  | 'thesis-denoise-gaussian'
  | 'thesis-raindrop'
  | 'thesis-rainstreak'
  | 'thesis-deblur'
  | 'thesis-retouch';

export type MusicStem = 'vocals' | 'drums' | 'bass' | 'other';
export type MusicSample = 'daoxiang' | 'shape';

interface LabUi {
  meta: { title: string; description: string };
  kicker: string;
  title: string;
  lead: string;
  tools: Record<ToolKey, { name: string; desc: string }>;
  poweredBy: string;
  open: string;
  /** How many times a tool's models have been run, with {n}; and one model's, for its tooltip. */
  usage: string;
  modelRuns: string;
  /** The showcase: its arrows and the index of every tool. */
  prevTool: string;
  nextTool: string;
  toolIndex: string;
  before: string;
  /** Shared workspace controls. */
  work: {
    tools: string;
    model: string;
    /** The model row's scroll arrows. */
    prev: string;
    next: string;
    /** What a model learned, shown under its name. */
    variants: { real: string; synthetic: string; raindrop: string; streak: string };
    pick: string;
    drop: string;
    photo: string;
    samples: string;
    sample: string;
    size: string;
    sizes: { fast: string; balanced: string; detailed: string };
    again: string;
    save: string;
    paper: string;
    code: string;
  };
  /** Per tool that runs: the run button, the result label, the running message. */
  runs: Record<RunKey, { run: string; after: string; running: string }>;
  /** The vehicle tracking tool: a video (or the sample frames) in, cars boxed and numbered out. */
  track: {
    lead: string;
    competition: string;
    video: string;
    pick: string;
    drop: string;
    sample: string;
    sampleVideo: string;
    /** The detector picker's label. */
    detector: string;
    rate: string;
    /** Frames sampled per second of video; {n} is the number. */
    fps: string;
    run: string;
    again: string;
    stop: string;
    starting: string;
    running: string;
    play: string;
    pause: string;
    frame: string;
    cars: string;
    notVideo: string;
    limit: string;
    noCars: string;
  };
  /** The music tool: a song in, one part separated out, then that part as MIDI notes. */
  music: {
    lead: string;
    competition: string;
    article: string;
    part: string;
    parts: Record<MusicStem, string>;
    /** The mix without that part. */
    rest: Record<MusicStem, string>;
    run: Record<MusicStem, string>;
    song: string;
    pick: string;
    drop: string;
    /** Captions of the sample songs, by id (AiLab.astro lists the files). */
    samples: Record<MusicSample, string>;
    credit: string;
    again: string;
    transcribe: string;
    drums: string;
    decoding: string;
    separating: string;
    transcribing: string;
    listen: string;
    mix: string;
    midi: string;
    play: string;
    pause: string;
    notAudio: string;
    limit: string;
    notes: string;
    noNotes: string;
    save: string;
    /** The sheet music written from the notes. */
    score: string;
    /** `{bpm}` and `{key}` (keyMajor or keyMinor, with `{k}` the key's letter). */
    scoreInfo: string;
    keyMajor: string;
    keyMinor: string;
    laying: string;
    scoreFailed: string;
    half: string;
    double: string;
    /** The tempo box beside ½× and 2×. */
    bpm: string;
    bpmHint: string;
    /** The stage's two views: waveforms (and piano roll), or the score. */
    view: string;
    wave: string;
  };
  /** Per model: one line on what it is and what it was trained on. */
  models: Record<ModelId, string>;
  /** Runtime messages, read by the page script. `{n}` placeholders are filled in there. */
  status: {
    cpu: string;
    download: string;
    prepare: string;
    failed: string;
    tooBig: string;
    notImage: string;
    /** After a run took the tab down (out of memory): models now run in smaller tiles without fp16. */
    crashed: string;
    /** After that crashed too: models now run on the processor. */
    crashedCpu: string;
  };
  chips: { local: string; private: string; open: string };
  /** Shown on phones and tablets only. */
  mobileNote: string;
  /**
   * The reader's device as the browser describes it, and whether it can run the chosen model.
   * `{need}` is the requirement sentence; `{budget}`, `{ram}`, `{gpu}`, `{px}`, `{name}`, `{n}` are filled in by the page.
   */
  device: {
    label: string;
    phone: string;
    computer: string;
    kinds: { discrete: string; integrated: string; software: string; unknown: string };
    /** The GPU line: `{kind}` and `{name}`. */
    gpu: string;
    /** In the tooltip, on Windows without a discrete GPU in use: how to give the browser the other GPU. */
    switchHint: string;
    noGpu: string;
    webgpu: string;
    webgpuF16: string;
    cpu: string;
    ram: string;
    ramUnknown: string;
    need: string;
    needGpu: string;
    needWasm: string;
    /** The card's headline per verdict (tightPhone: a phone that reports no memory). */
    titles: { ok: string; tight: string; tightPhone: string; blocked: string; unknown: string };
    /** Why, under the headline. */
    details: { tight: string; tightPhone: string; blocked: string; blockedWasm: string; unknown: string };
    tipsLabel: string;
    tipSize: string;
    tipModel: string;
    tipWebgpu: string;
    tipComputer: string;
  };
  /** The "how it works" link under the header, to the article on how the lab runs models. */
  how: { summary: string };
}

const en: LabUi = {
  meta: {
    title: 'AI Lab',
    description: 'Try my image restoration, vehicle tracking and music models live: brighten, dehaze, denoise, derain, deblur and retouch photos, track cars in low-frame-rate video, or separate a song into parts and transcribe them to sheet music and MIDI. Runs on your device; nothing is uploaded.',
  },
  kicker: '52Hz AI Lab',
  title: 'AI Lab',
  lead: 'Models and algorithms I designed or built, quantized into lightweight inference models that run on your own device.',
  tools: {
    brighten: { name: 'Photo Brightener', desc: 'Brightens photos taken in the dark and cleans up the noise that comes with them.' },
    dehaze: { name: 'Dehaze', desc: 'Lifts haze and fog to bring back contrast and colour.' },
    denoise: { name: 'Photo Denoiser', desc: 'Removes grain from noisy photos and keeps the detail.' },
    derain: { name: 'Rain Removal', desc: 'Clears raindrops on the glass and rain streaks in the air.' },
    deblur: { name: 'Deblur', desc: 'Sharpens photos smeared by camera shake or moving subjects.' },
    retouch: { name: 'Auto Retouch', desc: 'Adjusts a photo’s color and contrast the way a photo editor would.' },
    track: { name: 'Vehicle Tracking', desc: 'Finds every car in traffic-camera footage and keeps the same number on it from frame to frame.' },
    music: { name: 'Music Separation', desc: 'Pulls the vocals, drums, bass or other instruments out of a song, then writes that part down as sheet music and MIDI.' },
  },
  poweredBy: 'Model',
  open: 'Try it',
  usage: 'Run {n} times',
  modelRuns: 'Run {n} times',
  prevTool: 'Previous tool',
  nextTool: 'Next tool',
  toolIndex: 'All tools',
  before: 'Input',
  work: {
    tools: 'Tools',
    model: 'Model',
    prev: 'Previous models',
    next: 'More models',
    variants: { real: 'Real noise', synthetic: 'Synthetic noise', raindrop: 'Raindrops', streak: 'Rain streaks' },
    pick: 'Choose a photo',
    drop: 'or drop one here',
    photo: 'Photo',
    samples: 'Samples',
    sample: 'Intersection camera · 48 frames at 1 fps',
    size: 'Resolution',
    sizes: { fast: 'Fast', balanced: 'Balanced', detailed: 'Detailed' },
    again: 'Run again',
    save: 'Download',
    paper: 'Paper',
    code: 'Code',
  },
  runs: {
    brighten: { run: 'Brighten', after: 'Brightened', running: 'Brightening… {n} s' },
    dehaze: { run: 'Dehaze', after: 'Dehazed', running: 'Dehazing… {n} s' },
    denoise: { run: 'Denoise', after: 'Denoised', running: 'Denoising… {n} s' },
    derain: { run: 'Remove rain', after: 'Cleared', running: 'Removing rain… {n} s' },
    deblur: { run: 'Deblur', after: 'Sharpened', running: 'Deblurring… {n} s' },
    retouch: { run: 'Retouch', after: 'Retouched', running: 'Retouching… {n} s' },
  },
  track: {
    lead: 'Built for low-frame-rate video, where cars jump between frames: a slimmed-down version of our team’s 2nd-place AI CUP 2024 tracker. YOLOv9-c finds the cars, OSNet matches them by look.',
    competition: 'Competition',
    video: 'Video',
    pick: 'Choose a video',
    drop: 'or drop one here',
    sample: 'Sample: intersection camera, 48 frames at 1 fps',
    sampleVideo: 'Highway traffic · 21 s video (Roboflow)',
    detector: 'Detector',
    rate: 'Frames per second',
    fps: '{n} fps',
    run: 'Start tracking',
    again: 'Track again',
    stop: 'Stop',
    starting: 'Getting the first frame…',
    running: 'Tracking… frame {n} / {t}',
    play: 'Play',
    pause: 'Pause',
    frame: 'Frame {n} / {t}',
    cars: '{n} track IDs',
    notVideo: 'This file is not a video the browser can play.',
    limit: 'Only the first {n} s of the video are tracked.',
    noCars: 'No cars found in this frame.',
  },
  music: {
    lead: 'From CyberAudio, our 3rd-place entry at Intel DevCup 2022: Open-Unmix pulls one part out of a song, then Basic Pitch writes that part down as notes, shown as sheet music and saved as MIDI.',
    competition: 'Competition',
    article: 'Article',
    part: 'Part to separate',
    parts: {
      vocals: 'Vocals',
      drums: 'Drums',
      bass: 'Bass',
      other: 'Other instruments',
    },
    rest: {
      vocals: 'Without vocals',
      drums: 'Without drums',
      bass: 'Without bass',
      other: 'Vocals, drums and bass',
    },
    run: {
      vocals: 'Separate vocals',
      drums: 'Separate drums',
      bass: 'Separate bass',
      other: 'Separate other instruments',
    },
    song: 'Song',
    pick: 'Choose a song',
    drop: 'or drop one here',
    samples: { daoxiang: 'Jay Chou, “Dao Xiang” (稻香) · 30 s excerpt', shape: 'Ed Sheeran, “Shape of You” · 30 s excerpt' },
    credit: 'Samples: 30 s excerpts of “Dao Xiang” by Jay Chou (© JVR Music) and “Shape of You” by Ed Sheeran (© Asylum Records UK), used only to demonstrate this research; their results cannot be downloaded.',
    again: 'Separate again',
    transcribe: 'Transcribe',
    drums: 'Drums have no pitch to write down, so they cannot be transcribed.',
    decoding: 'Reading the song…',
    separating: 'Separating… {n} / {t}',
    transcribing: 'Writing notes… {n} / {t}',
    listen: 'Listen to',
    mix: 'Original',
    midi: 'MIDI notes',
    play: 'Play',
    pause: 'Pause',
    notAudio: 'This file is not audio the browser can play.',
    limit: 'The song is long, so only the first {n} s are used.',
    notes: 'Found {n} notes in {t} s.',
    noNotes: 'No notes found in this part.',
    save: 'Download',
    score: 'Sheet music',
    scoreInfo: '♩ = {bpm} · {key} · 4/4',
    keyMajor: '{k} major',
    keyMinor: '{k} minor',
    laying: 'Writing the score…',
    scoreFailed: 'The sheet music could not be drawn; the MIDI file can still be downloaded.',
    view: 'View',
    wave: 'Waveforms',
    half: 'Half the tempo',
    double: 'Double the tempo',
    bpm: 'Tempo (BPM)',
    bpmHint: 'Know the tempo? Type it to write the score at that BPM; clear the box to estimate it again.',
  },
  models: {
    'hwmnet-lol': 'HWMNet, my low-light enhancement network (ICIP 2022), trained on the LOL dataset.',
    'cmfnet-dehaze': 'CMFNet, my multi-branch restoration network (ICIP 2023), in its version trained on O-HAZE outdoor haze.',
    'cmfnet-deraindrop': 'CMFNet (ICIP 2023), in its version trained on DeRainDrop: photos taken through glass covered in raindrops.',
    'srmnet-real': 'SRMNet, my real image denoising network (EUSIPCO 2022), trained on SIDD photos with real smartphone noise.',
    'srmnet-awgn': 'SRMNet (EUSIPCO 2022), in its version trained on synthetic Gaussian noise (AWGN) added to clean photos.',
    'sunet-awgn': 'SUNet, my Swin Transformer U-Net denoiser (ISCAS 2022), trained on synthetic Gaussian noise.',
    'cmfnet-deblur': 'CMFNet (ICIP 2023), in its version trained on GoPro motion blur.',
    'thesis-lowlight': 'SRMNet as in my master’s thesis (IEEE Taipei Section Best Dissertation Award 2022), trained on the LOL dataset.',
    'thesis-dehaze': 'SRMNet as in my master’s thesis (IEEE Taipei Section Best Dissertation Award 2022), trained on NH-HAZE outdoor haze.',
    'thesis-denoise-real': 'SRMNet as in my master’s thesis (IEEE Taipei Section Best Dissertation Award 2022), trained on SIDD smartphone noise.',
    'thesis-denoise-gaussian': 'SRMNet as in my master’s thesis (IEEE Taipei Section Best Dissertation Award 2022), trained on DIV2K photos with synthetic Gaussian noise.',
    'thesis-raindrop': 'SRMNet as in my master’s thesis (IEEE Taipei Section Best Dissertation Award 2022), trained on DeRainDrop.',
    'thesis-rainstreak': 'SRMNet as in my master’s thesis (IEEE Taipei Section Best Dissertation Award 2022), trained on Rain13k rain streaks.',
    'thesis-deblur': 'SRMNet as in my master’s thesis (IEEE Taipei Section Best Dissertation Award 2022), trained on GoPro motion blur.',
    'thesis-retouch': 'SRMNet as in my master’s thesis (IEEE Taipei Section Best Dissertation Award 2022), trained on MIT-Adobe FiveK, photos retouched by professional editors.',
  },
  status: {
    cpu: 'No WebGPU in this browser, so it runs on the processor, which is much slower.',
    download: 'Downloading the model: {n} of {t} MB',
    prepare: 'Preparing the model…',
    failed: 'That did not work: {n}',
    tooBig: 'Out of graphics memory. Try a lower resolution.',
    notImage: 'That file is not an image this browser can open.',
    crashed: 'The last run closed this page, most likely out of memory, so models now run in smaller pieces.',
    crashedCpu: 'This page closed again while running, so models now run on the processor: slower, but steadier.',
  },
  chips: { local: 'Runs locally', private: 'Nothing uploaded', open: 'Open source' },
  mobileNote: 'A computer is recommended. Phones have much less memory for these models, so a run can be slow or the browser may close the page.',
  device: {
    label: 'Your device',
    phone: 'Phone or tablet',
    computer: 'Computer',
    kinds: { discrete: 'Discrete GPU', integrated: 'Integrated GPU', software: 'Software renderer', unknown: 'GPU' },
    gpu: '{kind} ({name})',
    switchHint: 'Have a discrete GPU too? In Windows Settings, System, Display, Graphics, set your browser to High performance, then reopen it',
    noGpu: 'No GPU available to the browser',
    webgpu: 'Runs on the GPU (WebGPU)',
    webgpuF16: 'Runs on the GPU (WebGPU, fp16)',
    cpu: 'Runs on the processor (no WebGPU)',
    ram: 'Memory about {n} GB (the total the browser reports)',
    ramUnknown: 'Memory not reported by this browser',
    need: 'Needs about {ram} of memory',
    needGpu: 'Needs about {ram} of memory and {gpu} of graphics memory',
    needWasm: 'Needs about {ram} of memory on the processor',
    titles: { ok: 'Runs on this device', tight: 'Near the limit', tightPhone: 'Heavy for a phone', blocked: 'Not enough memory', unknown: 'Cannot be checked' },
    details: {
      tight: 'It may be slow, or the browser may close the page',
      tightPhone: 'The browser may close the page',
      blocked: 'More than the {budget} this tab can use',
      blockedWasm: 'More than the 4 GB a page can use on the processor (WebAssembly)',
      unknown: 'This browser does not report its memory',
    },
    tipsLabel: 'Suggestions',
    tipSize: 'Try {px} px',
    tipModel: 'Try {name}, which needs less',
    tipWebgpu: 'Use Chrome or Edge with WebGPU to run it on the graphics card',
    tipComputer: 'Run it on a computer',
  },
  how: { summary: "How it works" },
};

const zhTw: LabUi = {
  meta: {
    title: 'AI 實驗室',
    description: '線上試用我設計的影像修復、車輛追蹤與音樂模型：暗光提亮、去霧、去噪、去雨、去模糊、自動修圖、低幀率影片的車輛追蹤，以及把歌曲分離成各聲部並轉成樂譜與 MIDI。在你的裝置上推論，照片、影片與音檔都不會上傳。',
  },
  kicker: '52Hz AI Lab',
  title: 'AI 實驗室',
  lead: '我設計或開發的模型/演算法，量化成輕量推論模型，實際於您的地端設備推論。',
  tools: {
    brighten: { name: '暗光提亮', desc: '把在暗處拍的照片調亮，並一起清掉伴隨而來的雜訊。' },
    dehaze: { name: '去霧', desc: '除去霧氣與霾，找回對比和色彩。' },
    denoise: { name: '照片去噪', desc: '去除照片上的雜訊顆粒，同時保留細節。' },
    derain: { name: '去雨', desc: '清掉玻璃上的雨滴，或空中的雨絲。' },
    deblur: { name: '去模糊', desc: '修正手震或移動物體造成的模糊，讓照片變清楚。' },
    retouch: { name: '自動修圖', desc: '像修圖師一樣，自動調整照片的色調和對比。' },
    track: { name: '車輛追蹤', desc: '找出路口監視器畫面裡的每一台車，並在每一格畫面中標上同一個編號。' },
    music: { name: '音源分離與轉譜', desc: '從歌曲中分離出人聲、鼓、貝斯或其他樂器，再把這個聲部轉成樂譜與 MIDI。' },
  },
  poweredBy: '模型',
  open: '試用',
  usage: '已使用 {n} 次',
  modelRuns: '已執行 {n} 次',
  prevTool: '上一個工具',
  nextTool: '下一個工具',
  toolIndex: '所有工具',
  before: '原圖',
  work: {
    tools: '工具',
    model: '模型',
    prev: '前面的模型',
    next: '更多模型',
    variants: { real: '真實雜訊', synthetic: '合成雜訊', raindrop: '雨滴', streak: '雨絲' },
    pick: '選擇照片',
    drop: '或把照片拖曳到這裡',
    photo: '照片',
    samples: '範例',
    sample: '路口監視器 · 每秒 1 格，共 48 格',
    size: '解析度',
    sizes: { fast: '快速', balanced: '平衡', detailed: '細緻' },
    again: '再跑一次',
    save: '下載',
    paper: '論文',
    code: '程式碼',
  },
  runs: {
    brighten: { run: '開始提亮', after: '提亮後', running: '提亮中… {n} 秒' },
    dehaze: { run: '開始去霧', after: '去霧後', running: '去霧中… {n} 秒' },
    denoise: { run: '開始去噪', after: '去噪後', running: '去噪中… {n} 秒' },
    derain: { run: '開始去雨', after: '去雨後', running: '去雨中… {n} 秒' },
    deblur: { run: '開始去模糊', after: '去模糊後', running: '去模糊中… {n} 秒' },
    retouch: { run: '開始修圖', after: '修圖後', running: '修圖中… {n} 秒' },
  },
  track: {
    lead: '專為低幀率影片設計：每秒只有 1 格、車子在畫格之間跳得很遠時，仍靠外觀把同一台車接起來。這是我們團隊在 AI CUP 2024 拿下第 2 名的方案精簡版。',
    competition: '比賽',
    video: '影片',
    pick: '選擇影片',
    drop: '或把影片拖曳到這裡',
    sample: '範例：路口監視器，每秒 1 格，共 48 格',
    sampleVideo: '高速公路車流 · 21 秒影片（Roboflow）',
    detector: '偵測模型',
    rate: '取樣頻率',
    fps: '每秒 {n} 格',
    run: '開始追蹤',
    again: '再追蹤一次',
    stop: '停止',
    starting: '讀取第一格畫面…',
    running: '追蹤中… 第 {n} / {t} 格',
    play: '播放',
    pause: '暫停',
    frame: '第 {n} / {t} 格',
    cars: '共 {n} 個編號',
    notVideo: '這個檔案不是瀏覽器能播放的影片。',
    limit: '影片較長，只追蹤前 {n} 秒。',
    noCars: '這一格沒有偵測到車。',
  },
  music: {
    lead: '來自我們在 Intel DevCup 2022 拿下第 3 名的 CyberAudio：先用 Open-Unmix 從歌曲中分離出一個聲部，再用 Basic Pitch 把這個聲部轉成音符，排成五線譜，也能存成 MIDI。',
    competition: '比賽',
    article: '技術文章',
    part: '要分離的聲部',
    parts: {
      vocals: '人聲',
      drums: '鼓',
      bass: '貝斯',
      other: '其他樂器',
    },
    rest: {
      vocals: '去人聲（伴奏）',
      drums: '去鼓',
      bass: '去貝斯',
      other: '人聲、鼓與貝斯',
    },
    run: {
      vocals: '分離人聲',
      drums: '分離鼓',
      bass: '分離貝斯',
      other: '分離其他樂器',
    },
    song: '歌曲',
    pick: '選擇歌曲',
    drop: '或把音檔拖曳到這裡',
    samples: { daoxiang: '周杰倫〈稻香〉· 節錄 30 秒', shape: 'Ed Sheeran〈Shape of You〉· 節錄 30 秒' },
    credit: '範例歌曲：周杰倫〈稻香〉（© 杰威爾音樂）與 Ed Sheeran〈Shape of You〉（© Asylum Records UK）各節錄 30 秒，僅供學術研究與技術展示，結果不提供下載。',
    again: '再分離一次',
    transcribe: '轉成樂譜',
    drums: '鼓沒有音高可以記譜，所以無法轉譜。',
    decoding: '讀取歌曲中…',
    separating: '分離中… {n} / {t}',
    transcribing: '轉譜中… {n} / {t}',
    listen: '聆聽',
    mix: '原曲',
    midi: 'MIDI 音符',
    play: '播放',
    pause: '暫停',
    notAudio: '這個檔案不是瀏覽器能播放的音訊。',
    limit: '歌曲較長，只使用前 {n} 秒。',
    notes: '找到 {n} 個音符，花了 {t} 秒。',
    noNotes: '這個聲部沒有找到音符。',
    save: '下載',
    score: '樂譜',
    scoreInfo: '♩ = {bpm} · {key} · 4/4 拍',
    keyMajor: '{k} 大調',
    keyMinor: '{k} 小調',
    laying: '排版樂譜中…',
    scoreFailed: '樂譜無法排版，MIDI 檔仍可下載。',
    view: '檢視',
    wave: '波形',
    half: '速度減半',
    double: '速度加倍',
    bpm: '速度（BPM）',
    bpmHint: '知道歌曲速度的話可以直接輸入，樂譜會照這個 BPM 重寫；清空就回到自動估計。',
  },
  models: {
    'hwmnet-lol': 'HWMNet 是我的低光影像增強網路（ICIP 2022），以 LOL 資料集訓練。',
    'cmfnet-dehaze': 'CMFNet 是我的多分支影像修復網路（ICIP 2023），這個版本以 O-HAZE 戶外霧霾資料集訓練。',
    'cmfnet-deraindrop': 'CMFNet（ICIP 2023）的另一個版本，以 DeRainDrop 資料集訓練，照片都是隔著沾了雨滴的玻璃拍的。',
    'srmnet-real': 'SRMNet 是我的真實影像去噪網路（EUSIPCO 2022），以 SIDD 手機實拍雜訊資料集訓練。',
    'srmnet-awgn': 'SRMNet（EUSIPCO 2022）的另一個版本，以加在乾淨照片上的合成高斯雜訊（AWGN）訓練。',
    'sunet-awgn': 'SUNet 是我的 Swin Transformer U-Net 去噪網路（ISCAS 2022），以合成高斯雜訊訓練。',
    'cmfnet-deblur': 'CMFNet（ICIP 2023）的去模糊版本，以 GoPro 動態模糊資料集訓練。',
    'thesis-lowlight': '我碩士論文裡的 SRMNet（獲 2022 IEEE 台北分會最佳碩博士論文獎），以 LOL 資料集訓練。',
    'thesis-dehaze': '我碩士論文裡的 SRMNet（獲 2022 IEEE 台北分會最佳碩博士論文獎），以 NH-HAZE 戶外霧霾資料集訓練。',
    'thesis-denoise-real': '我碩士論文裡的 SRMNet（獲 2022 IEEE 台北分會最佳碩博士論文獎），以 SIDD 手機實拍雜訊資料集訓練。',
    'thesis-denoise-gaussian': '我碩士論文裡的 SRMNet（獲 2022 IEEE 台北分會最佳碩博士論文獎），以加上合成高斯雜訊的 DIV2K 照片訓練。',
    'thesis-raindrop': '我碩士論文裡的 SRMNet（獲 2022 IEEE 台北分會最佳碩博士論文獎），以 DeRainDrop 資料集訓練。',
    'thesis-rainstreak': '我碩士論文裡的 SRMNet（獲 2022 IEEE 台北分會最佳碩博士論文獎），以 Rain13k 雨絲資料集訓練。',
    'thesis-deblur': '我碩士論文裡的 SRMNet（獲 2022 IEEE 台北分會最佳碩博士論文獎），以 GoPro 動態模糊資料集訓練。',
    'thesis-retouch': '我碩士論文裡的 SRMNet（獲 2022 IEEE 台北分會最佳碩博士論文獎），以 MIT-Adobe FiveK 專業修圖師修過的照片訓練。',
  },
  status: {
    cpu: '這個瀏覽器不支援 WebGPU，會改用處理器執行，速度會慢很多。',
    download: '正在下載模型：{n} / {t} MB',
    prepare: '正在準備模型…',
    failed: '執行失敗：{n}',
    tooBig: '顯示卡記憶體不足，請改用較低的解析度。',
    notImage: '這個檔案不是瀏覽器能開啟的圖片。',
    crashed: '上次執行時頁面被關閉了（多半是記憶體不足），現在改成切小塊執行。',
    crashedCpu: '頁面執行時又被關閉了，現在改用處理器執行：比較慢，但比較穩定。',
  },
  chips: { local: '在本機執行', private: '不會上傳檔案', open: '開放原始碼' },
  mobileNote: '建議使用電腦瀏覽。手機能給模型的記憶體有限，執行可能較慢，或被瀏覽器強制關閉頁面。',
  device: {
    label: '你的裝置',
    phone: '手機或平板',
    computer: '電腦',
    kinds: { discrete: '獨立顯示卡', integrated: '內建顯示卡', software: '軟體模擬', unknown: '顯示卡' },
    gpu: '{kind}（{name}）',
    switchHint: '電腦還有獨立顯示卡的話：到 Windows 設定 > 系統 > 顯示器 > 圖形，把瀏覽器設為「高效能」，再重新開啟瀏覽器',
    noGpu: '瀏覽器無法使用顯示卡',
    webgpu: '以顯示卡執行（WebGPU）',
    webgpuF16: '以顯示卡執行（WebGPU，fp16）',
    cpu: '以處理器執行（不支援 WebGPU）',
    ram: '記憶體約 {n} GB（瀏覽器回報的總量）',
    ramUnknown: '這個瀏覽器不提供記憶體大小',
    need: '約需 {ram} 記憶體',
    needGpu: '約需 {ram} 記憶體與 {gpu} 顯示記憶體',
    needWasm: '以處理器執行約需 {ram} 記憶體',
    titles: { ok: '可以執行', tight: '接近上限', tightPhone: '對手機偏重', blocked: '記憶體不足', unknown: '無法確認' },
    details: {
      tight: '可能會很慢，或被瀏覽器關閉頁面',
      tightPhone: '瀏覽器可能會關閉頁面',
      blocked: '超過這個分頁可用的 {budget}',
      blockedWasm: '超過處理器（WebAssembly）最多能用的 4 GB',
      unknown: '這個瀏覽器不提供記憶體大小',
    },
    tipsLabel: '建議',
    tipSize: '改用 {px} px',
    tipModel: '改用 {name}，需求較低',
    tipWebgpu: '改用支援 WebGPU 的 Chrome 或 Edge，以顯示卡執行',
    tipComputer: '改用電腦執行',
  },
  how: { summary: "技術原理" },
};

const zhCn: LabUi = {
  meta: {
    title: 'AI 实验室',
    description: '在线试用我设计的图像修复、车辆追踪与音乐模型：暗光增强、去雾、去噪、去雨、去模糊、自动修图、低帧率视频的车辆追踪，以及把歌曲分离成各声部并转成乐谱与 MIDI。在你的设备上推理，照片、视频与音频都不会上传。',
  },
  kicker: '52Hz AI Lab',
  title: 'AI 实验室',
  lead: '我设计或开发的模型/算法，量化成轻量推理模型，实际在您的本地设备上推理。',
  tools: {
    brighten: { name: '暗光提亮', desc: '把在暗处拍的照片调亮，并一起清掉随之而来的噪点。' },
    dehaze: { name: '去雾', desc: '除去雾气与霾，找回对比和色彩。' },
    denoise: { name: '照片去噪', desc: '去除照片上的噪点颗粒，同时保留细节。' },
    derain: { name: '去雨', desc: '清掉玻璃上的雨滴，或空中的雨丝。' },
    deblur: { name: '去模糊', desc: '修正手抖或移动物体造成的模糊，让照片变清晰。' },
    retouch: { name: '自动修图', desc: '像修图师一样，自动调整照片的色调和对比度。' },
    track: { name: '车辆追踪', desc: '找出路口监控画面里的每一辆车，并在每一帧画面中标上同一个编号。' },
    music: { name: '音源分离与转谱', desc: '从歌曲中分离出人声、鼓、贝斯或其他乐器，再把这个声部转成乐谱与 MIDI。' },
  },
  poweredBy: '模型',
  open: '试用',
  usage: '已使用 {n} 次',
  modelRuns: '已运行 {n} 次',
  prevTool: '上一个工具',
  nextTool: '下一个工具',
  toolIndex: '所有工具',
  before: '原图',
  work: {
    tools: '工具',
    model: '模型',
    prev: '前面的模型',
    next: '更多模型',
    variants: { real: '真实噪声', synthetic: '合成噪声', raindrop: '雨滴', streak: '雨丝' },
    pick: '选择照片',
    drop: '或把照片拖到这里',
    photo: '照片',
    samples: '示例',
    sample: '路口监控 · 每秒 1 帧，共 48 帧',
    size: '分辨率',
    sizes: { fast: '快速', balanced: '平衡', detailed: '精细' },
    again: '再运行一次',
    save: '下载',
    paper: '论文',
    code: '代码',
  },
  runs: {
    brighten: { run: '开始提亮', after: '提亮后', running: '提亮中… {n} 秒' },
    dehaze: { run: '开始去雾', after: '去雾后', running: '去雾中… {n} 秒' },
    denoise: { run: '开始去噪', after: '去噪后', running: '去噪中… {n} 秒' },
    derain: { run: '开始去雨', after: '去雨后', running: '去雨中… {n} 秒' },
    deblur: { run: '开始去模糊', after: '去模糊后', running: '去模糊中… {n} 秒' },
    retouch: { run: '开始修图', after: '修图后', running: '修图中… {n} 秒' },
  },
  track: {
    lead: '专为低帧率视频设计：每秒只有 1 帧、车子在帧之间跳得很远时，仍靠外观把同一辆车接起来。这是我们团队在 AI CUP 2024 拿下第 2 名的方案精简版。',
    competition: '比赛',
    video: '视频',
    pick: '选择视频',
    drop: '或把视频拖到这里',
    sample: '示例：路口监控，每秒 1 帧，共 48 帧',
    sampleVideo: '高速公路车流 · 21 秒视频（Roboflow）',
    detector: '检测模型',
    rate: '采样频率',
    fps: '每秒 {n} 帧',
    run: '开始追踪',
    again: '再追踪一次',
    stop: '停止',
    starting: '读取第一帧画面…',
    running: '追踪中… 第 {n} / {t} 帧',
    play: '播放',
    pause: '暂停',
    frame: '第 {n} / {t} 帧',
    cars: '共 {n} 个编号',
    notVideo: '这个文件不是浏览器能播放的视频。',
    limit: '视频较长，只追踪前 {n} 秒。',
    noCars: '这一帧没有检测到车。',
  },
  music: {
    lead: '来自我们在 Intel DevCup 2022 获得第 3 名的 CyberAudio：先用 Open-Unmix 从歌曲中分离出一个声部，再用 Basic Pitch 把这个声部转成音符，排成五线谱，也能存成 MIDI。',
    competition: '比赛',
    article: '技术文章',
    part: '要分离的声部',
    parts: {
      vocals: '人声',
      drums: '鼓',
      bass: '贝斯',
      other: '其他乐器',
    },
    rest: {
      vocals: '去人声（伴奏）',
      drums: '去鼓',
      bass: '去贝斯',
      other: '人声、鼓与贝斯',
    },
    run: {
      vocals: '分离人声',
      drums: '分离鼓',
      bass: '分离贝斯',
      other: '分离其他乐器',
    },
    song: '歌曲',
    pick: '选择歌曲',
    drop: '或把音频文件拖到这里',
    samples: { daoxiang: '周杰伦《稻香》· 节选 30 秒', shape: 'Ed Sheeran《Shape of You》· 节选 30 秒' },
    credit: '示例歌曲：周杰伦《稻香》（© 杰威尔音乐）与 Ed Sheeran《Shape of You》（© Asylum Records UK）各节选 30 秒，仅供学术研究与技术展示，结果不提供下载。',
    again: '再分离一次',
    transcribe: '转成乐谱',
    drums: '鼓没有音高可以记谱，所以无法转谱。',
    decoding: '读取歌曲中…',
    separating: '分离中… {n} / {t}',
    transcribing: '转谱中… {n} / {t}',
    listen: '聆听',
    mix: '原曲',
    midi: 'MIDI 音符',
    play: '播放',
    pause: '暂停',
    notAudio: '这个文件不是浏览器能播放的音频。',
    limit: '歌曲较长，只使用前 {n} 秒。',
    notes: '找到 {n} 个音符，用时 {t} 秒。',
    noNotes: '这个声部没有找到音符。',
    save: '下载',
    score: '乐谱',
    scoreInfo: '♩ = {bpm} · {key} · 4/4 拍',
    keyMajor: '{k} 大调',
    keyMinor: '{k} 小调',
    laying: '排版乐谱中…',
    scoreFailed: '乐谱无法排版，MIDI 文件仍可下载。',
    view: '视图',
    wave: '波形',
    half: '速度减半',
    double: '速度加倍',
    bpm: '速度（BPM）',
    bpmHint: '知道歌曲速度的话可以直接输入，乐谱会按这个 BPM 重写；清空就回到自动估计。',
  },
  models: {
    'hwmnet-lol': 'HWMNet 是我的低光图像增强网络（ICIP 2022），以 LOL 数据集训练。',
    'cmfnet-dehaze': 'CMFNet 是我的多分支图像修复网络（ICIP 2023），这个版本以 O-HAZE 户外雾霾数据集训练。',
    'cmfnet-deraindrop': 'CMFNet（ICIP 2023）的另一个版本，以 DeRainDrop 数据集训练，照片都是隔着沾了雨滴的玻璃拍的。',
    'srmnet-real': 'SRMNet 是我的真实图像去噪网络（EUSIPCO 2022），以 SIDD 手机实拍噪声数据集训练。',
    'srmnet-awgn': 'SRMNet（EUSIPCO 2022）的另一个版本，以加在干净照片上的合成高斯噪声（AWGN）训练。',
    'sunet-awgn': 'SUNet 是我的 Swin Transformer U-Net 去噪网络（ISCAS 2022），以合成高斯噪声训练。',
    'cmfnet-deblur': 'CMFNet（ICIP 2023）的去模糊版本，以 GoPro 动态模糊数据集训练。',
    'thesis-lowlight': '我硕士论文里的 SRMNet（获 2022 IEEE 台北分会最佳硕博士论文奖），以 LOL 数据集训练。',
    'thesis-dehaze': '我硕士论文里的 SRMNet（获 2022 IEEE 台北分会最佳硕博士论文奖），以 NH-HAZE 户外雾霾数据集训练。',
    'thesis-denoise-real': '我硕士论文里的 SRMNet（获 2022 IEEE 台北分会最佳硕博士论文奖），以 SIDD 手机实拍噪声数据集训练。',
    'thesis-denoise-gaussian': '我硕士论文里的 SRMNet（获 2022 IEEE 台北分会最佳硕博士论文奖），以加上合成高斯噪声的 DIV2K 照片训练。',
    'thesis-raindrop': '我硕士论文里的 SRMNet（获 2022 IEEE 台北分会最佳硕博士论文奖），以 DeRainDrop 数据集训练。',
    'thesis-rainstreak': '我硕士论文里的 SRMNet（获 2022 IEEE 台北分会最佳硕博士论文奖），以 Rain13k 雨丝数据集训练。',
    'thesis-deblur': '我硕士论文里的 SRMNet（获 2022 IEEE 台北分会最佳硕博士论文奖），以 GoPro 动态模糊数据集训练。',
    'thesis-retouch': '我硕士论文里的 SRMNet（获 2022 IEEE 台北分会最佳硕博士论文奖），以 MIT-Adobe FiveK 专业修图师修过的照片训练。',
  },
  status: {
    cpu: '这个浏览器不支持 WebGPU，会改用处理器运行，速度会慢很多。',
    download: '正在下载模型：{n} / {t} MB',
    prepare: '正在准备模型…',
    failed: '运行失败：{n}',
    tooBig: '显卡内存不足，请改用较低的分辨率。',
    notImage: '这个文件不是浏览器能打开的图片。',
    crashed: '上次运行时页面被关闭了（多半是内存不足），现在改为切小块运行。',
    crashedCpu: '页面运行时又被关闭了，现在改用处理器运行：比较慢，但更稳定。',
  },
  chips: { local: '在本机运行', private: '不会上传文件', open: '开源' },
  mobileNote: '建议使用电脑浏览。手机能给模型的内存有限，运行可能较慢，或被浏览器强制关闭页面。',
  device: {
    label: '你的设备',
    phone: '手机或平板',
    computer: '电脑',
    kinds: { discrete: '独立显卡', integrated: '集成显卡', software: '软件模拟', unknown: '显卡' },
    gpu: '{kind}（{name}）',
    switchHint: '电脑还有独立显卡的话：到 Windows 设置 > 系统 > 屏幕 > 显示卡，把浏览器设为「高性能」，再重新打开浏览器',
    noGpu: '浏览器无法使用显卡',
    webgpu: '以显卡运行（WebGPU）',
    webgpuF16: '以显卡运行（WebGPU，fp16）',
    cpu: '以处理器运行（不支持 WebGPU）',
    ram: '内存约 {n} GB（浏览器回报的总量）',
    ramUnknown: '这个浏览器不提供内存大小',
    need: '约需 {ram} 内存',
    needGpu: '约需 {ram} 内存与 {gpu} 显存',
    needWasm: '以处理器运行约需 {ram} 内存',
    titles: { ok: '可以运行', tight: '接近上限', tightPhone: '对手机偏重', blocked: '内存不足', unknown: '无法确认' },
    details: {
      tight: '可能会很慢，或被浏览器关闭页面',
      tightPhone: '浏览器可能会关闭页面',
      blocked: '超过这个标签页可用的 {budget}',
      blockedWasm: '超过处理器（WebAssembly）最多能用的 4 GB',
      unknown: '这个浏览器不提供内存大小',
    },
    tipsLabel: '建议',
    tipSize: '改用 {px} px',
    tipModel: '改用 {name}，需求较低',
    tipWebgpu: '改用支持 WebGPU 的 Chrome 或 Edge，以显卡运行',
    tipComputer: '改用电脑运行',
  },
  how: { summary: "技术原理" },
};

const ja: LabUi = {
  meta: {
    title: 'AI ラボ',
    description: '私が設計した画像復元、車両追跡、音楽のモデルをその場で試せます。暗所補正、霧除去、ノイズ除去、雨除去、ブレ補正、自動レタッチ、低フレームレート動画の車両追跡、曲のパート分離と楽譜、MIDI への採譜。端末上で推論し、写真、動画、音声はアップロードされません。',
  },
  kicker: '52Hz AI Lab',
  title: 'AI ラボ',
  lead: '私が設計・開発したモデルやアルゴリズムを軽量な推論モデルに量子化し、お使いの端末上で実際に推論します。',
  tools: {
    brighten: { name: '暗所補正', desc: '暗い場所で撮った写真を明るくし、一緒に出るノイズも取り除きます。' },
    dehaze: { name: '霧除去', desc: '霧やかすみを取り除き、コントラストと色を取り戻します。' },
    denoise: { name: 'ノイズ除去', desc: '写真のざらつきを取り除き、細部は残します。' },
    derain: { name: '雨除去', desc: 'ガラスについた雨粒や、降っている雨筋を取り除きます。' },
    deblur: { name: 'ブレ除去', desc: '手ぶれや被写体の動きでぼやけた写真をくっきりさせます。' },
    retouch: { name: '自動レタッチ', desc: 'レタッチャーのように、写真の色味とコントラストを自動で整えます。' },
    track: { name: '車両追跡', desc: '交差点カメラの映像から車をすべて見つけ、フレームをまたいで同じ番号を付け続けます。' },
    music: { name: '音源分離と採譜', desc: '曲からボーカル、ドラム、ベース、その他の楽器を分離し、そのパートを楽譜と MIDI にします。' },
  },
  poweredBy: 'モデル',
  open: '試す',
  usage: '{n} 回使用',
  modelRuns: '{n} 回実行',
  prevTool: '前のツール',
  nextTool: '次のツール',
  toolIndex: 'すべてのツール',
  before: '元画像',
  work: {
    tools: 'ツール',
    model: 'モデル',
    prev: '前のモデル',
    next: 'ほかのモデル',
    variants: { real: '実ノイズ', synthetic: '合成ノイズ', raindrop: '雨粒', streak: '雨筋' },
    pick: '写真を選ぶ',
    drop: 'またはここにドロップ',
    photo: '写真',
    samples: 'サンプル',
    sample: '交差点カメラ · 毎秒 1 枚、48 フレーム',
    size: '解像度',
    sizes: { fast: '高速', balanced: '標準', detailed: '高精細' },
    again: 'もう一度',
    save: 'ダウンロード',
    paper: '論文',
    code: 'コード',
  },
  runs: {
    brighten: { run: '明るくする', after: '補正後', running: '処理中… {n} 秒' },
    dehaze: { run: '霧を除去', after: '除去後', running: '霧を除去中… {n} 秒' },
    denoise: { run: 'ノイズを除去', after: '除去後', running: 'ノイズを除去中… {n} 秒' },
    derain: { run: '雨を除去', after: '除去後', running: '雨を除去中… {n} 秒' },
    deblur: { run: 'ブレを除去', after: '除去後', running: 'ブレを除去中… {n} 秒' },
    retouch: { run: 'レタッチ', after: 'レタッチ後', running: 'レタッチ中… {n} 秒' },
  },
  track: {
    lead: '低フレームレート向け：毎秒 1 枚で車がフレーム間で大きく動いても、見た目で同じ車をつなぎます。AI CUP 2024 で 2 位になったチーム手法の軽量版です。',
    competition: 'コンペ',
    video: '動画',
    pick: '動画を選ぶ',
    drop: 'またはここにドロップ',
    sample: 'サンプル：交差点カメラ、毎秒 1 枚、48 フレーム',
    sampleVideo: '高速道路の車列 · 21 秒の動画（Roboflow）',
    detector: '検出モデル',
    rate: 'サンプリング',
    fps: '毎秒 {n} 枚',
    run: '追跡を開始',
    again: 'もう一度追跡',
    stop: '停止',
    starting: '最初のフレームを読み込み中…',
    running: '追跡中… {n} / {t} フレーム',
    play: '再生',
    pause: '一時停止',
    frame: '{n} / {t} フレーム',
    cars: 'ID {n} 個',
    notVideo: 'このファイルはブラウザで再生できる動画ではありません。',
    limit: '動画が長いため、最初の {n} 秒だけ追跡します。',
    noCars: 'このフレームでは車が見つかりませんでした。',
  },
  music: {
    lead: 'Intel DevCup 2022 で 3 位になった CyberAudio から：Open-Unmix で曲から 1 つのパートを分離し、Basic Pitch でそのパートを音符にし、五線譜に組んで MIDI としても保存できます。',
    competition: 'コンペ',
    article: '技術記事',
    part: '分離するパート',
    parts: {
      vocals: 'ボーカル',
      drums: 'ドラム',
      bass: 'ベース',
      other: 'その他の楽器',
    },
    rest: {
      vocals: 'ボーカルなし（伴奏）',
      drums: 'ドラムなし',
      bass: 'ベースなし',
      other: 'ボーカル・ドラム・ベース',
    },
    run: {
      vocals: 'ボーカルを分離',
      drums: 'ドラムを分離',
      bass: 'ベースを分離',
      other: 'その他の楽器を分離',
    },
    song: '曲',
    pick: '曲を選ぶ',
    drop: 'またはここにドロップ',
    samples: { daoxiang: 'ジェイ・チョウ「稲香」· 30 秒抜粋', shape: 'エド・シーラン「Shape of You」· 30 秒抜粋' },
    credit: 'サンプル曲：ジェイ・チョウ「稲香」（© JVR Music）とエド・シーラン「Shape of You」（© Asylum Records UK）の各 30 秒抜粋。研究の技術デモ専用で、結果はダウンロードできません。',
    again: 'もう一度分離',
    transcribe: '楽譜にする',
    drums: 'ドラムには書き取る音高がないため、採譜できません。',
    decoding: '曲を読み込み中…',
    separating: '分離中… {n} / {t}',
    transcribing: '採譜中… {n} / {t}',
    listen: '聴く',
    mix: '原曲',
    midi: 'MIDI の音符',
    play: '再生',
    pause: '一時停止',
    notAudio: 'このファイルはブラウザで再生できる音声ではありません。',
    limit: '曲が長いため、最初の {n} 秒だけ使います。',
    notes: '{t} 秒で {n} 個の音符が見つかりました。',
    noNotes: 'このパートでは音符が見つかりませんでした。',
    save: 'ダウンロード',
    score: '楽譜',
    scoreInfo: '♩ = {bpm} · {key} · 4/4 拍子',
    keyMajor: '{k} メジャー',
    keyMinor: '{k} マイナー',
    laying: '楽譜を組んでいます…',
    scoreFailed: '楽譜を描画できませんでした。MIDI ファイルはダウンロードできます。',
    view: '表示',
    wave: '波形',
    half: 'テンポを半分に',
    double: 'テンポを 2 倍に',
    bpm: 'テンポ（BPM）',
    bpmHint: 'テンポが分かっていれば入力すると、その BPM で楽譜を書き直します。空にすると自動推定に戻ります。',
  },
  models: {
    'hwmnet-lol': 'HWMNet は私が開発した低照度画像補正ネットワークです（ICIP 2022、LOL データセットで学習）。',
    'cmfnet-dehaze': 'CMFNet は私のマルチブランチ画像復元ネットワークです（ICIP 2023、屋外の霧データセット O-HAZE で学習）。',
    'cmfnet-deraindrop': 'CMFNet（ICIP 2023）を、雨粒のついたガラス越しに撮った写真のデータセット DeRainDrop で学習したものです。',
    'srmnet-real': 'SRMNet は私の実画像ノイズ除去ネットワークです（EUSIPCO 2022、スマートフォンの実ノイズを集めた SIDD で学習）。',
    'srmnet-awgn': 'SRMNet（EUSIPCO 2022）を、きれいな写真に加えた合成ガウスノイズ（AWGN）で学習したものです。',
    'sunet-awgn': 'SUNet は私の Swin Transformer U-Net によるノイズ除去ネットワークです（ISCAS 2022、合成ガウスノイズで学習）。',
    'cmfnet-deblur': 'CMFNet（ICIP 2023）を GoPro のモーションブラーデータセットで学習したものです。',
    'thesis-lowlight': '修士論文の SRMNet です（2022 IEEE Taipei Section 最優秀修士・博士論文賞）。LOL データセットで学習しています。',
    'thesis-dehaze': '修士論文の SRMNet です（2022 IEEE Taipei Section 最優秀修士・博士論文賞）。屋外の霧データセット NH-HAZE で学習しています。',
    'thesis-denoise-real': '修士論文の SRMNet です（2022 IEEE Taipei Section 最優秀修士・博士論文賞）。スマートフォンの実ノイズを集めた SIDD で学習しています。',
    'thesis-denoise-gaussian': '修士論文の SRMNet です（2022 IEEE Taipei Section 最優秀修士・博士論文賞）。合成ガウスノイズを加えた DIV2K の写真で学習しています。',
    'thesis-raindrop': '修士論文の SRMNet です（2022 IEEE Taipei Section 最優秀修士・博士論文賞）。DeRainDrop で学習しています。',
    'thesis-rainstreak': '修士論文の SRMNet です（2022 IEEE Taipei Section 最優秀修士・博士論文賞）。雨筋のデータセット Rain13k で学習しています。',
    'thesis-deblur': '修士論文の SRMNet です（2022 IEEE Taipei Section 最優秀修士・博士論文賞）。GoPro のモーションブラーデータセットで学習しています。',
    'thesis-retouch': '修士論文の SRMNet です（2022 IEEE Taipei Section 最優秀修士・博士論文賞）。プロがレタッチした写真集 MIT-Adobe FiveK で学習しています。',
  },
  status: {
    cpu: 'このブラウザは WebGPU に対応していないため、CPU で実行します。時間がかなりかかります。',
    download: 'モデルをダウンロード中：{n} / {t} MB',
    prepare: 'モデルを準備中…',
    failed: 'うまくいきませんでした：{n}',
    tooBig: 'グラフィックスメモリが足りません。解像度を下げてください。',
    notImage: 'このファイルはブラウザで開ける画像ではありません。',
    crashed: '前回の実行中にページが閉じられました（おそらくメモリ不足）。今は小さく分けて実行します。',
    crashedCpu: '実行中にまたページが閉じられたため、今はプロセッサで実行します。遅くなりますが、より安定します。',
  },
  chips: { local: 'ローカルで実行', private: 'アップロードなし', open: 'オープンソース' },
  mobileNote: 'パソコンでの利用をおすすめします。スマートフォンはモデルに使えるメモリが少なく、処理が遅くなったり、ブラウザがページを閉じたりすることがあります。',
  device: {
    label: 'お使いのデバイス',
    phone: 'スマートフォン・タブレット',
    computer: 'パソコン',
    kinds: { discrete: '専用 GPU', integrated: '内蔵 GPU', software: 'ソフトウェア描画', unknown: 'GPU' },
    gpu: '{kind}（{name}）',
    switchHint: '専用 GPU も搭載している場合：Windows の設定 > システム > ディスプレイ > グラフィックで、ブラウザーを「高パフォーマンス」にしてから開き直してください',
    noGpu: 'ブラウザから GPU を使えません',
    webgpu: 'GPU で実行（WebGPU）',
    webgpuF16: 'GPU で実行（WebGPU、fp16）',
    cpu: 'CPU で実行（WebGPU 非対応）',
    ram: 'メモリ約 {n} GB（ブラウザーが報告する総量）',
    ramUnknown: 'このブラウザはメモリ容量を公開していません',
    need: 'メモリ約 {ram} が必要',
    needGpu: 'メモリ約 {ram} とビデオメモリ約 {gpu} が必要',
    needWasm: 'CPU 実行でメモリ約 {ram} が必要',
    titles: { ok: '実行できます', tight: '上限に近い', tightPhone: 'スマホには重め', blocked: 'メモリ不足', unknown: '確認できません' },
    details: {
      tight: '遅くなったり、ブラウザがページを閉じたりすることがあります',
      tightPhone: 'ブラウザがページを閉じることがあります',
      blocked: 'このタブで使える {budget} を超えています',
      blockedWasm: 'CPU 実行（WebAssembly）で使える上限 4 GB を超えています',
      unknown: 'このブラウザはメモリ容量を公開していません',
    },
    tipsLabel: 'おすすめ',
    tipSize: '{px} px を試す',
    tipModel: '必要量の少ない {name} を試す',
    tipWebgpu: 'WebGPU 対応の Chrome や Edge で GPU 実行する',
    tipComputer: 'パソコンで実行する',
  },
  how: { summary: "技術的なしくみ" },
};

export const labUi: Record<Locale, LabUi> = { en, 'zh-tw': zhTw, 'zh-cn': zhCn, ja };
