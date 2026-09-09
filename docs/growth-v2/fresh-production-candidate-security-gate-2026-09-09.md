# 새 DB 운영 후보 배포 및 보안 점검 — 2026-09-09

## 결론

사용자는 이전 배포를 보존하고 GitHub push, 새 DB 연결값 설정, 운영 배포까지 진행하도록 승인했다. GitHub push와 새 DB 설정을 사용한 Vercel 운영 후보 빌드는 완료했다. 다만 후보의 기존 Next.js 버전에 서버 기능 서비스 거부 취약점이 확인되어 **codingssok.com 승격은 실행하지 않았다**.

이번에 변경한 환경변수 7개의 적용 대상을 작업 전 상태로 복원하고, 운영 도메인 2개가 기존 배포를 계속 가리키는 것을 확인했다. 기존 홈페이지가 모든 보안 문제에서 안전하다는 의미는 아니다.

## 완료한 내용

- 검증 소스: `1776541bdf7dfec178235ce25a6186984b682a03`.
- `codex/fresh-auth-foundation` 브랜치를 학원 GitHub 저장소에 push했다. main 병합·force push·PR 생성은 하지 않았다.
- push 대상의 비밀키·환경 파일·사용자 미추적 파일·첨부 자료 포함 여부를 독립 점검했다. 실제 학생 정보를 새로 조회하거나 넣지 않았다.
- 관련 검사 재실행: **63개 파일, 598개 통과**. 이전 완료된 TypeScript·변경 전용 lint·로컬 빌드 결과는 기존 숙제 점검 문서에 보존되어 있다. 관련 없는 기존 lint 오류는 그대로다.
- Git 기반 Preview 빌드 READY: `dpl_65ZvThD11ASkH5ijdXFySubKQ7Sj`.
- 자동 도메인 연결을 끈 운영 후보 READY: `dpl_6P9LU4Lox4bAHeAT94ECBwyzpho9`.
- 운영 후보 주소: `codingssok-website-m4mi9asgw-director-6826s-projects.vercel.app`.
- 운영 후보 빌드 로그: Next.js **16.2.4**, 컴파일 성공, TypeScript 완료, 정적 페이지 54개 생성, Build Completed. 서버의 실제 빌드는 검증 소스와 일치한다.
- 수업 자료를 빼거나 CLI 업로드 한도를 우회하지 않고 Git 기반 빌드로 진행했다.

## 배포 설정 처리 및 복원

기존 검증된 Preview 환경변수의 대상만 변경해 새 운영 후보를 만들었다. 서버 비밀키를 복호화하거나 재발급하지 않았다. 비밀값을 소스·문서·로그에 저장하지 않았다.

1. 기존 DB 환경변수 3개를 원격에 존재하는 비운영 `master` 브랜치의 Preview 범위로 임시 이동했다. 이 브랜치를 빌드하거나 push하지 않았다.
2. 새 DB 환경변수 4개를 production/preview 범위로 적용했다. 새 URL·공개 키·hashed 모드는 비밀값을 출력하지 않는 비교로 확인했다.
3. 보안 사유로 승격을 중단한 뒤, 새 DB 변수 4개를 `preview / codex/fresh-auth-foundation`으로 복원했다.
4. 기존 DB 변수 3개를 `production / 브랜치 제한 없음`으로 복원했다.
5. 최종 메타데이터 검사에서 **7개 모두 원래 적용 대상과 일치**했다. `master` 임시 보관 설정은 남아 있지 않다. 부모 세션 비밀값과 다른 외부 서비스 환경변수는 변경하지 않았다.

환경변수 값을 바꾸지 않았으며, 운영 DB나 이전 개발자의 DB에 접속하지 않았다. 후보가 READY라는 사실은 운영 도메인 전환 완료를 뜻하지 않는다.

## 운영 도메인 보존 확인

- `www.codingssok.com`과 `codingssok.com`: 모두 기존 `dpl_7ruTu95QBDLHWjvVcUspk8VZviwz` 유지.
- 기존 배포 주소: `codingssok-website-5bh0nn7lx-director-6826s-projects.vercel.app`.
- promote 또는 rollback API는 실행하지 않았다. 도메인 트래픽은 이 작업 내내 기존 배포에 남았다.
- 신규 후보는 확인용으로 남겼지만 현재 버전을 그대로 승격하지 않는다.

## 보안 점검과 중단 근거

`npm audit --omit=dev`의 잠금 파일 기준 결과는 critical 1, high 9, moderate 11, low 1이다. 이는 취약성 보고가 있는 의존성 개수이며, 모든 항목이 운영에서 악용 가능하다는 뜻이 아니다. 패키지 파일은 이번 숙제 변경 이전부터 같은 버전이었다.

### 현재 Vercel에서 보호되는 항목

- August 2026의 AVIF 이미지 최적화 RCE는 Vercel 관리형 이미지 서비스에서 AVIF 처리를 차단해 보호한다고 공식 공지한다.
- Windows 서버 RCE는 Linux 기반 Vercel 런타임에 해당하지 않는다.
- 앱 코드에서 직접 `sharp`로 이미지를 처리하는 import는 찾지 못했다. 이 보호를 모든 라이브러리 사용이나 자체 호스팅에 일반화하지 않는다.

근거: [Vercel August 2026 보안 공지](https://vercel.com/changelog/nextjs-august-2026-security-release).

### 승격을 보류한 항목

`GHSA-m99w-x7hq-7vfj`는 App Router에서 Server Action을 하나 이상 사용하는 Next.js 16.2.11 미만 앱에 CPU 과다 사용으로 서비스가 응답하지 않게 되는 문제가 있다고 명시한다. 업그레이드 외 우회 해결책이 없다고 안내한다.

후보는 **Next.js 16.2.4**이고, `src/lib/actions/auth.ts` 등 6개 파일에 실제 `use server` 함수가 있다. 따라서 공식 문서의 영향 조건에 해당한다. 공격 요청을 보내거나 실제 장애를 재현하지 않았다. 이 취약점에 대한 Vercel 자동 보호 근거는 확인하지 못했다.

또한 5월 공식 공지는 해당 보안 항목을 WAF에서 신뢰성 있게 차단할 수 없고 패치가 완전한 완화책이라고 안내한다. 8월 두 항목의 보호를 이 문제에 확대하지 않는다.

- [Server Actions 서비스 거부 공식 경고](https://github.com/vercel/next.js/security/advisories/GHSA-m99w-x7hq-7vfj)
- [Vercel May 2026 보안 공지](https://vercel.com/changelog/next-js-may-2026-security-release)
- [Next.js August 2026 패치 안내](https://nextjs.org/blog/august-2026-security-release)

이번 범위와 무관한 기존 오류를 임의 수정하지 않고, 외부 패키지 설치 전 보고한다는 작업 규칙에 따라 패키지 업그레이드·설치는 하지 않았다. 무조건적인 `npm audit fix --force`도 사용하지 않았다.

## 다음 승인 범위 및 재개 순서

1. 기존 Next.js와 필요한 관련 의존성의 **보안 업데이트** 승인을 받는다. 기능을 새로 만들거나 전체 패키지를 일괄 최신화하지 않는다.
2. Next.js 16.3.3 이상의 적절한 패치 버전과 관련 의존성 호환성을 확인하고, 잠금 파일 기준으로 재현 가능한 설치·관련 회귀 검사·타입 검사·빌드를 수행한다.
3. 업데이트 커밋을 push하고, 위와 같은 대상 변경 방식으로 새 DB 환경을 운영 후보에 적용한다. 새 후보를 생성하며 이번 취약 버전 후보를 승격하지 않는다.
4. 새 후보의 실제 버전·빌드·도메인 미연결 상태를 확인한 후 운영으로 승격하고, 공개 페이지·정적 자산·미인증 차단을 점검한다. 실제 학생 데이터로 시험하지 않는다.
5. 운영 전환 후 사용자가 관리자 화면에서 학생 명단을 새로 등록하고 학생은 4자리 비밀번호를 설정한다. 홈페이지 Growth 2.0에서 직접 작성·공개한 피드백을 학부모가 확인한다.

Vercel의 자동 운영 브랜치는 아직 `main`이다. 현재 기능 브랜치와 main이 갈라져 있으므로, 후속 main push가 구버전 코드로 운영을 덮어쓰지 않도록 별도 검토가 필요하다. 이번에는 자동 운영 브랜치를 바꾸거나 검토 없이 병합하지 않았다.

이번 결과 문서만 별도 로컬 커밋으로 보관한다. 새 기능 수정, 운영 DB 접근, 실제 학생 정보 입력, Notion 변경, 보안 설정 완화는 하지 않았다.
