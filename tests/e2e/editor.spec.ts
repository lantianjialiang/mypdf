import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';
import { degrees, PDFDict, PDFDocument, PDFName, rgb, StandardFonts } from 'pdf-lib';
import { unzipSync } from 'fflate';

/** 生成一张纯色 PNG，用于图片合成测试。 */
function png(width: number, height: number, color: [number, number, number]) {
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      raw[row + 1 + x * 3] = color[0];
      raw[row + 2 + x * 3] = color[1];
      raw[row + 3 + x * 3] = color[2];
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function sample() {
  const pdf = await PDFDocument.create();
  const first = pdf.addPage([300, 500]);
  first.drawRectangle({ x: 0, y: 0, width: 300, height: 500, color: rgb(.9, .1, .1) });
  first.setRotation(degrees(90));
  const second = pdf.addPage([400, 600]);
  second.setMediaBox(10, 15, 400, 600);
  second.drawRectangle({ x: 10, y: 15, width: 400, height: 600, color: rgb(.1, .3, .85) });
  pdf.addPage([200, 250]);
  return { name: 'sample.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) };
}

test('removes PDF encryption locally and opens the downloaded copy', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '移除 PDF 密码' }).click();
  const dialog = page.getByRole('dialog', { name: '移除 PDF 密码' });
  const file = dialog.getByLabel('PDF 文件');
  const password = dialog.getByLabel('PDF 密码', { exact: true });
  const submit = dialog.getByRole('button', { name: '下载无密码 PDF' });

  await file.setInputFiles(await sample());
  await submit.click();
  await expect(dialog.getByRole('alert')).toContainText('此 PDF 未加密');

  await file.setInputFiles('tests/e2e/fixtures/password-protected.pdf');
  await submit.click();
  await expect(dialog.getByRole('alert')).toHaveText('请输入此 PDF 的密码。');
  await password.fill('wrong-password');
  await submit.click();
  await expect(dialog.getByRole('alert')).toHaveText('PDF 密码不正确。');

  await password.fill('fixture-password');
  const downloaded = page.waitForEvent('download');
  await submit.click();
  const result = await downloaded;
  expect(result.suggestedFilename()).toBe('password-protected-无密码.pdf');
  const bytes = await readFile((await result.path())!);
  const pdf = await PDFDocument.load(bytes);
  expect(pdf.getTitle()).toBe('Encrypted fixture');
  expect(pdf.getPages().map((pdfPage) => pdfPage.getSize())).toEqual([{ width: 320, height: 480 }]);

  await page.getByLabel('选择本地 PDF 或图片').setInputFiles({
    name: result.suggestedFilename(), mimeType: 'application/pdf', buffer: bytes,
  });
  await expect(page.getByRole('button', { name: '第 1 页', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '编辑文字', exact: true }).click();
  await expect(page.getByRole('button', { name: '替换文字：PDF password removal fixture' })).toBeVisible();
});

test('opens, edits, reorders and downloads a PDF locally', async ({ page }) => {
  const external: string[] = [];
  const errors: string[] = [];
  page.on('request', (request) => {
    if (!request.url().startsWith('http://127.0.0.1:4173/') && !request.url().startsWith('blob:')) external.push(request.url());
  });
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '打开 PDF 开始编辑' })).toBeVisible();
  await page.locator('input[type=file]').setInputFiles(await sample());
  const pixel = (channel: number) => page.locator('.paper canvas').evaluate(
    (canvas: HTMLCanvasElement, index) => canvas.getContext('2d')!.getImageData(15, 15, 1, 1).data[index], channel);
  await expect.poll(() => pixel(2)).toBeLessThan(40);
  await page.getByRole('button', { name: '右转' }).click();
  await page.getByRole('button', { name: '第 2 页', exact: true }).click();
  await page.getByRole('button', { name: '裁剪', exact: true }).click();
  await page.getByRole('button', { name: '应用裁剪' }).click();
  await expect.poll(() => pixel(2)).toBeGreaterThan(200);
  await page.getByRole('button', { name: '第 3 页', exact: true }).click();
  await page.keyboard.press('Delete');
  await expect(page.getByRole('button', { name: '第 3 页', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '撤销' }).click();
  await expect(page.getByRole('button', { name: '第 3 页', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '重做' }).click();

  const grip = await page.getByRole('button', { name: '拖动第 2 页排序' }).boundingBox();
  const target = await page.getByRole('button', { name: '第 1 页', exact: true }).boundingBox();
  if (!grip || !target) throw new Error('Missing drag targets');
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator('.pagination')).toHaveText('1 / 2');
  // dnd-kit suppresses the click for 50 ms following a pointer drop.
  await expect(async () => {
    const dialog = page.getByRole('dialog', { name: '导出 PDF' });
    if (!(await dialog.isVisible())) await page.getByRole('button', { name: '导出 PDF', exact: true }).click();
    expect(await dialog.isVisible()).toBe(true);
  }).toPass({ timeout: 3000 });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载文件' }).click();
  const result = await download;
  expect(result.suggestedFilename()).toBe('sample_edited.pdf');
  const pdf = await PDFDocument.load(await readFile((await result.path())!));
  expect(pdf.getPageCount()).toBe(2);
  expect(pdf.getPage(0).getRotation().angle).toBe(0);
  const crop = pdf.getPage(0).getCropBox();
  expect(crop.x).toBeCloseTo(50);
  expect(crop.y).toBeCloseTo(75);
  expect(crop.width).toBeCloseTo(320);
  expect(crop.height).toBeCloseTo(480);
  expect(pdf.getPage(1).getRotation().angle).toBe(180);
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test('works on a phone viewport and splits merged files into a ZIP', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles([await sample(), { ...await sample(), name: 'second.pdf' }]);
  await expect(page.getByRole('button', { name: '第 6 页', exact: true })).toBeAttached();
  await page.getByRole('button', { name: '右转' }).click();
  await page.getByRole('button', { name: '空白页' }).click();
  await page.getByRole('button', { name: '插入页面' }).click();
  await expect(page.getByRole('button', { name: '第 7 页', exact: true })).toBeAttached();
  await page.getByRole('button', { name: '导出 PDF' }).click();
  await page.getByLabel('导出范围').selectOption('split');
  await page.getByLabel('每份页数').fill('3');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载文件' }).click();
  const result = await download;
  expect(result.suggestedFilename()).toBe('sample_edited.zip');
  const contents = unzipSync(await readFile((await result.path())!));
  const pdfs = await Promise.all(Object.values(contents).map((bytes) => PDFDocument.load(bytes)));
  expect(pdfs.map((pdf) => pdf.getPageCount())).toEqual([3, 3, 1]);
  expect(pdfs[0].getPage(0).getRotation().angle).toBe(180);
});

test('handles a dropped file and rejects invalid input without replacing the document', async ({ page }) => {
  await page.goto('/');
  const payload = await sample();
  const files = await page.evaluateHandle((parts) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(parts.bytes)], parts.name, { type: parts.type }));
    return transfer;
  }, { bytes: [...payload.buffer], name: payload.name, type: payload.mimeType });
  await page.locator('.welcome').dispatchEvent('drop', { dataTransfer: files });
  await expect(page.getByRole('button', { name: '第 3 页', exact: true })).toBeVisible();

  await page.locator('input[type=file]').setInputFiles({
    name: 'invalid.pdf', mimeType: 'application/pdf', buffer: Buffer.from('invalid PDF'),
  });
  await page.getByRole('button', { name: '插入文件' }).click();
  await expect(page.getByRole('alert')).toContainText('请选择有效的 PDF 文件');
  await expect(page.getByRole('button', { name: '第 3 页', exact: true })).toBeVisible();
});

test('inserts files at a chosen location and moves or removes whole files', async ({ page }) => {
  await page.goto('/');
  const file = page.locator('input[type=file]');
  await file.setInputFiles(await sample());
  await expect(page.getByRole('button', { name: '1 个文件' })).toBeVisible();
  await file.setInputFiles({ ...await sample(), name: 'inserted.pdf' });
  await page.getByLabel('插入位置').selectOption('before');
  await page.getByRole('button', { name: '插入文件' }).click();
  await expect(page.locator('.file-title')).toHaveText('inserted.pdf');
  await expect(page.locator('.pagination')).toHaveText('1 / 6');
  await page.getByRole('button', { name: '2 个文件' }).click();
  await page.getByRole('button', { name: '下移 inserted.pdf' }).click();
  await page.getByRole('button', { name: /inserted.pdf.*跳转/ }).click();
  await expect(page.locator('.pagination')).toHaveText('4 / 6');
  await page.getByRole('button', { name: '2 个文件' }).click();
  await page.getByRole('button', { name: '移除 inserted.pdf' }).click();
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(page.getByRole('button', { name: '1 个文件' })).toBeVisible();
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(page.getByRole('button', { name: '2 个文件' })).toBeVisible();
});

test('replaces a text block, keeps its neighbors, and removes the matched original from export', async ({ page }) => {
  const source = await PDFDocument.create();
  const sheet = source.addPage([350, 500]);
  sheet.drawText('Original title', { x: 40, y: 410, size: 28 });
  sheet.drawText('Keep this line', { x: 40, y: 340, size: 24 });
  await page.goto('/');
  const input = page.locator('input[type=file]');
  await input.setInputFiles({ name: 'text.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await source.save()) });
  await page.getByRole('button', { name: '180°', exact: true }).click();
  await page.getByRole('button', { name: '编辑文字', exact: true }).click();
  await page.getByRole('button', { name: '替换文字：Original title' }).click();
  await page.getByLabel('替换内容').fill('替换标题');
  await page.getByRole('button', { name: '应用替换' }).click();
  await page.getByRole('button', { name: '编辑文字', exact: true }).click();
  await expect(page.getByRole('button', { name: '替换文字：替换标题' })).toBeVisible();
  await page.getByRole('button', { name: '退出文字编辑' }).click();
  await page.getByRole('button', { name: '导出 PDF', exact: true }).click();
  const download = page.waitForEvent('download', { timeout: 12000 });
  await page.getByRole('button', { name: '下载文件' }).click();
  const result = await download;
  await page.goto('/');
  await input.setInputFiles({ name: 'result.pdf', mimeType: 'application/pdf', buffer: await readFile((await result.path())!) });
  await page.getByRole('button', { name: '编辑文字', exact: true }).click();
  await expect(page.getByRole('button', { name: '替换文字：Keep this line' })).toBeVisible();
  await expect(page.getByRole('button', { name: '替换文字：Original title' })).toHaveCount(0);
});

test('renders CMYK image pages through repeated rotations', async ({ page }) => {
  const source = await PDFDocument.create();
  const jpeg = await readFile('tests/e2e/fixtures/cmyk.jpg');
  const image = await source.embedJpg(jpeg);
  for (let index = 0; index < 8; index++) {
    source.addPage([480, 280]).drawImage(image, { x: 0, y: 0, width: 480, height: 280 });
  }
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles({ name: 'images.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await source.save()) });
  const rotate = page.getByRole('button', { name: '180°', exact: true });
  for (let turn = 0; turn < 6; turn++) await rotate.click();
  await expect(page.locator('.thumb-list canvas').nth(1)).toBeVisible();
  await expect(page.locator('.canvas-message')).toHaveCount(0);
  const colors = await page.locator('.paper canvas').evaluate((canvas: HTMLCanvasElement) =>
    [...canvas.getContext('2d')!.getImageData(15, 15, 1, 1).data]);
  expect(Math.max(...colors.slice(0, 3)) - Math.min(...colors.slice(0, 3))).toBeGreaterThan(40);
});

test('switches to the fallback engine when the primary canvas renderer fails', async ({ page }) => {
  await page.addInitScript(() => {
    CanvasRenderingContext2D.prototype.fillRect = () => { throw new Error('Simulated canvas failure'); };
  });
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles(await sample());
  await expect(page.locator('.paper canvas')).toBeVisible();
  const pixel = await page.locator('.paper canvas').evaluate((canvas: HTMLCanvasElement) =>
    [...canvas.getContext('2d')!.getImageData(15, 15, 1, 1).data]);
  expect(pixel[0]).toBeGreaterThan(200);
  expect(pixel[2]).toBeLessThan(40);
  await expect(page.locator('.canvas-message')).toHaveCount(0);
});


test('merges, splits custom groups, and clears the workspace for the next file', async ({ page }) => {
  await page.goto('/');
  const input = page.locator('input[type=file]');
  await input.setInputFiles([await sample(), { ...await sample(), name: 'second.pdf' }]);
  await page.getByRole('button', { name: '合并 PDF', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '合并 PDF' })).toBeVisible();
  const merged = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载文件' }).click();
  const result = await merged;
  expect(result.suggestedFilename()).toBe('sample_merged.pdf');
  expect((await PDFDocument.load(await readFile((await result.path())!))).getPageCount()).toBe(6);

  await page.getByRole('button', { name: '拆分 PDF', exact: true }).click();
  await page.getByLabel('拆分方式').selectOption('groups');
  await page.getByLabel('拆分页码组').fill('1-2;4,6');
  const split = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载文件' }).click();
  const zip = unzipSync(await readFile((await (await split).path())!));
  expect(await Promise.all(Object.values(zip).map(async (part) => (await PDFDocument.load(part)).getPageCount()))).toEqual([2, 2]);

  await page.getByRole('button', { name: '清空工作区', exact: true }).click();
  await page.getByRole('button', { name: '确认清空' }).click();
  await expect(page.getByRole('heading', { name: '打开 PDF 开始编辑' })).toBeVisible();
  await input.setInputFiles({ ...await sample(), name: 'fresh.pdf' });
  await expect(page.locator('.file-title')).toHaveText('fresh.pdf');
  await expect(page.getByRole('button', { name: '1 个文件' })).toBeVisible();
});

test('keeps original searchable text style and does not prompt to reload during export', async ({ page }) => {
  const dialogs: string[] = [];
  page.on('dialog', (dialog) => { dialogs.push(dialog.type()); void dialog.dismiss(); });
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.TimesRomanBoldItalic);
  const sheet = pdf.addPage([400, 500]);
  sheet.drawRectangle({ x: 0, y: 0, width: 400, height: 500, color: rgb(.8, .82, .85) });
  sheet.drawText('Original Title', { x: 40, y: 410, size: 28, font, color: rgb(.08, .18, .38) });
  await page.goto('/');
  const input = page.locator('input[type=file]');
  await input.setInputFiles({ name: 'styled.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
  await expect(page.locator('.paper canvas')).toBeVisible();
  await page.getByRole('button', { name: '编辑文字', exact: true }).click();
  await page.getByRole('button', { name: '替换文字：Original Title' }).click();
  await expect(page.getByLabel('背景色')).toHaveValue('#ccd1d9');
  await page.getByLabel('替换内容').fill('New, longer PDF title');
  await page.getByRole('button', { name: '应用替换' }).click();
  await page.getByRole('button', { name: '导出 PDF', exact: true }).click();
  const downloaded = page.waitForEvent('download', { timeout: 12000 });
  await page.getByRole('button', { name: '下载文件' }).click();
  const result = await downloaded;
  expect(dialogs).toEqual([]);
  const styledOutput = await PDFDocument.load(await readFile((await result.path())!));
  expect(styledOutput.context.enumerateIndirectObjects().some(([, value]) => value instanceof PDFDict
    && value.get(PDFName.of('BaseFont'))?.toString() === '/Times-BoldItalic')).toBe(true);
  await page.goto('/');
  await input.setInputFiles({ name: 'styled-export.pdf', mimeType: 'application/pdf', buffer: await readFile((await result.path())!) });
  await page.getByRole('button', { name: '编辑文字', exact: true }).click();
  await expect(page.getByRole('button', { name: '替换文字：New, longer PDF title' })).toBeVisible();
});

test('double-clicks to edit in place, saves on click-away, and cancels with Escape', async ({ page }) => {
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage([400, 500]);
  sheet.drawText('Original line', { x: 40, y: 380, size: 24 });
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles({ name: 'inline.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
  const original = page.getByRole('button', { name: '替换文字：Original line' });
  const editor = page.getByRole('textbox', { name: '就地编辑文字' });
  await expect(page.locator('.paper canvas')).toBeVisible();
  await original.dblclick();
  await expect(editor).toBeFocused();
  await editor.fill('Edited in place');
  await page.locator('.workspace-header').click();
  await expect(editor).toHaveCount(0);
  const saved = page.getByRole('button', { name: '替换文字：Edited in place' });
  await expect(saved).toBeVisible();
  await saved.dblclick();
  await editor.fill('Cancelled');
  await editor.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(saved).toBeVisible();

  await saved.dblclick();
  await editor.fill('Saved by Enter');
  await editor.press('Enter');
  await expect(editor).toHaveCount(0);
  await expect(page.getByRole('button', { name: '替换文字：Saved by Enter' })).toBeVisible();
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(saved).toBeVisible();
});

test('merges images into a PDF in the chosen order and size', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.locator('.welcome').getByRole('button', { name: '图片合成 PDF' }).click();
  const dialog = page.getByRole('dialog', { name: '图片合成 PDF' });
  await expect(dialog).toBeVisible();
  await dialog.locator('input[type=file]').setInputFiles([
    { name: 'wide.png', mimeType: 'image/png', buffer: png(400, 200, [200, 30, 30]) },
    { name: 'tall.png', mimeType: 'image/png', buffer: png(200, 400, [30, 60, 200]) },
  ]);
  await expect(dialog.locator('.image-row')).toHaveCount(2);
  await expect(dialog.locator('.image-row').first().locator('strong')).toHaveText('wide.png');

  // 人工调整顺序：把第二张移到最前。
  await dialog.getByRole('button', { name: '上移 tall.png' }).click();
  await expect(dialog.locator('.image-row').first().locator('strong')).toHaveText('tall.png');

  // 调整单张大小：把第一张缩放到 50%。
  await dialog.locator('.image-row').first().getByLabel('缩放').fill('50');
  await dialog.getByLabel('文件名').fill('merged.pdf');

  const download = page.waitForEvent('download', { timeout: 15000 });
  await dialog.getByRole('button', { name: '下载 PDF' }).click();
  const result = await download;
  expect(result.suggestedFilename()).toBe('merged.pdf');
  const pdf = await PDFDocument.load(await readFile((await result.path())!));
  expect(pdf.getPageCount()).toBe(2);
  // 第一页是竖图，方向自动取纵向；第二页是横图，取横向。
  const first = pdf.getPage(0).getSize();
  const second = pdf.getPage(1).getSize();
  expect(first.height).toBeGreaterThan(first.width);
  expect(second.width).toBeGreaterThan(second.height);
  expect(errors).toEqual([]);
});

test('adds a generated image PDF to the workspace for further editing', async ({ page }) => {
  await page.goto('/');
  await page.locator('.welcome').getByRole('button', { name: '图片合成 PDF' }).click();
  const dialog = page.getByRole('dialog', { name: '图片合成 PDF' });
  await dialog.locator('input[type=file]').setInputFiles([
    { name: 'a.png', mimeType: 'image/png', buffer: png(300, 300, [10, 160, 60]) },
  ]);
  await dialog.getByLabel('页面尺寸').selectOption('original');
  await dialog.getByRole('button', { name: '加入工作区' }).click();
  await expect(page.getByRole('button', { name: '第 1 页', exact: true })).toBeVisible();
  await expect(page.locator('.file-title')).toHaveText('a.pdf');
  const size = await page.locator('.paper canvas').evaluate((canvas: HTMLCanvasElement) => canvas.width / canvas.height);
  expect(size).toBeCloseTo(1, 1);
});
