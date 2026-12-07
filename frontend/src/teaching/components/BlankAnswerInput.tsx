/**
 * Component nhập nhiều đáp án chấp nhận cho mỗi ô trống (Điền khuyết),
 * đồng bộ trải nghiệm EduMate: nhập cách nhau dấu phẩy (,) hoặc chấm phẩy (;)
 * và hiển thị thành các thẻ chip trực quan có thể xóa từng đáp án.
 */
import React, { useEffect, useState } from 'react';
import { IconX } from './Icons';

export interface BlankAnswerInputProps {
  answers: string[];
  onChange: (nextAnswers: string[]) => void;
  placeholder?: string;
  disabled?: boolean;
}

export const BlankAnswerInput: React.FC<BlankAnswerInputProps> = ({
  answers = [],
  onChange,
  placeholder = 'Nhập các đáp án đúng (cách nhau dấu phẩy)...',
  disabled = false,
}) => {
  const [textValue, setTextValue] = useState(answers.join(', '));
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!isFocused) {
      setTextValue(answers.join(', '));
    }
  }, [answers, isFocused]);

  const commit = (raw: string) => {
    const parsed = Array.from(
      new Set(
        raw
          .split(/[,;\n]/)
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
    onChange(parsed);
  };

  return (
    <div className="qd-blank-input">
      <input
        type="text"
        className="t-input t-input--sm"
        disabled={disabled}
        value={textValue}
        placeholder={placeholder}
        onFocus={() => setIsFocused(true)}
        onChange={(e) => {
          const val = e.target.value;
          setTextValue(val);
          commit(val);
        }}
        onBlur={() => {
          setIsFocused(false);
          commit(textValue);
        }}
      />
      {answers.length > 0 && (
        <div className="qd-blank-chips" aria-label="Danh sách đáp án chấp nhận">
          {answers.map((ans, idx) => (
            <span key={`${ans}-${idx}`} className="qd-blank-chip">
              <span>{ans}</span>
              {!disabled && (
                <button
                  type="button"
                  className="qd-blank-chip__remove"
                  aria-label={`Xóa đáp án ${ans}`}
                  onClick={() => {
                    const next = answers.filter((_, i) => i !== idx);
                    onChange(next);
                    setTextValue(next.join(', '));
                  }}
                >
                  <IconX size={11} />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};
