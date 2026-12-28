import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Badge,
  Btn,
  EmptyState,
  ErrorState,
  Field,
  Loading,
  Modal,
  NumberInput,
  PageHeader,
  SearchInput,
  SegmentedControl,
  ViewModeToggle,
  errMsg,
  fmtDate,
  useAsync,
  useDebounced,
  useToast,
} from '../../teaching/ui';
import { IconPlay, IconPlus } from '../../teaching/components/Icons';
import { PersonalLessonItem, personalApi } from '../api';

export const MyLessonsPage: React.FC = () => {
  const nav = useNavigate();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [filterMode, setFilterMode] = useState<'ALL' | 'FAVORITE' | 'ARCHIVED'>('ALL');
  const [subject, setSubject] = useState('');
  const [folderId, setFolderId] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [createOpen, setCreateOpen] = useState(sp.get('create') === '1');
  const [newFolderName, setNewFolderName] = useState('');
  const [folderModalOpen, setFolderModalOpen] = useState(false);

  const req = useAsync(
    () =>
      personalApi.listLessons({
        q: dq || undefined,
        subject: subject || undefined,
        folder_id: folderId || undefined,
        favorite: filterMode === 'FAVORITE' ? 1 : undefined,
        archived: filterMode === 'ARCHIVED' ? 1 : undefined,
      }),
    [dq, subject, folderId, filterMode]
  );
  const foldersReq = useAsync(() => personalApi.listFolders(), []);

  const items = req.data?.items || [];
  const facets = req.data?.facets || { subjects: [], levels: [], skills: [], tags: [] };

  const handleTeachNow = async (lesson: PersonalLessonItem) => {
    try {
      const res = await personalApi.instantSession({ lesson_id: lesson.id, title: lesson.title });
      toast({ tone: 'success', title: 'Đã mở buổi dạy từ bài giảng', detail: `Mã: ${res.session.join_code || ''}` });
      nav(`/personal/sessions/${res.session.session_id}/room`);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không mở được buổi học', detail: errMsg(ex) });
    }
  };

  const handleToggleFav = async (lesson: PersonalLessonItem) => {
    try {
      await personalApi.updateLesson(lesson.id, { is_favorite: !lesson.is_favorite });
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Lỗi cập nhật yêu thích', detail: errMsg(ex) });
    }
  };

  const handleDuplicate = async (lesson: PersonalLessonItem) => {
    try {
      await personalApi.duplicateLesson(lesson.id);
      toast({ tone: 'success', title: 'Đã nhân bản bài giảng' });
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không nhân bản được', detail: errMsg(ex) });
    }
  };

  const handleArchiveToggle = async (lesson: PersonalLessonItem) => {
    try {
      await personalApi.updateLesson(lesson.id, { archived: !lesson.archived_at });
      toast({ tone: 'success', title: lesson.archived_at ? 'Đã khôi phục bài giảng' : 'Đã lưu trữ bài giảng' });
      req.reload();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không thực hiện được', detail: errMsg(ex) });
    }
  };

  const createFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    try {
      await personalApi.createFolder(newFolderName.trim());
      setNewFolderName('');
      setFolderModalOpen(false);
      foldersReq.reload();
      toast({ tone: 'success', title: 'Đã tạo thư mục' });
    } catch (ex) {
      toast({ tone: 'error', title: 'Không tạo được thư mục', detail: errMsg(ex) });
    }
  };

  const subtitle = useMemo(() => `Tổng ${items.length.toLocaleString('vi-VN')} bài giảng độc lập`, [items.length]);

  return (
    <div className="t-page">
      <PageHeader
        title="Thư viện bài giảng"
        subtitle={subtitle}
        actions={
          <div className="t-actions">
            <Btn variant="secondary" onClick={() => setFolderModalOpen(true)}>+ Thư mục</Btn>
            <Btn variant="primary" icon={<IconPlus size={15} />} onClick={() => setCreateOpen(true)}>
              Tạo bài giảng
            </Btn>
          </div>
        }
      />

      <div className="trn-filter-row" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div className="trn-filter-row__search" style={{ minWidth: 220 }}>
          <SearchInput value={q} onChange={setQ} placeholder="Tìm tên bài giảng, chủ đề, thẻ, kỹ năng…" label="Tìm bài giảng" />
        </div>
        <SegmentedControl
          size="md"
          ariaLabel="Lọc danh sách bài giảng"
          value={filterMode}
          onChange={setFilterMode}
          options={[
            { value: 'ALL', label: 'Tất cả' },
            { value: 'FAVORITE', label: 'Yêu thích' },
            { value: 'ARCHIVED', label: 'Lưu trữ' },
          ]}
        />
        {facets.subjects.length > 0 && (
          <select className="t-input" style={{ width: 'auto', minWidth: 160 }} value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Lọc theo môn học">
            <option value="">Tất cả môn học</option>
            {facets.subjects.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        )}
        {(foldersReq.data?.items || []).length > 0 && (
          <select className="t-input" style={{ width: 'auto', minWidth: 160 }} value={folderId} onChange={(e) => setFolderId(e.target.value)} aria-label="Lọc theo thư mục">
            <option value="">Tất cả thư mục</option>
            {(foldersReq.data?.items || []).map((f) => <option key={f.id} value={f.id}>{f.name} ({f.lessons_count})</option>)}
          </select>
        )}
        <ViewModeToggle mode={viewMode} onChange={setViewMode} />
      </div>

      {req.loading && !req.data && <Loading rows={4} />}
      {req.error && <ErrorState error={req.error} onRetry={req.reload} />}

      {!req.loading && !req.error && items.length === 0 && (
        <EmptyState
          title="Chưa có bài giảng nào"
          text="Tạo bài giảng độc lập chỉ với tên bài — không cần khóa học, chương hay trung tâm."
          action={<Btn variant="primary" icon={<IconPlus size={15} />} onClick={() => setCreateOpen(true)}>Tạo bài giảng đầu tiên</Btn>}
        />
      )}

      {items.length > 0 && viewMode === 'grid' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: 14 }}>
          {items.map((l) => (
            <div
              key={l.id}
              style={{
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-md)',
                padding: 16,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <Link to={`/personal/lessons/${l.id}`} style={{ fontWeight: 700, fontSize: 15, color: 'var(--text-primary)' }}>
                  {l.title}
                </Link>
                <button
                  type="button"
                  onClick={() => void handleToggleFav(l)}
                  aria-label={l.is_favorite ? 'Bỏ yêu thích' : 'Thêm yêu thích'}
                  style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: l.is_favorite ? 'var(--status-warning)' : 'var(--text-muted)', fontSize: 16 }}
                >
                  {l.is_favorite ? '★' : '☆'}
                </button>
              </div>
              <div className="t-sub t-small tabular-nums">
                {[l.subject_label, l.topic_label, l.level_label].filter(Boolean).join(' · ') || 'Chưa gắn phân loại'}
              </div>
              <div className="t-sub t-small tabular-nums">
                {l.duration_minutes} phút · {l.blocks_count} khối · Dùng {l.usage_count} lần · {l.publish_status === 'PUBLISHED' ? `v${l.published_version}` : 'Nháp'}
              </div>
              <div className="t-actions" style={{ marginTop: 'auto', paddingTop: 6, flexWrap: 'wrap' }}>
                <Btn small variant="primary" icon={<IconPlay size={13} />} onClick={() => void handleTeachNow(l)}>Dạy ngay</Btn>
                <Link className="t-btn t-btn--secondary t-btn--sm" to={`/personal/lessons/${l.id}`}>Soạn</Link>
                <Btn small variant="ghost" onClick={() => void handleDuplicate(l)}>Nhân bản</Btn>
                <Btn small variant="ghost" onClick={() => void handleArchiveToggle(l)}>{l.archived_at ? 'Khôi phục' : 'Lưu trữ'}</Btn>
              </div>
            </div>
          ))}
        </div>
      )}

      {items.length > 0 && viewMode === 'table' && (
        <div className="t-table-card t-table-wrap">
          <table className="t-table">
            <thead>
              <tr>
                <th>Bài giảng</th>
                <th>Môn / Chủ đề</th>
                <th className="t-num-col">Thời lượng</th>
                <th className="t-num-col">Đã dùng</th>
                <th>Trạng thái</th>
                <th className="t-date-col">Cập nhật</th>
                <th className="t-actions-col">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {items.map((l) => (
                <tr key={l.id}>
                  <td><Link to={`/personal/lessons/${l.id}`} className="t-row-link"><strong>{l.title}</strong></Link></td>
                  <td className="t-sub">{[l.subject_label, l.topic_label].filter(Boolean).join(' · ') || '—'}</td>
                  <td className="t-num-col tabular-nums">{l.duration_minutes}p</td>
                  <td className="t-num-col tabular-nums">{l.usage_count}</td>
                  <td><span style={{ fontWeight: 600, color: l.publish_status === 'PUBLISHED' ? 'var(--status-success)' : 'var(--text-secondary)' }}>{l.publish_status === 'PUBLISHED' ? `Đã xuất bản (v${l.published_version})` : 'Bản nháp'}</span></td>
                  <td className="t-date-col">{l.updated_at ? fmtDate(l.updated_at) : '—'}</td>
                  <td className="t-actions-col">
                    <div className="t-actions">
                      <Btn small variant="primary" onClick={() => void handleTeachNow(l)}>Dạy ngay</Btn>
                      <Btn small variant="ghost" onClick={() => void handleDuplicate(l)}>Nhân bản</Btn>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {createOpen && (
        <CreateLessonModal
          folders={foldersReq.data?.items || []}
          onClose={() => {
            setCreateOpen(false);
            if (sp.has('create')) {
              const next = new URLSearchParams(sp);
              next.delete('create');
              setSp(next, { replace: true });
            }
          }}
          onCreated={(created) => {
            setCreateOpen(false);
            nav(`/personal/lessons/${created.id}`);
          }}
        />
      )}

      {folderModalOpen && (
        <Modal
          title="Tạo thư mục bài giảng"
          onClose={() => setFolderModalOpen(false)}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setFolderModalOpen(false)}>Hủy</Btn>
              <Btn variant="primary" type="submit" form="pl-folder-form">Tạo thư mục</Btn>
            </>
          }
        >
          <form id="pl-folder-form" onSubmit={createFolder}>
            <Field label="Tên thư mục" required>
              <input className="t-input" value={newFolderName} onChange={(e) => setNewFolderName(e.target.value)} placeholder="VD: TOEIC Reading, Ngữ pháp cơ bản..." required />
            </Field>
          </form>
        </Modal>
      )}
    </div>
  );
};

const CreateLessonModal: React.FC<{
  folders: Array<{ id: string; name: string }>;
  onClose: () => void;
  onCreated: (lesson: PersonalLessonItem) => void;
}> = ({ folders, onClose, onCreated }) => {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [subjectLabel, setSubjectLabel] = useState('');
  const [topicLabel, setTopicLabel] = useState('');
  const [levelLabel, setLevelLabel] = useState('');
  const [duration, setDuration] = useState('45');
  const [skillsText, setSkillsText] = useState('');
  const [folderId, setFolderId] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    try {
      const created = await personalApi.createLesson({
        title: title.trim(),
        subject_label: subjectLabel.trim(),
        topic_label: topicLabel.trim(),
        level_label: levelLabel.trim(),
        duration_minutes: Number(duration) || 45,
        folder_id: folderId || null,
        skills: skillsText.split(',').map((s) => s.trim()).filter(Boolean),
      });
      toast({ tone: 'success', title: 'Đã tạo bài giảng độc lập' });
      onCreated(created);
    } catch (ex) {
      toast({ tone: 'error', title: 'Không tạo được bài giảng', detail: errMsg(ex) });
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Tạo bài giảng mới"
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>Hủy</Btn>
          <Btn variant="primary" type="submit" form="pl-create-form" loading={busy}>Tạo &amp; Mở trình soạn</Btn>
        </>
      }
    >
      <form id="pl-create-form" onSubmit={submit} className="t-form-grid">
        <Field label="Tên bài giảng" required wide>
          <input className="t-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="VD: TOEIC Part 5 — Word Formation" required autoFocus />
        </Field>
        <Field label="Môn học (tùy chọn)">
          <input className="t-input" value={subjectLabel} onChange={(e) => setSubjectLabel(e.target.value)} placeholder="VD: TOEIC Reading" />
        </Field>
        <Field label="Chủ đề (tùy chọn)">
          <input className="t-input" value={topicLabel} onChange={(e) => setTopicLabel(e.target.value)} placeholder="VD: Từ loại" />
        </Field>
        <Field label="Trình độ (tùy chọn)">
          <input className="t-input" value={levelLabel} onChange={(e) => setLevelLabel(e.target.value)} placeholder="VD: 550–700+" />
        </Field>
        <Field label="Thời lượng dự kiến (phút)">
          <NumberInput className="t-input tabular-nums" value={duration} onChange={(e) => setDuration(e.target.value)} />
        </Field>
        <Field label="Kỹ năng (cách nhau dấu phẩy)" wide>
          <input className="t-input" value={skillsText} onChange={(e) => setSkillsText(e.target.value)} placeholder="VD: Word Formation, Part 5" />
        </Field>
        {folders.length > 0 && (
          <Field label="Thư mục" wide>
            <select className="t-input" value={folderId} onChange={(e) => setFolderId(e.target.value)}>
              <option value="">Không chọn thư mục</option>
              {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </Field>
        )}
      </form>
    </Modal>
  );
};
