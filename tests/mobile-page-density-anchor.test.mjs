import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceModule } from './helpers/source-module.mjs';

function fixture({ safeTop = 0, headerBottom = 80, scrollY = 3000 } = {}) {
  const pages = [], calls = [];
  const window = { innerWidth: 420, innerHeight: 912, scrollY, scrollTo: options => calls.push(options) };
  const surface = { isConnected: true, querySelectorAll: () => pages, contains: page => pages.includes(page),
    closest: () => ({ querySelector: () => ({ getBoundingClientRect: () => ({ bottom: headerBottom }) }) }) };
  const helper = sourceModule('src/components/media/mobilePageDensityAnchor.ts', {
    './projectPageScroll': { projectPageSelector: '[data-project-page-number][data-project-page-total]' },
  }, { window, getComputedStyle: () => ({ getPropertyValue: () => String(safeTop) }) });
  const add = ({ number = '10', attachment = 'pdf', part = 'pdf', top = -120, height = 1000, width = 420, left = 0 } = {}) => {
    const page = { isConnected: true, dataset: { projectPageNumber: number, reachAttachment: attachment },
      closest: () => part ? { dataset: { projectReadingPart: part } } : null,
      rect: { top, height, width, left, right: left + width, bottom: top + height },
      getBoundingClientRect() { return this.rect; } };
    pages.push(page); return page;
  };
  return { ...helper, window, surface, pages, calls, add };
}

test('changing from one to thirteen columns retains the visible point in the same PDF page', () => {
  const f = fixture(), page = f.add();
  const anchor = f.captureMobilePageDensityAnchor(f.surface);
  assert.equal(anchor.fraction, .2);
  page.rect = { top: -2000, height: 100, width: 32, left: 0, right: 32, bottom: -1900 };
  assert.equal(f.restoreMobilePageDensityAnchor(anchor), true);
  assert.equal(f.calls[0].top, 940);
  assert.equal(f.calls[0].behavior, 'instant');
  assert.equal(page.dataset.projectPageNumber, '10');
});

test('changing from thirteen to one column restores a replacement image node using stable page identity', () => {
  const f = fixture({ scrollY: 400 }), original = f.add({ attachment: 'image-10', part: '', top: 60, height: 100, width: 32 });
  const anchor = f.captureMobilePageDensityAnchor(f.surface);
  original.isConnected = false; f.pages.length = 0;
  f.add({ attachment: 'another-image', part: '', top: 200, height: 1000 });
  const replacement = f.add({ attachment: 'image-10', part: '', top: 5000, height: 1000 });
  assert.equal(f.restoreMobilePageDensityAnchor(anchor), true);
  assert.equal(f.calls[0].top, 5520);
  assert.equal(replacement.dataset.reachAttachment, 'image-10');
});

test('the reading point respects safe areas, selects a visible page and keeps an offset below the header', () => {
  const f = fixture({ safeTop: 100, headerBottom: 70 });
  f.add({ top: -500, height: 300 });
  f.add({ top: 0, width: 0 });
  f.add({ top: 0, left: 500 });
  const page = f.add({ top: 140, height: 400 });
  const anchor = f.captureMobilePageDensityAnchor(f.surface);
  assert.equal(anchor.page, page);
  assert.equal(anchor.viewportY, 140);
  assert.equal(anchor.fraction, 0);
  page.rect.top = 240;
  f.restoreMobilePageDensityAnchor(anchor);
  assert.equal(f.calls[0].top, 3100);
});

test('restoration clamps the start of the project and ignores missing or disconnected pages', () => {
  const f = fixture({ scrollY: 0 }), page = f.add({ top: 80, height: 100 });
  const anchor = f.captureMobilePageDensityAnchor(f.surface);
  page.rect.top = 0;
  assert.equal(f.restoreMobilePageDensityAnchor(anchor), true);
  assert.equal(f.calls[0].top, 0);
  page.isConnected = false;
  assert.equal(f.restoreMobilePageDensityAnchor(anchor), false);
  assert.equal(f.restoreMobilePageDensityAnchor(null), false);
  f.surface.isConnected = false;
  assert.equal(f.restoreMobilePageDensityAnchor(anchor), false);
  assert.equal(f.captureMobilePageDensityAnchor(f.surface), null);
  assert.equal(f.captureMobilePageDensityAnchor(null), null);
  assert.equal(f.calls.length, 1);
});

test('no visible page means no capture or scrolling, and repeated local page numbers retain attachment scope', () => {
  const f = fixture();
  assert.equal(f.captureMobilePageDensityAnchor(f.surface), null);
  f.add({ top: 1000 });
  assert.equal(f.captureMobilePageDensityAnchor(f.surface), null);
  f.pages.length = 0;
  const page = f.add({ number: '1', attachment: 'pdf-b', part: 'pdf-b' });
  const anchor = f.captureMobilePageDensityAnchor(f.surface);
  page.isConnected = false; f.pages.length = 0;
  f.add({ number: '1', attachment: 'pdf-a', part: 'pdf-a', top: 300 });
  f.add({ number: '1', attachment: 'pdf-b', part: 'pdf-b', top: 800 });
  assert.equal(f.restoreMobilePageDensityAnchor(anchor), true);
  assert.equal(f.calls[0].top, 3920);
});
