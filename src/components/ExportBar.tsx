import { AlertTriangle, Check, Download, FileCode2 } from 'lucide-react';
import { useState } from 'react';
import type { CustomFontRecord } from '../lib/customFonts';
import { downloadLayoutPng, downloadLayoutSvg } from '../lib/exportUtils';
import type { LayoutDocument } from '../lib/types';

interface ExportBarProps {
  loading: boolean;
  assetBlocker: string;
  doc: LayoutDocument;
  exportLabel: string;
  customFonts: CustomFontRecord[];
  onExportComplete?: (format: 'png' | 'svg') => void;
}

export function ExportBar({
  assetBlocker,
  loading,
  doc,
  exportLabel,
  customFonts,
  onExportComplete,
}: ExportBarProps) {
  const [busy, setBusy] = useState<'png' | 'svg' | null>(null);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const notifyExport = (format: 'png' | 'svg') => {
    try {
      onExportComplete?.(format);
    } catch {
      // Reporting must never change export success or failure.
    }
  };

  const handleDownloadPng = async () => {
    setNotice(null);
    setBusy('png');
    try {
      await downloadLayoutPng(doc, exportLabel, customFonts);
      notifyExport('png');
      setNotice({
        kind: 'success',
        text: 'Downloaded PNG (1080 × 1350).',
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'PNG export failed.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleDownloadSvg = async () => {
    setNotice(null);
    setBusy('svg');
    try {
      await downloadLayoutSvg(doc, exportLabel, customFonts);
      notifyExport('svg');
      setNotice({
        kind: 'success',
        text: 'Downloaded SVG.',
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'SVG export failed.',
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-2.5">
      {assetBlocker && (
        <p role="alert" className="rounded-md bg-warning p-3 text-sm text-danger">Export blocked. {assetBlocker}</p>
      )}
      {doc.issues.length > 0 && (
        <div
          role="alert"
          className="rounded-md border border-warning-line bg-warning px-3.5 py-2.5 text-danger"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <div className="min-w-0 space-y-1 text-xs">
              <p className="font-bold">
                Export blocked — resolve the layout issues below
              </p>
              <ul className="space-y-0.5 text-danger">
                {doc.issues.map((issue, idx) => (
                  <li key={`${issue.section}-${issue.blockId ?? idx}-${issue.message}`}>
                    <span className="font-semibold">{issue.label}</span>: {issue.message}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={handleDownloadPng}
          disabled={loading || !!assetBlocker || doc.hasClip || busy !== null}
          className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md text-xs font-semibold bg-action text-white hover:bg-action-hover disabled:bg-[#9BA3B0] disabled:text-white/90 disabled:cursor-not-allowed transition-colors whitespace-normal shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-1"
        >
          <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{busy === 'png' ? 'Rendering…' : 'Download PNG'}</span>
        </button>

        <button
          type="button"
          onClick={handleDownloadSvg}
          disabled={loading || !!assetBlocker || doc.hasClip || busy !== null}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md text-xs font-semibold bg-panel border border-line text-ink hover:border-focus disabled:opacity-55 disabled:cursor-not-allowed transition-colors whitespace-normal shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-1"
        >
          <FileCode2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Download SVG</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span>SVG includes font files and cropped images. Choose PNG to flatten the post.</span>
        {notice && (
          <span
            role="status"
            className={`inline-flex items-center gap-1 font-semibold ${
              notice.kind === 'error' ? 'text-danger' : 'text-info'
            }`}
          >
            {notice.kind === 'success' && <Check className="w-3 h-3" aria-hidden="true" />}
            {notice.text}
          </span>
        )}
      </div>
    </div>
  );
}
