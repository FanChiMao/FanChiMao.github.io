---
title: '在浏览器里跑图像修复模型：WebGPU、fp16 量化与实现'
description: 'AI 实验室的模型都在你的设备上运行，照片不会上传到任何服务器。这篇介绍 WebGPU 是什么、怎么把 PyTorch 模型转成 ONNX 并量化成 fp16，以及实现时遇到的溢出、内存上限和设备差异。'
date: '2026-12-17'
topic: 'on-device'
lab: 'denoise'
tags: ['WebGPU', '模型量化', 'ONNX Runtime', '实现笔记']
cover: ./images/cover.png
coverAlt: '流程图：PyTorch 权重导出成 ONNX fp32，再转成 fp16 和 w16 两份，交给 Web Worker 里的 ONNX Runtime Web，最后在 WebGPU（显卡）或 WebAssembly（处理器）上运行'
links:
  code: 'https://github.com/FanChiMao/FanChiMao.github.io'
---

[AI 实验室](/zh-cn/ailab/)里的暗光增强、去雾、去噪等工具，模型都是在读者的浏览器里运行的：照片不会离开你的设备，网站也只是 GitHub Pages 上的静态文件，没有任何推理服务器。这篇整理背后的三件事：**WebGPU** 是什么、怎么用**量化**把模型缩小到能放上网页，以及实际做起来会遇到哪些问题。

## 为什么在浏览器里跑

把模型放在服务器上最简单，但有三个缺点：照片要上传，读者会在意隐私；GPU 服务器要一直开着，对个人网站来说太贵；流量一大就得排队。

在浏览器里跑刚好反过来：运算用的是读者自己的硬件，网站只负责提供模型文件。代价是要面对各式各样的设备：有独立显卡的台式机、只有集成显卡的笔记本，还有内存很少的手机。这些模型又不小，fp32 版本从 66 MB（CMFNet）到 389 MB（SUNet）都有，而且图像修复要在完整分辨率上做大量卷积，比分类模型吃重得多。

## WebGPU 是什么

在 WebGPU 之前，网页能用显卡的方式只有 **WebGL**。WebGL 是绘图 API（源自 OpenGL ES），要拿它做神经网络，只能把数据伪装成纹理，再用画图的流程算出结果，既别扭又浪费。

**WebGPU** 是 W3C 制定的新一代 API，设计参考 Vulkan、Metal 和 Direct3D 12，最大的区别是有**计算着色器**（compute shader）：可以直接把一块内存（storage buffer）交给显卡，用 WGSL 语言写的程序并行处理。神经网络里的每个运算，例如卷积、矩阵乘法、求和，都能写成一个计算着色器。Chrome 和 Edge 从 113 版开始支持，之后 Android 版 Chrome、Safari 26 和 Windows 上的 Firefox 也陆续加入。

网页可以向 WebGPU 要一个 **adapter**（代表一张显卡），从它得知几件事：

- **支持哪些功能**：最重要的是 `shader-f16`，代表显卡能直接用 16 位浮点数运算。
- **各种上限**：例如单个 buffer 最大能多大（`maxBufferSize`）。在我的笔记本上，Intel UHD Graphics 的上限是 2 GB，一个张量超过就放不上去。
- **厂商和架构**：例如 `intel`、`gen-12lp`。

但网页**看不到**显卡有多少显存（VRAM），也看不到目前还剩多少。另外，网页可以要求“高性能”的显卡（`powerPreference: 'high-performance'`），但在 Windows 上这个要求会被忽略：我的笔记本同时有 RTX 4060 Laptop 和 Intel UHD，不管怎么要求，浏览器给的都是 Intel。在 Windows 上，浏览器用哪张显卡，是由系统的“设置 > 系统 > 屏幕 > 显示卡”决定的。

## 运行引擎：ONNX Runtime Web

我不自己写着色器，而是交给微软的 **ONNX Runtime Web**。流程是：

1. 用 `torch.onnx.export` 把 PyTorch 模型导出成 **ONNX**（opset 17），高和宽设成可变的，同一个模型就能处理任何尺寸的照片。
2. 页面加载 ONNX Runtime Web，选一个**执行提供程序**（execution provider）：有 WebGPU 就用 `webgpu`，没有就用 `wasm`，也就是在处理器上用 WebAssembly 运行。

![从训练好的 PyTorch 权重到浏览器：导出成 ONNX fp32，转成 fp16 和 w16 两份，由 ONNX Runtime Web 在 WebGPU 或 WebAssembly 上运行](./images/pipeline.png)

*AI 实验室的模型流程。*

几个实现上的选择：

- **放在 Web Worker 里运行**：推理在后台线程进行，就算退回到处理器、一次要跑几十秒，页面也不会卡住。
- **模型存在 Cache Storage**：第一次下载后就留在浏览器里，下次打开不用重新下载。文件名带版本号（例如 `srmnet-real-v1-fp16.onnx`），新版本存好后，旧版本会自动删除。
- **WebAssembly 只用一个线程**：多线程需要 `SharedArrayBuffer`，而这要求网站发送特定的安全响应头（COOP、COEP），GitHub Pages 无法设置。 [runtime.ts](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/runtime.ts) · [restore.worker.ts](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/restore.worker.ts)

## 量化入门

**量化**是用较少的位来表示模型里的数字。训练时通常用 32 位浮点数（fp32），每个权重占 4 个字节；改用更少的位，模型文件变小、下载变快，运算时搬运的数据也变少。

浮点数由三个部分组成：符号、指数（决定范围）和尾数（决定精度）。常见的格式：

**常见的数字格式**

| 格式 | 位（符号 / 指数 / 尾数） | 最大值 | 1 附近的间距 |
|---|---|---|---|
| fp32 | 1 / 8 / 23 | 约 $3.4 \times 10^{38}$ | $1.2 \times 10^{-7}$ |
| fp16 | 1 / 5 / 10 | 65504 | $9.8 \times 10^{-4}$ |
| bf16 | 1 / 8 / 7 | 约 $3.4 \times 10^{38}$ | $7.8 \times 10^{-3}$ |
| int8 | 8 位整数 | 127 | 取决于 scale |

**fp16** 的精度大约是十进制 3 位数。图像的像素值最后会存成 8 位，相邻两个灰阶差 $1/255 \approx 0.0039$，比 fp16 在 1 附近的间距大了 4 倍，所以对输出来说，fp16 的精度绰绰有余。它真正的弱点是**范围**：最大只到 65504。

**int8** 更进一步，用 8 位整数加上一个缩放系数 $s$ 和零点 $z$ 来表示：

$$
q = \mathrm{round}\!\left(\frac{x}{s}\right) + z, \qquad x \approx s\,(q - z)
$$

模型能再缩小一半（是 fp32 的 1/4），但每一层都要用校准数据决定 $s$ 和 $z$。分类模型只要最后的类别对就好，很适合 int8；图像修复的输出却是每一个像素，误差会直接变成画面上的色块或噪点。再加上 WebGPU 上的 int8 运算支持还不完整，所以 AI 实验室选择 **fp16**：文件减半，结果几乎没有差别。

**fp32 和 fp16 的模型大小**

| 模型 | fp32 | fp16 |
|---|---|---|
| CMFNet | 65.9 MB | 33.1 MB |
| SRMNet | 143.6 MB | 72.1 MB |
| HWMNet | 254.1 MB | 127.3 MB |
| SUNet | 388.9 MB | 195.3 MB |

## 两份模型：fp16 和 w16

每个模型我都导出两份，运行时根据设备挑选。

### fp16：运算也用 fp16

用 `onnxconverter_common` 把整个模型转成 fp16，输入和输出保持 fp32，方便网页处理：

```python
from onnxconverter_common import float16

keep32 = ['GlobalAveragePool', 'ReduceMean', 'ReduceMax', 'ReduceSum', 'Softmax']
m16 = float16.convert_float_to_float16(
    onnx.load('srmnet.onnx'), keep_io_types=True,
    op_block_list=float16.DEFAULT_OP_BLOCK_LIST + keep32)
```

重点在 `keep32`：**求和类的运算要留在 fp32**。我的模型里有不少注意力模块会先对整张特征图做全局平均，例如 SRMNet 的 SKFF。平均要先求和，而一张 512 × 384 的特征图有 196,608 个值，就算每个值只有 0.5，总和也有 98,304，超过 fp16 的上限 65504，结果直接变成无穷大（inf），整张输出就坏了。fp16 的精度也会让求和失真：在 fp16 里，2048 + 1 还是 2048，加上去的小数值会整个被吃掉。

这个问题在 PyTorch 上不容易发现，因为 GPU 的 fp16 求和通常会在内部用 fp32 累加。换到 WebGPU 上用真实照片跑，才会发现整张输出都坏了。

### w16：权重用 fp16，运算用 fp32

不是每张显卡都支持 `shader-f16`，处理器上的 WebAssembly 也没有快速的 fp16 运算。所以第二份模型只把**权重**存成 fp16，在模型最前面加上 `Cast` 节点转回 fp32，运算全部用 fp32：

```python
for init in model.graph.initializer:
    arr = numpy_helper.to_array(init)
    if arr.dtype == np.float32 and arr.size > 16:
        half = init.name + '__f16'
        inits.append(numpy_helper.from_array(arr.astype(np.float16), half))
        casts.append(helper.make_node('Cast', [half], [init.name], to=TensorProto.FLOAT))
```

下载大小和 fp16 版本一样减半，运算精度则和原本的 fp32 一样。

### 精度差多少

导出时会拿每一份模型的结果和 PyTorch 比较。我在一张 512 × 384 的照片上量了两种差异：w16 和 fp32 的差别，只来自权重存成 fp16；fp16 和 w16 的差别，则是在 WebGPU 上连运算都改用 fp16 造成的。

**输出差异（PSNR，越高越接近；8 位图像超过 50 dB 几乎看不出差别）**

| 模型 | w16 对 fp32（处理器） | fp16 对 w16（WebGPU） |
|---|---|---|
| CMFNet 去雾 | 72.6 dB | 60.0 dB |
| SRMNet 去噪 | 105.0 dB | 76.0 dB |

w16 和 fp32 的输出，最大差异不到 1/255 的一半（CMFNet 0.38 个灰阶），存成图片后几乎每个像素都一样。连运算都改用 fp16 的差异大一些（60 到 76 dB），但仍远低于肉眼看得出来的程度。

### 运行时怎么选

```ts
const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
const backend = adapter
  ? { ep: 'webgpu', f16: adapter.features.has('shader-f16') }
  : { ep: 'wasm', f16: false };
const url = backend.ep === 'webgpu' && backend.f16 ? models.fp16 : models.w16;
```

有些显卡虽然列在 WebGPU 里，ONNX Runtime 却无法在上面创建模型。遇到这种情况，就改用 w16 在处理器上运行，读者只会觉得比较慢，不会看到错误。 [openSession](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/runtime.ts)

## 速度

同一张 512 × 384 的照片，在我的笔记本（Intel UHD Graphics，浏览器用的是集成显卡）上的推理时间，不含下载和第一次创建模型的时间：

**推理时间（512 × 384）**

| 模型 | WebGPU fp16 | WebGPU w16 | 处理器 w16 |
|---|---|---|---|
| CMFNet 去雾 | 7.3 s | 11.5 s | 75.0 s |
| SRMNet 去噪 | 9.0 s | 14.1 s | 39.9 s |

在同一张显卡上，fp16 运算比 w16 快了约 1.6 倍；改用处理器（单线程）则比 fp16 慢 4 到 10 倍。所以支持 `shader-f16` 的显卡一律用 fp16，处理器只作为最后的退路。

## 实现细节

### 固定尺寸的模型：切块再拼回去

SUNet 用的是 Swin Transformer，输入固定是 256 × 256。手机的内存也不够一次处理整张照片，所以在手机上，所有模型都改成切块处理：

1. 用 256 × 256 的窗口、每次移动 3/4 个窗口（192 像素）扫过整张照片，相邻的块会重叠。
2. 每一块单独送进模型。
3. 用一个中间是 1、往边缘以余弦曲线降到接近 0 的权重，把重叠的部分加权平均拼回去。

直接把块拼起来会在接缝处看到明显的网格，因为模型在边缘附近看不到完整的上下文；加权平均让每个像素主要采用“它在块中央时”的结果。 [runTiled](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/restore.worker.ts)

### 内存：先估算，不够就不让它跑

图像修复模型的内存用量会随分辨率增长。我用 ONNX Runtime 在处理器上实际测了每个模型的峰值内存，发现它和像素数几乎是一条直线：

$$
\text{峰值 (MB)} \approx a + b \times \text{百万像素}
$$

**峰值内存（fp32 运算）**

| 模型 | $a$（MB） | $b$（MB / 百万像素） | 1024 × 768 |
|---|---|---|---|
| CMFNet | 118 | 2397 | 约 2.0 GB |
| HWMNet | 514 | 2970 | 约 2.8 GB |
| SRMNet | 280 | 4202 | 约 3.6 GB |

这带来一个很实际的限制：WebAssembly 的内存是 32 位寻址，**最多 4 GB**，不管电脑装了多少内存都一样。SRMNet 在 1024 × 768 上用处理器跑，已经接近这个上限。

所以 AI 实验室会在按下运行之前，根据读者的设备算出这次大约需要多少内存：

- **处理器运行**：超过 4 GB 一定拦下来，并建议改用较低分辨率或支持 WebGPU 的浏览器。
- **集成显卡**：显存就是系统内存，计入 RAM。fp16 大约只需要 fp32 的一半。
- **独立显卡**：用的是显卡自己的显存，但浏览器不提供 VRAM 大小，所以只显示需求、不拦截。

系统内存来自 `navigator.deviceMemory`，只有 Chromium 系浏览器提供，而且是四舍五入到 2 的幂的总量，没有“目前还剩多少”。我假设一个标签页大约能用到总量的 60%（手机 40%），只在确定不够的时候才禁用运行按钮；浏览器不提供数字时，只提醒、不拦截。 [requirements.ts](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/requirements.ts) · [device.ts](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/device.ts)

### 崩溃之后自动降级

估算不可能每次都准。iPhone 的 Safari 在内存不够时会直接把标签页关掉，页面连错误都收不到。所以每次开始运行前，我会在 `localStorage` 记下“正在运行”，结束时清掉。如果下次加载页面时这个标记还在，就代表上次运行到一半标签页被关掉了，页面会自动降一级：

1. 所有模型都改成切块运行，并且不用 fp16 运算。
2. 如果又崩溃，就改用处理器运行：比较慢，但稳定得多。

`localStorage` 存在标签页的进程之外，所以标签页被关掉后还留得住。 [guard.ts](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/guard.ts)

## 小结

- **WebGPU** 让网页能用计算着色器直接驱动显卡，搭配 ONNX Runtime Web，不用自己写着色器也能在浏览器里跑 PyTorch 训练出来的模型。
- **fp16** 让模型文件减半，图像修复的结果几乎看不出差别；但求和、平均和 softmax 要留在 fp32，否则会溢出。
- 准备 **fp16 和 w16 两份**模型，支持 `shader-f16` 的显卡用 fp16，其他显卡和处理器用 w16。
- 浏览器看不到显存，也看不到剩余内存：能估算的先估算，估不准的就靠崩溃后自动降级来补。

想实际试试，可以到 [AI 实验室](/zh-cn/ailab/)选一个工具，网页上方会显示你的设备用的是哪张显卡。
