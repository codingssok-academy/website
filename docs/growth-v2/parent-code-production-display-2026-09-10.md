# 학부모 인증번호 관리자 조회 운영 반영

## 승인과 범위

사용자가 이번 기능에 한한 운영 DB 설정 적용 및 배포를 명시적으로 승인했다.
기존 학생 인증번호 변경·재발급·삭제, 학생 개인정보 조회, 다른 기능 변경은 하지 않았다.

## DB 적용

- 적용 대상: 현재 홈페이지 DB `opcdcuedhwyuyhzaubpu`.
- 프로젝트 표시 이름에 `fresh-test`가 남아 있지만 현재 운영 DB이므로 운영 변경으로 취급했다.
- 사전 확인: 기존 인증 테이블과 발급 함수 존재, pgcrypto 암호화 함수 존재. 조회용 두 테이블 및 조회 함수는 없었다.
- 현재 발급 함수 정의가 기존 001의 해시 발급 계약임을 확인했다.
- 로컬 PostgreSQL에서 검증한 `supabase/fresh-start/019_parent_code_display.sql`을 한 트랜잭션으로 적용했다. Supabase SQL Editor에서 `Success. No rows returned.` 확인.
- 적용 직후 확인 결과:
  - 조회 함수 존재, 두 전용 테이블 RLS 활성화
  - anon/authenticated 직접 함수 실행 금지
  - service 역할만 함수 실행 허용, 암호화 키 직접 테이블 조회 금지
  - 관리자 역할과 승인 상태는 함수 내부에서 별도 확인
  - 저장된 번호 사본 0개: 기존 번호를 임의 재발급하거나 복원하지 않음

운영에는 가짜 학생을 만들지 않았고 실제 번호를 조회하거나 출력하지 않았다. 실제 암호화·재발급·폐기·로그인 회귀 검사는 로컬 격리 DB에서 수행했다.

## 배포

- 검증 소스: `f2e71afcd1e69158cec14a6345e19f5683f26a1c`
- 검증 결과: 로컬 실제 SQL 검사, 관련 자동 검사 40개, ESLint, 전체 타입 검사, 55페이지 최종 빌드 통과.
- Vercel 운영 환경에 `PARENT_CODE_DISPLAY_ENABLED=true` 추가(운영 환경만).
- 신규 배포: `dpl_99PcT3Sf7epPvyrL5GxtgRjxWs6M`
- 빌드 주소: `codingssok-website-9159nx0du-director-6826s-projects.vercel.app`
- 운영 빌드 READY 및 위 소스 SHA 일치 확인 후 도메인 전환 완료.
- `www.codingssok.com`, `codingssok.com` 모두 신규 배포 ID 연결 확인.
- 실제 주소의 `/teacher/admin`, `/parent` HTTP 200 확인.
- 미로그인 `/api/teacher/parent-codes` GET 및 `/api/teacher/parent-code-guide` POST 모두 401 확인.
- Chrome의 기존 탭을 관리자 화면으로 되돌렸다. 해당 Chrome 세션은 관리자 로그인이 만료된 상태여서 실제 관리자 계정의 발급·번호 조회는 실행하지 않았다. 이 결과를 로그인 상태의 실사용 시험으로 간주하지 않는다.

## 운영상 유의점

- 적용 이후 신규 발급·재발급한 번호부터 목록에서 지속 조회된다.
- 이전 해시만 저장된 번호는 복원할 수 없다. 필요할 때 관리자가 재발급하고 바뀐 번호를 학부모에게 안내해야 한다.
- 기존 학생 로그인 4자리 비밀번호는 복원 가능한 형태로 저장하지 않는다.
- 장애 시 조회 기능 플래그를 끄고 이전 배포 `dpl_AKa9RqmyGhfr4En3yThnJoQEa2ps`로 되돌릴 수 있다. DB 저장소를 삭제하거나 기존 번호를 재설정하지 않는다.
- GitHub 기본 브랜치 취약점 경고는 기존 이슈로 별도 범위이며 이번 배포 검증 통과와 구별한다.
