/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars */
/**
 * /api/parent/v2/dashboard?name=학생이름
 *
 * 학부모 대시보드 통합 API — Supabase + Notion 병렬 fetch
 * profiles, xp_history, user_progress, student_activity_log, student_homework
 *
 * 인증: 학부모 세션 쿠키(studentId↔name 매칭) 또는 교사 supabase auth(role=teacher/admin)
 *       둘 다 없으면 403.
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { stripHtml, truncate } from "@/lib/text-utils";
import { verifyParentSessionToken, PARENT_SESSION_COOKIE } from "@/lib/parent-session";
import { createClient as createServerSupabase } from "@/lib/supabase/server";
import { findReferenceParentCode } from "@/lib/parent-code-reference";
import { canParentSessionReadStudent } from "@/lib/parent-session-access";
import { toParentAttendance, toParentGrowthRecord, toParentStudentFile } from "@/lib/parent-dashboard";
import { usesHashedStudentAccessCodes } from "@/lib/student-access-codes";
import { readFreshParentAttendance, resolveFreshDashboardStudent } from "@/features/growth-v2/parent/fresh-dashboard";
import { freshLearningPeriod, readFreshCourseSummaries, readFreshLearningActivities, readFreshXpHistory, seoulDate, summarizeFreshXp } from "@/features/growth-v2/parent/fresh-learning-summary";

// jsdom 체인은 text-utils로 끊었음. lazy dynamic import는 매 요청마다 module load
// 4-5초 비용 → static import 복귀. cold start 1-2초 + 그 후 호출 즉시.
export const runtime = 'nodejs';

function cleanEnv(value: string | undefined) {
    const trimmed = (value || "").trim();
    if (!trimmed || trimmed === '""' || trimmed === "''") return "";
    return trimmed;
}

const supabaseUrl = cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_URL);
const supabaseServiceKey = cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);

function isLocalRequest(req: NextRequest) {
    const host = req.headers.get("host") || "";
    return host.startsWith("localhost:") || host.startsWith("127.0.0.1:") || host.startsWith("[::1]:");
}

// ─── Notion 캐시 (SWR: fresh 5분 / stale 60분) ─────────────────────────────
// fresh: 그대로 반환
// stale: 즉시 반환 + 백그라운드 갱신 → 다음 호출에서 fresh
// miss: 동기 fetch (cold start 첫 사용자만)
const notionCache = new Map<string, { data: any; ts: number }>();
const FRESH_TTL = 5 * 60 * 1000;        // 5분
const STALE_TTL = 60 * 60 * 1000;       // 1시간

// ─── Dashboard response 캐시 (lambda in-memory) ─────────────────────────────
// 같은 학생 30초 cache → 두 번째 호출부터 0ms 응답.
// 학원 학부모 페이지 새로고침 / 탭 전환 시나리오 최적화.
const dashCache = new Map<string, { data: any; ts: number }>();
const DASH_TTL = 30 * 1000;
function getCachedDash(name: string) {
    const entry = dashCache.get(name);
    if (!entry) return null;
    if (Date.now() - entry.ts > DASH_TTL) { dashCache.delete(name); return null; }
    return entry.data;
}
function setCachedDash(name: string, data: any) {
    dashCache.set(name, { data, ts: Date.now() });
    if (dashCache.size > 200) {
        const oldest = [...dashCache.entries()].sort((a, b) => a[1].ts - b[1].ts)[0];
        if (oldest) dashCache.delete(oldest[0]);
    }
}

type CacheLookup = { data: any; fresh: boolean } | null;

function getCachedNotion(key: string): CacheLookup {
    const entry = notionCache.get(key);
    if (!entry) return null;
    const age = Date.now() - entry.ts;
    if (age < FRESH_TTL) return { data: entry.data, fresh: true };
    if (age < STALE_TTL) return { data: entry.data, fresh: false };
    return null;
}

function setCachedNotion(key: string, data: any) {
    notionCache.set(key, { data, ts: Date.now() });
    // 오래된 캐시 정리 (100개 초과 시)
    if (notionCache.size > 100) {
        const oldest = [...notionCache.entries()].sort((a, b) => a[1].ts - b[1].ts)[0];
        if (oldest) notionCache.delete(oldest[0]);
    }
}

// createClient는 GET handler 안 lazy dynamic import에서 destructure됨 (scope 격리)
// service client 생성은 handler 진입 후 직접 호출.

const NOTION_KEY = process.env.NOTION_API_KEY || "";
const FEEDBACK_DB = process.env.NOTION_FEEDBACK_DB_ID || "";
const NOTION_HEADERS = {
    "Authorization": `Bearer ${NOTION_KEY}`,
    "Notion-Version": "2022-06-28",
    "Content-Type": "application/json",
};

function getText(richText: any[]): string {
    return (richText || []).map((t: any) => t.plain_text).join("");
}

function getReferenceDashboard(req: NextRequest, name: string) {
    if (!isLocalRequest(req)) return null;
    const parentToken = req.cookies.get(PARENT_SESSION_COOKIE)?.value;
    const parentSession = parentToken ? verifyParentSessionToken(parentToken) : null;
    const reference = findReferenceParentCode(name);
    if (!reference) return null;
    if (supabaseServiceKey && parentSession?.studentId !== `reference:${name}`) return null;
    return {
        found: true,
        student: {
            id: `reference:${name}`,
            name,
            school: null,
            grade: null,
            currentClass: null,
            totalXp: 0,
            level: 1,
            tier: "Reference",
            streak: 0,
            bestStreak: 0,
            accuracy: 0,
            totalCodeRuns: 0,
            totalProblems: 0,
            lastActive: null,
        },
        xp: { total: 0, today: 0, weekly: [], history: [] },
        activity: { todayMinutes: 0, totalMinutes: 0, recent: [] },
        feedbacks: [],
        announcements: [],
        growth: { current: null, history: [] },
        attendance: null,
        files: [],
        studyNotes: { count30d: 0, latestAt: null },
        codeHistory: [],
        reference,
        warning: "로컬 개발 환경 기준표 인증으로 표시 중입니다. 실제 데이터는 Supabase 서비스 키가 있는 환경에서 조회됩니다.",
    };
}

export async function GET(req: NextRequest) {
    try {
    const name = req.nextUrl.searchParams.get("name")?.trim();

    // 입력 검증: 2~10자 한글/영문만
    if (!name || name.length < 2 || name.length > 10) {
        return NextResponse.json({ error: "학생 이름 필요 (2~10자)" }, { status: 400 });
    }
    if (/[<>"';&\\]/.test(name)) {
        return NextResponse.json({ error: "잘못된 문자 포함" }, { status: 400 });
    }

    const referenceDashboard = getReferenceDashboard(req, name);
    if (referenceDashboard) {
        return NextResponse.json(referenceDashboard, {
            headers: { "Cache-Control": "no-store", "X-Cache": "REFERENCE" },
        });
    }

    // 환경변수 빠른 검증 — 누락이면 즉시 명확한 에러
    if (!supabaseUrl || !supabaseServiceKey) {
        return NextResponse.json({
            error: "서버 설정 오류 (env)",
            missing: {
                NEXT_PUBLIC_SUPABASE_URL: !supabaseUrl,
                SUPABASE_SERVICE_ROLE_KEY: !supabaseServiceKey,
            },
        }, { status: 500 });
    }
    const freshMode = usesHashedStudentAccessCodes();

    // Rate limit: IP당 1분에 60회 (탭 전환 + 백그라운드 갱신 대응)
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    try {
        const { rateLimit } = await import("@/lib/rate-limit");
        const { success } = await rateLimit(`parent-dash:${ip}`, { maxRequests: 60, windowMs: 60_000 });
        if (!success) {
            return NextResponse.json({ error: "요청이 너무 많습니다" }, { status: 429 });
        }
    } catch { /* ignore */ }

    const sb = createClient(supabaseUrl, supabaseServiceKey);

    // ── 인증: 학부모 세션 또는 교사 supabase auth ──
    let isAuthorized = false;

    // 1) 학부모 세션 — 쿠키의 studentId가 요청한 name의 student와 매칭되어야 함
    const parentToken = req.cookies.get(PARENT_SESSION_COOKIE)?.value;
    const parentSession = parentToken ? verifyParentSessionToken(parentToken) : null;
    const freshStudent = freshMode
        ? await resolveFreshDashboardStudent(sb, parentSession, name, createServerSupabase)
        : null;
    if (freshMode) isAuthorized = Boolean(freshStudent);
    if (!freshMode && parentSession?.studentId) {
        if (await canParentSessionReadStudent(sb, parentSession, name)) {
            isAuthorized = true;
        }
    }

    // 2) 교사/관리자 — supabase auth + role 확인
    if (!freshMode && !isAuthorized) {
        try {
            const userClient = await createServerSupabase();
            const { data: { user } } = await userClient.auth.getUser();
            if (user) {
                const { data: teacherProfile } = await userClient
                    .from("profiles")
                    .select("role")
                    .eq("id", user.id)
                    .maybeSingle();
                if (teacherProfile?.role === "teacher" || teacherProfile?.role === "admin") {
                    isAuthorized = true;
                }
            }
        } catch { /* ignore */ }
    }

    if (!isAuthorized) {
        return NextResponse.json({ error: "권한이 없습니다." }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }

    // ── Lambda in-memory cache hit (30초) — Supabase 7 query 비용 0 ──
    const cachedDash = freshMode ? null : getCachedDash(name);
    if (cachedDash) {
        return NextResponse.json(cachedDash, {
            headers: { "Cache-Control": "private, max-age=60, stale-while-revalidate=120", "X-Cache": "HIT" },
        });
    }

    // 1. Find profile by display_name
    const { data: profiles, error: profileError } = freshMode
        ? freshStudent?.auth_user_id
            ? await sb.from("profiles").select("id,display_name,total_xp,level,role")
                  .eq("id", freshStudent.auth_user_id).limit(1)
            : { data: [], error: null }
        : await sb
        .from("profiles")
        .select("id, display_name, total_xp, level, role, avatar_url")
        .eq("display_name", name)
        .limit(1);

    const profile = profiles?.[0] ?? null;
    const { data: matchingStudents } = freshMode
        ? { data: [freshStudent] }
        : await sb
        .from("students")
        .select("id, name, auth_user_id, school, grade, class, status")
        .eq("name", name)
        .neq("status", "deactivated")
        .limit(1);
    const fallbackStudent: any = matchingStudents?.[0] ?? null;
    const userId = freshMode ? freshStudent?.auth_user_id || null : profile?.id || fallbackStudent?.auth_user_id || null;
    const studentId = fallbackStudent?.id || null;
    const currentMonth = new Date(Date.now() + (9 * 60 * 60 * 1000)).toISOString().slice(0, 7);
    const learningPeriod = freshLearningPeriod(Date.now());

    // 2. Parallel fetch — Supabase만 (노션은 별도 endpoint /api/parent/v2/notion-feedbacks로 분리)
    // 자현 '앱 출시 — 느려터지면 어쩌잔겨' 명시: 노션 fetch가 토큰 stale 시 매번 5초 timeout
    // 까지 대기 → 학부모 페이지 첫 진입 5초+. 분리해서 dashboard는 0.5초 안에 응답.
    const [
        xpResult,
        progressResult,
        activityResult,
        codeResult,
        announcementResult,
        notesResult,
        growthResult,
        growthEntriesResult,
        attendanceResult,
        filesResult,
        coursesResult,
    ] = await Promise.all([
        // XP history (last 30 days)
        userId
            ? freshMode ? readFreshXpHistory(sb, userId, learningPeriod)
              : sb.from("xp_history")
                  .select("action_type, xp_amount, created_at")
                  .eq("user_id", userId)
                  .gte("created_at", new Date(Date.now() - 30 * 86400000).toISOString())
                  .order("created_at", { ascending: false })
                  .limit(200)
            : Promise.resolve({ data: [] }),

        // User progress (level, tier, streak)
        userId
            ? freshMode ? sb.from("user_progress")
                  .select("xp, level, streak, best_streak, tier, accuracy, total_code_runs, total_problems, last_active_date, tier_points")
                  .eq("user_id", userId)
                  .maybeSingle()
              : sb.from("user_progress")
                  .select("xp, level, streak, best_streak, tier, accuracy, total_code_runs, total_problems, last_active_date, tier_points")
                  .eq("user_id", userId)
                  .single()
            : Promise.resolve({ data: null }),

        // Activity log (학습 활동)
        freshMode
            ? userId ? readFreshLearningActivities(sb, userId, learningPeriod)
                : Promise.resolve({ data: [] })
            : sb.from("student_activity_log")
          .select("student_name, event_type, course_title, unit_title, page_title, duration_seconds, created_at")
          .eq("student_name", name)
          .order("created_at", { ascending: false })
          .limit(30),

        // 최근 코드 기록
        userId && !freshMode
            ? sb.from("code_submissions")
                  .select("id, language, code, output, status, created_at")
                  .eq("user_id", userId)
                  .order("created_at", { ascending: false })
                  .limit(10)
            : Promise.resolve({ data: [] }),

        // 공지사항 (고정 + 최근)
        (freshMode ? sb.from("announcements")
          .select("id, title, content, is_pinned, created_at").eq("status", "published")
          : sb.from("announcements")
          .select("id, title, content, is_pinned, created_at")
        )
          .order("is_pinned", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(5),

        // 학습 노트 개수 (최근 30일)
        userId && !freshMode
            ? sb.from("study_notes")
                  .select("id, updated_at")
                  .eq("user_id", userId)
                  .gte("updated_at", new Date(Date.now() - 30 * 86400000).toISOString())
            : Promise.resolve({ data: [] }),

        // Growth 2.0 — 새 DB는 published 월별 기록, 기존 DB는 완료된 현재 기록만 조회
        studentId
            ? freshMode
                ? sb.from("student_growth_records")
                      .select("id,class_snapshot,learned_concepts,strengths,next_goal,lesson_summary,parent_message,status,published_at,updated_at,created_at")
                      .eq("student_id", studentId)
                      .eq("status", "published")
                      .order("published_at", { ascending: false })
                      .limit(1)
                      .maybeSingle()
                : sb.from("student_growth_management")
                      .select("id,current_class,strengths,current_goal,class_progress,parent_feedback_draft,status,updated_at")
                      .eq("student_id", studentId)
                      .maybeSingle()
            : Promise.resolve({ data: null }),

        // Growth 2.0 — 새 DB는 published 월별 기록, 기존 DB는 완료된 누적 기록만 조회
        studentId
            ? freshMode
                ? sb.from("student_growth_records")
                      .select("id,class_snapshot,learned_concepts,strengths,next_goal,lesson_summary,parent_message,status,published_at,updated_at,created_at")
                      .eq("student_id", studentId)
                      .eq("status", "published")
                      .order("published_at", { ascending: false })
                      .limit(6)
                : sb.from("student_growth_entries")
                      .select("id,current_class,strengths,current_goal,class_progress,parent_feedback_draft,status,created_at")
                      .eq("student_id", studentId)
                      .eq("status", "완료")
                      .order("created_at", { ascending: false })
                      .limit(6)
            : Promise.resolve({ data: [] }),

        // 월별 출석 RPC가 적용된 환경에서만 표시하며, 미적용 환경은 빈 상태로 처리
        freshStudent
            ? readFreshParentAttendance(sb, freshStudent, currentMonth)
            : studentId ? sb.rpc("growth_api_monthly_attendance", {
                  p_student_id: studentId,
                  p_month: `${currentMonth}-01`,
              })
            : Promise.resolve({ data: null }),

        // 새 시험 DB — 학부모에게 공개한 결과물의 안전한 표시 정보만 조회
        studentId && freshMode
            ? sb.from("student_files")
                  .select("id,original_name,mime_type,size_bytes,category,note,created_at")
                  .eq("student_id", studentId)
                  .eq("visibility", "student_parent")
                  .order("created_at", { ascending: false })
                  .limit(6)
            : Promise.resolve({ data: [] }),
        // Only the signed child's account is used; names and raw lesson IDs are not returned.
        freshMode && userId ? readFreshCourseSummaries(sb, userId) : Promise.resolve({ data: [] }),
    ]);

    if (freshMode && (profileError || [xpResult, progressResult, activityResult,
        announcementResult, growthResult, growthEntriesResult, attendanceResult, filesResult, coursesResult]
        .some(result => (result as { error?: unknown }).error))) {
        return NextResponse.json({ error: "학습 정보를 불러오지 못했습니다. 잠시 후 다시 확인해주세요." }, {
            status: 503, headers: { "Cache-Control": "no-store" },
        });
    }

    // XP 통계 계산
    const xpHistory = (xpResult as any)?.data || [];
    const freshXpSummary = freshMode ? summarizeFreshXp(xpHistory, learningPeriod) : null;
    const totalXp = xpHistory.reduce((s: number, x: any) => s + (x.xp_amount || 0), 0);
    const todayXp = freshXpSummary ? freshXpSummary.today : xpHistory
        .filter((x: any) => x.created_at?.startsWith(new Date().toISOString().slice(0, 10)))
        .reduce((s: number, x: any) => s + (x.xp_amount || 0), 0);

    // 주간 XP (7일)
    const weeklyXp: { date: string; xp: number }[] = freshXpSummary?.weekly ?? [];
    for (let i = 6; !freshMode && i >= 0; i--) {
        const d = new Date(Date.now() - i * 86400000);
        const dateStr = d.toISOString().slice(0, 10);
        const dayXp = xpHistory
            .filter((x: any) => x.created_at?.startsWith(dateStr))
            .reduce((s: number, x: any) => s + (x.xp_amount || 0), 0);
        weeklyXp.push({ date: dateStr, xp: dayXp });
    }

    // 학습 시간 통계
    const activities = activityResult?.data || [];
    const todayActivities = activities.filter((a: any) =>
        freshMode ? seoulDate(a.created_at) === learningPeriod.periodEnd
            : a.created_at?.startsWith(new Date().toISOString().slice(0, 10))
    );
    const todayStudyMinutes = Math.round(
        todayActivities.reduce((s: number, a: any) => s + (a.duration_seconds || 0), 0) / 60
    );
    const totalStudyMinutes = Math.round(
        activities.reduce((s: number, a: any) => s + (a.duration_seconds || 0), 0) / 60
    );

    const progress = (progressResult as any)?.data;
    const freshTotalXp = progress?.xp ?? profile?.total_xp ?? 0;

    const growthHistory = ((growthEntriesResult as any)?.data || [])
        .map((row: unknown) => toParentGrowthRecord(row))
        .filter(Boolean);
    const currentGrowth = toParentGrowthRecord((growthResult as any)?.data) || growthHistory[0] || null;
    const attendance = toParentAttendance((attendanceResult as any)?.data);
    const parentFiles = ((filesResult as any)?.data || [])
        .map((row: unknown) => toParentStudentFile(row))
        .filter(Boolean);

    const responseObj = {
        found: !!profile || !!fallbackStudent,
        ...(freshMode ? { learningAccountLinked: Boolean(userId), courses: coursesResult.data } : {}),
        student: profile ? {
            id: profile.id,
            name: profile.display_name,
            school: fallbackStudent?.school || null,
            grade: fallbackStudent?.grade || null,
            currentClass: currentGrowth?.currentClass || fallbackStudent?.class || null,
            totalXp: freshMode ? freshTotalXp : totalXp || progress?.xp || 0,
            level: progress?.level || profile.level || 1,
            tier: progress?.tier || "Iron",
            streak: progress?.streak || 0,
            bestStreak: progress?.best_streak || 0,
            accuracy: progress?.accuracy || 0,
            totalCodeRuns: progress?.total_code_runs || 0,
            totalProblems: progress?.total_problems || 0,
            lastActive: progress?.last_active_date || null,
        } : fallbackStudent ? {
            id: fallbackStudent.auth_user_id || fallbackStudent.id,
            name: fallbackStudent.name,
            school: fallbackStudent.school || null,
            grade: fallbackStudent.grade || null,
            currentClass: currentGrowth?.currentClass || fallbackStudent.class || null,
            totalXp: freshMode ? freshTotalXp : progress?.xp || 0,
            level: progress?.level || 1,
            tier: progress?.tier || "Iron",
            streak: progress?.streak || 0,
            bestStreak: progress?.best_streak || 0,
            accuracy: progress?.accuracy || 0,
            totalCodeRuns: progress?.total_code_runs || 0,
            totalProblems: progress?.total_problems || 0,
            lastActive: progress?.last_active_date || null,
        } : null,
        xp: {
            total: freshMode ? freshTotalXp : totalXp || progress?.xp || 0,
            today: todayXp,
            weekly: weeklyXp,
            history: xpHistory.slice(0, 20),
        },
        activity: {
            todayMinutes: todayStudyMinutes,
            totalMinutes: totalStudyMinutes,
            recent: activities.slice(0, 10),
            ...(freshMode ? {
                scope: learningPeriod.scope, periodStart: learningPeriod.periodStart,
                periodEnd: learningPeriod.periodEnd, timeZone: learningPeriod.timeZone,
            } : {}),
        },
        feedbacks: [] as any[],
        announcements: ((announcementResult as any)?.data || []).map((a: any) => ({
            id: a.id,
            title: truncate(stripHtml(a.title || ""), 100),
            content: truncate(stripHtml(a.content || ""), 300),
            isPinned: !!a.is_pinned,
            createdAt: a.created_at,
        })),
        growth: {
            current: currentGrowth,
            history: growthHistory.filter((item: any) => item?.id !== currentGrowth?.id).slice(0, 5),
        },
        attendance,
        files: parentFiles,
        studyNotes: {
            count30d: ((notesResult as any)?.data || []).length,
            latestAt: ((notesResult as any)?.data || [])[0]?.updated_at || null,
        },
        codeHistory: ((codeResult as any)?.data || []).map((c: any) => ({
            id: c.id,
            language: c.language,
            code: c.code?.slice(0, 500) || "",
            output: c.output?.slice(0, 200) || "",
            status: c.status,
            created_at: c.created_at,
        })),
    };
    if (!freshMode) setCachedDash(name, responseObj);
    return NextResponse.json(responseObj, {
        headers: {
            "Cache-Control": freshMode ? "no-store" : "private, max-age=60, stale-while-revalidate=120",
            "X-Cache": "MISS",
        },
    });
    } catch (err: any) {
        if (usesHashedStudentAccessCodes()) {
            return NextResponse.json({ error: "학습 정보를 불러오지 못했습니다. 잠시 후 다시 확인해주세요." }, {
                status: 503, headers: { "Cache-Control": "no-store" },
            });
        }
        // 진단용: 500 에러 stack을 Vercel 로그 + 응답 body 양쪽에 남김
        const stack = err?.stack || err?.message || String(err);
        console.error("[parent-v2-dashboard] FATAL:", stack);
        return NextResponse.json({
            error: "대시보드 로딩 실패",
            detail: err?.message || String(err),
            stack: stack.split("\n").slice(0, 8).join("\n"),
            env: {
                url: !!supabaseUrl,
                serviceKey: !!supabaseServiceKey,
                notion: !!NOTION_KEY,
                feedbackDb: !!FEEDBACK_DB,
            },
        }, { status: 500 });
    }
}

async function fetchNotionWithHomework(name: string, limit: number) {
    if (!NOTION_KEY) return { feedbacks: [], notionHomeworks: [] };

    const cacheKey = `notion-hw:${name}:${limit}`;
    const cached = getCachedNotion(cacheKey);

    // fresh hit — 즉시 반환
    if (cached?.fresh) return cached.data;

    // stale hit — 즉시 반환 + 백그라운드 갱신 (fire-and-forget)
    if (cached) {
        fetchNotionFresh(name, limit, cacheKey).catch(() => {});
        return cached.data;
    }

    // miss — 자현 명시 "느려터졌어 진짜" 핵심 fix:
    // 동기 fetch 제거 → 백그라운드 fetch + 빈 데이터 즉시 반환.
    // 첫 사용자는 노션 데이터 못 보지만 응답 즉시. 새로고침 시 fresh hit.
    // 노션 토큰 stale/네트워크 지연으로 30초+ blocking 방지.
    fetchNotionFresh(name, limit, cacheKey).catch(() => {});
    return { feedbacks: [], notionHomeworks: [] };
}

// 노션 fetch 안전망: 5초 timeout 강제 (백그라운드 갱신도 hang 방지)
async function fetchWithTimeout(url: string, init: RequestInit, ms = 5000): Promise<Response> {
    const ctrl = new AbortController();
    const id = setTimeout(() => ctrl.abort(), ms);
    try {
        return await fetch(url, { ...init, signal: ctrl.signal });
    } finally {
        clearTimeout(id);
    }
}

async function fetchNotionFresh(name: string, limit: number, cacheKey: string) {
    try {
        const res = await fetchWithTimeout(`https://api.notion.com/v1/databases/${FEEDBACK_DB}/query`, {
            method: "POST",
            headers: NOTION_HEADERS,
            body: JSON.stringify({
                filter: { property: "학생 이름", rich_text: { equals: name } },
                sorts: [{ property: "피드백 날짜", direction: "descending" }],
                page_size: limit,
            }),
        }, 5000);
        if (!res.ok) return { feedbacks: [], notionHomeworks: [] };
        const data = await res.json();

        const activePages = (data.results || [])
            .filter((p: any) => p.properties["피드백 상태"]?.status?.name !== "시작 전");

        // 피드백 본문 병렬 fetch (과제 섹션 + 첨부파일 추출)
        const details = await Promise.all(
            activePages.slice(0, 5).map(async (p: any) => {
                const blocks = await fetchBlocks(p.id);
                const sections = parseSections(blocks);
                const files = extractFiles(blocks);
                return {
                    id: p.id,
                    date: p.properties["피드백 날짜"]?.date?.start || null,
                    status: p.properties["피드백 상태"]?.status?.name || "시작 전",
                    homework: sections["과제"]?.trim() || "",
                    files,
                };
            })
        );

        const feedbacks = details.map(d => ({
            id: d.id,
            date: d.date,
            status: d.status,
        }));

        // 과제가 있는 피드백만 notionHomeworks로 추출
        const notionHomeworks = details
            .filter(d => d.homework)
            .map(d => ({
                id: `notion-${d.id}`,
                source: "notion" as const,
                title: `수업 과제 (${d.date || "날짜 미지정"})`,
                description: d.homework,
                date: d.date,
                files: d.files,
                status: "pending",
            }));

        const result = { feedbacks, notionHomeworks };
        setCachedNotion(cacheKey, result);
        return result;
    } catch {
        return { feedbacks: [], notionHomeworks: [] };
    }
}

// Notion block helpers
async function fetchBlocks(pageId: string): Promise<any[]> {
    try {
        const res = await fetchWithTimeout(
            `https://api.notion.com/v1/blocks/${pageId}/children?page_size=100`,
            { headers: NOTION_HEADERS },
            3000
        );
        if (!res.ok) return [];
        const data = await res.json();
        return data.results || [];
    } catch {
        return [];
    }
}

function parseSections(blocks: any[]): Record<string, string> {
    const sections: Record<string, string> = {};
    let current = "";
    for (const block of blocks) {
        const type = block.type;
        const text = getText(block[type]?.rich_text);
        if (type === "heading_2" && text) {
            current = text.replace(/^\d+\.\s*/, "").trim();
        } else if (current && text) {
            sections[current] = (sections[current] || "") + text + "\n";
        }
    }
    return sections;
}

function extractFiles(blocks: any[]): { name: string; url: string; type: string }[] {
    const files: { name: string; url: string; type: string }[] = [];
    for (const block of blocks) {
        const type = block.type;
        if (type === "file" || type === "pdf" || type === "image") {
            const d = block[type];
            const url = d?.file?.url || d?.external?.url || "";
            if (url) {
                files.push({
                    name: d?.caption?.[0]?.plain_text || d?.name || (type === "pdf" ? "PDF" : type === "image" ? "이미지" : "첨부파일"),
                    url,
                    type,
                });
            }
        }
    }
    return files;
}
