# 학부모 안내문 복사·인증번호 표시

## 구현 범위

- 관리자 학부모 코드 관리 목록과 발급 결과에 `안내문 복사` 제공.
- 학생 이름, 5자리 인증번호, https://www.codingssok.com/parent 주소, 접속 방법, 개별 전달 주의사항을 복사.
- 클립보드 접근이 거절되면 선택 가능한 읽기 전용 안내문 제공. 브라우저 저장소에는 번호/안내문을 저장하지 않음.
- 새로 발급한 번호를 발급 직후 목록에도 표시. 재발급 전 기존 번호 무효화 안내와 확인 제공.
- 새 SQL 적용 이후 발급/재발급되는 학부모 번호는 private 영역에 암호화 사본 보관. 학생 비밀번호는 기존 해시 전용 유지.
- 기존 번호는 복원하거나 자동 재발급하지 않음. 예전 해시만 있는 학생은 `번호 확인 불가` 표시.
- 코드 조회는 서버 auth.getUser()의 사용자 ID로만 요청. SQL이 승인된 admin인지 재검사. teacher, parent, student, 미승인 admin은 사본 조회 불가.
- 비활성 학생, 폐기된 번호, 현재 해시와 맞지 않는 오래된 사본은 표시하지 않음. 번호 폐기 시 FK cascade로 사본 삭제.
- SQL 미적용 또는 조회 실패 시 발급 화면은 유지하고 경고 표시. 기존 DB로 우회하지 않음.

## 보안 경계

`019_parent_code_display.sql`은 기존 migration을 고치지 않는 새 migration이다. 기존 발급 RPC의 해시 인증 계약을 유지하며 학부모 번호만 사본을 함께 저장한다. 발급과 사본 저장은 같은 DB 함수 호출에서 원자적으로 처리된다.

pgcrypto PGP 대칭 암호화(AES-256)를 사용하며 키는 생성 시 DB에서 무작위로 만든다. 키/암호문 테이블은 private schema, RLS 사용, public/anon/authenticated/service_role 직접 접근 차단. 신뢰한 security-definer 함수만 접근한다.

단, 키도 DB에 있으므로 **DB 전체 소유자 또는 전체 백업을 확보한 공격자로부터 보호하는 구조는 아니다.** DB 소유자, 서비스 자격 증명, 백업을 안전하게 관리해야 한다. 로그인 검증용 해시를 없애거나 학생 비밀번호를 표시하지 않는다.

참고: [PostgreSQL pgcrypto 공식 문서](https://www.postgresql.org/docs/current/pgcrypto.html).

## 실제 실행한 검사

- 가짜 데이터와 외부 통신 차단을 사용한 관련 회귀 검사: **14개 파일 / 129개 테스트 통과**.
- 변경된 TS/TSX 파일의 ESLint 통과.
- 전체 TypeScript 검사 통과.
- `node scripts/security-release-offline-build.mjs` 통과: Next 16.3.3, 54개 정적 페이지 생성. 가짜 키/로컬 차단 주소 사용.
- 새 SQL에 대한 권한·암호화 구조 검사는 정적 문자열 계약 검사이며, 실제 PostgreSQL 실행 검사가 아님.

## 아직 미완료 — 운영 적용 금지

- 로컬 PostgreSQL 실행 파일이 없고 Docker 엔진도 실행되지 않아 실제 SQL 저장·재조회/권한 검증은 미실행.
- `supabase/fresh-start/019_parent_code_display.sql`을 **승인된 시험 DB**에서 먼저 적용해야 함.
- `supabase/fresh-start/verify_019_parent_code_display.sql`을 같은 시험 DB에서 실행하여 PASS 확인 필요. 임시 가짜 계정/학생/번호는 트랜잭션 종료 시 rollback.
- 시험 DB의 관리자 화면에서 발급 → 안내문 복사 → 새로고침 후 재조회 → 재발급 → 폐기까지 연결 검사 필요.
- 그 후 운영 DB 변경 권한과 운영 배포 요청이 있을 때 적용/배포. 현재 운영 DB 접근, SQL 적용, 실제 학생 번호 변경, 원격 push, 운영 배포는 수행하지 않음.
- 이전 번호를 아는 학부모는 기존 번호로 계속 로그인 가능. 관리자 재조회가 필요한 해시-only 번호만 추후 관리자가 선택하여 재발급.

## 변경 보존

이번 기능 변경만 하나의 로컬 커밋으로 보관한다. 기존 사용자 변경(tsconfig 및 미추적 파일)은 제외한다.
