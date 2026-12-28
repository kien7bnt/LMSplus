/**
 * LMSPLUS Personal Teaching — Personal Teacher Dashboard (`backend/personal/dashboard.mjs`)
 */

import { safeJson } from '../teaching/scope.mjs';
import { ensurePersonalTeachingSchema } from './schema.mjs';
import { resolveActiveWorkspace } from './workspaces.mjs';

export function registerPersonalDashboardRoutes(route) {
  route('GET', '/personal/dashboard', async ({ req, db, user }) => {
    const { workspace } = await resolveActiveWorkspace(db, req, user, { autoCreatePersonal: true });
    const todayStr = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
    const monthPrefix = todayStr.slice(0, 7);

    const [
      studentCountRow,
      sessions,
      recentLessons,
      activityRows,
    ] = await Promise.all([
      db.prepare("SELECT COUNT(*) AS n FROM teacher_student_relationships WHERE workspace_id = ? AND status = 'ACTIVE'").get(workspace.id),
      db
        .prepare(
          `SELECT s.*, g.name AS group_name,
                  (SELECT COUNT(*) FROM session_content_items sci WHERE sci.session_id = s.session_id) AS items_count,
                  (SELECT COUNT(*) FROM session_content_items sci WHERE sci.session_id = s.session_id AND sci.teaching_status = 'COMPLETED') AS completed_items_count,
                  (SELECT COUNT(*) FROM session_participants sp WHERE sp.session_id = s.session_id AND sp.status = 'APPROVED' AND sp.participant_role IN ('STUDENT','GUEST')) AS participants_count
           FROM sessions s
           LEFT JOIN student_groups g ON g.id = s.student_group_id
           WHERE s.workspace_id = ? AND s.context_type = 'STANDALONE'
           ORDER BY COALESCE(s.actual_start_at, s.scheduled_start_at, s.created_at) DESC
           LIMIT 100`
        )
        .all(workspace.id),
      db
        .prepare(
          `SELECT id, code, title, subject_label, topic_label, duration_minutes, publish_status, is_favorite, usage_count, updated_at,
                  (SELECT COUNT(*) FROM lesson_blocks lb WHERE lb.lesson_id = lessons.id AND lb.status <> 'ARCHIVED') AS blocks_count
           FROM lessons
           WHERE workspace_id = ? AND archived_at IS NULL
           ORDER BY updated_at DESC LIMIT 8`
        )
        .all(workspace.id),
      db
        .prepare(
          `SELECT user_id, COUNT(*) AS attempts, SUM(CASE WHEN is_correct = 1 THEN 1 ELSE 0 END) AS correct
           FROM learning_activities
           WHERE workspace_id = ? AND user_id IS NOT NULL AND is_correct IS NOT NULL
           GROUP BY user_id`
        )
        .all(workspace.id),
    ]);

    const liveSessions = sessions.filter((s) => s.lifecycle_status === 'LIVE');
    const todaySessions = sessions.filter(
      (s) => s.lifecycle_status === 'LIVE' || (s.scheduled_start_at && String(s.scheduled_start_at).slice(0, 10) === todayStr && s.lifecycle_status === 'SCHEDULED')
    );
    const unscheduledSessions = sessions.filter((s) => s.lifecycle_status === 'UNSCHEDULED' || s.lifecycle_status === 'DRAFT').slice(0, 8);
    const monthSessions = sessions.filter((s) => {
      const ref = String(s.actual_start_at || s.scheduled_start_at || '');
      return ref.startsWith(monthPrefix) && s.lifecycle_status !== 'CANCELLED';
    });

    let taughtMinutes = 0;
    for (const s of monthSessions) {
      if (s.actual_start_at && s.actual_end_at) {
        const diffMin = Math.max(0, Math.round((Date.parse(s.actual_end_at) - Date.parse(s.actual_start_at)) / 60000));
        taughtMinutes += diffMin;
      } else if (s.lifecycle_status === 'COMPLETED') {
        taughtMinutes += Number(s.duration_minutes || 60);
      }
    }

    // Real-data-only "Students needing attention"
    const lowAccuracyUsers = activityRows.filter((r) => Number(r.attempts) >= 4 && (Number(r.correct) / Number(r.attempts)) < 0.6);
    const studentsNeedingAttention = [];
    for (const r of lowAccuracyUsers.slice(0, 6)) {
      const rel = await db
        .prepare('SELECT id, display_name FROM teacher_student_relationships WHERE workspace_id = ? AND student_id = ? LIMIT 1')
        .get(workspace.id, r.user_id);
      const u = !rel ? await db.prepare('SELECT full_name FROM users WHERE id = ?').get(r.user_id) : null;
      const pct = Math.round((Number(r.correct) / Number(r.attempts)) * 100);
      studentsNeedingAttention.push({
        student_id: r.user_id,
        relationship_id: rel?.id || null,
        display_name: rel?.display_name || u?.full_name || 'Học viên',
        accuracy_pct: pct,
        attempts: Number(r.attempts),
        reason: `Độ chính xác ${pct}% (${r.correct}/${r.attempts} câu) — cần củng cố.`,
      });
    }

    return {
      workspace: { id: workspace.id, name: workspace.name, workspace_type: workspace.workspace_type },
      stats: {
        active_students: Number(studentCountRow?.n || 0),
        sessions_this_month: monthSessions.length,
        taught_hours_this_month: Math.round((taughtMinutes / 60) * 10) / 10,
        live_count: liveSessions.length,
        unscheduled_count: sessions.filter((s) => s.lifecycle_status === 'UNSCHEDULED').length,
      },
      live_sessions: liveSessions,
      today_sessions: todaySessions,
      unscheduled_sessions: unscheduledSessions,
      recent_lessons: recentLessons,
      students_needing_attention: studentsNeedingAttention,
    };
  });
}
