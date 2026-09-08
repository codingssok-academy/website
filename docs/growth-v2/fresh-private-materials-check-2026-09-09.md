# 비공개 수업 자료 기본 연결 — 2026-09-09

## 구현 및 적용

- fresh-test `opcdcuedhwyuyhzaubpu`에 신규 016 적용: unit_materials 및 비공개 growth-course-materials bucket(10MB 제한).
- 관리자/선생님만 자료 등록·변경, 활성 학생은 공통 수업 자료 읽기. 이 영역은 모든 활성 학생용 공통 자료이며 개인 피드백·학생 개인정보 저장 용도가 아니다.
- 자료 API는 Supabase 학생/교사 세션과 RLS를 사용한다. 관리자 키 우회, 공개 URL, 외부 문서 뷰어, 외부 주소 fetch 없음.
- PDF는 인증 API를 통해 같은 사이트에서 열고, PPT/PPTX는 attachment로 내려받는다. 파일 응답은 private/no-store, nosniff, sandbox 적용.
- 기존 교사 에디터/학생 PptViewer에 새 모드 연결. 서버가 명시적으로 legacy를 반환할 때만 옛 화면 사용. 새 모드의 인증/연결 오류에서 공개 경로로 fallback하지 않음.
- 기존 migration/운영 DB/운영 배포/원격 push는 변경하지 않음.

## 검사

- 실제 SQL: 가짜 관리자 metadata 등록, 활성 학생 조회, 학생 등록·수정 및 비로그인 조회 차단, 비공개 bucket 설정 PASS. 가짜 트랜잭션 ROLLBACK.
- fresh 관련 회귀 36개 파일 279건 통과. 이후 별도 새 UI 검사 2건 통과(총 281건).
- 새 API/공용 정의/컴포넌트/테스트 lint 및 TypeScript noEmit 통과.
- 기존 두 화면 lint 오류: PptViewer 1건, UnitMaterialEditor 3건. HEAD 원본과 동일한 기존 any 오류이며 임의 수정하지 않음.
- 외부 네트워크 차단·가짜 설정 빌드 통과. `.next`는 배포 불가 시험용 산출물.

## 완료라고 볼 수 없는 부분

- 실제 파일 바이트의 Storage 업로드→DB 연결→학생 PDF 열람/PPT 다운로드 왕복은 아직 실행하지 않았다. SQL 검사는 metadata 및 bucket 설정 확인이며 실제 Storage object RLS 시험과 다르다.
- 새 UI의 실제 Chrome/아이폰 시각 검증, 최신 Preview 반영은 아직 안 됨.
- 업로드 MIME/확장자/용량 제한은 악성 파일 검사나 PPT→PDF 변환 기능이 아니다.
- 파일 교체 후 옛 비공개 객체는 자동 삭제하지 않는다. 별도 안전 정리 절차 필요. 이미 내려받은 파일은 원격 회수 불가.
- 대용량 파일의 배포 플랫폼 요청 한도 검증 필요. 10MB bucket 한도만으로 실제 서버 업로드 가능 크기를 보장하지 않는다.
- 실패/삭제/공개 취소의 전 과정, 사용자별 수업 배정에 따른 추가 제한은 별도 후속 범위.

다음 단계는 가짜 PDF/PPT로 실제 업로드·열람·로그아웃 차단 검증이다. 운영 전환 완료 선언이나 운영 배포 승인이 아니다.
