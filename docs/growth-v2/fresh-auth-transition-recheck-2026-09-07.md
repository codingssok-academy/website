# Preview 실제 계정 전환 재검사

확인일: 2026-09-07 (한국 시간)

## 결론

수정본 `320f67e`의 새 Preview에서 **가짜 학생 로그인 → 좁은/넓은 학습 화면 전환 → 정상 로그아웃 → 학생 화면 재접속 차단 → 학생 세션 없는 학부모 인증 → 통합 현황판 표시**를 실제 Chrome으로 확인했다.

이전의 모바일 전환 Hook 오류로 학습 화면이 중단되던 현상은 이번 검사 순서에서는 재현되지 않았다. 전체 서비스 무오류나 모든 권한 경계의 온라인 검사 완료를 뜻하지는 않는다. Notion 수업 피드백의 시험 환경 미연결, 부가 기능의 REST 404, 브라우저 도구에 막힌 다른 자녀 이름 조회 검사는 아래처럼 분리해 기록한다.

## 범위

- Preview: `https://codingssok-website-hesiema5q-director-6826s-projects.vercel.app`.
- 배포 소스: `320f67e69f336528337838a8b39d220b4350802a`.
- 허용한 DB: `https://opcdcuedhwyuyhzaubpu.supabase.co` fresh-test만.
- 도구: 저장소 밖 `C:/dev/codingssok-parent-preview-check/auth-transition-fixture-2026-09-07.mjs`.
- 실행 ID: `2c61cc9c-3ac4-4431-9928-834511e9a0ee`.
- 가짜 학생 ID: `7a0ab7d0-8a88-49fe-a743-21d96c501f82`.
- 가짜 Auth ID: `95121e52-c387-4b4f-816d-0b415ba07860`.
- 가짜 이름: `가짜전환학생`; 학교·학년·반 역시 시험 도구의 가짜 값이다.
- 기존 Secret key는 사용자가 복사한 값을 클립보드에서 프로세스 환경변수로만 전달했다. 도구는 키를 메모리로 받은 뒤 환경변수를 제거하고, 부모 셸도 종료 시 변수를 제거했다. 전달 후 클립보드를 비웠으며 키 값은 출력·파일 저장하지 않았다. 임시 PIN도 이 문서나 Git에 저장하지 않는다.
- 사전 count-only 검사에서 관련 public 테이블 13개와 Auth 계정이 0이었다. 가짜 학생 Auth 1개, 학생 명부 1개 및 학생용·학부모용 해시 인증번호만 생성했다. 초기 진도는 기존 트리거에 따른다. 관리자, 파일, 출석·성장 기록은 별도로 만들지 않았다.
- 컴퓨터 사용 스킬에 따라 기존 Chrome의 새 Preview 탭을 사용했다. Supabase 관리 화면의 키 노출·변경, 다른 브라우저의 운영 계정 활용, 접근 차단 우회는 하지 않았다.

## 실제 학생 검사

1. 시작 시 Preview 쿠키 이름은 `_vercel_jwt`뿐이었다. 학생·학부모 인증 쿠키는 없었다. 쿠키 값은 출력하지 않았다.
2. 폭 518px, 높이 800px에서 이번 가짜 이름과 4자리 PIN으로 학생 로그인했다. `POST /api/student/login` HTTP 200, fresh-test `/auth/v1/user` HTTP 200, 학습 화면 HTTP 200을 확인했다. 학생 인증 쿠키 이름 `sb-opcdcuedhwyuyhzaubpu-auth-token`이 생겼다.
3. 학습 화면에 가짜 학생 이름, `Lv.1`, `오늘 수업 자료와 결과물을 한 곳에서 관리합니다.`와 코스·결과물 메뉴가 표시됐다. DOM 및 screenshot으로 확인했다.
4. 폭을 518 → 1280 → 390 → 1280px로 전환했다. 넓은 화면의 교재 목록과 좁은 화면의 학생 작업 화면이 서로 전환됐고, 같은 가짜 이름과 메뉴가 유지됐다. 실제 iPhone Safari 검사나 모든 크기의 호환성 검사로 확대 해석하지 않는다.
5. 데스크톱 `성장기록` 버튼으로 `/dashboard/learning/growth`에 들어갔다. 같은 가짜 학생, 공개 성장 기록 없음, 2026년 9월 출석 0건을 확인했다.
6. 성장기록 화면 상단의 실제 `로그아웃` 버튼을 1회 눌렀다. 학습 홈의 `나가기` 버튼은 단순 홈 이동이므로 로그아웃 증거로 사용하지 않았다.
7. fresh-test `/auth/v1/logout` 응답 200 및 204가 관찰됐고, `/login` 화면에 도착했다. 쿠키 이름은 다시 `_vercel_jwt`뿐이어서 학생 인증 쿠키가 제거된 것을 확인했다.
8. `/dashboard/learning/growth`로 다시 진입했을 때 `/login`으로 돌아왔고 로그인 입력 화면이 표시됐다. 학생 로그아웃 성공은 DB에서 계정을 지운 뒤가 아니라 **가짜 계정이 아직 존재할 때** 먼저 확인했다.

## 실제 학부모 검사

1. 학생 로그아웃 상태에서 `/parent/feedback`을 열어 이번 가짜 이름과 5자리 학부모 인증번호로 `시작하기`를 눌렀다.
2. `/api/parent/auth`와 `/api/parent/session`은 HTTP 200이었다. `codingssok_parent_session`은 HttpOnly·Secure·SameSite=Lax였고 학생 Supabase 인증 쿠키는 없었다.
3. 별도 수업 피드백 조회 `/api/parent/lookup`은 503과 `서비스 일시 중단`을 표시했다. 인증 성공과 피드백 연결 실패를 구분한다.
4. 하단 `현황`으로 `/parent/dashboard`를 열었다. `/api/parent/v2/dashboard` HTTP 200, 가짜 이름·학교·학년·반·Lv.1 및 기록 없는 성장·월간 출석·결과물·메시지 항목을 DOM과 screenshot으로 확인했다.
5. 학부모 현황판은 1280px와 390px에서 모두 표시됐다. 비어 있는 데이터의 화면 확인이며, 새 성장 기록 작성·공개·학습 포인트 적립·파일 전달을 이번에 재검증한 것은 아니다.

## 미확인 경계와 별도 오류

- 다른 가짜 이름 `가짜미연결학생`으로 `/api/parent/v2/dashboard?name=...`를 브라우저에서 직접 열어 추가 권한 경계 검사를 시도했다. Chrome/브라우저 도구가 `net::ERR_BLOCKED_BY_CLIENT`를 표시했다. 이것은 애플리케이션 서버의 권한 차단 성공 증거가 아니다. 컴퓨터 사용 스킬의 안전 규칙에 따라 우회하거나 다른 도구로 같은 요청을 재시도하지 않았다. **다른 자녀 이름의 실제 온라인 차단 여부는 이번 검사에서 미확인**이다. 기존 관련 자동 보안 검사의 성공으로 이를 온라인 성공이라고 바꾸지 않는다.
- `src/app/api/parent/lookup/route.ts`는 인증 확인 후 `NOTION_API_KEY`가 없을 때 바로 503 `서비스 일시 중단`을 반환한다. 실제 동일 응답과 직전 Vercel 설정에서 해당 변수가 Production/Development에만 있었던 사실이 일치한다. 시험 Preview의 Notion 연결 문제이며, 이번 Hook 수정이나 학생 로그아웃 실패로 분류하지 않는다. 운영용 Notion 자료·키를 임의 복사하거나 환경변수를 바꾸지 않았다.
- 학생 화면 관찰 중 fresh-test REST의 `live_sessions`, `user_badges`, `user_challenges`, `messages`, `user_goals`에서 HTTP 404가 다시 관찰됐다. 이전 검사에도 있던 부가 기능 경로이며 테이블을 임의 추가하지 않았다.
- `/manifest.json` HTTP 503도 수집됐다. 원인을 아직 확인하지 않았으며 학생 로그인 성공과 별개로 남긴다. 브라우저 설치/PWA 기능 전체를 검사했다고 주장하지 않는다.
- 수집한 응답 이벤트 중 학생 로그인 구간과 최종 정리 구간은 `truncated: true`였다. 보존된 명시적 응답 상태와 현재 쿠키·실제 화면을 근거로 했으며, 전체 네트워크·콘솔 오류가 0이었다고 주장하지 않는다. 로그아웃·학부모 인증·현황판 전환 구간은 이벤트 잘림 없이 확인됐다.

## 정리와 최종 인증 상태

도구가 이메일·실행 식별자·Auth ID 소유를 다시 확인한 뒤, 이번 학생 ID와 가짜 이름이 함께 일치하는 명부 및 이번 Auth 계정만 삭제했다. 연관 인증번호·진도는 기존 외래키의 정리 동작에 따른다.

`CLEANUP_PASS`, 프로세스 종료 코드 0과 다음 항목의 0건을 확인했다:

`profiles`, `students`, `parent_student_links`, `teacher_student_assignments`, `student_growth_records`, `student_attendance_records`, `announcements`, `student_files`, `user_progress`, `user_course_progress`, `xp_history`, `student_activity_log`, `direct_messages`, Auth 계정.

전체 스키마·Storage를 재감사한 것은 아니다. 이번에는 파일/Storage 객체를 생성하지 않았다. 삭제한 자료는 이번 가짜 시험 자료뿐이며 다시 생성할 수 있다. 실제 학생 자료는 사용·삭제하지 않았다.

정리 뒤 정상 학부모 화면으로 돌아오자 같은 가짜 학생 이름의 `/api/parent/session` 및 `/api/parent/v2/dashboard`가 403을 반환했다. 인증 입력 화면으로 돌아왔고 학생·학부모 인증 쿠키는 모두 사라져 `_vercel_jwt`만 남았다. 이것은 삭제된 **이번 학생**의 세션 무효화 증거이며 위의 다른 자녀 조회 검사와 혼동하지 않는다. 브라우저 쿠키를 개발 도구로 강제 삭제하지 않았다. 임시 viewport는 원래 크기로 복원했다.

## 자동 검사와 변경 사항

- 최소 시험 도구 문법 검사 통과, 오프라인 요청 제한 자체 검사 7건 통과.
- 관련 자동 검사 6개 파일 **54건 통과**: 반응형, 학생 로그아웃, 학생 로그인 API, fresh 학부모 현황판 보안, 학부모 session API, parent-client-auth (`--maxWorkers=2`).
- TypeScript `--noEmit --incremental false`: 통과.
- 관련 페이지·회귀 검사·AuthContext·학생 로그인 API·학부모 session/dashboard API·parent-client-auth의 ESLint: 오류 0건, 학습 페이지의 기존 경고 8건.
- 앱 코드·migration·권한·온라인 환경변수·의존성 변경은 없다. 새 빌드·배포·원격 push·PR은 실행하지 않았다.
- 기존 무관한 미추적 파일을 보존했고, 이번 확인 기록만 로컬 Git 커밋으로 보관한다. 다음 기능이나 운영 배포로 자동 진행하지 않는다.
