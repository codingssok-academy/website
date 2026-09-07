# 학생 로그아웃 수정본 수동 Preview 배포

작업일: 2026-09-07 (한국 시간)

후속 확인: 같은 날 Chrome에서 첫 화면 정상 표시, 새로고침 후 로딩 종료, 학생 로그인·학부모 포털 인증 화면 이동을 확인했다. 코드 수정은 없으며 과거 로딩 원인은 미확정이다. 자세한 내용은 [첫 화면 재확인 기록](fresh-preview-home-recheck-2026-09-07.md)을 따른다.

## 승인 및 실행 범위

사용자는 직전의 “같은 시험 브랜치로 수동 Preview 배포를 1회 진행” 확인에 “네 진행해주세요”라고 답했다. 기존 Vercel 프로젝트의 시험 브랜치 배포 한 번만 실행했다. 운영 전환이나 추가 기능 구현 승인이 아니다.

- 프로젝트: `codingssok-website` / `director-6826s-projects`.
- 저장소: `codingssok-academy/website`.
- 대상 브랜치: `codex/fresh-auth-foundation`.
- 대상 코드: `d3c10f59606cfce5e357eb620a6e91813f9a5b80`.
- 로컬 문서 커밋 `c1fa207`은 원격에 올리지 않았다.

## 실행 전 확인과 실행 근거

- 같은 코드에 대한 GitHub deployments 조회는 빈 배열이었다. 기존 Vercel 목록의 최신 Preview는 `3a46931`이었다.
- 컴퓨터 사용 스킬에 따라 실제 Vercel 화면을 확인하며 진행했다. `Create Deployment` 대화상자가 시험 브랜치, `Preview`, `d3c10f5`와 로그아웃 수정 제목을 모두 표시한 것을 확인한 후 `Create Preview Deployment`를 한 번 눌렀다.
- Vercel은 `Deployment created successfully.`를 표시했고, 새 배포 상세의 `Environment`는 `Preview`, `Source`는 위 브랜치와 코드였다.
- CLI 재시도, 이전 배포 재실행, Production 배포, 운영용 deploy hook 호출은 하지 않았다.

## 새 배포

- 배포 ID: `DuoYAWzbtmtTi4WerHrHVPHCWad9`.
- [Vercel 배포 상세](https://vercel.com/director-6826s-projects/codingssok-website/DuoYAWzbtmtTi4WerHrHVPHCWad9).
- [새 시험 주소](https://codingssok-website-lnrv8s04f-director-6826s-projects.vercel.app).
- 브랜치 별칭: `codingssok-website-git-codex-fre-cd13c8-director-6826s-projects.vercel.app`.
- 최종 상태: **Ready / Preview**, 빌드 소요 **3분 3초**, 완료 시각 **15:27:57 KST**.
- 상세 화면의 `Assigning Custom Domains`는 `Skipped`이고, Domains에는 위의 `vercel.app` 주소 두 개만 표시됐다. 운영 홈페이지 주소는 배정되지 않았다.
- GitHub의 Vercel 커밋 상태는 `success`, GitHub deployment `6303219536`의 상태도 `success / Preview / Deployment has completed`였으며 새 시험 주소와 일치했다.
- 상세 화면이 한동안 `Building`을 계속 표시했다. GitHub 성공 결과와 다르게 남아 있어 기존 탭을 다시 연결해 `Ready`를 최종 확인했다. 이를 이유로 재배포하지 않았다.

## 검사

- 소스는 직전의 로컬 테스트 642건 통과, 1건 건너뜀, 타입 검사, lint, 오프라인 빌드를 통과한 수정본과 같다. 해당 전체 검사를 이번에 모두 재실행한 것은 아니다.
- 이번 배포 중 로그아웃·학생 파일 권한·학부모 현황판 보안·학부모 클라이언트 인증 관련 **4개 파일 46건**을 다시 실행해 모두 통과했다.
- 명령: `node node_modules/vitest/vitest.mjs run src/__tests__/growth-v2/student-logout.test.tsx 'src/app/api/student/files/[fileId]/route.test.ts' src/app/api/parent/v2/dashboard/fresh-security.test.ts src/lib/__tests__/parent-client-auth.test.ts`.
- 가짜 환경값으로 만든 로컬 `.next`를 업로드하지 않았다. Vercel이 승인된 Git 소스로 새 빌드를 실행한다.
- Vercel 로그의 `Build Completed in /vercel/output`를 확인했다. 로그에는 Next.js `16.2.4`가 표시됐다. 직전 로컬 빌드 기록의 `16.2.10`과 설치 버전 차이가 있으므로 로컬과 원격 실행 환경이 완전히 동일했다고 주장하지 않는다. 이번에 패키지나 lockfile을 변경하지 않았다.
- 빌드 경고 1묶음은 기존 의존성 6개 버전의 설치 스크립트가 `allowScripts`에 포함되지 않았다는 안내였다: `sharp@0.32.6`, `@sentry/cli@2.58.5`, `@tsparticles/engine@3.9.1`, `onnxruntime-node@1.17.3`, `sharp@0.34.5`, `unrs-resolver@1.11.1`. 별도 검토 대상으로 남기며 스크립트 실행 승인을 임의로 추가하지 않았다. 경고가 있었지만 배포는 성공했다.

## 안전 상태 및 남은 확인

### 화면 확인 범위

- 새 시험 주소의 `/login`에서 이름 입력칸, 숫자 네 자리 비밀번호 입력칸, 로그인·회원가입 버튼과 인증번호 안내가 표시되는 것을 브라우저 DOM으로 확인했다. 입력이나 로그인·회원가입 제출은 하지 않았다.
- 기존 Chrome 작업 탭을 이 로그인 페이지에 남겼다. screenshot은 브라우저 도구의 `Cannot take screenshot with 0 width.` 오류로 얻지 못했으므로 픽셀 단위 시각 검사가 완료됐다고 주장하지 않는다.
- 루트 `/`는 확인한 시점들에 “코딩쏙 로딩 중...”을 표시했다. 로그인 페이지는 직접 진입 시 표시됐지만 첫 화면 전체의 로딩 완료는 확인하지 못했다. 새 로그아웃 코드가 원인이라고 확정하지 않았고 임의 수정·추가 배포를 하지 않았다. 다음 단계에서 별도 재확인이 필요하다.

### 변경하지 않은 범위

- 원격 시험 브랜치는 `d3c10f5`, 운영 `main`은 `07d27b3883a6836cc58821f718d6e07a8d02d6d3`로 변경되지 않았다.
- 운영 DB에 연결하지 않았고 환경변수·도메인·접근 보호·Git 연결·DB 구조를 변경하지 않았다.
- 실제 개인정보와 테스트 계정/파일을 생성하거나 수정하거나 삭제하지 않았다. 이번에 DB 잔여 건수를 조회한 것도 아니다.
- 실제 브라우저에서 시험 계정으로 학생 로그아웃 → 학부모 단독 접속을 검증하는 단계는 아직 수행하지 않았다. 배포 성공만으로 이 계정 전환 검사까지 통과했다고 판단하지 않는다.
- 자동 배포가 생성되지 않았던 근본 원인은 아직 확정하지 않았다. 이번 수동 생성 성공은 자동 배포 연동이 복구됐다는 증거가 아니다.
- 기존의 무관한 미추적 파일을 보존한다. 이 문서는 로컬 커밋으로만 보관하며 추가 push로 중복 배포를 유발하지 않는다.
