# 本地浏览器 PDF 编辑器：AI 可执行任务拆解

> 目标：构建一个纯前端网站，用户在浏览器中打开 PDF，完成旋转、裁剪、删除/排序页面、合并/拆分等编辑，并导出新 PDF。**所有处理在本地完成，文件不上传服务器。**

## 0. 给执行 AI 的总规则

1. 严格按任务编号顺序执行，每个任务完成后自测其“验收标准”，通过再进入下一个。
2. 每个任务只改动其“涉及文件”中列出的文件；需要新增文件时在任务说明中先声明。
3. 所有 PDF 数据只存在于浏览器内存（ArrayBuffer / Uint8Array），**禁止任何网络上传请求**（不得使用 fetch/XHR 发送用户文件，不接入统计或第三方上传服务）。
4. 使用 TypeScript，开启 `strict`。不要使用 `any`，除非有注释说明原因。
5. 每个阶段结束后运行 `npm run build` 与 `npm run lint`，必须零错误。
6. 遇到不确定的需求，选择最简单可行的实现，并在 `docs/DECISIONS.md` 记录一行决策。
7. 不要引入未在“技术选型”中列出的重型依赖。

## 1. 技术选型（固定，不要更换）

| 用途 | 选择 | 说明 |
| --- | --- | --- |
| 构建工具 | Vite + React 18 + TypeScript | 纯静态部署 |
| 样式 | Tailwind CSS | 快速搭建界面 |
| PDF 渲染（预览） | `pdfjs-dist` | 把页面渲染到 canvas，worker 方式加载 |
| PDF 编辑与导出 | `pdf-lib` | 旋转、裁剪、删除、重排、合并、拆分、保存 |
| 状态管理 | Zustand | 页面列表、选中项、撤销/重做 |
| 拖拽排序 | `@dnd-kit/core` + `@dnd-kit/sortable` | 缩略图排序 |
| 裁剪交互 | 自实现（canvas 叠加层 + 鼠标/触摸事件） | 不引入裁剪库 |
| 文件下载 | 原生 `Blob` + `URL.createObjectURL` | 无需库 |
| 测试 | Vitest + Playwright（可选） | 单元测试 + 端到端 |

## 2. 功能范围

**MVP（必做）**

- 打开本地 PDF（点击选择 + 拖拽上传）
- 页面缩略图列表与大图预览
- 旋转页面（单页/多选，90° 步进）
- 裁剪页面（框选区域，单页/批量应用）
- 删除页面、拖拽重排页面
- 撤销/重做
- 导出编辑后的 PDF

**增强（建议做）**

- 合并多个 PDF、按范围拆分导出
- 插入空白页
- 添加文字/图片水印、页码
- 导出选中页面
- 深色模式、中英文界面

**暂不做**：OCR、表单填写、PDF 加密/解密、云端存储、账号体系。

## 3. 目录结构

```
pdf-editor/
├─ index.html
├─ package.json
├─ vite.config.ts
├─ tsconfig.json
├─ docs/DECISIONS.md
├─ src/
│  ├─ main.tsx
│  ├─ App.tsx
│  ├─ types.ts                 # PageState、DocState 等类型
│  ├─ store/
│  │  └─ useDocStore.ts        # Zustand：文档、页面、选中、历史
│  ├─ lib/
│  │  ├─ pdfjs.ts              # pdf.js 初始化与渲染封装
│  │  ├─ pdfEdit.ts            # pdf-lib 编辑与导出逻辑
│  │  ├─ cropMath.ts           # 屏幕坐标 ⇄ PDF 坐标换算
│  │  └─ download.ts
│  ├─ components/
│  │  ├─ Toolbar.tsx
│  │  ├─ FileDropZone.tsx
│  │  ├─ ThumbnailList.tsx
│  │  ├─ PagePreview.tsx
│  │  ├─ CropOverlay.tsx
│  │  └─ ExportDialog.tsx
│  └─ workers/
│     └─ (可选) pdfWorker.ts   # 大文件导出放 Web Worker
└─ tests/
   ├─ cropMath.test.ts
   └─ pdfEdit.test.ts
```

## 4. 核心数据模型（先定义，全程遵守）

```ts
// src/types.ts
export interface PageState {
  id: string;              // 唯一 id（nanoid）
  sourceId: string;        // 来源文件 id（支持多文件合并）
  sourceIndex: number;     // 在来源 PDF 中的页码（0 起）
  rotation: 0 | 90 | 180 | 270;   // 相对原页面的附加旋转
  crop: null | {           // 以“页面原始未旋转坐标系”存储，单位 pt，原点左下
    x: number; y: number; width: number; height: number;
  };
  deleted: boolean;
}

export interface SourceFile {
  id: string;
  name: string;
  bytes: Uint8Array;       // 原始文件字节，只读
}
```

要点：**编辑只修改 `PageState` 描述，不立即改动原始字节；导出时统一用 pdf-lib 生成新文件。** 这样撤销/重做只需要保存 `PageState[]` 快照。

## 5. 任务清单

> 格式：任务 ID → 目标 → 涉及文件 → 具体步骤 → 验收标准 → 依赖

### 阶段 A：项目初始化

**A1 创建项目骨架**

- 目标：可运行的 Vite + React + TS + Tailwind 项目。
- 涉及文件：`package.json`、`vite.config.ts`、`tsconfig.json`、`index.html`、`src/main.tsx`、`src/App.tsx`
- 步骤：
  1. `npm create vite@latest pdf-editor -- --template react-ts`
  2. 安装依赖：`npm i pdf-lib pdfjs-dist zustand nanoid @dnd-kit/core @dnd-kit/sortable @dnd-kit/utilities`
  3. 安装并配置 Tailwind CSS。
  4. 配置 ESLint，启用 `strict`。
- 验收：`npm run dev` 页面正常显示；`npm run build` 通过。
- 依赖：无

**A2 页面布局框架**

- 目标：三栏布局：顶部工具栏、左侧缩略图列表、中间大图预览区。
- 涉及文件：`src/App.tsx`、`src/components/Toolbar.tsx`
- 验收：窗口缩放时布局不错乱；未打开文件时中间区域显示“拖入或选择 PDF”。
- 依赖：A1

**A3 隐私与安全头**

- 目标：确保页面不向外部发送数据。
- 涉及文件：`index.html`
- 步骤：添加 CSP meta：`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; worker-src 'self' blob:; connect-src 'self'`。
- 验收：浏览器控制台无 CSP 报错；Network 面板在使用过程中无外部请求。
- 依赖：A1

### 阶段 B：文件加载与预览

**B1 pdf.js 封装**

- 涉及文件：`src/lib/pdfjs.ts`
- 步骤：
  1. 用 Vite 的 `?url` 方式引入 `pdfjs-dist/build/pdf.worker.min.mjs`，设置 `GlobalWorkerOptions.workerSrc`。
  2. 导出 `loadDocument(bytes)`、`renderPageToCanvas(pdfDoc, pageIndex, canvas, scale, rotation)`。
  3. 渲染任务支持取消（切换页面时 cancel 上一次渲染）。
- 验收：给定示例 PDF 能渲染到 canvas，无 worker 报错。
- 依赖：A1

**B2 文件上传**

- 涉及文件：`src/components/FileDropZone.tsx`、`src/store/useDocStore.ts`、`src/types.ts`
- 步骤：
  1. 支持 `<input type="file" accept="application/pdf">` 与拖拽。
  2. 读取为 `ArrayBuffer`，复制一份 `Uint8Array` 存入 store（因为 pdf.js 会转移/占用 buffer，需 `slice()`）。
  3. 解析页数，生成初始 `PageState[]`。
  4. 非 PDF 文件或损坏文件给出友好错误提示；加密 PDF 提示“暂不支持加密文件”。
- 验收：打开 50 页 PDF 后页面列表正确；打开非 PDF 文件显示错误提示而不是崩溃。
- 依赖：A2、B1

**B3 缩略图列表（懒加载）**

- 涉及文件：`src/components/ThumbnailList.tsx`
- 步骤：用 IntersectionObserver 仅渲染可见缩略图（宽约 140px）；缩略图需体现当前旋转角度；点击选中并在中间预览。支持 Ctrl/Cmd 多选、Shift 连选。
- 验收：300 页 PDF 滚动流畅，内存不持续飙升。
- 依赖：B2

**B4 大图预览**

- 涉及文件：`src/components/PagePreview.tsx`
- 步骤：渲染选中页；支持缩放（适应宽度/适应页面/百分比）；考虑 `devicePixelRatio` 保持清晰。
- 验收：切换页面不闪烁；缩放后不模糊。
- 依赖：B3

### 阶段 C：状态管理与撤销重做

**C1 Store 设计**

- 涉及文件：`src/store/useDocStore.ts`
- 内容：`sources`、`pages: PageState[]`、`selectedIds`、`currentId`、`history: {past, future}`。
- Actions：`openFiles`、`rotateSelected(delta)`、`setCrop(ids, crop)`、`clearCrop(ids)`、`deleteSelected`、`reorder(from,to)`、`insertBlank`、`undo`、`redo`。
- 规则：每个会改变 `pages` 的 action 前先把当前 `pages` 深拷贝压入 `past`，清空 `future`；历史上限 100 步。
- 验收：单元测试覆盖 undo/redo 往返一致。
- 依赖：B2

**C2 快捷键**

- 涉及文件：`src/App.tsx`
- 绑定：`Ctrl/Cmd+Z` 撤销，`Ctrl/Cmd+Shift+Z` 或 `Ctrl+Y` 重做，`Delete` 删除，`R` 顺时针旋转，`Shift+R` 逆时针，`Ctrl/Cmd+A` 全选页面。
- 验收：输入框聚焦时快捷键不误触发。
- 依赖：C1

### 阶段 D：旋转

**D1 旋转交互**

- 涉及文件：`src/components/Toolbar.tsx`、`ThumbnailList.tsx`、`PagePreview.tsx`
- 步骤：工具栏提供“左转 90°”“右转 90°”“旋转 180°”按钮，作用于选中页；若无选中则作用于当前页；缩略图与预览实时体现旋转。
- 验收：连续旋转 4 次回到 0°；多选批量旋转正确。
- 依赖：B4、C1

**D2 导出时应用旋转**

- 涉及文件：`src/lib/pdfEdit.ts`
- 步骤：`page.setRotation(degrees((page.getRotation().angle + extra) % 360))`，**必须叠加原页面已有旋转，不能覆盖**。
- 验收：原本带 90° 旋转的 PDF 再旋转后导出，方向与预览一致。
- 依赖：D1（与阶段 H 一起验证）

### 阶段 E：裁剪

**E1 坐标换算工具（先写，带测试）**

- 涉及文件：`src/lib/cropMath.ts`、`tests/cropMath.test.ts`
- 要点：
  - PDF 坐标：原点左下，单位 pt，基于页面 **未旋转** 的 MediaBox/CropBox。
  - 屏幕坐标：原点左上，单位 px，基于 **已旋转** 后的渲染结果。
  - 提供 `screenRectToPdfRect(rect, pageWidth, pageHeight, rotation, scale)` 与反向函数，覆盖 0/90/180/270 四种旋转。
  - 页面自带 `/Rotate` 属性与用户附加旋转需合并计算。
  - 若页面 MediaBox 原点不为 (0,0)，需加上偏移。
- 验收：四种旋转下往返换算误差 < 0.01pt；单元测试全部通过。
- 依赖：B1

**E2 裁剪叠加层**

- 涉及文件：`src/components/CropOverlay.tsx`
- 步骤：
  1. 在预览画布上叠加半透明遮罩，用户拖拽生成矩形；
  2. 支持 8 个手柄调整大小、拖动整体移动、`Esc` 取消、`Enter` 确认；
  3. 提供预设比例（自由、A4、1:1、16:9）；
  4. 矩形限制在页面范围内；支持触摸事件。
- 验收：框选可精确调整；缩放预览后裁剪框位置仍对应同一区域。
- 依赖：E1、B4

**E3 应用与管理裁剪**

- 涉及文件：`src/store/useDocStore.ts`、`Toolbar.tsx`
- 功能：“应用到当前页”“应用到选中页”“应用到所有页”；“清除裁剪”。预览与缩略图应显示裁剪后的效果。
- 验收：对不同尺寸页面应用到所有页时，按各页比例换算（或提示用户选择按绝对 pt 值/按百分比）。
- 依赖：E2

**E4 导出时应用裁剪**

- 涉及文件：`src/lib/pdfEdit.ts`
- 步骤：`page.setCropBox(x, y, w, h)`；同时同步设置 `setMediaBox` 为同一区域，避免部分阅读器忽略 CropBox。
- 说明：此方式为“视觉裁剪”，被裁掉的内容仍留在文件中；界面需提示该点，并可提供选项“永久移除被裁剪内容”（可作为增强项，实现方式：将页面嵌入到新页面或栅格化）。
- 验收：在 Chrome、Adobe Reader、macOS 预览中打开导出文件，裁剪区域一致。
- 依赖：E3

### 阶段 F：页面管理

**F1 删除页面**：缩略图右键菜单与 `Delete` 键；标记 `deleted` 或直接移出数组（二选一，统一用移出并依赖历史撤销）。至少保留 1 页，否则提示。验收：删除后撤销可恢复。依赖：C1。

**F2 拖拽重排**：`ThumbnailList.tsx` 使用 dnd-kit 排序；多选拖动时整体移动。验收：拖动后导出顺序与界面一致。依赖：B3、C1。

**F3 插入空白页**：在当前页之后插入空白页（尺寸默认取前一页尺寸，可选 A4/Letter）。`PageState` 增加 `blank?: {width, height}` 字段，导出时用 `addPage`/`insertPage`。验收：空白页可参与旋转、重排与导出。依赖：F2。

### 阶段 G：多文件合并与拆分（增强）

**G1 合并**：支持再次拖入多个 PDF，追加到现有页面末尾（`sourceId` 区分来源）。验收：合并 3 个文件，导出页数与顺序正确，不同来源页面的旋转/裁剪互不影响。依赖：F2。

**G2 拆分导出**：导出对话框支持“全部 / 仅选中页 / 页码范围（如 1-3,5,8-10）/ 每 N 页拆为一个文件”。多文件导出打包为 ZIP（可引入 `fflate`，体积小）。验收：页码范围解析有单元测试，非法输入有提示。依赖：H2。

### 阶段 H：导出

**H1 构建导出函数**

- 涉及文件：`src/lib/pdfEdit.ts`、`tests/pdfEdit.test.ts`
- 签名：`exportPdf(sources: SourceFile[], pages: PageState[], opts?): Promise<Uint8Array>`
- 步骤：
  1. `PDFDocument.create()` 新建输出文档；
  2. 对每个 `sourceId` 只 `PDFDocument.load` 一次（`ignoreEncryption: false`），缓存；
  3. 按 `pages` 顺序用 `copyPages` 复制并 `addPage`；
  4. 逐页应用旋转与裁剪（见 D2、E4）；
  5. 复制文档元数据（可选），`save()` 返回字节。
- 验收：单测中构造 3 页 PDF，做“旋转第 2 页、裁剪第 3 页、删除第 1 页”，导出后重新加载，页数为 2，属性符合预期。
- 依赖：D2、E4、F1

**H2 导出界面与下载**

- 涉及文件：`src/components/ExportDialog.tsx`、`src/lib/download.ts`
- 功能：文件名输入（默认 `原名_edited.pdf`）、导出范围选项、进度条、完成后触发下载并 `URL.revokeObjectURL`。
- 验收：点击导出后浏览器下载文件；导出过程中按钮禁用并显示进度；失败时显示错误信息。
- 依赖：H1

**H3 大文件处理**

- 涉及文件：`src/workers/pdfWorker.ts`
- 步骤：将导出逻辑放入 Web Worker，通过 `postMessage` 传输 `Uint8Array`（使用 transferable）；主线程保持可交互。
- 验收：200MB 级别文件导出时界面不卡死（允许耗时较长）。
- 依赖：H1

### 阶段 I：体验与健壮性

- **I1 离开确认**：有未导出的修改时，`beforeunload` 提示。
- **I2 错误边界**：全局 ErrorBoundary；pdf.js/pdf-lib 异常统一转换为用户可读提示。
- **I3 加载状态**：打开大文件显示进度/骨架屏。
- **I4 响应式与触摸**：在平板上可用；手机上至少可完成旋转与导出。
- **I5 无障碍**：按钮有 `aria-label`，可键盘操作，颜色对比度达标。
- **I6 国际化**：简单字典实现中/英切换（默认跟随浏览器语言）。
- **I7 PWA（可选）**：添加 Service Worker 缓存静态资源，实现离线使用。

### 阶段 J：测试与发布

**J1 单元测试**：`cropMath`、页码范围解析、`exportPdf`、store 的 undo/redo。要求 `npm test` 全部通过。

**J2 端到端测试（可选）**：Playwright 脚本：上传示例 PDF → 旋转第 1 页 → 裁剪第 2 页 → 删除第 3 页 → 导出 → 校验下载文件页数。

**J3 兼容性手动检查**：Chrome、Edge、Firefox、Safari 最新版；用不同类型 PDF（扫描件、带中文字体、带旋转属性、大页面）各测一次。

**J4 构建与部署**：`npm run build` 生成 `dist/`，可部署到任意静态托管（GitHub Pages、Netlify、Cloudflare Pages），也可直接用 `npx serve dist` 本地运行。`README.md` 写明“所有处理均在本地浏览器完成”。

## 6. 执行顺序与里程碑

| 里程碑 | 包含任务 | 完成标志 |
| --- | --- | --- |
| M1 能看 | A1–A3、B1–B4 | 可打开 PDF 并浏览所有页面 |
| M2 能转能导 | C1–C2、D1–D2、H1–H2 | 旋转后可导出正确 PDF |
| M3 能裁 | E1–E4 | 裁剪后导出在多种阅读器中一致 |
| M4 能管 | F1–F3 | 删除、重排、插入空白页可用 |
| M5 完整 | G1–G2、H3、I1–I7 | 合并/拆分、大文件、体验完善 |
| M6 发布 | J1–J4 | 测试通过，可部署 |

## 7. 常见坑（执行 AI 必读）

1. **ArrayBuffer 被 detach**：把同一个 buffer 传给 pdf.js 后可能不可再用，始终保存一份副本（`bytes.slice()`）。
2. **旋转叠加**：PDF 页面本身可能带 `/Rotate`，导出时必须在原角度基础上累加。
3. **裁剪坐标系**：PDF 原点在左下、屏幕原点在左上；页面旋转后两套坐标需要换算，务必先完成 E1 并测试。
4. **MediaBox 偏移**：部分 PDF 的 MediaBox 不从 (0,0) 开始，换算需加偏移。
5. **只设 CropBox 不够稳妥**：部分阅读器优先看 MediaBox，建议同步设置。
6. **内存**：缩略图用较小 scale 渲染，渲染完成后释放 canvas；不可见缩略图及时回收。
7. **pdf.js worker 路径**：Vite 构建后 worker 路径易出错，使用 `?url` 导入并在 build 后实测。
8. **中文字体**：只做页面级编辑时无需处理字体；若后续加文字水印，需要嵌入 `@pdf-lib/fontkit` 与中文字体文件（体积较大，按需懒加载）。
9. **加密 PDF**：`PDFDocument.load` 对加密文件会报错，需捕获并提示。
10. **不要把用户文件写入 localStorage 或上传到任何服务器。**

## 8. 最终验收清单

- [ ] 打开 PDF、预览、缩略图均正常
- [ ] 旋转（单页/批量）导出后方向正确
- [ ] 裁剪（单页/批量）导出后区域正确，多阅读器一致
- [ ] 删除、重排、插入空白页导出顺序正确
- [ ] 撤销/重做可靠
- [ ] 导出文件可被 Chrome / Adobe Reader / macOS 预览打开
- [ ] 全程无外部网络请求（DevTools Network 验证）
- [ ] `npm run build`、`npm run lint`、`npm test` 全部通过
- [ ] README 说明使用方法与隐私承诺
