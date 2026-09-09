# 안내문만 수정할 때 PDF 보존 검사

상태: 실제 DB 실행 대기.

fresh-material-storage-roundtrip.mjs --http에 다음 검증을 추가했다.

- PDF 업로드 후 파일 없이 안내문만 POST.
- 학생 GET에서 변경된 안내문과 hasFile=true 확인.
- 원래 storage_path와 수정 후 경로 일치 확인.
- 학생 PDF 재다운로드 원본 바이트 일치 확인.

수정 스크립트 ESLint 통과. 기존 업로드 회귀 테스트 8개 통과.
Chrome browser 2 연결이 없어 키를 확보하지 못했으며 이 추가 검증은 아직 실행하지 않았다.
이번 단계에서는 DB 데이터 생성/변경, 배포, push 없음.
