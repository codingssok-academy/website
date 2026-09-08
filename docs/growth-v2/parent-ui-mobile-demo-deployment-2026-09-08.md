# 휴대폰 피드백 전용 시험 배포

- 사용자 승인: 가짜 데이터만 사용하는 별도 시험 화면 배포.
- 별도 프로젝트: `codingssok-parent-ui-mobile-demo`, `prj_zatBmeLOQQFB6OUs85mmuU35pmxn`.
- 최종 배포: `dpl_2CQimWbXyyfBKUAsebrj2jYU5nKA`, Ready.
- 확인 주소: https://codingssok-parent-ui-mobile-demo-b0n92ib3r.vercel.app
- 고정 별칭: https://codingssok-parent-ui-mobile-demo.vercel.app
- 새 프로젝트 첫 배포는 Preview 요청에도 Production으로 분류됐다. 운영 codingssok-website 프로젝트가 아니라 독립된 정적 시험 프로젝트다. 이 사실을 사용자에게 알렸다. 이후 시험 PDF 보완본은 이 별도 프로젝트에 명시적으로 Production 배포했다. 기존 운영 도메인·배포는 변경하지 않았다.

## 구현과 격리

- 실제 `src/app/parent/feedback/page.tsx`를 변경 없이 묶는다. 전체 로그인/현황판이 아니라 피드백 본문 UI 확인용이다.
- 학부모 인증 및 PDF 경로 모듈은 빌드 전용 가짜 모듈로 교체된다. 운영 파일이나 인증 정책은 바꾸지 않는다.
- 가짜 조회 응답은 메모리에서만 생성한다. CSP `connect-src 'none'`으로 서버 API 통신을 차단한다.
- 고정 가짜 학생명만 별도 시험 도메인의 localStorage에 저장한다. 학습 데이터 저장 기능은 없다.
- HTML, JS, CSS, robots.txt, 가짜 PDF만 prebuilt 정적 결과물로 업로드했다. 서버 함수 없음. Supabase/Notion 모듈과 실제 서비스 주소는 빌드 검사에서 차단한다.
- Vercel CLI에 이미 설치된 esbuild를 사용했다. 홈페이지 package.json/lockfile 변경 또는 새 패키지 설치 없음.
- 프로젝트 env 목록은 비어 있었다. CLI link가 OIDC용 `.env.local`을 자동 생성했으나 내용을 출력하지 않고 업로드 전에 정확한 임시 경로에서 삭제했다. 이는 CLI가 재생성할 수 있는 인증 파일이며 사용자 문서를 삭제한 것이 아니다.
- 홈페이지 `.next` 시험 빌드 또는 전체 저장소는 올리지 않았다. 원격 Git push 없음.

## 검증 및 보완

- TypeScript, 시험 entry ESLint, 빌드 스크립트 구문 검사 통과.
- 관련 2개 파일 테스트 22건 통과.
- 정적 빌드에서 실제 데이터 모듈 제외 및 서비스 주소/비밀키 문자열 부재 확인.
- 로컬 브라우저에서 전체 가짜 피드백 섹션, 완료 배지, PDF, 접기 확인.
- 최초 명령의 Preview/skip-domain 조합은 업로드 전에 CLI가 거부했다. skip-domain을 제거한 한 번의 배포가 첫 배포이며 Ready가 됐다.
- 초기 CSP frame-ancestors none 때문에 PDF iframe이 거부됨을 실제 배포 화면에서 발견했다. 같은 출처만 허용하는 self로 수정하고 다시 빌드·배포했다. 외부 API 차단은 유지했다.
- 온라인 HTML/JS/PDF HTTP 200 및 초기 업로드 파일 바이트 일치 확인. 최종 CSP self 응답 확인.
- 최종 고유 주소에서 PDF 뷰어와 가짜 PDF 제목이 표시되고 접기 상태가 변경됨을 브라우저로 확인했다. 고정 별칭의 이전 PDF 차단 응답이 브라우저 캐시에 남아 최종 고유 주소를 사용자 확인용으로 선택했다.
- 실제 휴대폰/iPhone Safari 사용성은 사용자 확인 대기. 서버 인증·DB 연동 검증 결과로 해석하지 않는다.
