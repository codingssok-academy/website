import type { DashboardData } from "@/app/parent/hooks/useParentDashboard";

// 학부모 화면에 전체 교재 콘텐츠를 내려보내지 않기 위한 표시 전용 목록입니다.
// 과정 이름은 parent-learning-progress.test.tsx에서 현행 커리큘럼과 비교합니다.
export const PARENT_COURSE_TITLES: Record<string, string> = {
    "1": "코딩 기초",
    "2": "피지컬 컴퓨팅",
    "3": "파이썬 코어",
    "4": "알고리즘·대회",
    "5": "게임 제작",
    "6": "프로그래밍 대회",
    "7": "자격증",
    "8": "컴퓨터 기초",
    "9": "사고력 수학",
    "10": "AI 프로젝트 랩",
    "11": "디지털 창작자",
    "12": "정보올림피아드 대회",
};

function shortDate(value: string) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "날짜 확인 중";
    return new Intl.DateTimeFormat("ko-KR", {
        month: "long", day: "numeric", timeZone: "Asia/Seoul",
    }).format(date);
}

export function ParentLearningProgress({ data }: { data: DashboardData }) {
    const { courses, learningAccountLinked, activity } = data;
    const isReady = learningAccountLinked === true && Array.isArray(courses);
    const emptyMessage = learningAccountLinked === false
        ? "홈페이지 학습 계정이 아직 연결되지 않았습니다. 학원에 계정 연결을 요청해주세요."
        : "자동 학습 현황 연결을 준비 중입니다. 잠시 후 새로고침해주세요.";

    return (
        <section
            aria-label="자동 학습 현황"
            className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_6px_22px_rgba(15,23,42,0.045)] lg:col-span-2"
        >
            <div className="mb-3 flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M4 4v16h16M7 15l4-5 4 2 5-6M16 6h4v4" />
                    </svg>
                </div>
                <div className="min-w-0">
                    <h2 className="text-base font-black text-slate-900">자동 학습 현황</h2>
                    <p className="mt-0.5 text-[10px] font-semibold text-slate-500">홈페이지에 저장된 학습 진도 · 선생님 평가와 별도</p>
                </div>
            </div>
            {!isReady ? (
                <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/80 px-4 py-5 text-center text-xs font-bold leading-5 text-slate-500">{emptyMessage}</p>
            ) : (
                <>
                    <div className="mb-3 grid grid-cols-2 gap-2">
                        <div className="rounded-xl bg-slate-50 p-3">
                            <p className="text-[11px] font-bold text-slate-500">누적 학습 XP</p>
                            <strong className="mt-1 block text-base font-black text-slate-900">{data.xp.total.toLocaleString("ko-KR")} XP</strong>
                        </div>
                        <div className="rounded-xl bg-slate-50 p-3">
                            <p className="text-[11px] font-bold text-slate-500">{activity.scope === "last_30_days" ? "최근 30일 기록된 학습 시간" : "집계된 학습 시간"}</p>
                            <strong className="mt-1 block text-base font-black text-slate-900">{activity.totalMinutes.toLocaleString("ko-KR")}분</strong>
                        </div>
                    </div>
                    {courses.length === 0 ? (
                        <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/80 px-4 py-5 text-center text-xs font-bold leading-5 text-slate-500">아직 저장된 학습 진도가 없습니다. 학습을 시작하면 여기에 표시됩니다.</p>
                    ) : (
                        <div className="grid gap-2 sm:grid-cols-2" aria-label="과정별 학습 진도">
                            {courses.map(course => {
                                const title = PARENT_COURSE_TITLES[course.courseId] || `학습 과정 (${course.courseId})`;
                                return (
                                    <article key={course.courseId} className="min-w-0 rounded-xl border border-slate-100 p-3">
                                        <div className="flex items-start justify-between gap-2">
                                            <h3 className="min-w-0 break-words text-sm font-black text-slate-800">{title}</h3>
                                            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black ${course.isCompleted ? "bg-emerald-50 text-emerald-700" : "bg-blue-50 text-blue-700"}`}>
                                                {course.isCompleted ? "과정 완료" : course.progress === 0 ? "학습 시작 전" : "학습 중"}
                                            </span>
                                        </div>
                                        <div className="mt-3 flex flex-wrap items-center justify-between gap-1 text-xs font-bold text-slate-600">
                                            <span>진도 {course.progress}%</span>
                                            <span>완료 단원 {course.completedLessonsCount}개</span>
                                        </div>
                                        <div
                                            role="progressbar"
                                            aria-label={`${title} 학습 진도`}
                                            aria-valuenow={course.progress}
                                            aria-valuemin={0}
                                            aria-valuemax={100}
                                            className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"
                                        >
                                            <div className="h-full rounded-full bg-blue-500" style={{ width: `${course.progress}%` }} />
                                        </div>
                                        <p className="mt-2 text-[10px] font-semibold text-slate-400">최근 저장 {shortDate(course.updatedAt)}</p>
                                    </article>
                                );
                            })}
                        </div>
                    )}
                    <p className="mt-3 text-[10px] font-semibold leading-4 text-slate-500">
                        완료 표시는 홈페이지에 저장된 단원 완료 기록이며, 이해도나 숙련도 평가를 뜻하지 않습니다.
                        {activity.scope === "last_30_days" && activity.periodStart && activity.periodEnd && (
                            <span className="mt-1 block">학습 시간 집계: {shortDate(activity.periodStart)} ~ {shortDate(activity.periodEnd)} (한국 시간, 저장된 종료 기록 기준)</span>
                        )}
                    </p>
                </>
            )}
        </section>
    );
}
