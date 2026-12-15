# PDF 工坊

PDF 工坊是一个运行在本地浏览器中的页面级 PDF 编辑器。所有 PDF 处理均在本地浏览器完成，原始文件和编辑结果保留在内存中，直到用户下载导出文件。网站无需账号，也不会把 PDF 发送到服务器。

## 本地运行

需要 Node.js（推荐 22 LTS）和 npm。

```powershell
npm ci
npm run dev -- --host 127.0.0.1
```

打开终端显示的地址。点击「打开文件」或拖入 PDF。打开文档后，可以继续添加 PDF，并选择插入到当前页之前、之后或文档末尾。点击预览栏的文件数量，可以查看各文件的页数、跳转、移动或移除整份文件。点击缩略图选页，按 Ctrl（macOS 为 Cmd）或 Shift 可多选，拖动缩略图右上方的手柄调整顺序。

工具栏提供旋转、裁剪、删除、插入空白页和撤销／重做。裁剪时可用鼠标或触摸调整八个手柄，选择预设比例和应用范围。裁剪框外的内容仍保留在导出的 PDF 中。「合并 PDF」按工作区顺序合并全部页面。「拆分 PDF」支持固定页数或多个自定义页码组，多份 PDF 会打包成 ZIP。「清空工作区」会移除已导入的文件和编辑历史，保留本机原始 PDF。

「图片合成 PDF」可把多张 JPG、PNG、WebP、GIF、BMP 或 AVIF 按顺序合成一份 PDF。图片默认按添加顺序排列，可在列表中拖动、点上下按钮调整，或对单张图片设置缩放、旋转和适应方式（完整显示／铺满／原始大小）。页面可选 A4、Letter、A3、按图片原始尺寸或自定义宽高，并可设置方向、页边距和默认适应方式。每张图片都会显示按当前设置生成的页面预览。可一键下载 PDF，也可「加入工作区」继续与其他 PDF 一起编辑或合并。把图片直接拖到首页也会打开这个对话框。

### 移除 PDF 密码

在工作区操作栏点击「移除 PDF 密码」并选择文件。

- 如果打开 PDF 时会提示输入密码，请填写正确的密码。如果手头没有密码，可以向文件提供者索取无密码副本。
- 如果 PDF 可以直接打开，但限制了复制、打印或编辑，可将密码留空。

点击「下载无密码 PDF」保存副本，也可以把副本重新打开继续编辑。解密在本地浏览器完成，原文件会保留。

## 构建与验证

```powershell
npm run build
npm run lint
npm test
npx playwright install chromium
npm run test:e2e
```

`npm test` 是单元测试（Vitest），只验证纯函数和数据逻辑；`npm run test:e2e` 是端到端测试（Playwright），会启动真实浏览器，模拟点击、拖拽、下载等完整用户操作，覆盖从打开页面到导出 PDF 的全流程。若在 Windows 下 Playwright 自带 Chromium 下载失败，可改用本机已安装的 Chrome：

```powershell
$env:PDF_TEST_BROWSER = "chrome"
npm run test:e2e
```

`dist/` 可部署到静态 HTTP 服务器。运行 `npm run preview -- --host 127.0.0.1` 可在本机查看生产构建。CMap、标准字体和 WebAssembly 等渲染资源会随构建一起提供。可在页面上双击横排文字直接修改，点击别处或按 Enter 保存，按 Esc 取消。工具栏「编辑文字」还可设置颜色。「编辑文字」优先在原文字对象中替换横排文字，保留原字体、字号、颜色和可搜索性。原字体缺字、空间不足或复杂排版无法直接替换时，使用采样原底色和文字颜色的图像替换。复杂排版的原文仍可能被搜索或复制。扫描图片需要先进行 OCR。编辑器暂不支持 OCR 或表单填写。加密 PDF 可先移除密码再打开编辑。

## 部署到 GitHub Pages

首次部署时，在 [Settings → Pages](https://github.com/lantianjialiang/mypdf/settings/pages) 的 **Build and deployment** 下，将 **Source** 设置为 **GitHub Actions**。

把要发布的改动提交到本地 `main` 后，在项目根目录运行下面的命令。

```powershell
npm run deploy:pages
```

脚本会把本地 `main` 推送到 `origin/main`。[Deploy to GitHub Pages](https://github.com/lantianjialiang/mypdf/actions/workflows/pages.yml) 工作流会运行代码检查、单元测试和构建，成功后发布 `dist/`。

如果 Git 显示 `Everything up-to-date`，可在同一个 Actions 页面点击 **Run workflow**，选择 `main` 后运行。部署成功后可从工作流运行记录打开站点。
