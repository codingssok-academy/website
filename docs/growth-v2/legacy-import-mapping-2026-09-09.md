# 기존 학생 자료 → 새 DB 변환 검토

작성일: 2026-09-09

## 이번 검토의 범위

이 문서는 **이전 설계와 사전 조회 목록**이다. 운영 DB, 외부 서비스, 비밀번호·실제 개인정보에 접근하지 않았으며, 데이터를 복사·수정·삭제하지 않았다. 현재 승인된 실행 단계는 기존 DB의 읽기와 안전한 백업이다. 아래 대상 DB 쓰기 순서는 향후 별도 실행 계획을 위한 설명이며 지금 실행할 작업이 아니다.

로컬 SQL과 애플리케이션 코드만 검토했다. 기존 SQL에는 같은 테이블의 서로 다른 초기 정의가 있으므로, 파일 내용이 실제 운영 스키마와 같다고 가정하지 않는다. 새 DB에 관리자 등을 포함한 계정 2개가 있다는 정보는 전달받은 전제이며 이 검토에서 직접 확인한 수치가 아니다.

목표는 학생이 사용하는 번호와 자료를 가능한 한 유지하는 것이다. 이를 위해 다음 둘을 구분한다.

- 번호·성적·진도를 동일하게 유지하는 것과 내부 Auth ID를 동일하게 유지하는 것은 다른 문제다. Auth ID가 바뀌어도 소유 관계를 정확하게 치환하면 사용자 자료는 유지할 수 있다.
- 원본 백업의 보존과 새 DB의 현재 화면에 표시하는 것은 다른 문제다. 현재 새 DB 제약에 맞지 않는 원본을 버리거나 임의 수정하지 말고, 별도 보류 목록과 백업에 보존해야 한다.

## 현재 중단 조건: 기존 DB 접근 권한 미확보

실행 담당자가 확인해 전달한 결과는 다음과 같다. 이 문서 작성자는 외부 접근을 하지 않았다.

- 현재 Supabase 로그인으로 기존 프로젝트를 열면 접근 권한이 없다는 안내 뒤 새 프로젝트 목록으로 이동한다. 새 프로젝트에 접근할 수 있다는 사실이 기존 프로젝트 접근 권한을 뜻하지 않는다.
- 운영 서비스의 DB URL은 기존 프로젝트를 가리키는 것으로 확인되었지만, 저장된 서버 키는 민감 정보라 다시 조회할 수 없었다.
- 확인된 `DATABASE_URL`은 기존 Supabase가 아닌 별도 DB를 가리켜 접속하지 않았다. 그 연결을 기존 DB 백업의 대안으로 사용해서는 안 된다.
- 전달된 확인 범위에서 저장소에 기존 DB 접속용 환경 파일이나 기존 자료 백업이 없다.

따라서 **이번 단계에서 기존 DB 데이터 조회·백업·이전은 실행되지 않았다.** 사용자의 이전 승인과 실제 접근 자격 보유 여부는 별개다. 기존 프로젝트의 적절한 읽기 권한을 확보하거나, 기존 프로젝트 소유자가 안전한 경로로 제공한 백업/읽기 전용 접속 수단이 필요하다. 비밀번호·서버 키를 채팅 본문이나 Git 문서에 넣지 않는다.

아래 체크리스트는 접근 권한 확보 뒤 승인된 읽기·백업 범위에서 사용할 사전 검토 항목이다. 조회 SQL도 실행하지 않았으며, 원본/대상 행 수나 자료 보존 성공 여부를 아직 확인한 것이 아니다. 권한을 확보하기 전 다른 DB로 우회하거나 새 DB에 추정 자료를 생성하지 않는다.

## 1. 원본을 연결하는 기준과 기존 계정 보호

이전 실행 전에 보호된 별도 작업 자료로 `기존 students.id → 새 students.id`, `기존 Auth ID → 새 Auth ID`, `기존 course_id → 새 course_id` 대응표를 만든다. 실제 ID·이름·번호는 이 문서나 Git에 쓰지 않는다.

1. 학생 연결의 우선 근거는 `students.auth_user_id`, `students.profile_id`, `profiles.id`, `auth.users.id`의 일치다. 이름만 같다는 이유로 계정을 합치지 않는다. 두 연결 ID가 서로 다르거나, 같은 Auth ID를 여러 학생이 쓰면 해당 행을 보류한다.
2. `students.id`는 UUID 기본 생성값이 있을 뿐 기존 UUID를 명시하는 것을 금지하지 않는다. 따라서 유효한 UUID이고 새 DB와 충돌하지 않으면 보존 후보가 된다.
3. `profiles.id`는 `auth.users.id`를 참조한다. 새 DB에서 `students.auth_user_id`와 `profile_id`는 각각 고유하며 둘 다 있으면 같아야 한다. Auth ID 보존은 인증 계정·인증 수단의 별도 이전 방식이 실제 지원되는지 확인해야 하며, 현재 일반 가입 코드의 `createUser` 호출만으로 보존된다고 단정할 수 없다.
4. 새 DB의 기존 2개 계정은 우선 보호 대상으로 고정한다. ID, 이메일, 생성된 학생 로그인 이메일, 프로필 연결, 역할, 학생 연결이 충돌하면 자동 덮어쓰기·삭제·합치기를 하지 않는다. 동일인으로 확인되더라도 기존 대상 계정 재사용 여부와 자료 결합 방식의 확인이 먼저다.
5. 새 DB의 기존 관리자 계정은 이전 자료와 이름·반 표시가 같더라도 비밀번호·역할·상태·연결 ID를 자동 변경하지 않는다. 기존 관리자와 새 관리자를 중복 생성하거나 일반 학생 가져오기로 관리자를 낮추는 것도 금지한다.
6. 대응표의 역방향도 유일해야 한다. 서로 다른 두 원본 학생이 같은 새 계정에 연결되는 경우는 자동 진행하지 않는다. 출처가 확인되지 않는 고아 프로필·미연결 Auth 계정도 이름 추정으로 붙이지 않는다.

## 2. 핵심 변환 표

| 기존 데이터 | 새 DB 대상 | 보존·변환 규칙 | 먼저 확인할 문제 |
| --- | --- | --- | --- |
| `students.id` | `students.id` | 충돌 없는 UUID는 보존 우선 | 대상 기존 학생 ID 충돌, 잘못된 UUID |
| `students.auth_user_id`, `profile_id` 및 `profiles.id` | 새 Auth ID에 맞춘 동일 연결 ID | 기존 Auth ID 보존 가능 여부를 별도 확인. 바뀌면 관련 소유 ID를 동일 대응표로 전부 치환 | 연결 불일치, 중복·고아 계정, 대상 계정 충돌 |
| 이름·학교·학년·반·아바타·생일 | `students`의 대응 컬럼, `profiles.name/display_name/birth_date` | 원본을 보존하되 새 길이·형식 제약에 맞지 않으면 보류. 표시 이름과 로그인 이름을 임의로 바꾸지 않음 | 빈 이름, 이름 간 불일치, 새 길이 제한 초과, 생일 불일치 |
| `students.status`, `profiles.approval_status` | 새 학생 상태와 프로필 승인 상태 | 아래 상태 표에 따라 함께 판정 | 기존 기본값만으로 활동·승인 여부를 단정하지 않음 |
| `profiles.role`, Auth 메타데이터의 역할 | 검증된 새 업무 역할 | 승인된 학생은 `student`. 직원·관리자는 별도 승인 목록만 적용 | 기존 권한·사용자 입력 역할의 자동 승격 |
| 학생 4자리 `login_pin` 및 기존 Auth 인증 | 학생 로그인용 해시와 새 Auth 계정 | 같은 4자리 번호를 안전하게 확보했다면 그대로 해시화하고, 해당 학생 ID/PIN 규칙에 맞는 Auth 인증도 함께 맞춤 | 번호 누락, 실제 Auth 비밀번호와 불일치, 동명이인+동일 PIN |
| 부모 5자리 `students.pin` 또는 `study_progress` 특수 행 | `private.student_access_credentials`의 `parent_access` | 확인된 동일 번호를 새 발급 함수로 해시화. 학습 진도 행으로 옮기지 않음 | 두 출처의 번호 불일치, 학생/Auth ID 소유 혼재, 동명이인 충돌 |
| `user_course_progress` | 새 `user_course_progress` | 실제 타입과 코스/단원 ID를 확인해 `completed_lessons` 문자열 배열, `progress` 정수로 대응 | 과거 숫자 개수형, UUID 코스와 현재 코스 ID 차이, 완료 정보 충돌 |
| `study_progress`의 일반 학습 행 | 검증된 코스에 한해 새 진도로 변환 후보 | `__parent_pin__` 제외. 기존 진도와 같은 기록인지 비교 후 결합 여부 결정 | 두 진도 테이블 중복, 학습이 아닌 예약 코스, 근거 없는 완료 단원 생성 |
| `user_progress` 누적 XP·통계 | 새 `user_progress` | 학생별 확정 누적값을 보존 후보로 사용. 누적 XP와 이벤트 합계를 무조건 같게 만들지 않음 | 음수 누적 XP, 지원하지 않는 티어, 범위 초과·통계 불일치 |
| `xp_history` | 제약을 충족하는 새 `xp_history` 또는 보류 원본 | 이벤트 시각·금액·원인을 보존하고 중복 판정. 이전을 위해 지급 API를 다시 호출하지 않음 | 음수/큰 보너스, 미지원 action, 누락 item_id, 새 고유키 충돌 |
| `created_by` 등 작성자 ID | 검증된 새 작성자 ID | 확인된 대응이 있을 때만 연결. 없으면 원본을 백업에 남기고 nullable 처리 여부 별도 결정 | 없는 직원 ID 참조, 실제 작성자를 가져오기 관리자로 허위 변경 |

학생 전화·보호자 이름/전화, 프로필 소개, 과거 별도 테이블의 배지·상점 등은 새 핵심 테이블에 동일 컬럼이 없다. 이번 핵심 변환에서 임의 컬럼으로 밀어 넣지 않는다. 원본 백업에는 보존하고, 필요 화면과 공개 범위가 정해진 뒤 별도 매핑한다.

## 3. 상태·승인·권한 규칙

| 확인된 원본 상태 | 새 학생 상태 | 새 프로필 승인 상태 | 처리 원칙 |
| --- | --- | --- | --- |
| 승인된 정상 학생이며 연결이 일치 | `active` | `approved` | 기존 `approved` 학생 상태를 새 DB의 `active`로 명시 변환 |
| 가입 승인 대기 | `pending` | `pending` | 이전이 자동 승인으로 작동하지 않음 |
| 거절 | `deactivated` | `rejected` | 새 `students`에는 `rejected` 값이 없음. 로그인 재활성화 금지 |
| 비활성화 | `deactivated` | `deactivated` 또는 이미 확인된 거절 상태 유지 | 원본 비활성화를 유지하며 권한을 넓히지 않음 |
| 학생·프로필 상태가 충돌하거나 의미가 불명확 | 자동 적재 보류 | 자동 적재 보류 | `active/approved`로 일괄 채우지 않음 |

계정이 없는 명부 학생의 활동 여부와 로그인 계정의 승인 여부는 별개다. Auth 연결이 없는 학생에게 가짜 Auth ID를 붙이거나 자료 보존만을 이유로 자동 가입·승인하지 않는다.

기존 `teacher/admin` 역할, 이름·반에 의존한 관리자 예외, 오래된 자동 승인 migration을 신뢰해 일괄 이전하지 않는다. 기존 SQL에는 과거 사용자를 일괄 승인한 코드가 있으므로 상태 값의 출처를 확인해야 한다. 직원 역할과 학생별 담당 권한은 별도 확인된 목록으로만 구성한다. 보호자 관계도 이름·공유 번호만으로 새 `parent_student_links`에 확장하지 않는다.

특히 fresh 001의 Auth 생성 트리거는 `raw_app_meta_data.role`이 허용된 역할이면 해당 역할을 프로필에 반영하고 승인 상태를 `approved`로 만든다. 기존 Auth 메타데이터를 통째 복사하면 권한과 대기 상태까지 달라질 수 있다. 가져오기 메타데이터는 승인된 필드만 허용하고 최종 프로필 역할·상태를 별도로 대조해야 한다. `raw_user_meta_data.role`이나 브라우저 저장값은 승격 근거가 아니다. Auth 시스템 자체의 `role` 컬럼과 애플리케이션 `profiles.role`도 혼동하지 않는다.

기존 RLS 정책·함수·트리거·권한 GRANT는 복사 대상이 아니다. 새 DB의 fresh 권한 모델을 유지한다.

## 4. 번호와 인증 보존 조건

### 학생 4자리 번호

현재 로그인은 `학생 ID로 만든 로그인 이메일`과 `학생 ID 및 입력 PIN으로 만든 인증 비밀번호`를 사용한다. 새 DB에서는 먼저 별도 `student_login` 해시 확인도 통과해야 한다. 따라서 PIN 해시만 등록하거나 `students`만 복사해서는 로그인이 완성되지 않는다.

- 번호는 문자열로 다뤄 앞자리 0을 보존한다. 형식은 정확히 숫자 4자리다. 생일·부모 번호·기본 번호에서 추측하지 않는다.
- 기존 4자리 번호를 확보하고 연결이 검증되면 같은 번호로 새 해시와 Auth 인증을 맞출 수 있다. 학생 ID를 변경한 경우에는 번호가 같아도 파생 인증 비밀번호가 바뀐다.
- 기존 Auth 비밀번호 해시만 있고 실제 PIN이 없다면, 기존 Auth 인증 이전 가능성과 별개로 새 PIN 해시를 만드는 방법이 해결되지 않는다. 해시 역산을 시도하지 말고 해당 계정 보존 방식을 보류한다.
- `students.login_pin` 값이 존재해도 실제 Auth 비밀번호와 같다고 사전 단정하지 않는다. 현재 단계에서는 운영 로그인 시험이나 비밀번호 초기화를 하지 않는다.

### 학부모 5자리 번호

기존 코드에는 `students.pin`과 `study_progress(course_id='__parent_pin__').completed_units[0]` 두 출처가 있다. 일부 조회는 학생 ID와 Auth ID 양쪽을 후보로 사용한다. 출처별 값을 안전한 백업에서 비교하고 학생 소유권이 확인된 번호만 확정한다. 소스 코드의 이름 기반 참조 목록은 실제 DB보다 우선하는 이전 원본이 아니다.

fresh 001의 발급 함수는 원문을 bcrypt 해시로 저장하며, fresh 002의 목록 함수는 발급 여부만 반환한다. 기존과 같은 번호를 등록해도 해시 문자열은 달라질 수 있으며 정상이다. 목적별(`student_login`, `parent_access`) 자격 증명을 섞지 않는다. 이미 해시인 값을 원문 번호처럼 다시 해시하지 않는다.

학생/부모 모두 이름과 번호가 중복되어 여러 학생이 동시에 검증되면 현재 API가 한 학생을 확정할 수 없다. 같은 번호를 쓰는 형제자매를 무조건 합치거나 번호를 자동 변경하지 말고, 이름·관계·기존 사용 방식에 따른 보류 목록을 만든다.

기존 로그인 세션·토큰·쿠키의 유지까지 보장하는 작업은 아니다. 새 프로젝트 전환 시 재로그인이 필요할 수 있으며, 번호 보존과 기존 세션 복사는 구분한다.

## 5. 진도와 XP의 손실 없는 이전에 걸리는 제약

- 과거 `user_course_progress` SQL에는 `course_id=UUID / completed_lessons=숫자` 정의와 `course_id=text / completed_lessons=JSON 배열` 정의가 모두 있다. `CREATE TABLE IF NOT EXISTS`는 앞서 생긴 테이블의 타입을 바꾸지 않으므로 실제 컬럼 타입 확인이 필수다.
- 완료 개수만 있는 기록에서 어떤 단원을 완료했는지 임의로 생성하지 않는다. `study_progress.completed_units` 또는 다른 확정 근거와 대응할 수 있는 경우만 문자열 단원 ID 배열로 변환한다. 코스 ID는 현재 교재/단원 식별자와도 맞아야 한다.
- 진도 원본이 둘 이상이면 무조건 최신 한 행을 덮어쓰거나 숫자 `max`로 합치지 않는다. 같은 학생·코스·단원인지 대조하고, 합치기/원본 우선 기준을 정한 뒤 제외·충돌 수를 기록한다. `__parent_pin__`은 어떤 경우에도 수료 과목·진도·학습 시간에 넣지 않는다.
- fresh 007의 진도 트리거는 완료 여부와 100%를 정규화하고 `last_accessed_at`을 현재로 설정한다. 따라서 과거 접속 시각까지 단순 INSERT로 완전히 보존된다고 약속할 수 없다. 원본 시각은 백업에 보존하고, 그대로 표시해야 한다면 기존 migration 수정 없이 별도 승인된 방법이 필요하다.
- fresh 007의 XP 트리거는 `level = floor(sqrt(xp / 100)) + 1`로 재계산하고 최고 연속 기록을 보정한다. 프로필의 `total_xp/level/rank`는 `user_progress` 값으로 다시 반영된다. 원본의 레벨·프로필 XP가 다를 경우 복사 순서로 억지 고정하지 말고 차이와 원인을 먼저 보고한다.
- 새 누적 XP는 0 이상, 정확도는 0~100, 티어는 `Iron/Bronze/Silver/Gold/Platinum/Diamond` 등으로 제한된다. 미지원 티어를 조용히 낮추거나 음수를 0으로 바꾸지 않는다. 원본을 보존하고 변환 정책을 별도로 확정한다.
- fresh 007의 `xp_history`는 6종 action만 허용하고 `item_id`가 필수이며 XP는 1~200이다. `(user_id, action_type, item_id)`도 고유해야 한다. 기존 음수 벌점·큰 보너스·알 수 없는 action·item_id 누락·중복 이벤트는 그대로 적재하지 못할 수 있다. 최근 읽기 코드가 음수 합계를 지원하는 것과 DB 저장 제약은 별개다.
- 이력을 맞추려고 음수를 양수로 바꾸거나 임의의 `lesson_view`로 바꾸거나 지급 API를 재호출하지 않는다. 누적 XP 스냅샷과 이력 합계의 차이는 감점·직접 변경·이력 보관 범위 때문에 생길 수 있으므로 사유를 검토한다. 이력까지 동일하게 표시하려면 보류 원본을 위한 별도 승인된 호환 설계가 필요할 수 있다.
- 새 프로필 생성 시 0점 `user_progress` 행이 자동 생성될 수 있다. 향후 적재 과정은 방금 생성된 이전 대상 행과 원래 존재하던 보호 계정 행을 구분해야 한다. 일반적인 `ON CONFLICT DO UPDATE`로 모든 충돌을 덮어쓰지 않는다.

## 6. 최소 사전 조회 목록

아래는 **조회할 컬럼/검사 항목 목록**이지 실행 SQL이 아니다. 먼저 실제 존재 컬럼과 타입을 확인한 뒤 명시적인 컬럼 목록으로 읽는다. `SELECT *`로 인증 비밀이나 불필요한 개인정보를 출력하지 않는다. 원본·대상 데이터는 서로 다른 보호된 백업으로 구분하고, 채팅/문서에는 건수와 오류 유형만 남긴다.

| 대상 | 최소 조회 컬럼 또는 파생 검사값 | 용도/취급 |
| --- | --- | --- |
| 양쪽 스키마 | `information_schema.columns`의 schema/table/column/type/nullable/default, PK/FK/UNIQUE/CHECK 정의, 관련 트리거·함수 버전 | 로컬 정의와 실제 DB 차이, source/target 식별, 변환 가능성 판정. 비밀번호 없음 |
| 원본·대상 `students` | `id, auth_user_id, profile_id, name, birthday, school, grade, class, avatar, status, created_by, created_at, updated_at` 중 실제 존재 컬럼 | 학생 대응·중복·길이 제한·보호 계정 충돌. 실제 값은 보호된 조회 자료에만 보관 |
| 원본 번호 상태 | `students.id`와 `login_pin`/`pin`의 존재 여부·길이·정규식 통과 여부·출처 간 일치 여부 | 보고에는 원문 번호를 내보내지 않음. 동일 번호 보존에 필요한 원문은 승인된 비밀 백업에서만 처리 |
| 원본·대상 `profiles` | `id, name, display_name, email, role, approval_status, birth_date, total_xp, level, rank, created_at, updated_at` 중 존재 컬럼 | Auth 연결·정규화 이메일 충돌·상태와 XP 대조. 이름 일치만으로 결합하지 않음 |
| 원본·대상 Auth 계정 | 실제 지원 필드 중 `id, email, created_at, updated_at`, 이메일 확인/차단/삭제 상태, 필요한 메타데이터의 역할 값만 | 대상 기존 2개 보호, Auth 이전·재생성 방식 검토. 전체 메타데이터·세션·토큰 출력 금지 |
| Auth 인증 수단 | 지원 스키마 확인 후 identity의 `id, user_id, provider, provider_id`, 비밀번호 해시 존재 여부만 | 인증 연결/충돌 확인. `encrypted_password`, identity 상세 비밀은 원문 사전 보고에서 제외하며 필요 시 별도 승인된 인증 백업 경로만 사용 |
| 원본 `study_progress` | `user_id, course_id, completed_units, updated_at` | 부모 번호 특수 행과 일반 학습 행 분리. 특수 행 배열은 번호를 담을 수 있으므로 비밀처럼 취급 |
| 원본·대상 `user_course_progress` | `id, user_id, course_id, progress, completed_lessons, is_completed, total_study_seconds, started_at, completed_at, last_accessed_at, created_at, updated_at` 중 존재 컬럼 | 소유권·실제 타입·중복·완료/시간 보존 검사 |
| 원본 코스 식별 자료 | 존재 시 `courses.id, title, total_lessons` 및 현재 코드의 코스/단원 ID 목록 | UUID/text/숫자 문자열 코스 매핑. 제목만 같다고 자동 통합하지 않음 |
| 원본·대상 `user_progress` | `id, user_id, xp, level, tier, rank, streak, best_streak, last_active_date, total_problems, accuracy, avg_solve_time_minutes, tier_points, placement_done, total_code_runs, hints_count, streak_data, xp_boost_data, profile_effects, gamification_synced_at, created_at, updated_at` 중 존재 컬럼 | 정수/범위/JSON 형식·현재 권위값·원본 차이 검사 |
| 원본·대상 `xp_history` | `id, user_id, action_type, item_id, xp_amount, created_at` 중 존재 컬럼 | 소유권·음수/범위·미지원 action·고유키·기간별 합계. 실제 원본 스키마가 없다면 먼저 존재 여부부터 확인 |
| 대상 접근·관계 | `students`/`profiles` 연결과 역할, 목적별 번호 발급 여부; 필요 시 `teacher_student_assignments(teacher_id,student_id,status)`, `parent_student_links(parent_user_id,student_id,status)` | 보호 계정과 접근 범위 충돌 검사. `secret_hash` 원문을 읽어 보고할 필요 없음 |

### 값 대신 보고할 최소 요약

- 스키마 확인 결과와 백업 생성 시점·파일 크기·무결성 확인값·테이블별 행 수. 작업 진행 중 원본이 바뀔 수 있으므로 일관된 시점의 백업 여부도 기록한다.
- 학생↔Auth↔프로필의 정상 연결 수, 미연결 수, 중복 수, 서로 다른 ID 연결 수, 대상 보호 계정 충돌 수.
- 학생 PIN/부모 번호의 유효·누락·출처 불일치·동명이인 충돌 수. 번호 자체는 출력하지 않는다.
- 학생 상태/프로필 승인 상태의 조합별 건수, 역할별 건수, 직원/관리자 별도 확인 대상 수.
- 코스 매핑 성공/미확정 수, 숫자형 완료 기록 수, 잘못된 단원 배열 수, 중복 진도 수, 부모 번호 행 제외 수.
- 학생별 XP 스냅샷과 프로필 값·전체 이력 합계의 일치/불일치 수; 음수·범위 초과·미지원 action·누락 item_id·고유키 충돌 수.
- 적재 가능, 정책 확인 필요, 스키마 호환 보완 필요, 보호 계정 충돌의 네 그룹별 건수. 보류된 데이터도 원본 백업에서는 빠뜨리지 않는다.

## 7. 향후 적재의 전제와 순서

현재 단계에서는 실행하지 않는다. 사전 조회와 백업 결과로 변환 정책을 확정하고 별도 실행 범위가 정해진 뒤에만 진행한다.

1. 원본/대상 백업과 대상 기존 2개 계정 보호 명세를 확정한다. 원본 수정·삭제와 RLS/트리거 비활성화는 하지 않는다.
2. 위 대응표와 충돌/보류 목록을 만든다. 가짜 데이터로 동일 변환을 먼저 시험한다. 새 패키지나 인증 이전 도구가 필요하면 설치 전에 보고한다.
3. 승인된 Auth 방식 → 프로필 및 상태 검증 → 학생 연결 → 번호 해시 → 검증된 진도 → 누적 XP → 허용 가능한 XP 이력 순서의 의존 관계를 확인한다. 실제 적재 순서는 Auth/프로필 자동 트리거와 원본 시각 보존 요구에 맞춰 별도 고정한다.
4. 행 수와 소유 관계, 학생별 XP/진도, 승인 상태, 기존 보호 계정 불변을 대조한다. 한 번 더 실행해도 중복 지급·중복 학생·역할 변경이 없는지 확인한다.
5. 로그인 번호 유지, 다른 학생 자료 비노출, 미승인·비활성 학생 차단을 검증한다. 접속 전환·배포는 결과 확인 뒤 별도 단계다. 기능이 비슷하게 보인다는 이유만으로 이력과 관계까지 동일하다고 완료 처리하지 않는다.

## 로컬 근거

- 학생/Auth 파생 인증: `src/lib/auth-bridge.ts`, `src/app/api/student/login/route.ts`, `src/app/api/student/signup/route.ts`
- 번호 목적·형식·해시 발급: `src/lib/student-access-codes.ts`, `supabase/fresh-start/001_identity_access.sql`, `002_access_code_admin.sql`
- 기존 부모 번호 두 출처: `src/lib/parent-auth.ts`, `src/lib/parent-code-rows.ts`, `src/app/api/student/signup/route.ts`
- 기존 학생/프로필/승인 정의: `supabase/create_students_table.sql`, `migration_v12_student_auth_bridge.sql`, `migration_v5.sql`, `migrations/20260514_growth_os.sql`, `migrations/20260418_student_approval.sql`
- 기존 진도 타입 차이: `supabase/migration.sql`, `migration_v3.sql`; 현재 진도 단원 배열 사용: `src/hooks/useStudyProgress.ts`
- 새 진도·XP 제약/자동 정규화: `supabase/fresh-start/007_learning_progress_xp.sql`; 상태 승인 전이: `017_student_approval.sql`

이 문서에는 실제 학생·보호자·관리자 정보, 실제 ID, 번호, 인증 키, 비밀번호 또는 해시 값을 넣지 않았다. 기존 migration과 애플리케이션 파일은 변경하지 않았다.
