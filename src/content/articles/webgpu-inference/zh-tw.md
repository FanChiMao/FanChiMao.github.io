---
title: '在瀏覽器裡跑影像修復模型：WebGPU、fp16 量化與實作'
description: 'AI 實驗室的模型都在你的裝置上執行，照片不會上傳到任何伺服器。這篇介紹 WebGPU 是什麼、怎麼把 PyTorch 模型轉成 ONNX 並量化成 fp16，以及實作時遇到的溢位、記憶體上限和裝置差異。'
date: '2026-12-17'
topic: 'on-device'
lab: 'denoise'
tags: ['WebGPU', '模型量化', 'ONNX Runtime', '實作筆記']
cover: ./images/cover.png
coverAlt: '流程圖：PyTorch 權重匯出成 ONNX fp32，再轉成 fp16 和 w16 兩份，交給在 Web Worker 裡的 ONNX Runtime Web，最後在 WebGPU（顯示卡）或 WebAssembly（處理器）上執行'
links:
  code: 'https://github.com/FanChiMao/FanChiMao.github.io'
---

[AI 實驗室](/zh-tw/ailab/)裡的暗光提亮、去霧、去噪等工具，模型都是在讀者的瀏覽器裡執行的：照片不會離開你的裝置，網站也只是 GitHub Pages 上的靜態檔案，沒有任何推論伺服器。這篇整理背後的三件事：**WebGPU** 是什麼、怎麼用**量化**把模型縮小到能放上網頁，以及實際做起來會遇到哪些問題。

## 為什麼在瀏覽器裡跑

把模型放在伺服器上最簡單，但有三個缺點：照片要上傳，讀者會在意隱私；GPU 伺服器要一直開著，對個人網站來說太貴；流量一大就得排隊。

在瀏覽器裡跑剛好反過來：運算用的是讀者自己的硬體，網站只負責提供模型檔。代價是要面對各式各樣的裝置：有獨立顯示卡的桌機、只有內建顯示卡的筆電，還有記憶體很少的手機。這些模型又不小，fp32 版本從 66 MB（CMFNet）到 389 MB（SUNet）都有，而且影像修復要在完整解析度上做大量卷積，比分類模型吃重得多。

## WebGPU 是什麼

在 WebGPU 之前，網頁能用顯示卡的方式只有 **WebGL**。WebGL 是繪圖 API（源自 OpenGL ES），要拿它做神經網路，只能把資料偽裝成貼圖，再用畫圖的流程算出結果，既彆扭又浪費。

**WebGPU** 是 W3C 制定的新一代 API，設計參考 Vulkan、Metal 和 Direct3D 12，最大的差別是有**計算著色器**（compute shader）：可以直接把一塊記憶體（storage buffer）交給顯示卡，用 WGSL 語言寫的程式平行處理。神經網路裡的每個運算，例如卷積、矩陣乘法、加總，都能寫成一個計算著色器。Chrome 和 Edge 從 113 版開始支援，之後 Android 版 Chrome、Safari 26 和 Windows 上的 Firefox 也陸續加入。

網頁可以向 WebGPU 要一個 **adapter**（代表一張顯示卡），從它得知幾件事：

- **支援哪些功能**：最重要的是 `shader-f16`，代表顯示卡能直接用 16 位元浮點數運算。
- **各種上限**：例如單一 buffer 最大能多大（`maxBufferSize`）。在我的筆電上，Intel UHD Graphics 的上限是 2 GB，一個張量超過就放不上去。
- **廠商和架構**：例如 `intel`、`gen-12lp`。

但網頁**看不到**顯示卡有多少記憶體（VRAM），也看不到目前還剩多少。另外，網頁可以要求「高效能」的顯示卡（`powerPreference: 'high-performance'`），但在 Windows 上這個要求會被忽略：我的筆電同時有 RTX 4060 Laptop 和 Intel UHD，不管怎麼要求，瀏覽器給的都是 Intel。在 Windows 上，瀏覽器用哪張顯示卡，是由系統的「設定 > 系統 > 顯示器 > 圖形」決定的。

## 執行引擎：ONNX Runtime Web

我不自己寫著色器，而是交給微軟的 **ONNX Runtime Web**。流程是：

1. 用 `torch.onnx.export` 把 PyTorch 模型匯出成 **ONNX**（opset 17），高和寬設成可變的，同一個模型就能吃任何尺寸的照片。
2. 頁面載入 ONNX Runtime Web，選一個**執行提供者**（execution provider）：有 WebGPU 就用 `webgpu`，沒有就用 `wasm`，也就是在處理器上用 WebAssembly 執行。

![從訓練好的 PyTorch 權重到瀏覽器：匯出成 ONNX fp32，轉成 fp16 和 w16 兩份，由 ONNX Runtime Web 在 WebGPU 或 WebAssembly 上執行](./images/pipeline.png)

*AI 實驗室的模型流程。*

幾個實作上的選擇：

- **放在 Web Worker 裡執行**：推論在背景執行緒進行，就算退回到處理器、一次要跑好幾十秒，頁面也不會卡住。
- **模型存在 Cache Storage**：第一次下載後就留在瀏覽器裡，下次開啟不用重新下載。檔名帶版本號（例如 `srmnet-real-v1-fp16.onnx`），新版本存好後，舊版本會自動刪掉。
- **WebAssembly 只用一個執行緒**：多執行緒需要 `SharedArrayBuffer`，而這要求網站送出特定的安全標頭（COOP、COEP），GitHub Pages 無法設定。 [runtime.ts](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/runtime.ts) · [restore.worker.ts](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/restore.worker.ts)

## 量化入門

**量化**是用較少的位元來表示模型裡的數字。訓練時通常用 32 位元浮點數（fp32），每個權重佔 4 個位元組；改用更少的位元，模型檔變小、下載變快，運算時搬移的資料也變少。

浮點數由三個部分組成：正負號、指數（決定範圍）和尾數（決定精度）。常見的格式：

**常見的數字格式**

| 格式 | 位元（號 / 指數 / 尾數） | 最大值 | 1 附近的間距 |
|---|---|---|---|
| fp32 | 1 / 8 / 23 | 約 $3.4 \times 10^{38}$ | $1.2 \times 10^{-7}$ |
| fp16 | 1 / 5 / 10 | 65504 | $9.8 \times 10^{-4}$ |
| bf16 | 1 / 8 / 7 | 約 $3.4 \times 10^{38}$ | $7.8 \times 10^{-3}$ |
| int8 | 8 位元整數 | 127 | 依 scale 而定 |

**fp16** 的精度大約是十進位 3 位數。影像的像素值最後會存成 8 位元，相鄰兩個灰階差 $1/255 \approx 0.0039$，比 fp16 在 1 附近的間距大了 4 倍，所以對輸出來說，fp16 的精度綽綽有餘。它真正的弱點是**範圍**：最大只到 65504。

**int8** 更進一步，用 8 位元整數加上一個縮放係數 $s$ 和零點 $z$ 來表示：

$$
q = \mathrm{round}\!\left(\frac{x}{s}\right) + z, \qquad x \approx s\,(q - z)
$$

模型能再縮小一半（是 fp32 的 1/4），但每一層都要用校正資料決定 $s$ 和 $z$。分類模型只要最後的類別對就好，很適合 int8；影像修復的輸出卻是每一個像素，誤差會直接變成畫面上的色塊或雜訊。再加上 WebGPU 上的 int8 運算支援還不完整，所以 AI 實驗室選擇 **fp16**：檔案減半，結果幾乎沒有差別。

**fp32 和 fp16 的模型大小**

| 模型 | fp32 | fp16 |
|---|---|---|
| CMFNet | 65.9 MB | 33.1 MB |
| SRMNet | 143.6 MB | 72.1 MB |
| HWMNet | 254.1 MB | 127.3 MB |
| SUNet | 388.9 MB | 195.3 MB |

## 兩份模型：fp16 和 w16

每個模型我都匯出兩份，執行時依照裝置挑選。

### fp16：運算也用 fp16

用 `onnxconverter_common` 把整個模型轉成 fp16，輸入和輸出維持 fp32，方便網頁處理：

```python
from onnxconverter_common import float16

keep32 = ['GlobalAveragePool', 'ReduceMean', 'ReduceMax', 'ReduceSum', 'Softmax']
m16 = float16.convert_float_to_float16(
    onnx.load('srmnet.onnx'), keep_io_types=True,
    op_block_list=float16.DEFAULT_OP_BLOCK_LIST + keep32)
```

重點在 `keep32`：**加總類的運算要留在 fp32**。我的模型裡有不少注意力模組會先對整張特徵圖做全域平均，例如 SRMNet 的 SKFF。平均要先加總，而一張 512 × 384 的特徵圖有 196,608 個值，就算每個值只有 0.5，總和也有 98,304，超過 fp16 的上限 65504，結果直接變成無限大（inf），整張輸出就壞了。fp16 的精度也會讓加總失真：在 fp16 裡，2048 + 1 還是 2048，加上去的小數值會整個被吃掉。

這個問題在 PyTorch 上不容易發現，因為 GPU 的 fp16 加總通常會在內部用 fp32 累加。換到 WebGPU 上用真實照片跑，才會發現整張輸出都壞了。

### w16：權重用 fp16，運算用 fp32

不是每張顯示卡都支援 `shader-f16`，處理器上的 WebAssembly 也沒有快速的 fp16 運算。所以第二份模型只把**權重**存成 fp16，在模型最前面加上 `Cast` 節點轉回 fp32，運算全部用 fp32：

```python
for init in model.graph.initializer:
    arr = numpy_helper.to_array(init)
    if arr.dtype == np.float32 and arr.size > 16:
        half = init.name + '__f16'
        inits.append(numpy_helper.from_array(arr.astype(np.float16), half))
        casts.append(helper.make_node('Cast', [half], [init.name], to=TensorProto.FLOAT))
```

下載大小和 fp16 版本一樣減半，運算精度則和原本的 fp32 一樣。

### 精度差多少

匯出時會拿每一份模型的結果和 PyTorch 比較。我在一張 512 × 384 的照片上量了兩種差異：w16 和 fp32 的差別，只來自權重存成 fp16；fp16 和 w16 的差別，則是在 WebGPU 上連運算都改用 fp16 造成的。

**輸出差異（PSNR，越高越接近；8 位元影像超過 50 dB 幾乎看不出差別）**

| 模型 | w16 對 fp32（處理器） | fp16 對 w16（WebGPU） |
|---|---|---|
| CMFNet 去霧 | 72.6 dB | 60.0 dB |
| SRMNet 去噪 | 105.0 dB | 76.0 dB |

w16 和 fp32 的輸出，最大差異不到 1/255 的一半（CMFNet 0.38 個灰階），存成圖片後幾乎每個像素都一樣。連運算都改用 fp16 的差異大一些（60 到 76 dB），但仍遠低於肉眼看得出來的程度。

### 執行時怎麼選

```ts
const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
const backend = adapter
  ? { ep: 'webgpu', f16: adapter.features.has('shader-f16') }
  : { ep: 'wasm', f16: false };
const url = backend.ep === 'webgpu' && backend.f16 ? models.fp16 : models.w16;
```

有些顯示卡雖然列在 WebGPU 裡，ONNX Runtime 卻無法在上面建立模型。遇到這種情況，就改用 w16 在處理器上執行，讀者只會覺得比較慢，不會看到錯誤。 [openSession](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/runtime.ts)

## 速度

同一張 512 × 384 的照片，在我的筆電（Intel UHD Graphics，瀏覽器用的是內建顯示卡）上的推論時間，不含下載和第一次建立模型的時間：

**推論時間（512 × 384）**

| 模型 | WebGPU fp16 | WebGPU w16 | 處理器 w16 |
|---|---|---|---|
| CMFNet 去霧 | 7.3 s | 11.5 s | 75.0 s |
| SRMNet 去噪 | 9.0 s | 14.1 s | 39.9 s |

在同一張顯示卡上，fp16 運算比 w16 快了約 1.6 倍；改用處理器（單執行緒）則比 fp16 慢 4 到 10 倍。所以支援 `shader-f16` 的顯示卡一律用 fp16，處理器只當作最後的退路。

## 實作細節

### 固定尺寸的模型：切塊再接回去

SUNet 用的是 Swin Transformer，輸入固定是 256 × 256。手機的記憶體也不夠一次處理整張照片，所以在手機上，所有模型都改成切塊處理：

1. 用 256 × 256 的視窗、每次移動 3/4 個視窗（192 像素）掃過整張照片，相鄰的塊會重疊。
2. 每一塊單獨送進模型。
3. 用一個中間是 1、往邊緣以餘弦曲線降到接近 0 的權重，把重疊的部分加權平均接回去。

直接把塊拼起來會在接縫處看到明顯的格線，因為模型在邊緣附近看不到完整的上下文；加權平均讓每個像素主要採用「它在塊中央時」的結果。 [runTiled](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/restore.worker.ts)

### 記憶體：先估算，不夠就不讓它跑

影像修復模型的記憶體用量會隨解析度成長。我用 ONNX Runtime 在處理器上實際量了每個模型的峰值記憶體，發現它和像素數幾乎是一條直線：

$$
\text{峰值 (MB)} \approx a + b \times \text{百萬像素}
$$

**峰值記憶體（fp32 運算）**

| 模型 | $a$（MB） | $b$（MB / 百萬像素） | 1024 × 768 |
|---|---|---|---|
| CMFNet | 118 | 2397 | 約 2.0 GB |
| HWMNet | 514 | 2970 | 約 2.8 GB |
| SRMNet | 280 | 4202 | 約 3.6 GB |

這帶出一個很實際的限制：WebAssembly 的記憶體是 32 位元定址，**最多 4 GB**，不管電腦裝了多少記憶體都一樣。SRMNet 在 1024 × 768 上用處理器跑，已經貼近這個上限。

所以 AI 實驗室會在按下執行之前，依照讀者的裝置算出這次大約需要多少記憶體：

- **處理器執行**：超過 4 GB 一定擋下來，並建議改用較低解析度或支援 WebGPU 的瀏覽器。
- **內建顯示卡**：顯示記憶體就是系統記憶體，計入 RAM。fp16 大約只需要 fp32 的一半。
- **獨立顯示卡**：用的是顯示卡自己的記憶體，但瀏覽器不提供 VRAM 大小，所以只顯示需求、不阻擋。

系統記憶體來自 `navigator.deviceMemory`，只有 Chromium 系列瀏覽器提供，而且是四捨五入到 2 的次方的總量，沒有「目前還剩多少」。我假設一個分頁大約能用到總量的 60%（手機 40%），只在確定不夠的時候才停用執行按鈕；瀏覽器不提供數字時，只提醒、不阻擋。 [requirements.ts](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/requirements.ts) · [device.ts](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/device.ts)

### 當機之後自動降級

估算不可能每次都準。iPhone 的 Safari 在記憶體不夠時會直接把分頁關掉，頁面連錯誤都收不到。所以每次開始執行前，我會在 `localStorage` 記下「正在執行」，結束時清掉。如果下次載入頁面時這個標記還在，就代表上次執行到一半分頁被關掉了，頁面會自動降一級：

1. 所有模型都改成切塊執行，並且不用 fp16 運算。
2. 如果又當機，就改用處理器執行：比較慢，但穩定得多。

`localStorage` 存在分頁的行程之外，所以分頁被關掉後還留得住。 [guard.ts](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/guard.ts)

## 小結

- **WebGPU** 讓網頁能用計算著色器直接驅動顯示卡，搭配 ONNX Runtime Web，不用自己寫著色器也能在瀏覽器裡跑 PyTorch 訓練出來的模型。
- **fp16** 讓模型檔減半，影像修復的結果幾乎看不出差別；但加總、平均和 softmax 要留在 fp32，否則會溢位。
- 準備 **fp16 和 w16 兩份**模型，支援 `shader-f16` 的顯示卡用 fp16，其他顯示卡和處理器用 w16。
- 瀏覽器看不到 VRAM，也看不到剩餘記憶體：能估算的先估算，估不準的就靠當機後自動降級來補。

想實際試試看，可以到 [AI 實驗室](/zh-tw/ailab/)選一個工具，網頁上方會顯示你的裝置用的是哪張顯示卡。
