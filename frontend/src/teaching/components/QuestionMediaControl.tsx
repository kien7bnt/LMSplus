/**
 * Component đính kèm & xem trước Media câu hỏi (Ảnh / Audio / Video):
 * - Hỗ trợ tải tệp từ máy (qua POST /banks/question-media + storageAdapter) HOẶC dán liên kết URL ngoài.
 * - Hai chế độ: compact (nút nhỏ cạnh phương án / ô ghép đôi) và full (cho đề bài, giải thích, ngữ cảnh chùm).
 */
import React, { useRef, useState } from 'react';
import { masterApi } from '../api';
import type { QuestionMediaType } from '../apiTypes';
import { errMsg } from '../ui';
import { IconAudio, IconImage, IconLink, IconUpload, IconVideo, IconX } from './Icons';

export interface QuestionMediaControlProps {
  courseId?: string | null;
  url?: string | null;
  mediaType?: QuestionMediaType;
  allowedTypes?: Array<'image' | 'audio' | 'video'>;
  onChange: (url: string | null, mediaType: QuestionMediaType) => void;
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

export const QuestionMediaControl: React.FC<QuestionMediaControlProps> = ({
  courseId,
  url,
  mediaType = 'text',
  allowedTypes = ['image', 'audio', 'video'],
  onChange,
  label = 'Tệp đính kèm (Ảnh / Audio / Video)',
  compact = false,
  disabled = false,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [urlDraft, setUrlDraft] = useState('');
  const [err, setErr] = useState<string | null>(null);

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
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErr(null);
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
      onChange(uploaded.url, uploaded.media_type);
    } catch (ex) {
      setErr(errMsg(ex));
    } finally {
      setUploading(false);
    }
  };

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

  return (
    <div className="qd-media-box">
      <input
        ref={fileRef}
        type="file"
        accept={acceptAttr}
        className="qd-hidden-input"
        onChange={handleFileChange}
        disabled={disabled || uploading}
      />
      <div className="qd-media-box__head">
        <span className="qd-media-box__label">
          {allowedTypes.includes('audio') ? <IconAudio size={14} /> : allowedTypes.includes('video') ? <IconVideo size={14} /> : <IconImage size={14} />}
          <span>{label}</span>
        </span>
        <div className="qd-media-box__actions">
          <button
            type="button"
            className="em-qact-btn"
            disabled={disabled || uploading}
            onClick={() => fileRef.current?.click()}
          >
            <IconUpload size={13} />
            <span>{uploading ? 'Đang tải…' : 'Tải tệp lên'}</span>
          </button>
          <button
            type="button"
            className="em-qact-btn"
            disabled={disabled || uploading}
            onClick={() => {
              setUrlDraft(url || '');
              setShowUrlInput((p) => !p);
            }}
          >
            <IconLink size={13} />
            <span>{showUrlInput ? 'Đóng link' : 'Dán URL'}</span>
          </button>
          {url && !disabled && (
            <button
              type="button"
              className="em-qact-btn"
              onClick={() => {
                onChange(null, 'text');
                setShowUrlInput(false);
                setUrlDraft('');
              }}
            >
              <IconX size={13} />
              <span>Gỡ media</span>
            </button>
          )}
        </div>
      </div>

      {showUrlInput && (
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
                onChange(null, 'text');
              } else {
                onChange(trimmed, inferMediaTypeFromUrl(trimmed, allowedTypes[0] || 'image'));
              }
              setShowUrlInput(false);
            }}
          >
            Áp dụng
          </button>
        </div>
      )}

      {err && <div className="t-field__error">{err}</div>}
      {url && <QuestionMediaPreview url={url} mediaType={mediaType} />}
    </div>
  );
};
