import { RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArtboardPreview } from './components/ArtboardPreview';
import { EditorPanel } from './components/EditorPanel';
import { ExportBar } from './components/ExportBar';
import { PreviewToolbar } from './components/PreviewToolbar';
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
  const [confirmingReset, setConfirmingReset] = useState<boolean>(false);
  const [loadedFontKey, setLoadedFontKey] = useState<string>('');
  const [previewFit, setPreviewFit] = useState<boolean>(true);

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
        if (active) setCustomFonts((prev) => [...records, ...prev]);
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
    setConfirmingReset(false);
    setWorkspace((prev) => ({
      ...prev,
      drafts: {
        ...prev.drafts,
        [prev.activePresetId]: updater(prev.drafts[prev.activePresetId]),
      },
    }));
  };

  const handleSelectPreset = (presetId: PresetId) => {
    setConfirmingReset(false);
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

  const handleRemoveCustomFont = async (fontId: string) => {
    const target = customFonts.find((f) => f.id === fontId);
    if (!target) return;
    const key = getCustomFontId(target);
    if (Object.values(workspace.drafts).some((draft) =>
      draft.headlineFont === key || draft.bodyFont === key)) {
      window.alert('Deselect this font in every preset before removing it.');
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
    setConfirmingReset(false);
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
    if (isDirtyPreset && !confirmingReset) {
      setConfirmingReset(true);
      return;
    }
    setConfirmingReset(false);
    setWorkspace((prev) => ({
      ...prev,
      drafts: {
        ...prev.drafts,
        [prev.activePresetId]: clonePresetSeed(prev.activePresetId),
      },
    }));
  };

  const missingAsset = assetsReady && (
    [...imageIds(workspace)].some((id) => !imagesMap.has(id)) ||
    Object.values(workspace.drafts).some((draft) =>
      [draft.headlineFont, draft.bodyFont].some((key) =>
        key?.startsWith('custom:') && !customFonts.some((font) => getCustomFontId(font) === key)))
  );
  const warning = draftError || assetError || (missingAsset ? 'A saved draft is missing an image or font. Check previews before exporting.' : '');
  const exportLabel = activeState.category.trim() || activePresetId;

  return (
    <div className="min-h-screen lg:h-dvh lg:overflow-hidden flex flex-col bg-[#E6EBF0] text-[#19232C]">
      {/* Minimal single-row header */}
      <header className="h-14 shrink-0 px-4 sm:px-6 flex items-center justify-between gap-4 bg-white border-b border-[#D1DAE3]">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="w-3.5 h-3.5 rounded-[2px] shrink-0"
            style={{ backgroundColor: palette.accent }}
            aria-hidden="true"
          />
          <h1 className="text-[15px] sm:text-base font-extrabold tracking-tight text-[#19232C] whitespace-nowrap truncate font-[Manrope]">
            Bobby’s Post Lab
          </h1>
          <span
            className="hidden sm:inline text-xs text-[#64748B] whitespace-nowrap"
            aria-hidden="true"
          >
            ·
          </span>
          <span className="hidden sm:inline font-mono text-xs text-[#5C6B77] whitespace-nowrap tabular-nums">
            1080 × 1350 Post
          </span>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <span className="hidden md:inline text-xs text-[#5C6B77] whitespace-nowrap">
            {warning ? '' : !assetsReady ? 'Loading assets...' : hasSaved ? 'Saved locally' : 'Local drafts'}
          </span>

          {confirmingReset ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleResetPreset}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold text-white bg-[#B42318] hover:bg-[#991B1B] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B42318]"
              >
                Confirm reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmingReset(false)}
                className="inline-flex items-center px-2.5 py-1.5 rounded-md text-xs font-semibold text-[#334155] border border-[#CBD5E1] bg-white hover:border-[#19232C] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C]"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleResetPreset}
              disabled={!isDirtyPreset}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold text-[#334155] border border-[#CBD5E1] bg-white hover:border-[#19232C] hover:text-[#19232C] disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C]"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Reset Preset</span>
            </button>
          )}
        </div>
      </header>

      {warning && (
        <div role="alert" className="sticky top-0 z-20 bg-[#FFF4F2] text-[#8A1C13] px-4 py-2 text-sm font-semibold">
          {warning}
        </div>
      )}

      {/* Split studio */}
      <main className="flex-1 lg:min-h-0 lg:overflow-hidden grid grid-cols-1 lg:grid-cols-[minmax(420px,465px)_1fr] items-stretch">
        <aside
          aria-label="Post editor controls"
          className="relative min-w-0 order-2 lg:order-1 bg-white border-t lg:border-t-0 lg:border-r border-[#D1DAE3] lg:h-full lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain editor-scroll"
        >
          <div className="p-5 sm:p-6 max-w-2xl mx-auto lg:max-w-none">
            <EditorPanel
              activePresetId={activePresetId}
              state={activeState}
              issues={doc.issues}
              accentHex={palette.accent}
              customFonts={customFonts}
              images={imagesMap}
              onUploadCustomFont={handleUploadCustomFont}
              onRemoveCustomFont={handleRemoveCustomFont}
              onUploadImage={handleUploadImage}
              onRemoveImage={handleRemoveImage}
              onSelectPreset={handleSelectPreset}
              onMetaChange={handleMetaChange}
              onAddBlock={handleAddBlock}
              onUpdateBlock={handleUpdateBlock}
              onMoveBlock={handleMoveBlock}
              onRemoveBlock={handleRemoveBlock}
            />
          </div>
        </aside>

        <section
          aria-label="Live artboard preview and exports"
          className={`min-w-0 order-1 lg:order-2 desk-mat px-4 py-4 sm:px-6 lg:px-8 lg:py-4 flex flex-col justify-start lg:h-full lg:min-h-0 ${
            previewFit ? 'lg:overflow-hidden' : 'lg:overflow-y-auto lg:overscroll-contain'
          }`}
        >
          <div
            className={`w-full max-w-[660px] mx-auto flex flex-col gap-3 ${
              previewFit ? 'lg:h-full lg:min-h-0' : 'lg:my-auto'
            }`}
          >
            <div className="shrink-0">
              <PreviewToolbar
                showGrid={activeState.showGrid}
                previewFit={previewFit}
                themeId={activeState.themeId}
                accentColor={activeState.accentColor}
                hasHighlight={hasHighlight}
                onToggleGrid={handleToggleGrid}
                onToggleFit={() => setPreviewFit((v) => !v)}
                onSelectTheme={handleSelectTheme}
                onChangeAccent={handleChangeAccent}
                onResetAccent={handleResetAccent}
              />
            </div>

            <div
              className={
                previewFit
                  ? 'w-full max-w-[465px] mx-auto lg:max-w-none lg:flex-1 lg:min-h-0 lg:flex lg:items-center lg:justify-center'
                  : 'w-full max-h-[65dvh] overflow-auto lg:max-h-none lg:overflow-visible mx-auto'
              }
            >
              <div
                className={
                  previewFit
                    ? 'w-full lg:h-full lg:w-auto lg:max-w-full aspect-[4/5]'
                    : 'w-[1080px] lg:w-full aspect-[4/5]'
                }
              >
                <ArtboardPreview doc={doc} />
              </div>
            </div>

            <div className="shrink-0">
              <ExportBar loading={!assetsReady || loadedFontKey !== fontKey} doc={doc} exportLabel={exportLabel} customFonts={customFonts} />
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
