/**
 * Component đính kèm & xem trước Media câu hỏi (Ảnh / Audio / Video):
 * - Hỗ trợ tải tệp từ máy (qua POST /banks/question-media + storageAdapter) HOẶC dán liên kết URL ngoài.
 * - Hai chế độ: compact (nút nhỏ cạnh phương án / ô ghép đôi) và full (cho đề bài, giải thích, ngữ cảnh chùm).
 */
import React, { useRef, useState } from 'react';
import { masterApi } from '../api';
import type { QuestionMediaItem, QuestionMediaType } from '../apiTypes';
import { errMsg } from '../ui';
import { IconAudio, IconImage, IconLink, IconUpload, IconVideo, IconX } from './Icons';

export interface QuestionMediaControlProps {
  courseId?: string | null;
  url?: string | null;
  mediaType?: QuestionMediaType;
  items?: QuestionMediaItem[] | null;
  multiple?: boolean;
  maxItems?: number;
  allowedTypes?: Array<'image' | 'audio' | 'video'>;
  onChange: (url: string | null, mediaType: QuestionMediaType) => void;
  onItemsChange?: (items: QuestionMediaItem[]) => void;
  label?: string;
  compact?: boolean;
  disabled?: boolean;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không đọc được tệp đã chọn.'));
    reader.readAsDataURL(file);
  });
}

function inferMediaTypeFromUrl(rawUrl: string, fallback: QuestionMediaType = 'image'): QuestionMediaType {
  if (/\.(mp3|wav|ogg|m4a|aac|flac)(\?.*)?$/i.test(rawUrl)) return 'audio';
  if (/\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(rawUrl) || /youtube\.com|youtu\.be/i.test(rawUrl)) return 'video';
  if (/\.(png|jpe?g|gif|webp)(\?.*)?$/i.test(rawUrl) || /^data:image\//i.test(rawUrl)) return 'image';
  return fallback;
}

export const QuestionMediaPreview: React.FC<{
  url?: string | null;
  mediaType?: QuestionMediaType;
  compact?: boolean;
}> = ({ url, mediaType, compact = false }) => {
  if (!url) return null;
  const resolvedType = mediaType && mediaType !== 'text' ? mediaType : inferMediaTypeFromUrl(url, 'image');
  if (resolvedType === 'audio') {
    return (
      <div className={compact ? 'qd-media-preview qd-media-preview--compact' : 'qd-media-preview'}>
        <audio controls src={url} className="qd-media-audio" />
      </div>
    );
  }
  if (resolvedType === 'video') {
    const ytMatch = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})/);
    if (ytMatch) {
      return (
        <div className="qd-media-preview">
          <div className="qd-media-video-frame">
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${ytMatch[1]}`}
              title="Video đính kèm câu hỏi"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          </div>
        </div>
      );
    }
    return (
      <div className="qd-media-preview">
        <video controls src={url} className="qd-media-video" />
      </div>
    );
  }
  return (
    <div className={compact ? 'qd-media-preview qd-media-preview--compact' : 'qd-media-preview'}>
      <img src={url} alt="Minh họa câu hỏi" loading="lazy" decoding="async" className={compact ? 'qd-media-img--compact' : 'qd-media-img'} />
    </div>
  );
};

function normalizeSingleMediaType(
  rawType: QuestionMediaType | null | undefined,
  url: string
): 'image' | 'audio' | 'video' {
  if (rawType === 'image' || rawType === 'audio' || rawType === 'video') return rawType;
  const inferred = inferMediaTypeFromUrl(url, 'image');
  return inferred === 'audio' || inferred === 'video' ? inferred : 'image';
}

export function normalizeEditorMediaItems(
  items?: QuestionMediaItem[] | null,
  primaryUrl?: string | null,
  primaryType?: QuestionMediaType | null
): QuestionMediaItem[] {
  const out: QuestionMediaItem[] = [];
  const seen = new Set<string>();
  const pushItem = (rawUrl?: string | null, rawType?: QuestionMediaType | null, caption?: string | null) => {
    const cleanUrl = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (!cleanUrl || seen.has(cleanUrl)) return;
    seen.add(cleanUrl);
    out.push({
      url: cleanUrl,
      media_type: normalizeSingleMediaType(rawType, cleanUrl),
      ...(caption ? { caption } : {}),
    });
  };
  if (primaryUrl) pushItem(primaryUrl, primaryType);
  if (Array.isArray(items)) {
    for (const it of items) {
      if (it && typeof it.url === 'string') {
        pushItem(it.url, it.media_type, it.caption || null);
      }
    }
  }
  return out;
}

export const QuestionMediaGallery: React.FC<{
  items?: QuestionMediaItem[] | null;
  url?: string | null;
  mediaType?: QuestionMediaType | null;
  compact?: boolean;
}> = ({ items, url, mediaType, compact = false }) => {
  const resolved = normalizeEditorMediaItems(items, url, mediaType);
  if (resolved.length === 0) return null;
  return (
    <div className={compact ? 'qd-media-gallery qd-media-gallery--compact' : 'qd-media-gallery'}>
      {resolved.map((it, idx) => (
        <QuestionMediaPreview
          key={`${it.url}-${idx}`}
          url={it.url}
          mediaType={it.media_type}
          compact={compact}
        />
      ))}
    </div>
  );
};

export const QuestionMediaControl: React.FC<QuestionMediaControlProps> = ({
  courseId,
  url,
  mediaType = 'text',
  items,
  multiple,
  maxItems = 10,
  allowedTypes = ['image', 'audio', 'video'],
  onChange,
  onItemsChange,
  label = 'Tệp đính kèm (Ảnh / Audio / Video)',
  compact = false,
  disabled = false,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [urlDraft, setUrlDraft] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const allowMultiple = Boolean(onItemsChange) && (multiple ?? !compact);
  const maxCount = Math.max(1, Number(maxItems) || 10);
  const resolvedItems = normalizeEditorMediaItems(items, url, mediaType);

  const emitItems = (nextItems: QuestionMediaItem[]) => {
    const clean = nextItems.slice(0, maxCount);
    if (onItemsChange) {
      onItemsChange(clean);
      return;
    }
    const first = clean[0];
    onChange(first ? first.url : null, first ? normalizeSingleMediaType(first.media_type, first.url) : 'text');
  };

  const acceptAttr = allowedTypes
    .flatMap((t) =>
      t === 'image'
        ? ['.png', '.jpg', '.jpeg', '.gif', '.webp']
        : t === 'audio'
          ? ['.mp3', '.wav', '.ogg', '.m4a']
          : ['.mp4', '.webm']
    )
    .join(',');

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(e.target.files || []);
    e.target.value = '';
    if (selectedFiles.length === 0) return;
    setErr(null);

    if (!allowMultiple) {
      const file = selectedFiles[0];
      if (file.size > 15 * 1024 * 1024) {
        setErr('Tệp vượt quá giới hạn tối đa 15 MB.');
        return;
      }
      setUploading(true);
      try {
        const base64 = await readAsDataUrl(file);
        const uploaded = await masterApi.uploadQuestionMedia({
          course_id: courseId || undefined,
          file_name: file.name,
          data_base64: base64,
        });
        if (onItemsChange) {
          emitItems([{ url: uploaded.url, media_type: normalizeSingleMediaType(uploaded.media_type, uploaded.url) }]);
        } else {
          onChange(uploaded.url, uploaded.media_type);
        }
      } catch (ex) {
        setErr(errMsg(ex));
      } finally {
        setUploading(false);
      }
      return;
    }

    const remainingSlots = Math.max(0, maxCount - resolvedItems.length);
    if (remainingSlots <= 0) {
      setErr(`Chỉ hỗ trợ tối đa ${maxCount} tệp media cho mỗi câu hỏi.`);
      return;
    }
    const queue = selectedFiles.slice(0, remainingSlots);
    const oversize = queue.find((f) => f.size > 15 * 1024 * 1024);
    if (oversize) {
      setErr(`Tệp "${oversize.name}" vượt quá giới hạn tối đa 15 MB.`);
      return;
    }

    setUploading(true);
    try {
      const nextList = [...resolvedItems];
      for (const file of queue) {
        const base64 = await readAsDataUrl(file);
        const uploaded = await masterApi.uploadQuestionMedia({
          course_id: courseId || undefined,
          file_name: file.name,
          data_base64: base64,
        });
        const mt = normalizeSingleMediaType(uploaded.media_type, uploaded.url);
        if (!nextList.some((x) => x.url === uploaded.url)) {
          nextList.push({ url: uploaded.url, media_type: mt });
        }
      }
      emitItems(nextList);
    } catch (ex) {
      setErr(errMsg(ex));
    } finally {
      setUploading(false);
    }
  };

  if (!compact && disabled && resolvedItems.length === 0) {
    return null;
  }

  if (compact) {
    return (
      <div className="qd-media-compact">
        <input
          ref={fileRef}
          type="file"
          accept={acceptAttr}
          className="qd-hidden-input"
          onChange={handleFileChange}
          disabled={disabled || uploading}
        />
        {!url ? (
          <button
            type="button"
            className="em-qact-icon"
            title="Đính kèm ảnh minh họa"
            aria-label="Đính kèm ảnh minh họa"
            disabled={disabled || uploading}
            onClick={() => fileRef.current?.click()}
          >
            <IconImage size={14} />
          </button>
        ) : (
          <div className="qd-media-compact__chip">
            <img src={url} alt="Ảnh đính kèm" loading="lazy" decoding="async" className="qd-media-compact__thumb" />
            {!disabled && (
              <button
                type="button"
                className="qd-media-compact__clear"
                title="Gỡ ảnh đính kèm"
                aria-label="Gỡ ảnh đính kèm"
                onClick={() => onChange(null, 'text')}
              >
                <IconX size={11} />
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  const renderTypeMeta = (mt: 'image' | 'audio' | 'video', idx: number) => {
    if (mt === 'audio') {
      return (
        <span className="qd-media-item__type">
          <IconAudio size={13} />
          <span>Audio #{idx + 1}</span>
        </span>
      );
    }
    if (mt === 'video') {
      return (
        <span className="qd-media-item__type">
          <IconVideo size={13} />
          <span>Video #{idx + 1}</span>
        </span>
      );
    }
    return (
      <span className="qd-media-item__type">
        <IconImage size={13} />
        <span>Hình ảnh #{idx + 1}</span>
      </span>
    );
  };

  return (
    <div className="qd-media-box">
      <input
        ref={fileRef}
        type="file"
        multiple={allowMultiple}
        accept={acceptAttr}
        className="qd-hidden-input"
        onChange={handleFileChange}
        disabled={disabled || uploading}
      />
      <div className="qd-media-box__head">
        <span className="qd-media-box__label">
          {allowedTypes.includes('audio') ? <IconAudio size={14} /> : allowedTypes.includes('video') ? <IconVideo size={14} /> : <IconImage size={14} />}
          <span>
            {label}
            {resolvedItems.length > 0 ? ` (${resolvedItems.length})` : ''}
          </span>
        </span>
        {!disabled && (
          <div className="qd-media-box__actions">
            <button
              type="button"
              className="em-qact-btn"
              disabled={uploading || (allowMultiple && resolvedItems.length >= maxCount)}
              onClick={() => fileRef.current?.click()}
            >
              <IconUpload size={13} />
              <span>{uploading ? 'Đang tải…' : resolvedItems.length > 0 && allowMultiple ? 'Thêm tệp' : 'Tải tệp lên'}</span>
            </button>
            <button
              type="button"
              className="em-qact-btn"
              disabled={uploading || (allowMultiple && resolvedItems.length >= maxCount)}
              onClick={() => {
                setUrlDraft(allowMultiple ? '' : url || '');
                setShowUrlInput((p) => !p);
              }}
            >
              <IconLink size={13} />
              <span>{showUrlInput ? 'Đóng link' : resolvedItems.length > 0 && allowMultiple ? 'Thêm URL' : 'Dán URL'}</span>
            </button>
            {resolvedItems.length > 0 && (
              <button
                type="button"
                className="em-qact-btn"
                onClick={() => {
                  if (onItemsChange) {
                    emitItems([]);
                  } else {
                    onChange(null, 'text');
                  }
                  setShowUrlInput(false);
                  setUrlDraft('');
                }}
              >
                <IconX size={13} />
                <span>{resolvedItems.length > 1 ? 'Xóa tất cả' : 'Gỡ media'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {showUrlInput && !disabled && (
        <div className="qd-media-box__urlrow">
          <input
            type="url"
            className="t-input t-input--sm"
            placeholder="https://... (ảnh, mp3, mp4 hoặc link YouTube)"
            value={urlDraft}
            onChange={(e) => setUrlDraft(e.target.value)}
          />
          <button
            type="button"
            className="em-qact-btn"
            onClick={() => {
              const trimmed = urlDraft.trim();
              if (!trimmed) {
                if (!allowMultiple) {
                  if (onItemsChange) emitItems([]);
                  else onChange(null, 'text');
                }
                setShowUrlInput(false);
                return;
              }
              const inferred = normalizeSingleMediaType(
                inferMediaTypeFromUrl(trimmed, allowedTypes[0] || 'image'),
                trimmed
              );
              if (allowMultiple) {
                const nextList = resolvedItems.some((x) => x.url === trimmed)
                  ? resolvedItems
                  : [...resolvedItems, { url: trimmed, media_type: inferred }];
                emitItems(nextList);
                setUrlDraft('');
              } else if (onItemsChange) {
                emitItems([{ url: trimmed, media_type: inferred }]);
              } else {
                onChange(trimmed, inferred);
              }
              setShowUrlInput(false);
            }}
          >
            {allowMultiple ? 'Thêm' : 'Áp dụng'}
          </button>
        </div>
      )}

      {err && <div className="t-field__error">{err}</div>}
      {resolvedItems.length > 0 && (
        <div className="qd-media-list">
          {resolvedItems.map((it, idx) => (
            <div key={`${it.url}-${idx}`} className="qd-media-item">
              <div className="qd-media-item__head">
                {renderTypeMeta(normalizeSingleMediaType(it.media_type, it.url), idx)}
                {!disabled && (
                  <button
                    type="button"
                    className="em-qact-btn"
                    onClick={() => {
                      if (onItemsChange) {
                        emitItems(resolvedItems.filter((_, i) => i !== idx));
                      } else {
                        onChange(null, 'text');
                      }
                    }}
                  >
                    <IconX size={12} />
                    <span>Gỡ</span>
                  </button>
                )}
              </div>
              <QuestionMediaPreview url={it.url} mediaType={it.media_type} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
