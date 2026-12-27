import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import {
  canReleaseAsset, createInitialWorkspace, imageIds, LEGACY_STORAGE_KEY_V2,
  openWorkspace, presetChanged, saveDrafts, STORAGE_KEY,
} from './defaults';
import { loadCustomFonts } from './customFonts';
import { deleteStoredImage, loadStoredImages, saveStoredImage } from './imageStore';
import type { ImageRecord } from './imageStore';
import type { PresetId } from './types';

function browser(t: TestContext) {
  const values = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage } });
  t.after(() => { Reflect.deleteProperty(globalThis, 'window'); });
  return localStorage;
}

test('restored presets stay clean until edited and preserve the active draft', (t) => {
  browser(t);
  const session = openWorkspace();
  const workspace = createInitialWorkspace();
  workspace.activePresetId = 'data-snapshot';
  assert.equal(saveDrafts(session, workspace), '');
  const restored = openWorkspace().initial;
  assert.equal(restored.activePresetId, workspace.activePresetId);
  for (const id of Object.keys(restored.drafts) as PresetId[]) {
    assert.equal(presetChanged(restored.drafts[id], id), false, id);
  }
  restored.drafts.blank.bodyFont = 'custom:font1';
  assert.ok(presetChanged(restored.drafts.blank, 'blank'));
  assert.equal(saveDrafts(session, restored), '');
  assert.equal(openWorkspace().initial.drafts.blank.bodyFont, 'custom:font1');
  assert.equal(canReleaseAsset(session, 'custom:font1'), false);
});

test('removing one of two shared images never releases the inactive draft asset', (t) => {
  browser(t);
  const session = openWorkspace();
  const workspace = createInitialWorkspace();
  for (const id of ['blank', 'comparison'] as const) {
    workspace.drafts[id].blocks = [{ type: 'image', id: 'same-block', imageId: 'shared' }];
  }
  assert.equal(saveDrafts(session, workspace), '');
  workspace.drafts.blank.blocks = [];
  assert.equal(saveDrafts(session, workspace), '');
  assert.deepEqual([...imageIds(openWorkspace().initial)], ['shared']);
  assert.equal(canReleaseAsset(session, 'shared'), false);
  workspace.drafts.comparison.blocks = [];
  assert.equal(saveDrafts(session, workspace), '');
  assert.equal(canReleaseAsset(session, 'shared'), true);
});

test('failed save leaves the old image protected until a successful retry', (t) => {
  const storage = browser(t);
  const session = openWorkspace();
  const workspace = createInitialWorkspace();
  workspace.drafts.blank.blocks = [{ type: 'image', id: 'block', imageId: 'old' }];
  assert.equal(saveDrafts(session, workspace), '');
  const write = storage.setItem;
  storage.setItem = () => { throw new Error('quota'); };
  workspace.drafts.blank.blocks = [];
  assert.match(saveDrafts(session, workspace), /not saved/);
  assert.equal(canReleaseAsset(session, 'old'), false);
  storage.setItem = write;
  assert.equal(saveDrafts(session, workspace), '');
  assert.equal(canReleaseAsset(session, 'old'), true);
});

test('a stale tab cannot overwrite a newer workspace or clean up its images', (t) => {
  browser(t);
  const stale = openWorkspace();
  const other = openWorkspace();
  other.initial.drafts.blank.name = 'New edit';
  assert.equal(saveDrafts(other, other.initial), '');
  assert.match(saveDrafts(stale, stale.initial), /another tab/);
  assert.equal(canReleaseAsset(stale, 'any'), false);
  assert.equal(openWorkspace().initial.drafts.blank.name, 'New edit');
});

test('unreadable and future drafts are preserved', (t) => {
  const storage = browser(t);
  for (const raw of ['{', '{"version":4}', '{"version":3,"drafts":[]}']) {
    storage.setItem(STORAGE_KEY, raw);
    const session = openWorkspace();
    assert.match(saveDrafts(session, session.initial), /Cannot read/);
    assert.equal(storage.getItem(STORAGE_KEY), raw);
    assert.equal(canReleaseAsset(session, 'any'), false);
  }
});

test('legacy drafts protect referenced assets after migration', (t) => {
  const storage = browser(t);
  const legacy = createInitialWorkspace();
  legacy.drafts.blank.blocks = [{ type: 'image', id: 'block', imageId: 'photo' }];
  storage.setItem(LEGACY_STORAGE_KEY_V2, JSON.stringify({ ...legacy, version: 2 }));
  const session = openWorkspace();
  assert.ok(imageIds(session.initial).has('photo'));
  assert.equal(saveDrafts(session, createInitialWorkspace()), '');
  assert.equal(canReleaseAsset(session, 'photo'), false);
});

test('fallback writes preserve siblings and reject oversized or protected changes', async (t) => {
  browser(t);
  const image: ImageRecord = {
    id: 'a', dataUrl: 'data:image/png;base64,AA==', fileName: 'test.png',
    sizeBytes: 1, naturalWidth: 1, naturalHeight: 1, uploadedAt: 1, mimeType: 'image/png',
  };
  assert.ok(await saveStoredImage(image));
  assert.ok(await saveStoredImage({ ...image, id: 'b' }));
  assert.equal(await saveStoredImage({ ...image, id: 'c', sizeBytes: 2 ** 21 }), false);
  assert.equal(await deleteStoredImage('a', () => false), false);
  assert.ok(await deleteStoredImage('b', () => true));
  assert.deepEqual(await loadStoredImages(), [image]);
});

test('stored media must match its declared type and generated font family', async t => {
  const storage = browser(t);
  storage.setItem('bobbys-post-lab:images:v1', JSON.stringify([{
    id: 'photo', fileName: 'photo.png', mimeType: 'image/png', naturalWidth: 1, naturalHeight: 1,
    dataUrl: 'data:image/svg+xml;base64,AA==',
  }]));
  await assert.rejects(loadStoredImages(), /Unreadable asset/);
  const font = {
    id: 'sample', familyName: 'BobbyCustom_sample', label: 'Sample', format: 'woff2',
    mimeType: 'font/woff2', dataUrl: 'data:font/woff2;base64,AA==',
  };
  for (const change of [{ familyName: 'BobbyCustom_other' }, { dataUrl: font.dataUrl + ']]>' }]) {
    storage.setItem('bobbys-post-lab:custom-fonts:v1', JSON.stringify([{ ...font, ...change }]));
    await assert.rejects(loadCustomFonts(), /Unreadable asset/);
  }
});
