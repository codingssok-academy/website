# 운영 배포 요청 재점검

- 사용자 운영 배포 요청에 따라 최신 소스를 검사했다.
- 로그인/가입/승인/학부모 세션/로그아웃 5개 테스트 파일, 23건 통과.
- 관련 API 및 로그아웃 컴포넌트 ESLint 통과.
- 외부 네트워크 차단, 가짜 URL로 Next 최적화 빌드 및 TypeScript 통과. 정적 페이지 54개. 이 .next는 운영 업로드 금지이며 운영 설정으로 다시 빌드해야 한다.
- Vercel 인증 정상. 환경변수 목록 및 비밀값이 아닌 URL/인증 모드만 개별 조회하여 대조했다. 기존 운영 DB 자체에는 접속하지 않았다.
- preview의 지정 브랜치는 새 프로젝트 opc…ubpu URL과 hashed 모드를 사용한다.
- production URL은 기존 mkih…evet 프로젝트다. production에 SUPABASE_ACCESS_CODE_MODE, GROWTH_NOTION_API_KEY, GROWTH_NOTION_FEEDBACK_DB_ID 등록이 없다.
- 새 Supabase 서비스 비밀키와 Growth Notion 비밀키는 해당 preview 브랜치의 sensitive 설정에만 있다. 로컬 비밀값을 확보하지 않았고 값을 출력하거나 파일에 저장하지 않았다.
- 목록 API의 deprecated decrypt 옵션은 실제 복호화가 아니므로 false 비교 결과를 연결 오류로 판단하지 않았다. 이후 개별 환경변수 조회로 공개 URL 및 모드만 확인했다.
- 운영 설정을 부분 변경하지 않았다. 원격 push, 배포, 도메인, DB 모두 미변경.

## 다음 선행 조건

새 DB 및 실제 Notion 연결을 운영 설정에 안전하게 등록/검증해야 한다. 기존 DB를 가리키는 공통 DATABASE_URL 경로, 되돌리기 절차, 실제 학생-Notion 매핑 확인도 남아 있다. 최초 장민 관리자 생성 성공은 별도 완료 문서 참조. 빌드 성공만으로 전체 전환 완료를 선언하지 않는다.
