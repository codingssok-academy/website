# Preview 실제 학생 인증 검사와 대시보드 차단 원인

확인일: 2026-09-07, 약 16:04–16:11 KST

## 결론

**가짜 학생의 인증은 성공했지만 학습 대시보드에서 React 오류가 발생했다. 학생 로그아웃 → 학부모 단독 접속까지의 전체 검사는 완료하지 못했다.** 이번 가짜 Auth 계정과 학생 및 연관 자료는 정리했고, 이후 관련 public 테이블 13개와 Auth 계정이 0건임을 확인했다.

이번 작업은 승인된 실제 시험 검사의 수행과 차단 원인 진단이다. 홈페이지 소스, DB 구조·권한·키, 배포 환경변수를 수정하지 않았다. 운영 DB에는 연결하지 않았고, 원격 push·PR·배포도 하지 않았다.

## 대상과 시험 자료

- Preview: `https://codingssok-website-lnrv8s04f-director-6826s-projects.vercel.app`.
- 배포 코드: `d3c10f59606cfce5e357eb620a6e91813f9a5b80`.
- 시험 DB: `https://opcdcuedhwyuyhzaubpu.supabase.co`만 허용.
- 검사 도구: 저장소 밖 `C:/dev/codingssok-parent-preview-check/auth-transition-fixture-2026-09-07.mjs`.
- 가짜 이름: `가짜전환학생`.
- 실행 ID: `df0af8f6-0712-4915-9383-a1d85c99e740`.
- 가짜 학생 ID: `958b5a2e-e402-44dc-b29a-7dd82d6157f7`.
- 가짜 Auth ID: `d6f97ebb-6f80-4ace-b5a9-d14cd6979fc0`.
- 가짜 Auth 1개, 학생 명부 1개, 학생용·학부모용 해시 인증번호만 준비했다. 초기 진도 생성은 기존 트리거에 따른다. 관리자 계정, 파일, 성장 기록은 생성하지 않았다.
- 사용자가 복사한 기존 Secret key는 클립보드에서 프로세스 환경변수로만 전달했다. 키를 출력하거나 파일에 저장하지 않았으며, 복사 내용을 전달한 후 클립보드를 비웠다. 도구와 부모 셸 모두 임시 환경변수를 제거했고 프로세스는 정리 후 정상 종료했다. 키 생성·회전·폐기는 하지 않았다.

## 실제 Chrome 관찰

1. 기존 Chrome 시험 탭의 학부모 인증 화면에서 시작했다. 학생 로그인 화면으로 이동하여 이번 가짜 이름과 임시 4자리 PIN을 입력했다. 실제 개인정보는 사용하지 않았다.
2. 로그인 전 Preview 쿠키 이름에는 Vercel 접근 쿠키만 있었으며, 학생 Supabase 인증 쿠키는 없었다. 쿠키 값은 출력하지 않았다.
3. `POST /api/student/login`은 HTTP 200, fresh-test `/auth/v1/user`도 HTTP 200을 반환했다. 이후 `sb-opcdcuedhwyuyhzaubpu-auth-token` 쿠키 이름이 확인됐다. 학생 인증 성공과 후속 화면 성공을 구분한다.
4. `/dashboard/learning` 진입 후 `문제가 발생했어요 / 대시보드를 불러오는 중 오류가 발생했습니다.`가 표시됐다. DOM과 실제 브라우저 screenshot 모두 확인했다.
5. 당시 CSS 화면 크기는 518×560이었다. 콘솔에는 16:05:10 KST에 `Minified React error #300`이 기록됐다.
6. 화면 폭을 일시적으로 1280×800으로 설정하고 새로고침한 뒤에도 수집된 DOM은 오류 화면이었다. 해당 콘솔 항목의 시각은 이전 오류와 같았으므로, 이것을 넓은 화면에서 별도 오류가 새로 발생했다는 증거로 단정하지 않는다.
7. `다시 시도` 클릭은 Runtime.evaluate 시간 초과로 결과가 불명확했다. 화면 크기 override를 한 차례 해제하고 재관찰했다. 이어 정상 로그아웃 경로를 확인하려던 중 `Tab not found`가 발생했다. 같은 Chrome의 최신 탭 목록에도 해당 시험 주소가 없었다. 누가 또는 무엇이 탭을 닫았는지는 확인하지 못했다.
8. 컴퓨터 사용 스킬의 대상 재확인·복구 지침에 따라 다른 브라우저에 임의로 연결하거나 보안 차단을 우회하지 않았다. 브라우저 검사를 중지하고 준비한 API 도구로 이번 가짜 자료를 정리했다. 임시 화면 크기는 해당 탭 범위이며, 마지막 탭 소멸 뒤 최종 화면 상태는 확인할 수 없었다.

학생 로그아웃 버튼 실행, 로그아웃 후 쿠키 제거, 학부모 인증, 다른 자녀 범위 차단은 **미확인**이다. DB에서 시험 계정을 삭제한 것을 정상 로그아웃 UI 검증으로 대체하지 않는다. 브라우저의 남은 학생 인증 캐시가 지워졌다고도 주장하지 않는다.

## 확인한 화면 오류 원인

[React 공식 오류 #300 설명](https://react.dev/errors/300)은 렌더링 사이의 Hook 호출 수 감소와 조건부 조기 반환을 가리킨다.

`src/app/dashboard/learning/page.tsx`에서:

- `isMobile`은 처음에 false이며, effect가 화면 폭 768px 미만 또는 standalone 환경을 감지하면 true로 바꾼다.
- 242행의 `if (isMobile) return <StudentHomeScreen />;` 아래에 `useUserProgress`, `useState`, `useMemo`, `useToast`, `useEffect`, `useCallback`이 있다.
- 처음 렌더링에서는 이 Hook들을 실행하지만 모바일 상태로 바뀐 렌더링에서는 실행하지 않는 구조다. 실제 좁은 화면에서의 오류 #300과 일치한다.
- 해당 파일에 `react-hooks/rules-of-hooks:error`를 명시해 검사한 결과 **조건부 Hook 오류 9건**이 나왔다. 해당 코드의 실행 순서 위반은 확정했다. 전체 UI 오류가 모두 이 한 가지 원인뿐이라고 단정하지는 않는다.
- 이 페이지는 배포 소스 `d3c10f5`와 같으며, 이전 로그아웃 수정 범위 `3a46931..d3c10f5`에서도 변경되지 않았다. 이번 검사로 새로 만든 오류가 아니다. 사용자 작업 규칙에 따라 관련 진단을 기록하고 페이지를 임의 수정하지 않았다.

추가로 fresh-test REST에서 `live_sessions`, `user_badges`, `user_challenges`, `messages`, `user_goals` 경로의 HTTP 404를 관찰했다. 이것을 모두 같은 인증 오류로 분류하거나 React #300의 직접 원인으로 단정하지 않았다. 누락된 기능을 채우려고 테이블이나 migration을 임의로 추가하지 않았다.

## 정리 확인

정리 도구가 Auth 이메일·실행 식별자·ID를 다시 확인한 뒤 이번 학생 ID와 이름이 일치하는 명부, 해당 Auth만 삭제했다. 기존 외래키에 따라 이번 학생의 해시 인증번호와 초기 진도 등도 정리되는 구조다.

정리 후 `CLEANUP_PASS`, 프로세스 종료 코드 0을 확인했다. 다음 항목은 모두 0이었다.

`profiles`, `students`, `parent_student_links`, `teacher_student_assignments`, `student_growth_records`, `student_attendance_records`, `announcements`, `student_files`, `user_progress`, `user_course_progress`, `xp_history`, `student_activity_log`, `direct_messages`, Auth 계정.

이는 명시한 항목의 0건 확인이며 모든 스키마와 Storage 전체를 새로 감사한 것은 아니다. 이번에는 Storage 객체를 만들지 않았다. 삭제한 것은 이번 가짜 시험 자료뿐이고, 실제 사용자 자료를 삭제하거나 가져오지 않았다.

## 자동 검사와 다음 범위

- 학생 로그아웃, 학생 로그인 API, fresh 학부모 dashboard 보안, parent-client-auth: 4개 파일 **42건 통과**.
- TypeScript `--noEmit --incremental false`: 통과.
- AuthContext, 학생 로그인 API, 학부모 dashboard API, parent-client-auth의 ESLint: 통과.
- 별도 대시보드 Hook 진단: **9개 오류, 기존 경고 8개**, 종료 코드 1. 위 42건 성공과 별개이며 전체 검사 성공이라고 기록하지 않는다.
- 앱 코드 변경이 없고 실제 화면 오류가 남아 있으므로 새 빌드·push·배포를 진행하지 않았다. 이 확인 기록만 로컬 Git 커밋으로 남긴다.

다음 작업은 대시보드의 모바일 전환 Hook 순서 오류 하나를 수정하고, 화면 폭 전환 회귀 검사를 추가하는 것이다. 그 수정과 관련 검사·빌드 확인 후에만 별도로 승인된 Preview 배포 및 실제 계정 전환 재검사를 진행해야 한다. 현재 단계에서 다른 기능 개발로 자동 진행하지 않는다.
