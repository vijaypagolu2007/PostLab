import { EditorAppearance, EditorTooltip } from './components/EditorAppearance';
import { Modal, Presets, Canvas } from './components/Studio';
import { Download, Check, AlertTriangle, Layers, SlidersHorizontal, Contact, ChevronsUp, ChevronsDown, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArtboardPreview } from './components/ArtboardPreview';
import { EditorPanel } from './components/EditorPanel';
import { ExportBar } from './components/ExportBar';
import { PreviewToolbar } from './components/PreviewToolbar';
import { PrivacyButton, PrivacyControls } from './components/PrivacyControls';
import { useAnalytics } from './lib/analytics';
import {
  deleteCustomFont,
  getCustomFontId,
  loadCustomFonts,
  parseAndValidateFontFile,
  registerCustomFontFace,
  saveCustomFont,
  unregisterCustomFontFace,
  type CustomFontRecord,
} from './lib/customFonts';
import {
  clonePresetSeed,
  createBlock,
  openWorkspace,
  canReleaseAsset,
  imageIds,
  STORAGE_KEY,
  postHasHighlight,
  presetChanged,
  saveDrafts,
} from './lib/defaults';
import { createCanvasMeasurer, ensureArtboardFontsLoaded } from './lib/fontMetrics';
import {
  deleteStoredImage,
  loadStoredImages,
  parseAndValidateImageFile,
  saveStoredImage,
  type ImageRecord,
} from './lib/imageStore';
import { buildPostLayout } from './lib/quizLayout';
import { resolveThemePalette } from './lib/themes';
import type {
  BlockType,
  PostBlock,
  PostState,
  PresetId,
  ThemeId,
  WorkspaceStore,
} from './lib/types';

export default function App() {
  const [session] = useState(openWorkspace);
  const [workspace, setWorkspace] = useState<WorkspaceStore>(session.initial);
  const candidates = useRef(new Set<string>());
  const [hasSaved, setHasSaved] = useState(!!session.snapshot);
  const [draftError, setDraftError] = useState(session.snapshot === undefined ? 'Cannot read local drafts. Changes are temporary.' : '');
  const [assetError, setAssetError] = useState('');
  const [assetsReady, setAssetsReady] = useState(false);
  const [customFonts, setCustomFonts] = useState<CustomFontRecord[]>([]);
  const [storedImages, setStoredImages] = useState<ImageRecord[]>([]);
  const [loadedFontKey, setLoadedFontKey] = useState<string>('');
  const [exporting, setExporting] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const analytics = useAnalytics();
  const [page, setPage] = useState<'Blocks' | 'Design' | 'Details'>('Blocks');
  const [sheet, setSheet] = useState<'closed' | 'open' | 'large'>('closed');
  const inspector = useRef<HTMLDivElement>(null);
  const nav = useRef<HTMLElement>(null);
  const [inspectorVisible, setInspectorVisible] = useState(false);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setInspectorVisible(entry.contentRect.width > 0));
    observer.observe(inspector.current!);
    return () => observer.disconnect();
  }, []);

  const closeSheet = () => {
    setSheet('closed');
    nav.current?.querySelector<HTMLButtonElement>('[data-current=true]')?.focus();
  };

  const activePresetId = workspace.activePresetId;
  const activeState = workspace.drafts[activePresetId];
  const customFontVersion = customFonts.map((f) => f.id).join(',');
  const fontKey = `${activeState.headlineFont ?? 'manrope'}:${activeState.bodyFont ?? 'source-sans-3'}:${customFontVersion}`;

  useEffect(() => {
    let active = true;
    const report = () => {
      if (active) setAssetError('Some local images or fonts could not be loaded.');
    };
    Promise.all([
      loadCustomFonts().then(async (records) => {
        const loaded = await Promise.all(records.map(registerCustomFontFace));
        if (loaded.includes(false)) report();
        if (active) setCustomFonts((prev) => [...records.filter((_, i) => loaded[i]), ...prev]);
      }).catch(report),
      loadStoredImages().then((records) => {
        if (active) setStoredImages((prev) => [...records, ...prev]);
      }).catch(report),
    ]).then(() => {
      if (active) setAssetsReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    ensureArtboardFontsLoaded(
      activeState.headlineFont,
      activeState.bodyFont,
      customFonts,
    ).then(() => {
      if (active) setLoadedFontKey(fontKey);
    });
    return () => {
      active = false;
    };
  }, [activeState.headlineFont, activeState.bodyFont, customFonts, fontKey]);

  // Use real Canvas 2D font metrics once bundled @fontsource and custom fonts are loaded so
  // preview SVG and exported PNG wrap with the exact same metrics.
  const measurer = useMemo(
    () =>
      loadedFontKey
        ? createCanvasMeasurer(activeState.headlineFont, activeState.bodyFont, customFonts)
        : undefined,
    [loadedFontKey, activeState.headlineFont, activeState.bodyFont, customFonts],
  );

  useEffect(() => {
    const check = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY || event.key === null) {
        setDraftError('Local drafts changed elsewhere. Export unsaved work before reloading.');
      }
    };
    window.addEventListener('storage', check);
    return () => window.removeEventListener('storage', check);
  }, []);

  useEffect(() => {
    if (workspace === session.initial) {
      candidates.current = imageIds(workspace);
      return;
    }
    const error = saveDrafts(session, workspace);
    setDraftError(error);
    if (error) return;
    setHasSaved(true);

    // Only collect known releases after a durable save, never arbitrary records
    // found during startup (another tab may be midway through an upload).
    const referenced = imageIds(workspace);
    for (const id of candidates.current) {
      if (referenced.has(id) || !canReleaseAsset(session, id)) continue;
      void deleteStoredImage(id, () => canReleaseAsset(session, id)).then((removed) => {
        if (removed) setStoredImages((prev) => prev.filter((img) => img.id !== id));
        else setAssetError('An unused image could not be removed from local storage.');
      });
    }
    candidates.current = referenced;
  }, [session, workspace]);

  const isDirtyPreset = useMemo(
    () => presetChanged(activeState, activePresetId),
    [activeState, activePresetId],
  );

  const hasHighlight = useMemo(() => postHasHighlight(activeState), [activeState]);

  const palette = useMemo(
    () => resolveThemePalette(activeState.themeId, activeState.accentColor),
    [activeState.themeId, activeState.accentColor],
  );

  const imagesMap = useMemo(() => {
    const map = new Map<string, ImageRecord>();
    for (const img of storedImages) {
      map.set(img.id, img);
    }
    return map;
  }, [storedImages]);

  const doc = useMemo(
    () => buildPostLayout(activeState, measurer, customFonts, imagesMap),
    [activeState, measurer, customFonts, imagesMap],
  );

  const updateActiveDraft = (updater: (prev: PostState) => PostState) => {
    setWorkspace((prev) => ({
      ...prev,
      drafts: {
        ...prev.drafts,
        [prev.activePresetId]: updater(prev.drafts[prev.activePresetId]),
      },
    }));
  };

  const handleSelectPreset = (presetId: PresetId) => {
    setWorkspace((prev) => ({
      ...prev,
      activePresetId: presetId,
    }));
  };

  const handleMetaChange = (
    patch: Partial<
      Pick<
        PostState,
        | 'name'
        | 'handle'
        | 'category'
        | 'source'
        | 'takeaway'
        | 'question'
        | 'comparisonLayout'
        | 'headlineFont'
        | 'bodyFont'
      >
    >,
  ) => {
    updateActiveDraft((prev) => ({ ...prev, ...patch }));
  };

  const handleAddBlock = (type: BlockType) => {
    const newBlock = createBlock(type);
    updateActiveDraft((prev) => ({
      ...prev,
      blocks: [...prev.blocks, newBlock],
    }));
    return newBlock.id;
  };

  const handleUpdateBlock = (
    blockId: string,
    updater: (block: PostBlock) => PostBlock,
  ) => {
    updateActiveDraft((prev) => ({
      ...prev,
      blocks: prev.blocks.map((block) =>
        block.id === blockId ? updater(block) : block,
      ),
    }));
  };

  const handleMoveBlock = (index: number, direction: -1 | 1) => {
    updateActiveDraft((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.blocks.length) return prev;
      const next = [...prev.blocks];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return { ...prev, blocks: next };
    });
  };

  const handleRemoveBlock = (blockId: string) => {
    updateActiveDraft((prev) => ({
      ...prev,
      blocks: prev.blocks.filter((b) => b.id !== blockId),
    }));
  };

  const handleToggleGrid = () => {
    updateActiveDraft((prev) => ({ ...prev, showGrid: !prev.showGrid }));
  };

  const handleSelectTheme = (themeId: ThemeId) => {
    updateActiveDraft((prev) => ({
      ...prev,
      themeId,
    }));
  };

  const handleChangeAccent = (hex: string) => {
    updateActiveDraft((prev) => ({
      ...prev,
      accentColor: hex,
    }));
  };

  const handleResetAccent = () => {
    updateActiveDraft((prev) => ({
      ...prev,
      accentColor: undefined,
    }));
  };

  const handleUploadCustomFont = async (file: File): Promise<CustomFontRecord> => {
    const record = await parseAndValidateFontFile(file);
    const registered = await registerCustomFontFace(record);
    if (!registered) {
      throw new Error(
        'Could not register this font in your browser. Try another .ttf, .otf, or .woff2 file.',
      );
    }
    if (!(await saveCustomFont(record))) {
      unregisterCustomFontFace(record);
      throw new Error('Font not added. Browser storage is unavailable or full.');
    }
    setCustomFonts((prev) => [...prev, record]);
    return record;
  };

  const fontNotice = useRef<HTMLDialogElement>(null);
  const handleRemoveCustomFont = async (fontId: string) => {
    const target = customFonts.find((f) => f.id === fontId);
    if (!target) return;
    const key = getCustomFontId(target);
    if (Object.values(workspace.drafts).some((draft) =>
      draft.headlineFont === key || draft.bodyFont === key)) {
      fontNotice.current?.showModal();
      return;
    }
    if (!(await deleteCustomFont(fontId, () => canReleaseAsset(session, key)))) {
      setAssetError('Font retained. Check saved drafts and browser storage.');
      return;
    }
    unregisterCustomFontFace(target);
    setCustomFonts((prev) => prev.filter((f) => f.id !== fontId));
  };

  const handleUploadImage = async (blockId: string, file: File): Promise<void> => {
    const record = await parseAndValidateImageFile(file);
    if (!(await saveStoredImage(record))) {
      throw new Error('Image not added. Browser storage is unavailable or full.');
    }
    candidates.current.add(record.id);
    setStoredImages((prev) => [...prev, record]);
    // A preset switch during decoding must not redirect the upload.
    setWorkspace((prev) => {
      const draft = prev.drafts[activePresetId];
      const blocks = draft.blocks.map((block) =>
        block.id === blockId && block.type === 'image'
          ? { ...block, imageId: record.id, fileName: record.fileName,
              naturalWidth: record.naturalWidth, naturalHeight: record.naturalHeight,
              zoom: 1, cropX: 0, cropY: 0 }
          : block,
      );
      return { ...prev, drafts: { ...prev.drafts, [activePresetId]: { ...draft, blocks } } };
    });
  };

  const handleRemoveImage = (blockId: string) => {
    handleUpdateBlock(blockId, (prev) =>
      prev.type === 'image'
        ? {
            ...prev,
            imageId: undefined,
            fileName: undefined,
            naturalWidth: undefined,
            naturalHeight: undefined,
            zoom: 1,
            cropX: 0,
            cropY: 0,
          }
        : prev,
    );
  };

  const handleResetPreset = () => {
    setWorkspace((prev) => ({
      ...prev,
      drafts: {
        ...prev.drafts,
        [prev.activePresetId]: clonePresetSeed(prev.activePresetId),
      },
    }));
  };

  const missingImage = assetsReady && activeState.blocks.some(block =>
    block.type === 'image' && block.imageId && !imagesMap.has(block.imageId));
  const missingFont = assetsReady && [activeState.headlineFont, activeState.bodyFont].some(key =>
    key?.startsWith('custom:') && !customFonts.some(font => getCustomFontId(font) === key));
  const assetBlocker = [
    missingImage && 'Replace the missing image or remove its block.',
    missingFont && 'Choose an available font in Design.',
  ].filter(Boolean).join(' ');
  const warning = draftError || assetError || (assetBlocker && 'Export blocked. ' + assetBlocker);
  const exportLabel = activeState.category.trim() || activePresetId;

  return (
    <div className="studio">
      <EditorTooltip />
      <dialog
        ref={fontNotice}
        aria-labelledby="font-notice"
        aria-describedby="font-instructions"
        className="m-auto max-w-[min(22rem,90vw)] rounded-lg border border-line bg-panel p-5 text-ink shadow-lg backdrop:bg-black/50"
      >
        <h2 id="font-notice" className="font-bold">Font in use</h2>
        <p id="font-instructions" className="my-3 text-sm">Deselect this font in every preset before removing it.</p>
        <form method="dialog" className="text-right">
          <button className="rounded-md bg-action px-4 py-2 text-sm text-white hover:bg-action-hover">OK</button>
        </form>
      </dialog>
      <header className="studio-header">
        <h1 aria-label="Bobby’s PostLab">
          <svg aria-hidden="true" width="32" height="32" viewBox="0 0 32 32">
            <rect width="32" height="32" rx="10" fill="#6947ed"/>
            <path d="M7 10 19 6v15L7 25z" fill="#beaaff"/>
            <path d="m13 11 12-4v14l-12 4z" fill="white"/>
            <path d="m16 15 6-2m-6 5 4-1.33" stroke="#6947ed" strokeWidth="1.8" strokeLinecap="round"/>
          </svg>
          <span>PostLab</span>
        </h1>
        <Presets active={activePresetId} dirty={isDirtyPreset} reset={handleResetPreset}
          select={id => { handleSelectPreset(id); setPage('Blocks'); inspector.current?.scrollTo(0, 0); }} />
        <div className="studio-actions">
          {!warning && <span className="save-state"><Check size={15} />{!assetsReady ? 'Loading…' : hasSaved ? 'Saved locally' : 'Local drafts'}</span>}
          <PrivacyButton client={analytics.client} onClick={() => setPrivacyOpen(true)} />
          <EditorAppearance />
          <button className="primary" aria-label="Export" aria-haspopup="dialog" onClick={() => setExporting(true)}>
            <Download size={17} /><span>Export</span>
          </button>
        </div>
      </header>
      <PrivacyControls
        client={analytics.client}
        open={privacyOpen}
        onOpen={() => setPrivacyOpen(true)}
        onClose={() => setPrivacyOpen(false)}
      />
      {warning && <div role="alert" className="save-error">{warning}</div>}
      {doc.issues.length > 0 && (
        <button className="save-error" onClick={() => setExporting(true)}>
          <AlertTriangle size={16} /><span>Export blocked · <span className="issue-label">{doc.issues[0].label} · </span>View issues</span>
        </button>
      )}
      {exporting && (
        <Modal title="Export post" close={() => setExporting(false)}>
          <p>1080 × 1350 px · 4:5 portrait</p>
          <ExportBar
            assetBlocker={assetBlocker}
            loading={!assetsReady || loadedFontKey !== fontKey}
            doc={doc}
            exportLabel={exportLabel}
            customFonts={customFonts}
            onExportComplete={analytics.trackExport}
          />
        </Modal>
      )}
      <main className="workspace" data-sheet={sheet}>
        <Canvas grid={activeState.showGrid} toggle={handleToggleGrid}>
          <ArtboardPreview doc={doc} />
        </Canvas>
        <aside aria-label="Post inspector" className="inspector"
          onKeyDown={e => { if (e.key === 'Escape' && sheet !== 'closed' && !exporting && !document.querySelector('dialog[open]')) closeSheet(); }}>
          <nav aria-label="Inspector" ref={nav}>
            {([['Blocks', Layers], ['Design', SlidersHorizontal], ['Details', Contact]] as const).map(([name, Icon]) => (
              <button key={name} data-current={page === name} aria-controls="inspector-content" aria-expanded={inspectorVisible && page === name}
                onClick={() => {
                  setPage(name);
                  setSheet(current => current === 'closed' ? 'open' : current);
                  inspector.current?.scrollTo(0, 0);
                }}>
                <Icon size={17} />{name}
              </button>
            ))}
            <div className="sheet-actions">
              <button aria-label={sheet === 'large' ? 'Shrink inspector' : 'Expand inspector'}
                onClick={() => setSheet(sheet === 'large' ? 'open' : 'large')}>
                {sheet === 'large' ? <ChevronsDown /> : <ChevronsUp />}
              </button>
              <button aria-label="Close inspector" onClick={closeSheet}><X /></button>
            </div>
          </nav>
          <div id="inspector-content" className="inspector-body editor-scroll" ref={inspector}>
            {page === 'Design' && (
              <PreviewToolbar themeId={activeState.themeId} accentColor={activeState.accentColor}
                hasHighlight={hasHighlight} onSelectTheme={handleSelectTheme}
                onChangeAccent={handleChangeAccent} onResetAccent={handleResetAccent} />
            )}
            <EditorPanel
              key={activePresetId}
              page={page}
              state={activeState}
              issues={doc.issues}
              accentHex={palette.accent}
              customFonts={customFonts}
              images={imagesMap}
              onUploadCustomFont={handleUploadCustomFont}
              onRemoveCustomFont={handleRemoveCustomFont}
              onUploadImage={handleUploadImage}
              onRemoveImage={handleRemoveImage}
              onMetaChange={handleMetaChange}
              onAddBlock={handleAddBlock}
              onUpdateBlock={handleUpdateBlock}
              onMoveBlock={handleMoveBlock}
              onRemoveBlock={handleRemoveBlock}
            />
          </div>
        </aside>
      </main>
    </div>
  );
}
