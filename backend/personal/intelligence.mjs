/**
 * LMSPLUS Personal Teaching — Context-Aware Learning Intelligence (`backend/personal/intelligence.mjs`)
 * - Hoạt động với MỌI môn học / chủ đề (không hardcode TOEIC; tương thích ngược với TOEIC L/R).
 * - Phân tích trực tiếp từ `learning_activities` & `session_content_progress` (KHÔNG bắt buộc class_id / course_id).
 * - Không bao giờ tự kết luận mạnh/yếu khi dữ liệu chưa đủ (luôn trả `sufficiency`).
 */

import { safeJson } from '../teaching/scope.mjs';
import { ensurePersonalTeachingSchema } from './schema.mjs';
import { resolveActiveWorkspace } from './workspaces.mjs';
import { createFlexibleSessionCore } from './sessions.mjs';

function sufficiencyInfo(sampleCount) {
  if (sampleCount >= 12) return { key: 'SUFFICIENT', label: 'Đủ dữ liệu' };
  if (sampleCount >= 4) return { key: 'LOW_DATA', label: 'Cần thêm dữ liệu' };
  if (sampleCount >= 1) return { key: 'VERY_LOW', label: 'Mẫu rất ít' };
  return { key: 'NO_DATA', label: 'Chưa có dữ liệu' };
}

export function registerPersonalIntelligenceRoutes(route) {
  route('GET', '/personal/intelligence/overview', async ({ req, db, user, url }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true });
    const studentId = (url.searchParams.get('student_id') || '').trim();
    const groupId = (url.searchParams.get('group_id') || '').trim();
    const sessionId = (url.searchParams.get('session_id') || '').trim();
    const lessonId = (url.searchParams.get('lesson_id') || '').trim();
    const skillFilter = (url.searchParams.get('skill') || '').trim().toLowerCase();
    const from = (url.searchParams.get('from') || '').trim();
    const to = (url.searchParams.get('to') || '').trim();

    const where = ['workspace_id = ?'];
    const params = [workspace.id];
    if (studentId) { where.push('user_id = ?'); params.push(studentId); }
    if (groupId) { where.push('student_group_id = ?'); params.push(groupId); }
    if (sessionId) { where.push('session_id = ?'); params.push(sessionId); }
    if (lessonId) { where.push('lesson_id = ?'); params.push(lessonId); }
    if (from) { where.push('occurred_at >= ?'); params.push(from); }
    if (to) { where.push('occurred_at <= ?'); params.push(`${to}T23:59:59Z`); }

    const activities = await db
      .prepare(`SELECT * FROM learning_activities WHERE ${where.join(' AND ')} ORDER BY occurred_at DESC LIMIT 2000`)
      .all(...params);

    const filtered = skillFilter
      ? activities.filter((a) => String(a.skill_tag || a.topic_tag || '').toLowerCase().includes(skillFilter))
      : activities;

    const scored = filtered.filter((a) => a.is_correct !== null && a.is_correct !== undefined);
    const totalAttempts = scored.length;
    const totalCorrect = scored.filter((a) => Number(a.is_correct) === 1).length;
    const overallAccuracy = totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 100) : null;

    // 1. Breakdown by skill / topic
    const skillMap = new Map();
    for (const a of scored) {
      const key = String(a.skill_tag || a.topic_tag || a.subject_tag || 'Chưa gắn kỹ năng').trim();
      const b = skillMap.get(key) || { skill: key, attempts: 0, correct: 0, total_time_sec: 0, missed_refs: new Map() };
      b.attempts++;
      if (Number(a.is_correct) === 1) b.correct++;
      else if (a.question_ref) b.missed_refs.set(a.question_ref, (b.missed_refs.get(a.question_ref) || 0) + 1);
      b.total_time_sec += Number(a.time_spent_sec || 0);
      skillMap.set(key, b);
    }
    const skills = [...skillMap.values()]
      .map((b) => {
        const acc = Math.round((b.correct / b.attempts) * 100);
        const suff = sufficiencyInfo(b.attempts);
        return {
          skill: b.skill,
          attempts: b.attempts,
          correct: b.correct,
          accuracy_pct: acc,
          avg_time_sec: Math.round(b.total_time_sec / b.attempts),
          sufficiency: suff,
          status: suff.key === 'NO_DATA' || suff.key === 'VERY_LOW'
            ? 'INSUFFICIENT_DATA'
            : acc >= 80 ? 'STRENGTH' : acc >= 60 ? 'DEVELOPING' : 'WEAKNESS',
        };
      })
      .sort((a, b) => a.accuracy_pct - b.accuracy_pct);

    // 2. Lesson effectiveness grouped by (lesson_id, lesson_version_number)
    const lessonRows = await db
      .prepare('SELECT id, code, title, subject_label, topic_label, skills_json, duration_minutes, published_version, usage_count FROM lessons WHERE workspace_id = ? AND archived_at IS NULL')
      .all(workspace.id);
    const lessonById = new Map(lessonRows.map((l) => [l.id, l]));
    const effMap = new Map();
    for (const a of filtered) {
      if (!a.lesson_id) continue;
      const ver = a.lesson_version_number ? Number(a.lesson_version_number) : 0;
      const key = `${a.lesson_id}:v${ver}`;
      const b = effMap.get(key) || {
        lesson_id: a.lesson_id,
        lesson_title: lessonById.get(a.lesson_id)?.title || a.lesson_id,
        version_number: ver || null,
        learners: new Set(),
        sessions: new Set(),
        attempts: 0,
        correct: 0,
        total_time_sec: 0,
        completions: 0,
      };
      b.learners.add(a.participant_key);
      if (a.session_id) b.sessions.add(a.session_id);
      if (a.is_correct !== null && a.is_correct !== undefined) {
        b.attempts++;
        if (Number(a.is_correct) === 1) b.correct++;
      }
      if (a.activity_type === 'LESSON_COMPLETE') b.completions++;
      b.total_time_sec += Number(a.time_spent_sec || 0);
      effMap.set(key, b);
    }
    const lessonEffectiveness = [...effMap.values()].map((b) => ({
      lesson_id: b.lesson_id,
      lesson_title: b.lesson_title,
      version_number: b.version_number,
      learners_count: b.learners.size,
      sessions_count: b.sessions.size,
      attempts: b.attempts,
      accuracy_pct: b.attempts > 0 ? Math.round((b.correct / b.attempts) * 100) : null,
      completions: b.completions,
      avg_time_sec: b.learners.size > 0 ? Math.round(b.total_time_sec / b.learners.size) : 0,
    }));

    // 3. Next session recommendation (only when evidence exists!)
    const prioritySkills = skills.filter((s) => s.status === 'WEAKNESS' || s.status === 'DEVELOPING').slice(0, 3);
    const recommendedItems = [];
    const seenLessonIds = new Set();
    for (const sk of prioritySkills) {
      const match = lessonRows.find((l) => {
        if (seenLessonIds.has(l.id)) return false;
        const text = `${l.title} ${l.topic_label || ''} ${l.subject_label || ''} ${safeJson(l.skills_json, []).join(' ')}`.toLowerCase();
        return text.includes(sk.skill.toLowerCase());
      });
      if (match) {
        seenLessonIds.add(match.id);
        recommendedItems.push({
          lesson_id: match.id,
          title: match.title,
          skill: sk.skill,
          duration_minutes: Number(match.duration_minutes || 25),
          reason: `Tỷ lệ đúng kỹ năng "${sk.skill}" hiện ${sk.accuracy_pct}% (${sk.correct}/${sk.attempts} lượt).`,
          sufficiency: sk.sufficiency,
        });
      }
    }

    return {
      summary: {
        total_activities: filtered.length,
        scored_attempts: totalAttempts,
        overall_accuracy_pct: overallAccuracy,
        sufficiency: sufficiencyInfo(totalAttempts),
        unique_learners: new Set(filtered.map((a) => a.participant_key)).size,
        unique_sessions: new Set(filtered.map((a) => a.session_id).filter(Boolean)).size,
      },
      skills,
      lesson_effectiveness: lessonEffectiveness,
      recommendation: {
        has_recommendation: recommendedItems.length > 0,
        title: prioritySkills.length > 0 ? `Buổi củng cố: ${prioritySkills.map((s) => s.skill).join(', ')}` : null,
        items: recommendedItems,
        total_duration_minutes: recommendedItems.reduce((sum, i) => sum + i.duration_minutes, 0),
        data_note: totalAttempts === 0
          ? 'Chưa có dữ liệu làm bài trong phạm vi lọc. Hãy mở buổi học có bài tập/quiz để hệ thống đề xuất chính xác.'
          : (totalAttempts < 12 ? 'Dữ liệu hiện còn ít — hãy xem đề xuất như gợi ý tham khảo ban đầu.' : null),
      },
    };
  });

  route('POST', '/personal/intelligence/create-session', async ({ req, db, user, body }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true, requireManage: true });
    const lessonIds = Array.isArray(body?.lesson_ids) ? body.lesson_ids.filter(Boolean) : [];
    const { session } = await createFlexibleSessionCore(db, {
      workspace,
      user,
      body: {
        title: body?.title || 'Buổi học đề xuất củng cố năng lực',
        mode: body?.scheduled_start_at ? 'SCHEDULED' : 'UNSCHEDULED',
        scheduled_start_at: body?.scheduled_start_at || null,
        student_group_id: body?.student_group_id || null,
        lesson_ids: lessonIds,
        notes: body?.reason || 'Tạo từ đề xuất Learning Intelligence',
      },
    });
    return [201, { session }];
  });
}
