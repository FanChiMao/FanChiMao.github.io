---
title: 'Running Restoration Models in the Browser: WebGPU, fp16 Quantization and the Implementation'
description: 'Every model in the AI Lab runs on your own device, and your photos never reach a server. This article explains what WebGPU is, how a PyTorch model becomes ONNX and then fp16, and what came up along the way: overflow, memory limits and very different devices.'
date: '2026-12-17'
topic: 'on-device'
lab: 'denoise'
tags: ['WebGPU', 'Quantization', 'ONNX Runtime', 'Engineering notes']
cover: ./images/cover.png
coverAlt: 'Pipeline: PyTorch weights exported to ONNX fp32, converted into fp16 and w16 copies, run by ONNX Runtime Web in a Web Worker on WebGPU (graphics card) or WebAssembly (processor)'
links:
  code: 'https://github.com/FanChiMao/FanChiMao.github.io'
---

The low-light, dehazing, denoising and other tools in the [AI Lab](/ailab/) run their models inside the reader's browser. Photos never leave the device, and the site itself is a set of static files on GitHub Pages with no inference server behind it. This article covers the three pieces that make that work: what **WebGPU** is, how **quantization** shrinks the models enough to ship on a web page, and the problems I hit while building it.

## Why run models in the browser

A model on a server is the simple option, but it has three drawbacks. Photos have to be uploaded, which readers rightly care about. A GPU server has to stay on, which is expensive for a personal site. And when traffic grows, requests queue up.

The browser flips all three: the reader's own hardware does the work and the site only serves the model files. The price is the range of devices: desktops with a discrete graphics card, laptops with only integrated graphics, and phones with little memory. The models are not small either. The fp32 versions range from 66 MB (CMFNet) to 389 MB (SUNet), and image restoration runs heavy convolutions at full resolution, far more work than a classifier.

## What WebGPU is

Before WebGPU, the only way for a web page to use the graphics card was **WebGL**. WebGL is a drawing API (it comes from OpenGL ES), so running a neural network on it means disguising the data as textures and computing results through the drawing pipeline. It works, but awkwardly and wastefully.

**WebGPU** is the newer W3C API, modelled on Vulkan, Metal and Direct3D 12. Its key addition is **compute shaders**: a page can hand a block of memory (a storage buffer) to the graphics card and process it in parallel with a program written in WGSL. Every operation in a neural network, from convolutions to matrix multiplications and sums, can be written as a compute shader. Chrome and Edge have supported it since version 113, followed by Chrome on Android, Safari 26 and Firefox on Windows.

A page asks WebGPU for an **adapter** (one graphics card) and learns a few things from it:

- **Features**: the important one is `shader-f16`, which means the card can compute directly in 16-bit floats.
- **Limits**: for example the largest single buffer (`maxBufferSize`). On my laptop's Intel UHD Graphics it is 2 GB, and a tensor larger than that cannot be placed at all.
- **Vendor and architecture**: for example `intel` and `gen-12lp`.

What a page **cannot** see is how much memory the card has (VRAM), or how much is free. A page can also ask for the "high-performance" card (`powerPreference: 'high-performance'`), but on Windows the request is ignored. My laptop has both an RTX 4060 Laptop and an Intel UHD, and the browser always gets the Intel. On Windows, the card a browser uses is chosen in Settings > System > Display > Graphics.

## The engine: ONNX Runtime Web

I don't write shaders myself. Microsoft's **ONNX Runtime Web** does that, and the flow is:

1. Export the PyTorch model to **ONNX** (opset 17) with `torch.onnx.export`, with height and width left variable so one model accepts photos of any size.
2. Load ONNX Runtime Web in the page and pick an **execution provider**: `webgpu` when WebGPU is available, otherwise `wasm`, which runs on the processor through WebAssembly.

![From trained PyTorch weights to the browser: exported to ONNX fp32, converted into fp16 and w16 copies, run by ONNX Runtime Web on WebGPU or WebAssembly](./images/pipeline.png)

*How a model gets into the AI Lab.*

A few choices in the implementation:

- **Inference runs in a Web Worker**, a background thread, so the page stays responsive even when a run falls back to the processor and takes tens of seconds.
- **Models are kept in Cache Storage**: after the first download they stay in the browser. File names carry a version (for example `srmnet-real-v1-fp16.onnx`), and once a new version is stored, the old one is deleted.
- **WebAssembly uses one thread**: threads need `SharedArrayBuffer`, which needs the site to send particular security headers (COOP and COEP), and GitHub Pages cannot set them. [runtime.ts](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/runtime.ts) · [restore.worker.ts](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/restore.worker.ts)

## Quantization in brief

**Quantization** means storing a model's numbers in fewer bits. Training normally uses 32-bit floats (fp32), 4 bytes per weight. With fewer bits the file gets smaller, the download faster, and there is less data to move while computing.

A floating-point number has three parts: a sign, an exponent (the range) and a mantissa (the precision). The common formats:

**Common number formats**

| Format | Bits (sign / exponent / mantissa) | Largest value | Spacing near 1 |
|---|---|---|---|
| fp32 | 1 / 8 / 23 | about $3.4 \times 10^{38}$ | $1.2 \times 10^{-7}$ |
| fp16 | 1 / 5 / 10 | 65504 | $9.8 \times 10^{-4}$ |
| bf16 | 1 / 8 / 7 | about $3.4 \times 10^{38}$ | $7.8 \times 10^{-3}$ |
| int8 | 8-bit integer | 127 | set by the scale |

**fp16** carries about three decimal digits. The output image is stored in 8 bits, where neighbouring grey levels differ by $1/255 \approx 0.0039$, four times the fp16 spacing near 1, so fp16 is precise enough for the output. Its real weakness is **range**: nothing above 65504.

**int8** goes further, storing 8-bit integers with a scale $s$ and a zero point $z$:

$$
q = \mathrm{round}\!\left(\frac{x}{s}\right) + z, \qquad x \approx s\,(q - z)
$$

That halves the model again (a quarter of fp32), but every layer needs $s$ and $z$ set from calibration data. A classifier only has to get the class right, which suits int8 well. Image restoration outputs every pixel, so errors show up directly as blotches or noise. Add the patchy support for int8 maths in WebGPU, and the AI Lab settles on **fp16**: half the file, and results that are practically the same.

**Model sizes in fp32 and fp16**

| Model | fp32 | fp16 |
|---|---|---|
| CMFNet | 65.9 MB | 33.1 MB |
| SRMNet | 143.6 MB | 72.1 MB |
| HWMNet | 254.1 MB | 127.3 MB |
| SUNet | 388.9 MB | 195.3 MB |

## Two copies: fp16 and w16

Every model is exported twice, and the page picks one for the device.

### fp16: fp16 maths too

`onnxconverter_common` converts the whole model to fp16, with fp32 input and output so the page can handle them easily:

```python
from onnxconverter_common import float16

keep32 = ['GlobalAveragePool', 'ReduceMean', 'ReduceMax', 'ReduceSum', 'Softmax']
m16 = float16.convert_float_to_float16(
    onnx.load('srmnet.onnx'), keep_io_types=True,
    op_block_list=float16.DEFAULT_OP_BLOCK_LIST + keep32)
```

The point is `keep32`: **reductions stay in fp32**. Many of my models have attention blocks that first average a whole feature map, SRMNet's SKFF for one. An average starts with a sum, and a 512 × 384 feature map holds 196,608 values. Even at 0.5 each the sum is 98,304, above fp16's limit of 65504, so it becomes infinity and the whole output breaks. Precision bites too: in fp16, 2048 + 1 is still 2048, and small values added to a large sum simply vanish.

This is easy to miss in PyTorch, because fp16 sums on a GPU usually accumulate in fp32 internally. It only shows when the model runs on WebGPU with a real photo, and the whole output comes out broken.

### w16: fp16 weights, fp32 maths

Not every card supports `shader-f16`, and WebAssembly on the processor has no fast fp16 maths. So the second copy stores only the **weights** in fp16, adds `Cast` nodes at the start of the graph to turn them back into fp32, and does all the maths in fp32:

```python
for init in model.graph.initializer:
    arr = numpy_helper.to_array(init)
    if arr.dtype == np.float32 and arr.size > 16:
        half = init.name + '__f16'
        inits.append(numpy_helper.from_array(arr.astype(np.float16), half))
        casts.append(helper.make_node('Cast', [half], [init.name], to=TensorProto.FLOAT))
```

The download is halved just like the fp16 copy, and the maths is as precise as the original fp32.

### How much precision is lost

The export script compares every copy with PyTorch. On a 512 × 384 photo I measured two differences: w16 against fp32, which comes only from storing the weights in fp16, and fp16 against w16, which comes from also doing the maths in fp16 on WebGPU.

**Output difference (PSNR, higher is closer; above 50 dB an 8-bit image looks the same)**

| Model | w16 vs fp32 (processor) | fp16 vs w16 (WebGPU) |
|---|---|---|
| CMFNet dehazing | 72.6 dB | 60.0 dB |
| SRMNet denoising | 105.0 dB | 76.0 dB |

Between w16 and fp32, no pixel moves by even half a grey level (0.38 of one at most, for CMFNet), so the saved images are practically identical. Doing the maths in fp16 as well moves things a little more (60 to 76 dB), still far below what the eye can see.

### Choosing at run time

```ts
const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
const backend = adapter
  ? { ep: 'webgpu', f16: adapter.features.has('shader-f16') }
  : { ep: 'wasm', f16: false };
const url = backend.ep === 'webgpu' && backend.f16 ? models.fp16 : models.w16;
```

Some cards are listed by WebGPU, yet ONNX Runtime cannot build the model on them. Then the page runs the w16 copy on the processor instead, and the reader only notices that it is slower, never an error. [openSession](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/runtime.ts)

## Speed

Inference time for the same 512 × 384 photo on my laptop (Intel UHD Graphics, the card the browser uses), without the download and the first session setup:

**Inference time (512 × 384)**

| Model | WebGPU fp16 | WebGPU w16 | Processor w16 |
|---|---|---|---|
| CMFNet dehazing | 7.3 s | 11.5 s | 75.0 s |
| SRMNet denoising | 9.0 s | 14.1 s | 39.9 s |

On the same card, fp16 maths is about 1.6 times faster than w16, and the processor (one thread) is 4 to 10 times slower than fp16. That is why cards with `shader-f16` always get fp16, and the processor is only the last resort.

## Implementation details

### Fixed-size models: tiles, blended back together

SUNet is built on the Swin Transformer and takes a fixed 256 × 256 input. Phones also lack the memory to process a whole photo at once, so on phones every model works in tiles:

1. A 256 × 256 window sweeps the photo, moving 3/4 of a window (192 pixels) each step, so neighbouring tiles overlap.
2. Each tile goes through the model on its own.
3. The tiles are blended back with a weight that is 1 in the middle and falls towards 0 at the edges along a cosine curve.

Butting the tiles together leaves a visible grid at the seams, because near its edges the model cannot see the full context. The weighted blend lets each pixel take mostly the result from when it sat in the middle of a tile. [runTiled](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/restore.worker.ts)

### Memory: estimate first, and don't start what can't finish

A restoration model's memory grows with resolution. I measured each model's peak memory with ONNX Runtime on the processor, and it is almost a straight line in the pixel count:

$$
\text{peak (MB)} \approx a + b \times \text{megapixels}
$$

**Peak memory (fp32 maths)**

| Model | $a$ (MB) | $b$ (MB per megapixel) | 1024 × 768 |
|---|---|---|---|
| CMFNet | 118 | 2397 | about 2.0 GB |
| HWMNet | 514 | 2970 | about 2.8 GB |
| SRMNet | 280 | 4202 | about 3.6 GB |

That brings a hard limit with it: WebAssembly memory uses 32-bit addresses, so **4 GB at most**, however much memory the computer has. SRMNet at 1024 × 768 on the processor is already close.

So before a run starts, the AI Lab estimates how much memory it needs on the reader's device:

- **Processor**: anything above 4 GB is blocked, with a suggestion to lower the resolution or use a browser with WebGPU.
- **Integrated graphics**: graphics memory is system memory, so it counts towards RAM. fp16 needs about half of fp32.
- **Discrete graphics**: the card has its own memory, but browsers do not report VRAM, so the page shows the need without blocking.

System memory comes from `navigator.deviceMemory`, which only Chromium browsers provide, as a total rounded to a power of two, with nothing about what is free. I assume a tab can use about 60% of the total (40% on phones), and only disable the run button when the device is clearly short. When the browser gives no number, the page warns instead of blocking. [requirements.ts](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/requirements.ts) · [device.ts](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/device.ts)

### Stepping down after a crash

No estimate is right every time. Safari on the iPhone closes a tab outright when memory runs out, and the page never even gets an error. So before each run I write "running" to `localStorage` and clear it when the run ends. If the mark is still there when the page loads, the last run was cut off with the tab, and the page steps down a level by itself:

1. Every model runs in tiles, without fp16 maths.
2. If it crashes again, models run on the processor: slower, but much steadier.

`localStorage` lives outside the tab's process, so it survives the tab being closed. [guard.ts](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/guard.ts)

## Summary

- **WebGPU** lets a web page drive the graphics card with compute shaders. With ONNX Runtime Web, a model trained in PyTorch runs in the browser without writing a single shader.
- **fp16** halves the model files with practically no visible change in restoration results, but sums, averages and softmax must stay in fp32 or they overflow.
- Shipping **both fp16 and w16** copies covers every device: fp16 for cards with `shader-f16`, w16 for other cards and the processor.
- Browsers show neither VRAM nor free memory: estimate what can be estimated, and let the step down after a crash cover the rest.

To try it, open the [AI Lab](/ailab/) and pick a tool. The top of the page shows which graphics card your device is using.
