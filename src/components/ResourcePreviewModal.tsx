import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, Copy, Check, Loader2 } from 'lucide-react';
import { Dialog } from './Dialog';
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
    <Dialog title={resource.fileName} wide onClose={onClose}>
      <div className="resource-tools">
        <span className="truncate text-xs text-[var(--text-secondary)]" title={resource.relPath}>
          {formatBytes(resource.size)} · {resource.relPath}
        </span>
        {isTextLike && textContent && (
          <button onClick={handleCopy} className="pill">
            {copied ? <Check size={16} /> : <Copy size={16} />}{copied ? 'Copied' : 'Copy'}
          </button>
        )}
        {blobUrl && (
          <div className="flex gap-2">
            <a href={blobUrl} target="_blank" rel="noreferrer" className="pill"><ExternalLink size={16} />Open</a>
            <a href={blobUrl} download={resource.fileName} className="pill contrast"><Download size={16} />Download</a>
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto rounded-xl bg-[var(--bg-app)]">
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
    </Dialog>
  );
};
