import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ActionMenu,
  Btn,
  Card,
  CodeChip,
  ConfirmDialog,
  ContentTypeSymbol,
  EmptyState,
  ErrorState,
  Field,
  FilterChipBar,
  Loading,
  Modal,
  NumberInput,
  PageHeader,
  SearchInput,
  SearchableSelect,
  SegmentedControl,
  StatCard,
  Tone,
  ViewModeToggle,
  errMsg,
  fmtDate,
  normalizeViText,
  useAsync,
  useToast,
} from '../../teaching/ui';
import {
  IconArchiveBox,
  IconClock,
  IconCopy,
  IconEdit,
  IconFolderTree,
  IconPlay,
  IconPlus,
  IconRestore,
  IconStar,
  IconTrash,
} from '../../teaching/components/Icons';
import { PersonalLessonItem, personalApi } from '../api';

type LessonFilterMode = 'ALL' | 'FAVORITE' | 'ARCHIVED';
type LessonSortMode = 'UPDATED_DESC' | 'USAGE_DESC' | 'TITLE_ASC' | 'DURATION_ASC';

export const MyLessonsPage: React.FC = () => {
  const nav = useNavigate();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();

  const [q, setQ] = useState('');
  const [filterMode, setFilterMode] = useState<LessonFilterMode>('ALL');
  const [subject, setSubject] = useState(sp.get('subject') || '');
  const [folderId, setFolderId] = useState('');
  const [sortBy, setSortBy] = useState<LessonSortMode>('UPDATED_DESC');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [createOpen, setCreateOpen] = useState(sp.get('create') === '1');
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<PersonalLessonItem | null>(null);

  const urlSubject = sp.get('subject') || '';
  useEffect(() => {
    setSubject(urlSubject);
  }, [urlSubject]);

  const activeReq = useAsync(() => personalApi.listLessons({}), []);
  const archivedReq = useAsync(() => personalApi.listLessons({ archived: 1 }), []);
  const foldersReq = useAsync(() => personalApi.listFolders(), []);

  const reloadAll = () => {
    activeReq.reload();
    archivedReq.reload();
    foldersReq.reload();
  };

  const activeLessons = activeReq.data?.items || [];
  const archivedLessons = archivedReq.data?.items || [];
  const folders = foldersReq.data?.items || [];

  const setSubjectWithUrl = (nextSubject: string) => {
    setSubject(nextSubject);
    const nextSp = new URLSearchParams(sp);
    if (nextSubject) nextSp.set('subject', nextSubject);
    else nextSp.delete('subject');
    setSp(nextSp, { replace: true });
  };

  const stats = useMemo(() => {
    let published = 0;
    let draft = 0;
    let fav = 0;
    let totalUsage = 0;
    for (const l of activeLessons) {
      if (l.publish_status === 'PUBLISHED') published += 1;
      else draft += 1;
      if (l.is_favorite) fav += 1;
      totalUsage += l.usage_count || 0;
    }
    return {
      activeCount: activeLessons.length,
      archivedCount: archivedLessons.length,
      published,
      draft,
      fav,
      totalUsage,
    };
  }, [activeLessons, archivedLessons]);

  const subjectOptions = useMemo(() => {
    const unique = new Set<string>();
    for (const s of activeReq.data?.facets?.subjects || []) if (s) unique.add(s);
    for (const l of activeLessons) if (l.subject_label) unique.add(l.subject_label);
    for (const l of archivedLessons) if (l.subject_label) unique.add(l.subject_label);
    if (subject) unique.add(subject);
    return [
      { value: '', label: 'Tất cả môn học' },
      ...Array.from(unique)
        .sort((a, b) => a.localeCompare(b, 'vi'))
        .map((s) => ({ value: s, label: s })),
    ];
  }, [activeReq.data?.facets?.subjects, activeLessons, archivedLessons, subject]);

  const folderOptions = useMemo(
    () => [
      { value: '', label: 'Tất cả thư mục' },
      ...folders.map((f) => ({
        value: f.id,
        label: f.name,
        subtitle: `${f.lessons_count} bài giảng`,
      })),
    ],
    [folders]
  );

  const sourceList = filterMode === 'ARCHIVED' ? archivedLessons : activeLessons;

  const filtered = useMemo(() => {
    const nq = normalizeViText(q);
    const nSub = normalizeViText(subject);
    const list = sourceList.filter((l) => {
      if (filterMode === 'FAVORITE' && !l.is_favorite) return false;
      if (folderId && l.folder_id !== folderId) return false;
      if (nSub) {
        const subHay = normalizeViText(`${l.subject_label || ''} ${l.title || ''}`);
        if (normalizeViText(l.subject_label || '') !== nSub && !subHay.includes(nSub)) return false;
      }
      if (!nq) return true;
      const hay = normalizeViText(
        `${l.title} ${l.code} ${l.subject_label || ''} ${l.topic_label || ''} ${l.level_label || ''} ${l.folder_name || ''} ${(l.skills || []).join(' ')} ${(l.tags || []).join(' ')}`
      );
      return nq.split(/\s+/).every((tk) => hay.includes(tk));
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'USAGE_DESC') {
        return (b.usage_count || 0) - (a.usage_count || 0) || a.title.localeCompare(b.title, 'vi');
      }
      if (sortBy === 'TITLE_ASC') {
        return a.title.localeCompare(b.title, 'vi');
      }
      if (sortBy === 'DURATION_ASC') {
        return (a.duration_minutes || 0) - (b.duration_minutes || 0) || a.title.localeCompare(b.title, 'vi');
      }
      const at = a.updated_at ? new Date(a.updated_at).getTime() : 0;
      const bt = b.updated_at ? new Date(b.updated_at).getTime() : 0;
      return bt - at || a.title.localeCompare(b.title, 'vi');
    });
    return sorted;
  }, [sourceList, filterMode, folderId, subject, q, sortBy]);

  const activeChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; valueLabel: string; onRemove: () => void }> = [];
    if (q.trim()) chips.push({ key: 'q', label: 'Từ khóa', valueLabel: q.trim(), onRemove: () => setQ('') });
    if (subject) chips.push({ key: 'subject', label: 'Môn học', valueLabel: subject, onRemove: () => setSubjectWithUrl('') });
    if (folderId) {
      const fName = folders.find((f) => f.id === folderId)?.name || folderId;
      chips.push({ key: 'folder', label: 'Thư mục', valueLabel: fName, onRemove: () => setFolderId('') });
    }
    return chips;
  }, [q, subject, folderId, folders]);

  const resetFilters = () => {
    setQ('');
    setSubjectWithUrl('');
    setFolderId('');
    setFilterMode('ALL');
    setSortBy('UPDATED_DESC');
  };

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
      reloadAll();
    } catch (ex) {
      toast({ tone: 'error', title: 'Lỗi cập nhật yêu thích', detail: errMsg(ex) });
    }
  };

  const handleDuplicate = async (lesson: PersonalLessonItem) => {
    try {
      await personalApi.duplicateLesson(lesson.id);
      toast({ tone: 'success', title: 'Đã nhân bản bài giảng' });
      reloadAll();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không nhân bản được', detail: errMsg(ex) });
    }
  };

  const handleRestore = async (lesson: PersonalLessonItem) => {
    try {
      await personalApi.updateLesson(lesson.id, { archived: false });
      toast({ tone: 'success', title: 'Đã khôi phục bài giảng', detail: lesson.title });
      reloadAll();
    } catch (ex) {
      toast({ tone: 'error', title: 'Không khôi phục được', detail: errMsg(ex) });
    }
  };

  const confirmArchive = async () => {
    if (!archiveTarget) return;
    await personalApi.updateLesson(archiveTarget.id, { archived: true });
    toast({ tone: 'success', title: 'Đã lưu trữ bài giảng', detail: archiveTarget.title });
    setArchiveTarget(null);
    reloadAll();
  };

  const createFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setCreatingFolder(true);
    try {
      await personalApi.createFolder(newFolderName.trim());
      setNewFolderName('');
      foldersReq.reload();
      toast({ tone: 'success', title: 'Đã tạo thư mục' });
    } catch (ex) {
      toast({ tone: 'error', title: 'Không tạo được thư mục', detail: errMsg(ex) });
    } finally {
      setCreatingFolder(false);
    }
  };

  const deleteFolder = async (id: string, name: string) => {
    try {
      await personalApi.deleteFolder(id);
      if (folderId === id) setFolderId('');
      foldersReq.reload();
      reloadAll();
      toast({ tone: 'success', title: `Đã xóa thư mục "${name}"` });
    } catch (ex) {
      toast({ tone: 'error', title: 'Không xóa được thư mục', detail: errMsg(ex) });
    }
  };

  const loading = (activeReq.loading && !activeReq.data) || (archivedReq.loading && !archivedReq.data);
  const error = activeReq.error || archivedReq.error;
  const totalAll = activeLessons.length + archivedLessons.length;

  return (
    <div className="t-page">
      <PageHeader
        title="Thư viện bài giảng"
        subtitle={`Tổng ${stats.activeCount.toLocaleString('vi-VN')} bài giảng độc lập · ${stats.published} đã xuất bản · ${stats.fav} yêu thích`}
        actions={
          <div className="t-actions" style={{ flexWrap: 'wrap' }}>
            <Btn variant="secondary" icon={<IconFolderTree size={15} />} onClick={() => setFolderModalOpen(true)}>
              Thư mục ({folders.length})
            </Btn>
            <Btn variant="primary" icon={<IconPlus size={15} />} onClick={() => setCreateOpen(true)}>
              Tạo bài giảng
            </Btn>
          </div>
        }
      />

      {/* KPI Strip phẳng 4 ô */}
      <div className="t-stats" style={{ marginBottom: 16 }}>
        <StatCard
          label="Bài giảng đang dùng"
          value={stats.activeCount}
          hint={`${stats.archivedCount} bài trong lưu trữ`}
          icon={<ContentTypeSymbol kind="lesson" size="sm" />}
        />
        <StatCard
          label="Đã xuất bản"
          value={stats.published}
          hint={`${stats.draft} bản nháp`}
          tone={stats.published > 0 ? 'success' : 'default'}
          icon={<ContentTypeSymbol kind="course" size="sm" />}
        />
        <StatCard
          label="Yêu thích"
          value={stats.fav}
          hint="Đánh dấu để mở nhanh"
          icon={<ContentTypeSymbol kind="quiz" size="sm" />}
        />
        <StatCard
          label="Lượt giảng dạy"
          value={stats.totalUsage}
          hint="Tổng số buổi đã sử dụng"
          icon={<ContentTypeSymbol kind="class" size="sm" />}
        />
      </div>

      {/* Thanh lọc & sắp xếp inline gọn gàng */}
      <div className="p-cls-toolbar">
        <div className="p-cls-toolbar__left">
          <SegmentedControl<LessonFilterMode>
            size="sm"
            ariaLabel="Lọc danh sách bài giảng"
            value={filterMode}
            onChange={setFilterMode}
            options={[
              { value: 'ALL', label: 'Đang dùng', count: stats.activeCount },
              { value: 'FAVORITE', label: 'Yêu thích', count: stats.fav },
              { value: 'ARCHIVED', label: 'Lưu trữ', count: stats.archivedCount },
            ]}
          />
          <div style={{ width: 248, maxWidth: '100%' }}>
            <SearchInput
              value={q}
              onChange={setQ}
              placeholder="Tìm tên bài, chủ đề, thẻ, kỹ năng…"
              label="Tìm bài giảng"
            />
          </div>
          {subjectOptions.length > 1 && (
            <div style={{ width: 184, maxWidth: '100%' }}>
              <SearchableSelect
                ariaLabel="Lọc theo môn học"
                value={subject}
                onChange={setSubjectWithUrl}
                options={subjectOptions}
                placeholder="Tất cả môn học"
              />
            </div>
          )}
          {folders.length > 0 && (
            <div style={{ width: 184, maxWidth: '100%' }}>
              <SearchableSelect
                ariaLabel="Lọc theo thư mục"
                value={folderId}
                onChange={setFolderId}
                options={folderOptions}
                placeholder="Tất cả thư mục"
              />
            </div>
          )}
        </div>

        <div className="p-cls-toolbar__right">
          <div style={{ width: 168, maxWidth: '100%' }}>
            <SearchableSelect
              ariaLabel="Sắp xếp bài giảng"
              searchable={false}
              value={sortBy}
              onChange={(v) => setSortBy(v as LessonSortMode)}
              options={[
                { value: 'UPDATED_DESC', label: 'Mới cập nhật' },
                { value: 'USAGE_DESC', label: 'Dùng nhiều nhất' },
                { value: 'TITLE_ASC', label: 'Tên A → Z' },
                { value: 'DURATION_ASC', label: 'Thời lượng tăng dần' },
              ]}
            />
          </div>
          <FilterChipBar chips={activeChips} onResetAll={resetFilters} inline />
          <ViewModeToggle mode={viewMode} onChange={setViewMode} />
        </div>
      </div>

      {loading ? (
        <Loading rows={4} />
      ) : error ? (
        <ErrorState error={error} onRetry={reloadAll} />
      ) : totalAll === 0 ? (
        <EmptyState
          title="Chưa có bài giảng nào"
          text="Tạo bài giảng độc lập chỉ với tên bài — không cần khóa học, chương hay trung tâm."
          action={
            <Btn variant="primary" icon={<IconPlus size={15} />} onClick={() => setCreateOpen(true)}>
              Tạo bài giảng đầu tiên
            </Btn>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="Không tìm thấy bài giảng phù hợp"
          text="Thử thay đổi từ khóa hoặc xóa bộ lọc đang áp dụng để xem lại thư viện."
          action={
            <Btn variant="secondary" onClick={resetFilters}>
              Xóa bộ lọc
            </Btn>
          }
        />
      ) : viewMode === 'grid' ? (
        <div className="p-cls-grid">
          {filtered.map((l) => {
            const isArchived = Boolean(l.archived_at);
            const isPublished = l.publish_status === 'PUBLISHED';
            return (
              <article key={l.id} className="p-cls-card edu-card-hover">
                <div className="p-cls-card__top">
                  <div className="p-cls-card__identity">
                    <ContentTypeSymbol kind="lesson" size="sm" />
                    <CodeChip>{l.code}</CodeChip>
                    <Tone tone={isArchived ? 'muted' : isPublished ? 'success' : 'warning'}>
                      {isArchived ? 'Đã lưu trữ' : isPublished ? `Xuất bản v${l.published_version}` : 'Bản nháp'}
                    </Tone>
                  </div>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                    <button
                      type="button"
                      className={`p-les-fav-btn${l.is_favorite ? ' is-active' : ''}`}
                      aria-pressed={l.is_favorite}
                      aria-label={l.is_favorite ? 'Bỏ yêu thích' : 'Đánh dấu yêu thích'}
                      title={l.is_favorite ? 'Bỏ yêu thích' : 'Đánh dấu yêu thích'}
                      onClick={() => void handleToggleFav(l)}
                    >
                      <IconStar size={15} filled={l.is_favorite} />
                    </button>
                    <ActionMenu
                      label={`Thao tác cho ${l.title}`}
                      items={[
                        {
                          id: 'edit',
                          label: 'Mở trình soạn',
                          icon: <IconEdit size={14} />,
                          onClick: () => nav(`/personal/lessons/${l.id}`),
                        },
                        {
                          id: 'duplicate',
                          label: 'Nhân bản bài giảng',
                          icon: <IconCopy size={14} />,
                          onClick: () => void handleDuplicate(l),
                        },
                        isArchived
                          ? {
                              id: 'restore',
                              label: 'Khôi phục bài giảng',
                              icon: <IconRestore size={14} />,
                              onClick: () => void handleRestore(l),
                            }
                          : {
                              id: 'archive',
                              label: 'Lưu trữ bài giảng',
                              icon: <IconArchiveBox size={14} />,
                              tone: 'danger',
                              onClick: () => setArchiveTarget(l),
                            },
                      ]}
                    />
                  </div>
                </div>

                <div>
                  <Link
                    to={`/personal/lessons/${l.id}`}
                    className="p-ses-table-title"
                    style={{ fontSize: 15, display: 'block' }}
                  >
                    {l.title}
                  </Link>
                  <div className="p-ses-cell-sub" style={{ marginTop: 4 }}>
                    {[l.subject_label, l.topic_label, l.level_label].filter(Boolean).join(' · ') || 'Chưa gắn phân loại'}
                  </div>
                </div>

                {(l.folder_name || (l.skills && l.skills.length > 0)) && (
                  <div className="p-stu-tags" style={{ marginTop: 0 }}>
                    {l.folder_name && (
                      <span className="p-les-folder-chip">
                        <IconFolderTree size={12} /> {l.folder_name}
                      </span>
                    )}
                    {(l.skills || []).slice(0, 2).map((sk) => (
                      <span key={sk} className="p-stu-tag">{sk}</span>
                    ))}
                    {(l.skills || []).length > 2 && (
                      <span className="p-stu-tag">+{(l.skills || []).length - 2}</span>
                    )}
                  </div>
                )}

                <div className="p-cls-card__stats tabular-nums">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <IconClock size={12} /> {l.duration_minutes} phút · {l.blocks_count} khối
                  </span>
                  <span>Dùng {l.usage_count} lần</span>
                </div>

                <div className="p-cls-card__foot">
                  <Link className="t-btn t-btn--secondary t-btn--small" to={`/personal/lessons/${l.id}`}>
                    <IconEdit size={13} /> Soạn bài
                  </Link>
                  <Btn small variant="primary" icon={<IconPlay size={12} />} onClick={() => void handleTeachNow(l)}>
                    Dạy ngay
                  </Btn>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <Card padded={false}>
          <div className="t-table-wrap">
            <table className="t-table">
              <thead>
                <tr>
                  <th>Bài giảng</th>
                  <th className="t-num-col" style={{ width: 108 }}>Thời lượng</th>
                  <th className="t-num-col" style={{ width: 92 }}>Đã dùng</th>
                  <th style={{ width: 136 }}>Trạng thái</th>
                  <th style={{ width: 112 }}>Cập nhật</th>
                  <th className="t-actions-col" style={{ width: 184 }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((l) => {
                  const isArchived = Boolean(l.archived_at);
                  const isPublished = l.publish_status === 'PUBLISHED';
                  return (
                    <tr key={l.id}>
                      <td>
                        <div className="p-stu-name-cell">
                          <ContentTypeSymbol kind="lesson" size="sm" />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                              <Link to={`/personal/lessons/${l.id}`} className="p-ses-table-title">
                                {l.title}
                              </Link>
                              <CodeChip>{l.code}</CodeChip>
                            </div>
                            <div className="p-ses-cell-sub">
                              {[l.subject_label, l.topic_label, l.level_label, l.folder_name]
                                .filter(Boolean)
                                .join(' · ') || 'Chưa gắn phân loại'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="t-num-col tabular-nums">
                        <div>{l.duration_minutes} phút</div>
                        <div className="p-ses-cell-sub">{l.blocks_count} khối</div>
                      </td>
                      <td className="t-num-col tabular-nums">{l.usage_count} lần</td>
                      <td>
                        <Tone tone={isArchived ? 'muted' : isPublished ? 'success' : 'warning'}>
                          {isArchived ? 'Đã lưu trữ' : isPublished ? `Xuất bản v${l.published_version}` : 'Bản nháp'}
                        </Tone>
                      </td>
                      <td className="tabular-nums" style={{ whiteSpace: 'nowrap' }}>
                        {l.updated_at ? fmtDate(l.updated_at) : '—'}
                      </td>
                      <td className="t-actions-col">
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <button
                            type="button"
                            className={`p-les-fav-btn${l.is_favorite ? ' is-active' : ''}`}
                            aria-pressed={l.is_favorite}
                            aria-label={l.is_favorite ? 'Bỏ yêu thích' : 'Đánh dấu yêu thích'}
                            title={l.is_favorite ? 'Bỏ yêu thích' : 'Đánh dấu yêu thích'}
                            onClick={() => void handleToggleFav(l)}
                          >
                            <IconStar size={15} filled={l.is_favorite} />
                          </button>
                          <Btn
                            small
                            variant="secondary"
                            icon={<IconPlay size={12} />}
                            onClick={() => void handleTeachNow(l)}
                          >
                            Dạy ngay
                          </Btn>
                          <ActionMenu
                            label={`Thao tác cho ${l.title}`}
                            items={[
                              {
                                id: 'edit',
                                label: 'Mở trình soạn',
                                icon: <IconEdit size={14} />,
                                onClick: () => nav(`/personal/lessons/${l.id}`),
                              },
                              {
                                id: 'duplicate',
                                label: 'Nhân bản bài giảng',
                                icon: <IconCopy size={14} />,
                                onClick: () => void handleDuplicate(l),
                              },
                              isArchived
                                ? {
                                    id: 'restore',
                                    label: 'Khôi phục bài giảng',
                                    icon: <IconRestore size={14} />,
                                    onClick: () => void handleRestore(l),
                                  }
                                : {
                                    id: 'archive',
                                    label: 'Lưu trữ bài giảng',
                                    icon: <IconArchiveBox size={14} />,
                                    tone: 'danger',
                                    onClick: () => setArchiveTarget(l),
                                  },
                            ]}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {createOpen && (
        <CreateLessonModal
          folders={folders}
          defaultSubject={subject}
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
          title="Quản lý thư mục bài giảng"
          onClose={() => setFolderModalOpen(false)}
          footer={
            <Btn variant="secondary" onClick={() => setFolderModalOpen(false)}>
              Đóng
            </Btn>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <form
              onSubmit={(e) => void createFolder(e)}
              style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <Field label="Tạo thư mục mới" required>
                  <input
                    className="t-input"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder="VD: TOEIC Reading, Ngữ pháp cơ bản…"
                    autoFocus
                    required
                  />
                </Field>
              </div>
              <Btn type="submit" variant="primary" loading={creatingFolder} icon={<IconPlus size={14} />}>
                Tạo
              </Btn>
            </form>

            <div>
              <div className="t-small" style={{ fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8 }}>
                Thư mục hiện có ({folders.length})
              </div>
              {folders.length === 0 ? (
                <EmptyState
                  title="Chưa có thư mục nào"
                  text="Tạo thư mục để gom bài giảng theo chủ đề hoặc cấp độ."
                />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {folders.map((f) => (
                    <div key={f.id} className="p-cls-drawer-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        <ContentTypeSymbol kind="bank" size="sm" />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--text-primary)' }}>
                            {f.name}
                          </div>
                          <div className="t-small t-muted tabular-nums">
                            {f.lessons_count} bài giảng
                          </div>
                        </div>
                      </div>
                      <Btn
                        small
                        variant="ghost"
                        icon={<IconTrash size={13} />}
                        onClick={() => void deleteFolder(f.id, f.name)}
                      >
                        Xóa
                      </Btn>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Modal>
      )}

      {archiveTarget && (
        <ConfirmDialog
          title="Lưu trữ bài giảng?"
          message={`Bài giảng "${archiveTarget.title}" sẽ được chuyển vào mục Lưu trữ và có thể khôi phục bất cứ lúc nào.`}
          confirmLabel="Lưu trữ"
          danger
          onConfirm={confirmArchive}
          onCancel={() => setArchiveTarget(null)}
        />
      )}
    </div>
  );
};

const CreateLessonModal: React.FC<{
  folders: Array<{ id: string; name: string }>;
  defaultSubject: string;
  onClose: () => void;
  onCreated: (lesson: PersonalLessonItem) => void;
}> = ({ folders, defaultSubject, onClose, onCreated }) => {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [subjectLabel, setSubjectLabel] = useState(defaultSubject);
  const [topicLabel, setTopicLabel] = useState('');
  const [levelLabel, setLevelLabel] = useState('');
  const [duration, setDuration] = useState('45');
  const [skillsText, setSkillsText] = useState('');
  const [folderId, setFolderId] = useState('');
  const [busy, setBusy] = useState(false);

  const folderOptions = useMemo(
    () => [
      { value: '', label: 'Không chọn thư mục' },
      ...folders.map((f) => ({ value: f.id, label: f.name })),
    ],
    [folders]
  );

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
        skills: skillsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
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
          <Btn variant="secondary" onClick={onClose} disabled={busy}>
            Hủy
          </Btn>
          <Btn variant="primary" type="submit" form="pl-create-form" loading={busy}>
            Tạo &amp; Mở trình soạn
          </Btn>
        </>
      }
    >
      <form id="pl-create-form" onSubmit={(e) => void submit(e)} className="t-form-grid">
        <Field label="Tên bài giảng" required wide>
          <input
            className="t-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="VD: TOEIC Part 5 — Word Formation"
            required
            autoFocus
          />
        </Field>
        <Field label="Môn học (tùy chọn)">
          <input
            className="t-input"
            value={subjectLabel}
            onChange={(e) => setSubjectLabel(e.target.value)}
            placeholder="VD: TOEIC Reading"
          />
        </Field>
        <Field label="Chủ đề (tùy chọn)">
          <input
            className="t-input"
            value={topicLabel}
            onChange={(e) => setTopicLabel(e.target.value)}
            placeholder="VD: Từ loại"
          />
        </Field>
        <Field label="Trình độ (tùy chọn)">
          <input
            className="t-input"
            value={levelLabel}
            onChange={(e) => setLevelLabel(e.target.value)}
            placeholder="VD: 550–700+"
          />
        </Field>
        <Field label="Thời lượng dự kiến (phút)">
          <NumberInput
            className="t-input tabular-nums"
            allowDecimal={false}
            min={5}
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
          />
        </Field>
        <Field label="Kỹ năng (cách nhau dấu phẩy)" wide>
          <input
            className="t-input"
            value={skillsText}
            onChange={(e) => setSkillsText(e.target.value)}
            placeholder="VD: Word Formation, Part 5"
          />
        </Field>
        {folders.length > 0 && (
          <Field label="Thư mục" asDiv wide>
            <SearchableSelect
              ariaLabel="Chọn thư mục bài giảng"
              value={folderId}
              onChange={setFolderId}
              options={folderOptions}
              placeholder="Không chọn thư mục"
            />
          </Field>
        )}
      </form>
    </Modal>
  );
};
