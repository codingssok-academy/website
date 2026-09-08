# 학부모 피드백 시험 브랜치 push 및 Preview 배포

## 완료

- 사용자 명시 승인 후 시험 브랜치 `codex/fresh-auth-foundation`만 push했다.
- 원격 변경: `320f67e69f336528337838a8b39d220b4350802a` → `7c6b24754b5bda060c3113d8aeb2603d54f8fae6`.
- Git 자동 배포를 확인했고 수동 재배포를 추가하지 않았다.
- 프로젝트: codingssok-website / prj_aoWba1yYgBMXA6PVyHvGeElquS39.
- 배포: dpl_9NDrfsjxbhJwgEjAEf7PHKj7mvBz, 최종 READY, CLI target preview.
- 주소: https://codingssok-website-kba57md5c-director-6826s-projects.vercel.app/parent
- 시험 별칭만 연결: codingssok-website-git-codex-fre-cd13c8-director-6826s-projects.vercel.app.
- API의 target null과 CLI preview 표기를 교차 확인했다. git SHA 및 브랜치도 일치한다.

## 검사

- 관련 7개 파일 130건 재검사 통과.
- TypeScript noEmit, 주요 변경 API/UI/연결 모듈 ESLint, diff 공백 검사 통과.
- 외부 통신 차단·가짜 설정 로컬 Next 빌드 통과. 이 `.next`는 업로드하지 않았다.
- Vercel이 Git 소스를 별도로 빌드: 컴파일, TypeScript, 55개 정적 페이지 생성, Build Completed 확인 후 READY까지 기다렸다.
- 전체 저장소 lint 통과를 의미하지 않는다. 이전 기록의 무관한 기존 lint 오류는 이번에 수정하지 않았다.

## 운영 보존

- main SHA는 전후 `07d27b3883a6836cc58821f718d6e07a8d02d6d3`로 동일.
- 운영 배포 ID는 전후 `dpl_7ruTu95QBDLHWjvVcUspk8VZviwz`로 동일.
- 운영 도메인/DB/환경변수 변경 없음. 이번에는 DB나 Notion에 접속하지 않았다.
- 기존 미추적 파일·실제 첨부자료는 push 대상에 포함하지 않았다.
- GitHub가 기본 브랜치 의존성 경고 92건(높음 40, 중간 43, 낮음 9)을 보고했다. 원인 귀속은 미확정이며 별도 검토 대상이다.

## 온라인 검사 제한

- 익명 HTTP의 `/parent` 및 가짜 이름 lookup은 Vercel SSO로 302 이동했다. 기존 접근 보호를 변경하거나 우회하지 않았다.
- 이 응답은 앱 자녀 권한 검사 결과가 아니다. 로그인 후 실제 PDF/공개 취소 왕복 검증은 미완료다.
- 시험 주소를 앱에서 열도록 요청했다. 실제 로그인 및 가짜 자료 준비가 필요하다.
- CLI cmd 래퍼가 URL의 & 뒤를 셸 구문으로 해석한 조회 오류가 있었다. 이후 node로 CLI 엔트리포인트를 직접 실행해 정확한 배포 ID를 조회했다. 배포 재시도는 하지 않았다.
- API 절차 확인 참고: https://vercel.com/docs/rest-api/deployments/create-a-new-deployment (이번에는 자동 배포로 완료되어 생성 API를 호출하지 않음).
