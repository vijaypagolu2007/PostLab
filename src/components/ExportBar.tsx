import { AlertTriangle, Check, Download, FileCode2 } from 'lucide-react';
import { useState } from 'react';
import type { CustomFontRecord } from '../lib/customFonts';
import { downloadLayoutPng, downloadLayoutSvg } from '../lib/exportUtils';
import type { LayoutDocument } from '../lib/types';

interface ExportBarProps {
  loading: boolean;
  doc: LayoutDocument;
  exportLabel: string;
  customFonts: CustomFontRecord[];
}

export function ExportBar({ loading, doc, exportLabel, customFonts }: ExportBarProps) {
  const [busy, setBusy] = useState<'png' | 'svg' | null>(null);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const handleDownloadPng = async () => {
    setNotice(null);
    setBusy('png');
    try {
      await downloadLayoutPng(doc, exportLabel, customFonts);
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
      {doc.issues.length > 0 && (
        <div
          role="alert"
          className="rounded-md border border-[#E6B8B3] bg-[#FFF4F2] px-3.5 py-2.5 text-[#8A1C13]"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <div className="min-w-0 space-y-1 text-xs">
              <p className="font-bold">
                {doc.issues.some((i) => /must be less than/i.test(i.message))
                  ? 'Export blocked — fix the issue below'
                  : 'Export blocked — text clips on the artboard'}
              </p>
              <ul className="space-y-0.5 text-[#9A251B]">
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

      <div className="flex flex-col sm:flex-row gap-2">
        <button
          type="button"
          onClick={handleDownloadPng}
          disabled={loading || doc.hasClip || busy !== null}
          className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md text-xs font-semibold bg-[#19232C] text-white hover:bg-[#273542] disabled:bg-[#9BA3B0] disabled:text-white/90 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C] focus-visible:ring-offset-1"
        >
          <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{busy === 'png' ? 'Rendering…' : 'Download PNG'}</span>
        </button>

        <button
          type="button"
          onClick={handleDownloadSvg}
          disabled={loading || doc.hasClip || busy !== null}
          className="sm:w-44 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md text-xs font-semibold bg-white border border-[#CBD5E1] text-[#19232C] hover:border-[#19232C] disabled:opacity-55 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C] focus-visible:ring-offset-1"
        >
          <FileCode2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Download SVG</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#53627A]">
        <span>SVG includes font files and cropped images. Choose PNG to flatten the post.</span>
        {notice && (
          <span
            role="status"
            className={`inline-flex items-center gap-1 font-semibold ${
              notice.kind === 'error' ? 'text-[#B42318]' : 'text-[#1D4ED8]'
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
