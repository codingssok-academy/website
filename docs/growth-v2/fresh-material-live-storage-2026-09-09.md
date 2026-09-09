# 수업 PDF 실제 Storage 왕복 검사 — 2026-09-09

## 성공한 실제 시험

- 대상은 `opcdcuedhwyuyhzaubpu` fresh-test만. 운영 DB/배포/원격 push 없음.
- 실행 스크립트: `scripts/fresh-material-storage-roundtrip.mjs`.
- 성공 run: `aaa29c04-dcb0-4a68-84a2-76f54b802dba`, 요청 25회.
- 가짜 관리자/학생 Auth 계정을 만들고, 해당 새 profile만 역할/승인을 설정했다.
- 관리자·학생 로그인에는 publishable key와 각 로그인 JWT 사용. Secret key는 가짜 계정 준비/정리에만 사용하고 stdin에서 메모리로 전달. 키를 파일/로그/커밋에 기록하지 않았다.
- 기존 가짜 PDF fixture의 실제 바이트를 비공개 저장소에 업로드하고, 활성 학생 JWT로 metadata 및 파일을 읽었다. 업로드 원본과 내려받은 내용이 바이트 단위로 일치했다.
- 활성 학생의 파일 업로드는 거절되었다.
- 비로그인 public object URL 접근은 실패했다.
- SDK 로그아웃 뒤 `getUser()`에서 사용자 없음 확인.
- 이번 run의 metadata, 파일 경로, 학생 행, Auth 계정을 정리했다. metadata 잔여 0건 확인. 기존 자료/계정은 건드리지 않았다.

## 실패 원인과 해결

첫 관리자 업로드는 Storage RLS 403이었다. 후속 역할 검사에서 가짜 관리자가 관리자 권한이 아님을 확인했다. 실제 새 profile의 상태는 관리자/학생 모두 `role=student`, `approval_status=pending`이었다.

Auth 생성 요청의 app_metadata만으로 DB profile의 승인·역할이 설정되었다고 가정한 **시험 fixture 오류**였다. 실제 사람의 권한이나 Storage 정책을 완화하지 않았다. 방금 만든 가짜 profile ID만 정확히 지정해 필요한 역할과 승인을 설정하자 업로드/권한 검사가 통과했다. 왜 Auth 생성 단계에서 해당 profile 기본값이 선택되는지는 이 시험으로 일반화하지 않는다.

실패 run `cbbf8ea0-a9e6-42b5-ae80-fc97942fd32e`, `57e43a20-2ece-423e-ba6f-b31a8bc7a784`, `fdbf08d9-bc83-44c4-9b47-6c121686435b`도 각 정리 성공 응답을 확인했다.

## 증거의 한계 / 다음 단계

- 이것은 실제 Supabase Storage+RLS 왕복이다. **홈페이지의 multipart POST 및 PDF 화면 렌더링 종합 시험은 아니다.**
- SDK 로그아웃 확인은 브라우저 쿠키 삭제와 홈페이지 API 재접근 시험을 대신하지 않는다. JWT를 복사한 경우의 즉시 무효화도 주장하지 않는다.
- PPT/PPTX 파일의 실제 내려받기/프로그램 열기, 모바일/iPhone 화면 확인은 아직 남았다.
- 앱 소스 변경이 없으므로 빌드를 다시 만들지 않았다. 스크립트 구문/lint 검사와 위 실제 연결 검사를 수행했다.
- 다음은 최신 앱 시험 배포 또는 안전한 로컬 실행 환경에서 관리자 업로드→학생 PDF 표시→브라우저 로그아웃 후 API 차단이다. 운영 배포는 하지 않는다.
