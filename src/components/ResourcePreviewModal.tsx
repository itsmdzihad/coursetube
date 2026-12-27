import React, { useEffect, useState } from 'react';
import { X, Download, ExternalLink, Copy, Check, Loader2 } from 'lucide-react';
import { api } from '../api';
import type { ResourceItem } from '../types';
import { formatBytes } from '../utils';

interface ResourcePreviewModalProps {
  courseId: string;
  resource: ResourceItem | null;
  onClose: () => void;
}

export const ResourcePreviewModal: React.FC<ResourcePreviewModalProps> = ({
  courseId,
  resource,
  onClose,
}) => {
  const [textContent, setTextContent] = useState<string | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const isTextLike = resource && ['text', 'code'].includes(resource.category);
  const isPdf = resource?.category === 'pdf';
  const isImage = resource?.category === 'image';
  const isHtml = resource?.category === 'html';
  const isAudio = resource?.category === 'audio';

  useEffect(() => {
    if (!resource) {
      setTextContent(null);
      setBlobUrl(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setTextContent(null);
    setBlobUrl(null);

    if (isTextLike) {
      api.previewResource(courseId, resource.id)
        .then((res) => {
          if (!cancelled) setTextContent(res.content);
        })
        .catch(() => {
          if (!cancelled) setTextContent('Could not load preview. Please reconnect the folder or download the file.');
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    } else {
      api.getResourceUrl(courseId, resource.id)
        .then((url) => {
          if (!cancelled) setBlobUrl(url);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [courseId, resource, isTextLike]);

  if (!resource) return null;

  const handleCopy = async () => {
    if (!textContent) return;
    await navigator.clipboard.writeText(textContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="animate-modal-in flex h-[86vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
        }}
      >
        <div
          className="flex items-center justify-between gap-3 border-b px-5 py-3.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="min-w-0">
            <h3 className="truncate text-sm font-bold">{resource.fileName}</h3>
            <p className="truncate text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              {resource.relPath} • {formatBytes(resource.size)}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {isTextLike && textContent && (
              <button
                onClick={handleCopy}
                className="flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs hover:bg-[var(--bg-hover)]"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            )}
            {blobUrl && (
              <>
                <a
                  href={blobUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs hover:bg-[var(--bg-hover)]"
                  style={{ borderColor: 'var(--border-strong)' }}
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Open
                </a>
                <a
                  href={blobUrl}
                  download={resource.fileName}
                  className="flex h-8 items-center gap-1.5 rounded-lg bg-[#ff0033] px-3 text-xs font-semibold text-white hover:bg-[#e6002e]"
                >
                  <Download className="h-3.5 w-3.5" /> Download
                </a>
              </>
            )}
            <button
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-secondary)' }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto" style={{ backgroundColor: 'var(--bg-app)' }}>
          {loading ? (
            <div className="flex h-full items-center justify-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <Loader2 className="h-5 w-5 animate-spin text-[#ff0033]" /> Loading file...
            </div>
          ) : (isPdf || isHtml) && blobUrl ? (
            <iframe
              src={blobUrl}
              title={resource.fileName}
              className="h-full w-full border-0 bg-white"
            />
          ) : isImage && blobUrl ? (
            <div className="flex h-full items-center justify-center p-6">
              <img src={blobUrl} alt={resource.fileName} className="max-h-full max-w-full rounded-lg object-contain shadow-lg" />
            </div>
          ) : isAudio && blobUrl ? (
            <div className="flex h-full flex-col items-center justify-center gap-4 p-8">
              <p className="text-sm font-medium">{resource.fileName}</p>
              <audio src={blobUrl} controls className="w-full max-w-lg" />
            </div>
          ) : isTextLike ? (
            <pre className="min-h-full whitespace-pre-wrap break-words p-5 font-mono text-xs leading-relaxed">
              {textContent}
            </pre>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
              <p className="text-sm font-medium">Preview isn&apos;t available for {resource.ext || 'this file'} files.</p>
              {blobUrl && (
                <a
                  href={blobUrl}
                  download={resource.fileName}
                  className="flex items-center gap-2 rounded-full bg-[#ff0033] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#e6002e]"
                >
                  <Download className="h-4 w-4" /> Download {resource.fileName}
                </a>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
