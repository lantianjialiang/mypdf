import { describe, expect, it } from 'vitest';
import { degrees, PDFDocument } from 'pdf-lib';
import { cropProportionally, pdfRectToScreenRect, screenRectToPdfRect } from '../src/lib/cropMath';
import { exportPdf } from '../src/lib/pdfEdit';
import { layoutImage, pageSizeFor, rotatedSize, MM_TO_PT, PX_TO_PT, type PageOptions } from '../src/lib/imageLayout';
import { parsePageRange } from '../src/lib/pageRange';
import { useDocStore } from '../src/store/useDocStore';
import type { PageState, Rotation } from '../src/types';

const box = { x: 11, y: -15, width: 400, height: 600 };
const makePage = (index: number): PageState => ({
  id: 'page-' + index, sourceId: 'file', sourceIndex: index, box,
  originalRotation: 0, rotation: 0, crop: null, deleted: false,
});

describe('crop coordinates', () => {
  it.each([
    [0, { x: 21, y: 465, width: 50, height: 100 }],
    [90, { x: 31, y: -5, width: 100, height: 50 }],
    [180, { x: 351, y: 5, width: 50, height: 100 }],
    [270, { x: 291, y: 525, width: 100, height: 50 }],
  ] as [Rotation, typeof box][])('maps rotated coordinates at %d°', (rotation, expected) => {
    const screen = { x: 20, y: 40, width: 100, height: 200 };
    expect(screenRectToPdfRect(screen, box, rotation, 2)).toEqual(expected);
    expect(pdfRectToScreenRect(expected, box, rotation, 2)).toEqual(screen);
  });

  it('preserves margins as percentages on a page with different dimensions and origin', () => {
    expect(cropProportionally({ x: 111, y: 135, width: 200, height: 300 }, box,
      { x: -10, y: 20, width: 200, height: 100 })).toEqual({ x: 40, y: 45, width: 100, height: 50 });
  });
});

describe('export', () => {
  it('preserves source rotation and applies order and boxes across sources', async () => {
    const first = await PDFDocument.create();
    first.addPage([300, 400]);
    first.addPage([400, 600]).setRotation(degrees(90));
    const second = await PDFDocument.create();
    second.addPage([200, 400]).setMediaBox(20, -20, 200, 400);
    const crop = { x: 35, y: 5, width: 100, height: 250 };
    const sources = [{ id: 'file', name: 'first.pdf', bytes: await first.save() },
      { id: 'other', name: 'second.pdf', bytes: await second.save() }];
    const pages: PageState[] = [
      { ...makePage(2), sourceId: 'other', sourceIndex: 0, crop },
      { ...makePage(1), rotation: 90 },
      { ...makePage(0), deleted: true },
      { ...makePage(3), blank: { width: 115, height: 220 } },
    ];
    const result = await PDFDocument.load(await exportPdf(sources, pages));
    expect(result.getPageCount()).toBe(3);
    expect(result.getPage(0).getCropBox()).toEqual(crop);
    expect(result.getPage(0).getMediaBox()).toEqual(crop);
    expect(result.getPage(1).getRotation().angle).toBe(180);
    expect(result.getPage(2).getSize()).toEqual({ width: 115, height: 220 });
  });

  it('parses and deduplicates page ranges in document order', () => {
    expect(parsePageRange('5， 1 - 3, 2', 5)).toEqual([0, 1, 2, 4]);
    for (const value of ['', '0', '6', '3-1', '1.5', '1,']) {
      expect(() => parsePageRange(value, 5)).toThrow();
    }
  });
});

describe('image layout', () => {
  const options: PageOptions = {
    pageSize: 'a4', customWidth: 210, customHeight: 297, orientation: 'auto', margin: 0, fit: 'contain',
  };
  const image = { width: 800, height: 400, rotation: 0 as Rotation, scale: 100 };
  const A4_SHORT = 210 * MM_TO_PT;
  const A4_LONG = 297 * MM_TO_PT;

  it('picks orientation from the image and swaps rotated dimensions', () => {
    expect(rotatedSize(800, 400, 90)).toEqual({ width: 400, height: 800 });
    expect(pageSizeFor(image, options).width).toBeCloseTo(A4_LONG);
    expect(pageSizeFor(image, options).height).toBeCloseTo(A4_SHORT);
    expect(pageSizeFor({ ...image, width: 400, height: 800 }, options).width).toBeCloseTo(A4_SHORT);
    expect(pageSizeFor({ ...image, rotation: 90 }, { ...options, orientation: 'portrait' }).width).toBeCloseTo(A4_SHORT);
    expect(pageSizeFor(image, { ...options, orientation: 'landscape' }).width).toBeCloseTo(A4_LONG);
  });

  it('sizes original pages in points and honours custom millimetres', () => {
    const original = pageSizeFor(image, { ...options, pageSize: 'original' });
    expect(original.width).toBeCloseTo(800 * PX_TO_PT);
    expect(original.height).toBeCloseTo(400 * PX_TO_PT);
    const custom = pageSizeFor(image, { ...options, pageSize: 'custom', customWidth: 100, customHeight: 200 });
    expect(custom.width).toBeCloseTo(200 * MM_TO_PT);
    expect(custom.height).toBeCloseTo(100 * MM_TO_PT);
  });

  it('centers the image inside the margin box for each fit mode', () => {
    const contain = layoutImage(image, options);
    expect(contain.width).toBeCloseTo(A4_LONG);
    expect(contain.height).toBeCloseTo(A4_LONG / 2);
    expect(contain.x).toBeCloseTo(0);
    expect(contain.y).toBeCloseTo((A4_SHORT - A4_LONG / 2) / 2);
    expect(contain.clip).toBe(false);

    const cover = layoutImage(image, { ...options, fit: 'cover' });
    expect(cover.height).toBeCloseTo(A4_SHORT);
    expect(cover.width).toBeCloseTo(A4_SHORT * 2);
    expect(cover.x).toBeCloseTo((A4_LONG - A4_SHORT * 2) / 2);
    expect(cover.clip).toBe(true);

    const actual = layoutImage(image, { ...options, fit: 'actual' });
    expect(actual.width).toBeCloseTo(600);
    expect(actual.height).toBeCloseTo(300);
  });

  it('applies per-image scale, fit override and margins', () => {
    expect(layoutImage({ ...image, scale: 50 }, options).width).toBeCloseTo(A4_LONG / 2);
    expect(layoutImage({ ...image, fit: 'actual' }, options).width).toBeCloseTo(600);
    const margin = layoutImage({ ...image, fit: 'actual' }, { ...options, margin: 10 });
    expect(margin.contentWidth).toBeCloseTo(A4_LONG - 20 * MM_TO_PT);
    expect(margin.x).toBeCloseTo(10 * MM_TO_PT + (margin.contentWidth - 600) / 2);
    expect(layoutImage({ ...image, scale: 0 }, options).width).toBeCloseTo(A4_LONG);
  });
});

describe('history', () => {
  it('replays group reorder, rotation, and deletion in order', () => {
    const original = [0, 1, 2, 3].map(makePage);
    const store = useDocStore.getState();
    store.open([], original, false);
    store.select(original[2].id, 'add');
    store.reorder(original[0].id, original[3].id);
    store.rotate(90);
    store.remove();
    expect(useDocStore.getState().pages.map((page) => page.sourceIndex)).toEqual([1, 3]);
    store.undo();
    expect(useDocStore.getState().pages.map((page) => page.rotation)).toEqual([0, 0, 90, 90]);
    store.undo();
    store.undo();
    expect(useDocStore.getState().pages).toBe(original);
    store.redo();
    store.redo();
    store.redo();
    expect(useDocStore.getState().pages.map((page) => page.sourceIndex)).toEqual([1, 3]);
    store.selectAll();
    expect(store.remove()).toBe(false);
  });
});
