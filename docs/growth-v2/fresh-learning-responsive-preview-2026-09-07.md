# 화면 전환 오류 수정본 Preview 배포

확인일: 2026-09-07 (한국 시간)

## 결과

사용자의 `다음단계 진행` 요청에 따라 검증한 화면 전환 오류 수정본을 기존 시험 브랜치에 push했다. 이번에는 Vercel 자동 배포가 생성됐으며 **Ready / Preview**로 완료됐다. 새 시험 주소의 첫 화면, 학생 로그인 입력 화면, 학부모 인증 입력 화면을 실제 Chrome에서 확인했다.

**가짜 학생 로그인 후의 모바일 화면 전환, 정상 로그아웃, 학부모 단독 인증은 이번에 실행하지 않았다.** 배포 성공이나 인증 입력 화면 표시를 실제 인증·권한 검사 성공으로 대신하지 않는다. 가짜 계정 검사 도구에 필요한 시험 DB 관리 키가 현재 프로세스에 없어 이 단계에서 멈춘다.

## 반영 범위와 안전 확인

- Git 저장소: `codingssok-academy/website`.
- 시험 브랜치: `codex/fresh-auth-foundation`.
- 이전 원격 코드: `d3c10f59606cfce5e357eb620a6e91813f9a5b80`.
- 이번 원격 코드: `320f67e69f336528337838a8b39d220b4350802a`.
- 차이는 검사 기록 문서 7개, 반응형 회귀 검사 1개, 학습 대시보드 소스 1개다. 실제 앱 변경은 모든 Hook 뒤로 모바일 반환문을 옮긴 최소 수정이다.
- 변경 범위와 `git diff --check`를 확인했고, diff에서 검사한 일반적인 자격증명 형식은 0건이었다. 이 패턴 검사만으로 모든 비밀정보 감사를 대체하지 않는다. `.env`나 로컬 빌드 결과물은 올리지 않았다.
- `git push origin 320f67e69f336528337838a8b39d220b4350802a:refs/heads/codex/fresh-auth-foundation`을 1회 실행했다. force push, PR, main merge, 추가 push는 하지 않았다.
- 원격 운영 `main`은 전후 모두 `07d27b3883a6836cc58821f718d6e07a8d02d6d3`이다.

컴퓨터 사용 스킬을 사용해 같은 Chrome의 기존 Vercel 탭에서 프로젝트·환경·배포 결과를 읽기 전용으로 확인했다. 기존 Vercel 프로젝트를 다른 호스팅 서비스로 옮기지 않았다.

- Vercel 프로젝트는 `codingssok-website`, 팀은 `director-6826s-projects`다.
- Production은 `main` 및 운영 도메인, Preview는 `All unassigned git branches`와 `No custom domains`였다.
- 시험 브랜치 전용 Preview의 공개 DB 주소는 `https://opcdcuedhwyuyhzaubpu.supabase.co`, 인증 모드는 `hashed`로 확인했다. 공개키·비밀키 변수는 같은 Preview 브랜치 범위에 존재했으며 그 키 값은 열거나 복사하지 않았다.
- 공개 설정값 확인 도중 한 클릭의 시간 초과가 있었으나, 재관찰에서 `hashed`가 표시된 것을 확인했다. 중복 클릭으로 설정 변경을 시도하지 않았다.
- 기존 `DATABASE_URL` 등 다른 환경변수의 값을 열거나 설정을 바꾸지 않았다. 운영 DB에 연결하지 않았다.

## 배포 근거

- 배포 ID: `CFAxFGDx1zzgj3bzDiPWyhqYZD2s`.
- [Vercel 상세](https://vercel.com/director-6826s-projects/codingssok-website/CFAxFGDx1zzgj3bzDiPWyhqYZD2s).
- [새 시험 주소](https://codingssok-website-hesiema5q-director-6826s-projects.vercel.app).
- 브랜치 별칭: `codingssok-website-git-codex-fre-cd13c8-director-6826s-projects.vercel.app`.
- 완료 시각: **16:37:43 KST**, 소요 **3분 21초**.
- Vercel 상세의 상태 `Ready`, 환경 `Preview`, 소스 `320f67e` 및 시험 브랜치를 확인했다.
- `Assigning Custom Domains`는 `Skipped`였고, Domains에는 위 `vercel.app` 주소 두 개만 있었다. 운영 도메인은 배정되지 않았다.
- GitHub Vercel 커밋 상태는 `success / Deployment has completed`, deployment `6304129971`의 상태도 `success / Preview`로 같은 새 주소를 반환했다.
- 빌드 로그의 `Build Completed in /vercel/output`를 확인했다. 경고 1건 표시가 있었으며, 이 단계에서 해당 경고의 세부 원인을 새로 판정하거나 패키지 설정을 변경하지 않았다.
- 가짜 환경값의 로컬 `.next`는 사용하지 않았다. Vercel이 Git 소스로 새로 빌드했다.
- 자동 배포가 확인돼 수동 Create Deployment나 Vercel CLI 배포를 실행하지 않았다. 이번 자동 생성 성공만으로 과거 자동 배포 누락의 원인이 해결됐다고 확정하지 않는다.

## 검사와 실제 화면 확인

- 직전 같은 소스의 전체 검사: **110개 파일, 653건 통과, 기존 1건 건너뜀**, 로컬 오프라인 빌드 성공. 전체 검사를 이번에 다시 모두 실행한 것은 아니다.
- 이번 재검사: 반응형, 학생 로그아웃, 학생 로그인 API, 학부모 현황판 보안, 학부모 클라이언트 인증 **5개 파일 53건 통과** (`--maxWorkers=2`).
- 이번 TypeScript `--noEmit --incremental false`: 통과.
- 이번 수정 페이지·회귀 검사의 ESLint (`react-hooks/rules-of-hooks:error`): 오류 0건, 기존 경고 8건. 기존 unused 변수·이미지 경고를 임의 수정하지 않았다.
- Chrome에서 새 Preview 첫 화면의 소개 제목과 실제 배경 이미지 표시를 DOM 및 screenshot으로 확인했다.
- 첫 화면의 `로그인` 링크로 학생 이름·4자리 비밀번호 입력 화면에 도착한 것을 DOM 및 screenshot으로 확인했다. 이름·비밀번호를 입력하거나 제출하지 않았다.
- 뒤로 가기로 첫 화면에 복귀하고 `학부모 포털` 링크로 학생 이름·학부모 인증번호 입력 화면에 도착했다. 빈 입력에서 `시작하기`는 비활성이었다. DOM 및 screenshot으로 확인했고 인증을 제출하지 않았다.
- 실제 학습 대시보드의 모바일/데스크톱 전환 검사, 학생 로그아웃 후 세션 제거, 학부모 인증과 자녀 범위 차단은 아직 남아 있다. 실제 iPhone 기기 호환성이나 전체 서비스 무오류를 확인했다고 주장하지 않는다.

## 변경하지 않은 것과 다음 한 단계

- 계정·학생·성장·출석·파일을 생성·변경·삭제하지 않았다. DB 잔여 건수를 이번에 새로 조회하지 않았다.
- Supabase 구조·migration·RLS·키, Vercel 환경변수·도메인·접근 보호, 운영 배포는 변경하지 않았다.
- 새 패키지를 설치하지 않았고 기존 무관한 미추적 파일을 보존했다.
- GitHub push 응답의 기본 브랜치 의존성 경고는 기존 기록과 같은 90건(높음 38, 중간 43, 낮음 9)이었다. 별도 점검 대상으로 유지한다.
- 기존 홈페이지의 블로그 CDATA 링크 및 예시 학습 피드 표시 문제도 별도 기록대로 남아 있다. 이번 화면 전환 수정과 섞지 않았다.
- 이 결과 문서는 로컬 커밋으로만 보관하며 문서를 위해 추가 배포를 만들지 않는다.

다음 한 단계는 fresh-test 프로젝트의 기존 Secret key를 파일이나 대화에 저장하지 않고 최소 시험 도구의 메모리로 전달받아 가짜 학생 1명의 실제 화면·계정 전환을 재검사하는 것이다. 정확한 대상과 이번 실행 소유를 확인한 가짜 자료만 정리해야 한다. 운영 DB·실제 학생 계정을 시험에 사용하지 않는다.
