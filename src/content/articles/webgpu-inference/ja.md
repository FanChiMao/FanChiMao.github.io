---
title: 'ブラウザで画像復元モデルを動かす：WebGPU、fp16 量子化と実装'
description: 'AI ラボのモデルはすべてあなたの端末上で動き、写真がサーバーに送られることはありません。WebGPU とは何か、PyTorch モデルを ONNX に変換して fp16 に量子化する方法、そして実装中に出会ったオーバーフロー、メモリの上限、端末ごとの違いを紹介します。'
date: '2026-12-17'
topic: 'on-device'
lab: 'denoise'
tags: ['WebGPU', '量子化', 'ONNX Runtime', '実装メモ']
cover: ./images/cover.png
coverAlt: '処理の流れ：PyTorch の重みを ONNX fp32 に書き出し、fp16 と w16 の 2 つに変換して、Web Worker 内の ONNX Runtime Web が WebGPU（GPU）または WebAssembly（CPU）で実行する'
links:
  code: 'https://github.com/FanChiMao/FanChiMao.github.io'
---

[AI ラボ](/ja/ailab/)の低照度補正、霞除去、ノイズ除去などのツールは、どれも読者のブラウザの中でモデルを実行しています。写真が端末の外に出ることはなく、サイト自体も GitHub Pages 上の静的ファイルだけで、推論サーバーはありません。この記事では、その裏にある 3 つのこと、つまり **WebGPU** とは何か、**量子化**でモデルを Web に載せられる大きさまで縮める方法、そして実際に作ってみて出会った問題をまとめます。

## なぜブラウザで動かすのか

モデルをサーバーに置くのがいちばん簡単ですが、欠点が 3 つあります。写真をアップロードする必要があり、読者はプライバシーを気にします。GPU サーバーを常に動かしておくのは、個人サイトには高すぎます。アクセスが増えれば順番待ちになります。

ブラウザで動かすと、これがすべて逆になります。計算には読者自身のハードウェアを使い、サイトはモデルファイルを配るだけです。その代わり、さまざまな端末に対応しなければなりません。独立 GPU を積んだデスクトップ、内蔵 GPU だけのノート PC、メモリの少ないスマートフォンなどです。モデルも小さくはなく、fp32 版は 66 MB（CMFNet）から 389 MB（SUNet）まであります。しかも画像復元はフル解像度で大量の畳み込みを行うので、分類モデルよりはるかに重い処理です。

## WebGPU とは

WebGPU 以前、Web ページが GPU を使う方法は **WebGL** しかありませんでした。WebGL は描画用の API（OpenGL ES が元）なので、ニューラルネットワークに使うには、データをテクスチャに見せかけ、描画の流れで結果を計算するしかありません。動きはしますが、無理があり無駄も多いやり方です。

**WebGPU** は W3C が策定した新しい API で、Vulkan、Metal、Direct3D 12 を参考に設計されています。最大の違いは**コンピュートシェーダー**があることです。メモリの塊（storage buffer）をそのまま GPU に渡し、WGSL で書いたプログラムで並列に処理できます。畳み込み、行列積、総和など、ニューラルネットワークの各演算はそれぞれコンピュートシェーダーとして書けます。Chrome と Edge はバージョン 113 から対応し、その後 Android 版 Chrome、Safari 26、Windows 版 Firefox も続きました。

Web ページは WebGPU に **adapter**（1 枚の GPU を表す）を要求し、そこからいくつかの情報を得られます。

- **対応機能**：いちばん重要なのは `shader-f16` で、GPU が 16 ビット浮動小数点で直接計算できることを示します。
- **各種の上限**：たとえば 1 つの buffer の最大サイズ（`maxBufferSize`）。私のノート PC の Intel UHD Graphics では 2 GB で、それを超えるテンソルは置けません。
- **ベンダーとアーキテクチャ**：たとえば `intel`、`gen-12lp`。

一方で、GPU のメモリ（VRAM）がどれだけあるか、今どれだけ空いているかは、Web ページからは**見えません**。また「高性能」な GPU を要求すること（`powerPreference: 'high-performance'`）はできますが、Windows ではこの要求は無視されます。私のノート PC には RTX 4060 Laptop と Intel UHD の両方がありますが、どう要求してもブラウザに渡されるのは Intel です。Windows でブラウザがどの GPU を使うかは、「設定 > システム > ディスプレイ > グラフィックス」で決まります。

## 実行エンジン：ONNX Runtime Web

シェーダーは自分では書かず、Microsoft の **ONNX Runtime Web** に任せています。流れは次のとおりです。

1. `torch.onnx.export` で PyTorch モデルを **ONNX**（opset 17）に書き出します。高さと幅を可変にしておけば、1 つのモデルでどんなサイズの写真も扱えます。
2. ページで ONNX Runtime Web を読み込み、**実行プロバイダー**（execution provider）を選びます。WebGPU があれば `webgpu`、なければ `wasm`、つまり CPU 上の WebAssembly で実行します。

![学習済みの PyTorch の重みからブラウザまで：ONNX fp32 に書き出し、fp16 と w16 の 2 つに変換し、ONNX Runtime Web が WebGPU または WebAssembly で実行する](./images/pipeline.png)

*AI ラボのモデルの流れ。*

実装上の選択をいくつか挙げます。

- **Web Worker の中で実行**：推論はバックグラウンドのスレッドで行うので、CPU にフォールバックして 1 回に数十秒かかっても、ページは固まりません。
- **モデルは Cache Storage に保存**：最初にダウンロードしたあとはブラウザに残り、次に開いたときに再ダウンロードは不要です。ファイル名にはバージョンが入っていて（たとえば `srmnet-real-v1-fp16.onnx`）、新しいバージョンを保存すると古いものは自動で削除されます。
- **WebAssembly は 1 スレッド**：マルチスレッドには `SharedArrayBuffer` が必要で、そのためにはサイトが特定のセキュリティヘッダー（COOP、COEP）を返す必要がありますが、GitHub Pages では設定できません。 [runtime.ts](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/runtime.ts) · [restore.worker.ts](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/restore.worker.ts)

## 量子化の基本

**量子化**とは、モデル内の数値を少ないビット数で表すことです。学習には通常 32 ビット浮動小数点（fp32）を使い、重み 1 つが 4 バイトです。ビット数を減らせば、ファイルが小さくなり、ダウンロードが速くなり、計算中に動かすデータも減ります。

浮動小数点数は、符号、指数（範囲を決める）、仮数（精度を決める）の 3 つでできています。よく使われる形式は次のとおりです。

**よく使われる数値形式**

| 形式 | ビット（符号 / 指数 / 仮数） | 最大値 | 1 付近の間隔 |
|---|---|---|---|
| fp32 | 1 / 8 / 23 | 約 $3.4 \times 10^{38}$ | $1.2 \times 10^{-7}$ |
| fp16 | 1 / 5 / 10 | 65504 | $9.8 \times 10^{-4}$ |
| bf16 | 1 / 8 / 7 | 約 $3.4 \times 10^{38}$ | $7.8 \times 10^{-3}$ |
| int8 | 8 ビット整数 | 127 | scale による |

**fp16** の精度は 10 進数でおよそ 3 桁です。画像の画素値は最終的に 8 ビットで保存され、隣り合う階調の差は $1/255 \approx 0.0039$ で、fp16 の 1 付近の間隔の 4 倍あります。出力に関しては fp16 の精度で十分です。本当の弱点は**範囲**で、最大でも 65504 までしか表せません。

**int8** はさらに進めて、8 ビット整数にスケール $s$ とゼロ点 $z$ を組み合わせて表します。

$$
q = \mathrm{round}\!\left(\frac{x}{s}\right) + z, \qquad x \approx s\,(q - z)
$$

モデルはさらに半分（fp32 の 1/4）になりますが、層ごとにキャリブレーション用データで $s$ と $z$ を決める必要があります。分類モデルは最後のクラスさえ合っていればよいので int8 に向いています。一方、画像復元の出力は画素の一つひとつで、誤差がそのまま画面上の色むらやノイズになります。WebGPU での int8 演算の対応もまだ十分ではないため、AI ラボは **fp16** を選びました。ファイルは半分になり、結果はほとんど変わりません。

**fp32 と fp16 のモデルサイズ**

| モデル | fp32 | fp16 |
|---|---|---|
| CMFNet | 65.9 MB | 33.1 MB |
| SRMNet | 143.6 MB | 72.1 MB |
| HWMNet | 254.1 MB | 127.3 MB |
| SUNet | 388.9 MB | 195.3 MB |

## 2 つのモデル：fp16 と w16

モデルはどれも 2 通りに書き出し、実行時に端末に合わせて選びます。

### fp16：計算も fp16

`onnxconverter_common` でモデル全体を fp16 に変換します。入力と出力は、ページで扱いやすいように fp32 のままにします。

```python
from onnxconverter_common import float16

keep32 = ['GlobalAveragePool', 'ReduceMean', 'ReduceMax', 'ReduceSum', 'Softmax']
m16 = float16.convert_float_to_float16(
    onnx.load('srmnet.onnx'), keep_io_types=True,
    op_block_list=float16.DEFAULT_OP_BLOCK_LIST + keep32)
```

要点は `keep32` で、**総和を取る演算は fp32 に残します**。私のモデルには、まず特徴マップ全体の平均を取るアテンションモジュールが多く、SRMNet の SKFF もその一つです。平均を取るにはまず総和が必要で、512 × 384 の特徴マップには 196,608 個の値があります。各値が 0.5 でも総和は 98,304 になり、fp16 の上限 65504 を超えて無限大（inf）になり、出力全体が壊れます。精度の面でも総和は崩れます。fp16 では 2048 + 1 は 2048 のままで、足した小さな値はまるごと消えてしまいます。

この問題は PyTorch では気づきにくいものです。GPU 上の fp16 の総和は、内部では fp32 で累積されることが多いからです。WebGPU で実際の写真を流して初めて、出力全体が壊れていることに気づきます。

### w16：重みは fp16、計算は fp32

すべての GPU が `shader-f16` に対応しているわけではなく、CPU 上の WebAssembly にも高速な fp16 演算はありません。そこで 2 つ目のモデルは**重み**だけを fp16 で保存し、グラフの先頭に `Cast` ノードを置いて fp32 に戻し、計算はすべて fp32 で行います。

```python
for init in model.graph.initializer:
    arr = numpy_helper.to_array(init)
    if arr.dtype == np.float32 and arr.size > 16:
        half = init.name + '__f16'
        inits.append(numpy_helper.from_array(arr.astype(np.float16), half))
        casts.append(helper.make_node('Cast', [half], [init.name], to=TensorProto.FLOAT))
```

ダウンロードサイズは fp16 版と同じく半分で、計算の精度は元の fp32 と同じです。

### 精度はどれだけ落ちるか

書き出しスクリプトは、それぞれのモデルの結果を PyTorch と比べます。512 × 384 の写真で 2 種類の差を測りました。w16 と fp32 の差は、重みを fp16 で保存したことだけによるものです。fp16 と w16 の差は、WebGPU 上で計算まで fp16 にしたことによるものです。

**出力の差（PSNR、高いほど近い。8 ビット画像では 50 dB を超えるとほぼ見分けがつかない）**

| モデル | w16 対 fp32（CPU） | fp16 対 w16（WebGPU） |
|---|---|---|
| CMFNet 霞除去 | 72.6 dB | 60.0 dB |
| SRMNet ノイズ除去 | 105.0 dB | 76.0 dB |

w16 と fp32 の出力の差は、最大でも 1 階調の半分に届きません（CMFNet で 0.38 階調）。画像として保存すれば、ほぼすべての画素が同じになります。計算まで fp16 にすると差は少し大きくなります（60 〜 76 dB）が、それでも目で見分けられる水準よりずっと小さな差です。

### 実行時の選び方

```ts
const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
const backend = adapter
  ? { ep: 'webgpu', f16: adapter.features.has('shader-f16') }
  : { ep: 'wasm', f16: false };
const url = backend.ep === 'webgpu' && backend.f16 ? models.fp16 : models.w16;
```

WebGPU には出てくるのに、ONNX Runtime がその上でモデルを作れない GPU もあります。その場合は w16 を CPU で実行するので、読者は遅いと感じるだけで、エラーを見ることはありません。 [openSession](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/runtime.ts)

## 速度

同じ 512 × 384 の写真を、私のノート PC（Intel UHD Graphics、ブラウザが使うのは内蔵 GPU）で推論した時間です。ダウンロードと初回のモデル作成の時間は含みません。

**推論時間（512 × 384）**

| モデル | WebGPU fp16 | WebGPU w16 | CPU w16 |
|---|---|---|---|
| CMFNet 霞除去 | 7.3 s | 11.5 s | 75.0 s |
| SRMNet ノイズ除去 | 9.0 s | 14.1 s | 39.9 s |

同じ GPU では、fp16 の計算は w16 より約 1.6 倍速く、CPU（1 スレッド）にすると fp16 より 4 〜 10 倍遅くなります。そのため `shader-f16` に対応した GPU では常に fp16 を使い、CPU は最後の手段にとどめています。

## 実装の詳細

### 入力サイズが固定のモデル：タイルに分けてつなぎ直す

SUNet は Swin Transformer を使っていて、入力は 256 × 256 に固定です。スマートフォンも写真全体を一度に処理するだけのメモリがないので、スマートフォンではすべてのモデルをタイルに分けて処理します。

1. 256 × 256 の窓を、1 回に窓の 3/4（192 画素）ずつずらしながら写真全体を走査します。隣り合うタイルは重なります。
2. タイルを 1 枚ずつモデルに通します。
3. 中央が 1 で、端に向かってコサイン曲線で 0 近くまで下がる重みを使い、重なった部分を加重平均でつなぎ直します。

タイルをそのまま並べると、継ぎ目に格子がはっきり見えます。端の近くではモデルが周囲の文脈を十分に見られないからです。加重平均にすると、各画素は主に「タイルの中央にあったとき」の結果を使うことになります。 [runTiled](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/restore.worker.ts)

### メモリ：先に見積もり、足りなければ実行させない

画像復元モデルのメモリ使用量は解像度とともに増えます。ONNX Runtime を使って CPU 上で各モデルのピークメモリを実測したところ、画素数に対してほぼ直線になりました。

$$
\text{ピーク (MB)} \approx a + b \times \text{メガピクセル}
$$

**ピークメモリ（fp32 計算）**

| モデル | $a$（MB） | $b$（MB / メガピクセル） | 1024 × 768 |
|---|---|---|---|
| CMFNet | 118 | 2397 | 約 2.0 GB |
| HWMNet | 514 | 2970 | 約 2.8 GB |
| SRMNet | 280 | 4202 | 約 3.6 GB |

ここで現実的な制限が出てきます。WebAssembly のメモリは 32 ビットのアドレスなので、コンピューターにどれだけメモリがあっても**最大 4 GB** です。SRMNet を 1024 × 768 で CPU 実行すると、すでにこの上限に迫ります。

そこで AI ラボは、実行ボタンを押す前に、読者の端末で今回どれくらいのメモリが必要かを見積もります。

- **CPU で実行**：4 GB を超える場合は必ず止め、解像度を下げるか WebGPU 対応のブラウザを使うよう提案します。
- **内蔵 GPU**：グラフィックスメモリはシステムメモリそのものなので、RAM に含めて計算します。fp16 なら fp32 のおよそ半分で済みます。
- **独立 GPU**：GPU 自身のメモリを使いますが、ブラウザは VRAM の大きさを教えてくれないので、必要量を表示するだけで止めません。

システムメモリは `navigator.deviceMemory` から得ます。これは Chromium 系のブラウザだけが提供し、2 のべき乗に丸めた総量で、「今どれだけ空いているか」は分かりません。1 つのタブが使えるのは総量の約 60%（スマートフォンは 40%）と仮定し、足りないことが確実なときだけ実行ボタンを無効にします。ブラウザが数値を出さない場合は、注意を出すだけで止めません。 [requirements.ts](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/requirements.ts) · [device.ts](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/device.ts)

### クラッシュ後の自動ダウングレード

見積もりが毎回当たるとは限りません。iPhone の Safari はメモリが足りなくなるとタブをそのまま閉じてしまい、ページはエラーすら受け取れません。そこで実行を始める前に `localStorage` に「実行中」と書き込み、終わったら消します。次にページを読み込んだときにこの印が残っていれば、前回の実行中にタブが閉じられたということなので、ページは自動で 1 段階下げます。

1. すべてのモデルをタイルで実行し、fp16 の計算も使わない。
2. それでもまたクラッシュしたら、CPU で実行する。遅くなりますが、ずっと安定します。

`localStorage` はタブのプロセスの外にあるので、タブが閉じられても残ります。 [guard.ts](https://github.com/FanChiMao/FanChiMao.github.io/blob/main/src/lib/lab/guard.ts)

## まとめ

- **WebGPU** は、Web ページがコンピュートシェーダーで GPU を直接動かせるようにします。ONNX Runtime Web と組み合わせれば、シェーダーを 1 行も書かずに、PyTorch で学習したモデルをブラウザで動かせます。
- **fp16** でモデルファイルは半分になり、画像復元の結果はほとんど変わりません。ただし総和、平均、softmax は fp32 に残さないとオーバーフローします。
- **fp16 と w16 の 2 つ**のモデルを用意し、`shader-f16` に対応した GPU では fp16、それ以外の GPU と CPU では w16 を使います。
- ブラウザからは VRAM も空きメモリも見えません。見積もれるところは見積もり、見積もりきれない分はクラッシュ後の自動ダウングレードで補います。

実際に試すには、[AI ラボ](/ja/ailab/)でツールを選んでください。ページ上部に、あなたの端末が使っている GPU が表示されます。
