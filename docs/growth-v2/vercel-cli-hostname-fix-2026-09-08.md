# Vercel CLI 로그인 문자 오류 수정

- 대상: 전역 설치 Vercel CLI 59.11.7, Node.js 24.18.0.
- 증상: login/whoami에서 ByteString 변환 오류, 첫 문자 코드 51109.
- 원인: CLI의 OAuth 모듈이 `hostname()`을 그대로 User-Agent에 넣는다. 현재 컴퓨터 이름은 비 ASCII 문자를 포함하며 Node Headers 생성에서 동일한 오류가 재현됐다.
- 수정: 설치된 `dist/chunks/chunk-4IVSM24H.js`의 User-Agent 구성에 `encodeURIComponent(hostname())` 적용. 컴퓨터 이름, 인증값, 홈페이지 코드는 변경하지 않았다.
- 원본: 같은 경로의 `.js.before-hostname-fix` 파일로 보관.
- 검사: JS 구문 검사 통과. 영문 이름, 가짜 한글 이름, 현재 호스트 이름 총 3건에서 Headers 생성과 이름 역변환 통과.
- 실제 CLI login 재실행: 기존 오류 없이 기기 인증 주소가 발급되고 사용자 인증 대기 상태로 진입했다. 로그인 완료 여부는 별도 확인이 필요하다.
- 업데이트 알림 작업 시간 초과는 현재 명령에서 `NO_UPDATE_NOTIFIER=1`로 제외했다. 인증 문자 오류와는 별개다.
- 주의: CLI 재설치/업데이트 시 로컬 수정이 덮어써질 수 있다. 공식 배포본 수정 여부를 확인해야 한다.
- 운영 DB 접근, 배포, 원격 push, 홈페이지 패키지 변경 없음. 비밀값을 기록하지 않았다.
