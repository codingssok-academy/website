# 제출 기록 연결 점검 — 2026-09-09

## 완료

- 시험 프로젝트 `opcdcuedhwyuyhzaubpu`에 신규 015 migration 적용. 운영 DB/도메인/배포/원격 push 없음.
- `code_submissions`는 일반 실행(output/status)과 문제은행(stdout/result/score/problem_id) 두 형태를 지원.
- 승인된 활성 학생 본인의 조회/추가만 허용. 학생의 기존 기록 수정/삭제 및 다른 학생 접근은 차단. 서비스 역할 권한은 서버 관리용으로 별도 유지.
- 문제은행의 저장 실패를 감지하여 실패 안내, 제출 중 상태 해제, 이후 성공 표시/XP 요청 중단. 코드를 지우지 않음.
- 기록의 result/score는 클라이언트 보고값이다. 신뢰할 수 있는 서버 채점이나 보상 근거가 아니며, 새 DB trigger는 표시 상태만 정규화한다. XP를 자동 지급하지 않는다.

## 검증

- 실제 `verify_015_code_submissions.sql`: 가짜 학생 A의 두 제출 형식 저장, B의 A 조회 차단, A의 B 소유 삽입 차단, 수정/삭제/비로그인 조회 차단 PASS.
- 가짜 Auth/학생/제출 기록은 검사 트랜잭션 ROLLBACK. 기존 확인용 가짜 계정은 건드리지 않음.
- fresh 관련 및 저장 격리 Vitest 35개 파일 271건 통과.
- TypeScript noEmit 통과. 새 helper/test lint 통과.
- 문제은행 화면 lint 오류 2건/경고 2건: HEAD 원본도 동일. 관련 없는 기존 오류를 수정하지 않음.
- 외부 네트워크 차단·가짜 설정 Next.js 빌드 통과. 로컬 `.next`는 배포 불가 시험 산출물.

## 수업 자료 경로 조사 — 미완료

`UnitMaterialEditor.tsx`는 `unit_materials`에 메타데이터를 쓰며 `course-materials` bucket의 `getPublicUrl`을 사용한다. `PptViewer.tsx`는 그 주소를 Microsoft Office 외부 뷰어에 전달한다.

새 환경에 공개 bucket을 복제하거나 실제 자료를 업로드하지 않았다. 다음 작업에서는 로그인한 학생이 볼 수 있는 비공개 자료 경로를 우선 검토해야 한다. 외부 PPT 뷰어로 private signed URL을 보내는 방식은 비공개 자료 보호의 대안으로 자동 채택하지 않는다. PDF 자체 보기/원본 다운로드 등 공개 범위와 파일 형식을 함께 정해야 한다.

## 남음

- 변경된 앱 소스는 로컬 커밋만 하며 아직 Preview에 반영하지 않았다. 최신 화면에서 제출→기록 재조회는 미검증.
- 컴파일러/연습 화면의 실패 안내, 문제은행 임시 코드의 학생별 캐시 분리, 서버 채점과 XP 정확성은 별도 남은 항목이다.
- 자료 업로드/보기 및 관리자→학생→학부모 전체 왕복 확인은 완료되지 않았다.
