# 수업 자료 HTTP 검사 — 2026-09-09

## 확인 결과

- 실제 Next 빌드의 자료 API를 로컬 3041 포트에서 실행했다.
- Supabase 응답은 가짜이며 외부 네트워크는 시험 preload에서 차단했다. 실제 DB 및 운영 배포 변경 없음.
- 인증 쿠키 없음: PDF 요청 401.
- 가짜 인증 쿠키 있음: 자료 목록 200, PDF 200, 원본 가짜 PDF와 바이트 일치.
- 쿠키를 제거한 재요청: 401.
- private/no-store, application/pdf 및 강화한 CSP/referrer 정책 확인.

## 발견 및 수정

Next 공통 헤더가 자료 API 응답에 지정한 CSP와 Referrer-Policy를 덮었다.
next.config.ts에서 이 자료 API에 한해서 엄격한 헤더를 지정했다.
수정 후 다시 빌드한 실제 HTTP 응답으로 검증했다.
시험 장치의 Storage SDK 주소 모형도 실제 요청 주소에 맞췄다.

## 검사

- 관련 Vitest 3개 파일, 18개 테스트 통과.
- 변경 파일 ESLint 통과.
- 외부 연결 차단 빌드 및 TypeScript 통과.
- material-http-offline-smoke.mjs 통과.
- 로컬 서버는 검사 후 종료.

## 아직 확인하지 않은 범위

이번 검사는 실제 브라우저 PDF 렌더링 또는 로그아웃 버튼 클릭 검사가 아니다.
가짜 upstream을 사용했으므로 실제 홈페이지 multipart 업로드와 새 시험 DB의 통합 검사도 별도 필요하다.
이전 단계의 실제 Storage 왕복 검사와 구분한다.
현재 .next는 가짜 연결 정보로 만든 검사 빌드이며 배포하면 안 된다.
