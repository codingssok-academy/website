// Offline metadata inspection only: no network, environment variables, or data writes.
export const FEEDBACK_NOTION_VERSION = '2022-06-28';
const required = [
    ['학생 ID', 'rich_text', '텍스트'],
    ['피드백 상태', 'status', '상태'],
    ['학부모 공개', 'checkbox', '체크박스'],
    ['피드백 날짜', 'date', '날짜'],
];
/** @param {unknown} value */
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {};
/** @param {unknown} value */
function uuid(value) {
    return typeof value === 'string' && /^(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.test(value)
        ? value.replaceAll('-', '').toLowerCase() : '';
}

/**
 * A matching schema is not evidence of ownership, authentication, or safe real data.
 * @param {unknown} snapshot Envelope: { notionVersion, database } from a metadata-only read.
 * @param {unknown} expectedDatabaseId Independently confirmed target, never inferred from the snapshot.
 */
export function checkFreshNotionSchema(snapshot, expectedDatabaseId) {
    const issues = [];
    const add = (code, field, message) => issues.push({ code, field, message });
    const envelope = object(snapshot);
    const database = object(envelope.database);
    const expected = uuid(expectedDatabaseId);
    if (!expected) add('EXPECTED_DATABASE_INVALID', '자료함', '확인할 시험 자료함 ID를 별도로 지정해주세요.');
    if (envelope.notionVersion !== FEEDBACK_NOTION_VERSION) {
        add('API_VERSION_MISMATCH', '연결 버전', '현재 홈페이지가 사용하는 2022-06-28 형식의 자료함 구조가 필요합니다.');
    }
    if (database.object !== 'database' || !uuid(database.id) || (expected && uuid(database.id) !== expected)) {
        add('DATABASE_MISMATCH', '자료함', '지정한 자료함과 검사 자료가 일치하지 않습니다.');
    }
    if (database.archived !== false || (database.in_trash !== undefined && database.in_trash !== false)) {
        add('DATABASE_INACTIVE', '자료함', '삭제되지 않은 활성 자료함인지 확인해주세요.');
    }
    if (Object.hasOwn(database, 'data_sources')) {
        add('DATA_SOURCE_FORMAT_UNSUPPORTED', '자료함', '새 데이터 소스 형식은 이번 검사 범위가 아닙니다. 자동 전환하지 않습니다.');
    }
    const properties = object(database.properties);
    const usedIds = new Set();
    for (const [name, type, label] of required) {
        const property = object(Object.hasOwn(properties, name) ? properties[name] : null);
        if (property.name !== name || property.type !== type || !Object.hasOwn(property, type)
            || property[type] === null || typeof property[type] !== 'object' || Array.isArray(property[type])) {
            add('PROPERTY_MISMATCH', name, `${name} 항목을 정확한 이름의 '${label}' 형식으로 준비해주세요.`);
            continue;
        }
        if (typeof property.id !== 'string' || !property.id.trim() || usedIds.has(property.id)) {
            add('PROPERTY_ID_INVALID', name, '항목 ID가 없거나 중복되었습니다. 자료함 구조를 다시 확인해주세요.');
        }
        usedIds.add(property.id);
        if (type === 'status') {
            const options = property.status.options;
            const done = Array.isArray(options) ? options.filter(option => object(option).name === '완료') : [];
            if (done.length !== 1 || typeof object(done[0]).id !== 'string' || !object(done[0]).id.trim()) {
                add('COMPLETED_STATUS_MISSING', name, "상태 항목에 정확히 '완료'라는 선택지가 하나 있어야 합니다.");
            }
        }
    }
    const titles = Object.entries(properties).filter(([, value]) => object(value).type === 'title');
    const [titleName, rawTitle] = titles[0] || [];
    const title = object(rawTitle);
    if (titles.length !== 1 || title.name !== titleName || typeof title.id !== 'string'
        || !title.id.trim() || usedIds.has(title.id) || !Object.hasOwn(title, 'title')
        || title.title === null || typeof title.title !== 'object' || Array.isArray(title.title)) {
        add('TITLE_PROPERTY_INVALID', '기록 제목', '기록 제목 형식의 항목이 하나 필요합니다.');
    }
    return {
        mode: 'offline-schema-only', schemaCompatible: issues.length === 0, connectionVerified: false,
        issues,
        remainingChecks: [
            '학원 소유의 가짜 자료 전용 Notion 자료함인지 확인',
            '전용 연결이 필요한 시험 자료함에만 접근하는지 확인',
            '시험 사이트에서 자녀별 공개·비공개 및 첨부 접근 확인',
            'Chrome과 실제 아이폰에서 PDF 본문 표시 확인',
        ],
    };
}
