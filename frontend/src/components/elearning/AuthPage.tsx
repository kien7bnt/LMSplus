import React, { useState } from 'react';
import { UserRole } from '../../types/elearning';
import { AuthenticatedUser, apiLogin, apiRegister } from '../../api/elearningClient';
import { Btn, errMsg } from '../../teaching/ui';

export const ROLE_DISPLAY_LABELS: Record<UserRole, string> = {
  STUDENT: 'Học viên',
  INSTRUCTOR: 'Giảng viên',
  PERSONAL_TEACHER: 'Giảng viên độc lập',
  TEACHING_ASSISTANT: 'Trợ giảng',
  HEAD_OF_DEPARTMENT: 'Trưởng bộ môn',
  HEAD_OF_UNIT: 'Trưởng đơn vị',
  ACADEMIC_STAFF: 'Giáo vụ / Đào tạo',
  ADMIN: 'Quản trị hệ thống',
  SUPER_ADMIN: 'Quản trị tối cao',
};

const EXTRA_ROLE_LABELS: Record<string, string> = {
  ASSISTANT: 'Trợ giảng',
  CONTENT_ADMIN: 'Quản trị nội dung',
  FINANCE: 'Kế toán / Tài chính',
  AUDITOR: 'Kiểm tra chất lượng',
};

/** Chuyển mã vai trò sang tên hiển thị tiếng Việt, không để lộ mã kỹ thuật thô. */
export function getRoleDisplayName(
  role?: string | null,
  customLabels?: Record<string, string>
): string {
  if (!role) return 'Thành viên';
  const raw = String(role).trim();
  const normalized = raw.toUpperCase();
  if (customLabels?.[raw]) return customLabels[raw];
  if (customLabels?.[normalized]) return customLabels[normalized];
  return (
    (ROLE_DISPLAY_LABELS as Record<string, string>)[normalized] ||
    EXTRA_ROLE_LABELS[normalized] ||
    'Thành viên'
  );
}

const SHOW_DEMO_ACCOUNTS = !import.meta.env.PROD || import.meta.env.VITE_SHOW_DEMO_ACCOUNTS === 'true';

/** Tài khoản dùng thử — chỉ hiển thị ở môi trường phát triển cục bộ hoặc staging được cấu hình. */
const DEMO_ACCOUNTS: Array<{ name: string; email: string }> = SHOW_DEMO_ACCOUNTS
  ? [
      { name: 'GV Listening', email: 'eng.hungtq@example.com' },
      { name: 'GV Reading', email: 'eng.maibn@example.com' },
      { name: 'Trưởng BM', email: 'eng.huypq@example.com' },
      { name: 'HV Minh Anh', email: 'toeic.hv01@example.com' },
      { name: 'HV Gia Huy', email: 'toeic.hv02@example.com' },
      { name: 'Quản trị', email: 'admin@lmsplus.edu.vn' },
    ]
  : [];

const MailIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="5" width="18" height="14" rx="2.5" />
    <path d="m3 7 9 6 9-6" />
  </svg>
);

const LockIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="5" y="11" width="14" height="10" rx="2.5" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
);

const EyeIcon = ({ open }: { open: boolean }) =>
  open ? (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z" />
      <circle cx="12" cy="12" r="2.8" />
    </svg>
  ) : (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10.7 5.1A9.8 9.8 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1" />
      <path d="M6.6 6.6A17.7 17.7 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6" />
      <path d="m2 2 20 20" />
    </svg>
  );

interface AuthPageProps {
  onAuthSuccess: (user: AuthenticatedUser, message: string) => void;
}

const AuthPreviewCard: React.FC = () => (
  <aside className="auth-preview-pane auth-preview-pane--photo" aria-hidden="true">
    <img
      src="/images/login-hero.jpg"
      alt=""
      className="auth-preview-photo"
      loading="eager"
      decoding="async"
    />
  </aside>
);

export const AuthPage: React.FC<AuthPageProps> = ({ onAuthSuccess }) => {
  const [mode, setMode] = useState<'LOGIN' | 'REGISTER'>('LOGIN');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [studentCode, setStudentCode] = useState('');
  const [accountType, setAccountType] = useState<'STUDENT' | 'PERSONAL_TEACHER'>('STUDENT');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const switchMode = (next: 'LOGIN' | 'REGISTER') => {
    setMode(next);
    setErrorMsg(null);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!identifier.trim() || !password) {
      setErrorMsg('Vui lòng nhập Email (hoặc mã số) và mật khẩu.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiLogin(identifier.trim(), password);
      onAuthSuccess(res.user, `Chào mừng ${res.user.full_name} quay trở lại!`);
    } catch (err: unknown) {
      setErrorMsg(errMsg(err) || 'Email hoặc mật khẩu không chính xác.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!fullName.trim() || !email.trim()) {
      setErrorMsg('Vui lòng nhập họ tên và email.');
      return;
    }
    if (regPassword.length < 6) {
      setErrorMsg('Mật khẩu cần tối thiểu 6 ký tự.');
      return;
    }
    if (regPassword !== regConfirm) {
      setErrorMsg('Mật khẩu xác nhận chưa trùng khớp.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRegister({
        full_name: fullName.trim(),
        email: email.trim(),
        code: studentCode.trim() || undefined,
        password: regPassword,
        account_type: accountType,
      });
      onAuthSuccess(res.user, `Tạo tài khoản thành công. Chào mừng ${res.user.full_name}!`);
    } catch (err: unknown) {
      setErrorMsg(errMsg(err) || 'Không thể tạo tài khoản. Vui lòng thử lại.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-shell">
      <div className="auth-split">
        <section className="auth-form-pane">
          <div className="auth-brand-row">
            <img
              src="/images/edusoft-logo.png"
              alt="Logo Edusoft"
              className="auth-brand-logo"
            />
            <span className="auth-brand-name">EDUSOFT</span>
          </div>

          <div>
            <h1 className="auth-title">
              {mode === 'LOGIN'
                ? 'Đăng nhập'
                : accountType === 'PERSONAL_TEACHER'
                  ? 'Đăng ký giáo viên cá nhân'
                  : 'Tạo tài khoản học viên'}
            </h1>
            <p className="auth-subtitle">
              {mode === 'LOGIN' ? (
                <>
                  Chưa có tài khoản?{' '}
                  <button type="button" className="auth-link-btn" onClick={() => switchMode('REGISTER')}>
                    Đăng ký ngay
                  </button>
                </>
              ) : (
                <>
                  Đã có tài khoản?{' '}
                  <button type="button" className="auth-link-btn" onClick={() => switchMode('LOGIN')}>
                    Đăng nhập
                  </button>
                </>
              )}
            </p>
          </div>

          {errorMsg && (
            <div role="alert" className="auth-error">
              {errorMsg}
            </div>
          )}

          {mode === 'LOGIN' ? (
            <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <label className="auth-field">
                <span className="auth-field__label">Email hoặc mã số</span>
                <div className="auth-input-wrap">
                  <span className="auth-input-icon"><MailIcon /></span>
                  <input
                    className="auth-input"
                    type="text"
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="ten@lmsplus.edu.vn"
                  />
                </div>
              </label>

              <label className="auth-field">
                <span className="auth-field__label">Mật khẩu</span>
                <div className="auth-input-wrap">
                  <span className="auth-input-icon"><LockIcon /></span>
                  <input
                    className="auth-input auth-input--password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Nhập mật khẩu"
                  />
                  <button
                    type="button"
                    className="auth-eye-btn"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  >
                    <EyeIcon open={showPassword} />
                  </button>
                </div>
              </label>

              <div className="auth-helper-row">
                <span className="auth-helper-note">Cần cấp lại mật khẩu? Liên hệ quản trị viên.</span>
              </div>

              <Btn type="submit" variant="primary" loading={submitting} className="auth-submit-btn">
                Đăng nhập
              </Btn>

              {SHOW_DEMO_ACCOUNTS && DEMO_ACCOUNTS.length > 0 && (
                <div className="auth-demo-box">
                  <span className="auth-demo-box__label">Tài khoản thử nghiệm (chỉ môi trường dev):</span>
                  <div className="auth-demo-chips">
                    {DEMO_ACCOUNTS.map((acc) => (
                      <button
                        key={acc.email}
                        type="button"
                        className={`auth-demo-chip${identifier === acc.email ? ' is-active' : ''}`}
                        onClick={() => {
                          setIdentifier(acc.email);
                          setPassword('Demo@123456');
                          setErrorMsg(null);
                        }}
                      >
                        {acc.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <p className="auth-terms">
                Sử dụng tài khoản được nhà trường hoặc trung tâm cấp để truy cập bài giảng và lịch học.
              </p>
            </form>
          ) : (
            <form onSubmit={handleRegister} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div
                role="radiogroup"
                aria-label="Loại tài khoản"
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 6,
                  padding: 4,
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-surface-subtle)',
                }}
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={accountType === 'STUDENT'}
                  onClick={() => setAccountType('STUDENT')}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 'var(--radius-sm)',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 13,
                    fontWeight: 600,
                    background: accountType === 'STUDENT' ? 'var(--bg-surface)' : 'transparent',
                    color: accountType === 'STUDENT' ? 'var(--brand-ink)' : 'var(--text-secondary)',
                    boxShadow: accountType === 'STUDENT' ? 'var(--shadow-xs)' : 'none',
                  }}
                >
                  Học viên
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={accountType === 'PERSONAL_TEACHER'}
                  onClick={() => setAccountType('PERSONAL_TEACHER')}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 'var(--radius-sm)',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 13,
                    fontWeight: 600,
                    background: accountType === 'PERSONAL_TEACHER' ? 'var(--bg-surface)' : 'transparent',
                    color: accountType === 'PERSONAL_TEACHER' ? 'var(--brand-ink)' : 'var(--text-secondary)',
                    boxShadow: accountType === 'PERSONAL_TEACHER' ? 'var(--shadow-xs)' : 'none',
                  }}
                >
                  Giáo viên độc lập
                </button>
              </div>
              {accountType === 'PERSONAL_TEACHER' && (
                <div
                  style={{
                    fontSize: 12.5,
                    color: 'var(--text-secondary)',
                    background: 'var(--brand-tint)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '8px 10px',
                    lineHeight: 1.45,
                  }}
                >
                  Hệ thống tự thiết lập không gian giảng dạy riêng chỉ cho bạn — tự tạo <strong>môn học</strong>, <strong>lớp học</strong>, <strong>bài giảng</strong> và mở buổi học ngay mà không cần trung tâm.
                </div>
              )}
              <label className="auth-field">
                <span className="auth-field__label">Họ và tên</span>
                <input
                  className="auth-input auth-input--no-icon"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="vd: Lê Minh Khôi"
                />
              </label>
              <label className="auth-field">
                <span className="auth-field__label">Email</span>
                <div className="auth-input-wrap">
                  <span className="auth-input-icon"><MailIcon /></span>
                  <input
                    className="auth-input"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="khoi@lmsplus.edu.vn"
                  />
                </div>
              </label>
              {accountType === 'STUDENT' && (
                <label className="auth-field">
                  <span className="auth-field__label">Mã học viên (không bắt buộc)</span>
                  <input
                    className="auth-input auth-input--no-icon"
                    type="text"
                    value={studentCode}
                    onChange={(e) => setStudentCode(e.target.value)}
                    placeholder="Để trống nếu chưa có mã"
                  />
                </label>
              )}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))', gap: '12px' }}>
                <label className="auth-field">
                  <span className="auth-field__label">Mật khẩu</span>
                  <input
                    className="auth-input auth-input--no-icon"
                    type="password"
                    autoComplete="new-password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Tối thiểu 6 ký tự"
                  />
                </label>
                <label className="auth-field">
                  <span className="auth-field__label">Nhập lại</span>
                  <input
                    className="auth-input auth-input--no-icon"
                    type="password"
                    autoComplete="new-password"
                    value={regConfirm}
                    onChange={(e) => setRegConfirm(e.target.value)}
                    placeholder="Nhập lại mật khẩu"
                  />
                </label>
              </div>
              <Btn type="submit" variant="primary" loading={submitting} className="auth-submit-btn">
                Tạo tài khoản
              </Btn>
            </form>
          )}
        </section>

        <AuthPreviewCard />
      </div>
    </div>
  );
};
