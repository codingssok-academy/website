import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { generateParentPin, PIN_COURSE } from '@/lib/parent-auth'
import { callParentPortalEdge } from '@/lib/parent-edge'
import { loadAdminParentCodeDisplay } from '@/lib/parent-code-display'
import { deactivateFreshStudent, StudentLifecycleError } from '@/lib/student-lifecycle'
import { REFERENCE_PARENT_CODES, buildReferenceParentCodeRows, findReferenceParentCode } from '@/lib/parent-code-reference'
import {
    buildParentCodeRows,
    findProfileForParentCodeStudent,
    normalizeParentCodePin,
    type ParentCodeProfileRow,
    type ParentCodeProgressRow,
    type ParentCodeStudentRow,
} from '@/lib/parent-code-rows'
import {
    databaseQuery,
    getProfileRoleFromDatabase,
    hasDatabaseAdmin,
    loadParentCodeBaseDataFromDatabase,
    syncProgressPinInDatabase,
    upsertStudentCodeInDatabase,
} from '@/lib/postgres-admin'
import {
    issueHashedStudentAccessCode,
    loadHashedStudentAccessCodeStatuses,
    usesHashedStudentAccessCodes,
} from '@/lib/student-access-codes'

type AdminClient = NonNullable<ReturnType<typeof createAdminClient>>
type TeacherContext =
    | { adminClient: AdminClient; user: unknown }
    | { databaseAdmin: true; user: unknown }
    | { edgeAdmin: true; accessToken: string; user: unknown }
    | { error: NextResponse }

type EdgeParentCodeBaseData = {
    success: true
    students: ParentCodeStudentRow[]
    profiles: ParentCodeProfileRow[]
    progress: ParentCodeProgressRow[]
    warning?: string | null
}

type HashedStudentRow = {
    id: string
    name: string
    school: string | null
    grade: string | null
    class: string | null
    auth_user_id: string | null
    profile_id: string | null
    status: string
    created_at: string | null
    updated_at: string | null
}

const HASHED_STUDENT_COLUMNS = 'id,name,school,grade,class,auth_user_id,profile_id,status,created_at,updated_at'
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' }

function isLocalRequest(request: NextRequest) {
    const host = request.headers.get('host') || ''
    return host.startsWith('localhost:') || host.startsWith('127.0.0.1:') || host.startsWith('[::1]:')
}

function normalizeName(input: unknown) {
    return typeof input === 'string' ? input.trim().replace(/\s+/g, '') : ''
}

function normalizePin(input: unknown) {
    return normalizeParentCodePin(input)
}

function assertName(name: string) {
    if (name.length < 2 || name.length > 20 || /[<>"';&\\]/.test(name)) {
        throw new Error('학생 이름을 2~20자 한글 이름으로 입력해주세요.')
    }
}

function assertPin(pin: string) {
    if (!/^\d{5}$/.test(pin)) {
        throw new Error('학부모 인증번호는 숫자 5자리여야 합니다.')
    }
}

function hasAdminClient(context: TeacherContext): context is Extract<TeacherContext, { adminClient: AdminClient }> {
    return 'adminClient' in context
}

function hasEdgeAdmin(context: TeacherContext): context is Extract<TeacherContext, { edgeAdmin: true }> {
    return 'edgeAdmin' in context
}

function normalizeAdminName(value: string | null | undefined) {
    return (value ?? '').replace(/\s+/g, '').trim().toLowerCase()
}

function isApprovedAdminStudent(row: { name?: string | null; class?: string | null; status?: string | null } | null) {
    if (!row || row.status === 'deactivated') return false
    const name = normalizeAdminName(row.name)
    const className = normalizeAdminName(row.class)
    return className === 'admin' || ['장민', 'jangmin'].includes(name)
}

async function isApprovedAdminUser(
    userId: string,
    adminClient: AdminClient | null,
    databaseAdmin: boolean,
) {
    if (adminClient) {
        const { data } = await adminClient
            .from('students')
            .select('name, class, status')
            .eq('auth_user_id', userId)
            .maybeSingle()
        return isApprovedAdminStudent(data)
    }

    if (databaseAdmin) {
        const rows = await databaseQuery<{ name: string | null; class: string | null; status: string | null }>(
            'select name, "class", status from public.students where auth_user_id = $1 limit 1',
            [userId],
        )
        return isApprovedAdminStudent(rows[0] || null)
    }

    return false
}

async function requireTeacherContext(): Promise<TeacherContext> {
    const adminClient = createAdminClient()
    const databaseAdmin = hasDatabaseAdmin()
    const supabase = await createClient()
    const {
        data: { user },
    } = await supabase.auth.getUser()

    if (!user && process.env.NODE_ENV !== 'production') {
        if (adminClient) return { adminClient, user: null }
        if (databaseAdmin) return { databaseAdmin: true, user: null }
    }

    if (!user) {
        return {
            error: NextResponse.json({ success: false, error: '관리자 로그인이 필요합니다.' }, { status: 401 }),
        }
    }

    if (!adminClient && !databaseAdmin) {
        const {
            data: { session },
        } = await supabase.auth.getSession()
        if (!session?.access_token) {
            return {
                error: NextResponse.json({ success: false, error: '관리자 세션을 확인하지 못했습니다.' }, { status: 401 }),
            }
        }
        const edgeRole = await callParentPortalEdge<{ success: true; role: string }>('assertAdmin', {}, session.access_token)
        if (!edgeRole.ok) {
            return {
                error: NextResponse.json(
                    { success: false, error: edgeRole.error || '관리자 권한을 확인하지 못했습니다.' },
                    { status: edgeRole.status || 403 },
                ),
            }
        }
        return { edgeAdmin: true, accessToken: session.access_token, user }
    }

    const role = adminClient
        ? (await adminClient.from('profiles').select('role').eq('id', user.id).maybeSingle()).data?.role
        : await getProfileRoleFromDatabase(user.id)

    const legacyAdminStudent = !usesHashedStudentAccessCodes()
        && await isApprovedAdminUser(user.id, adminClient, databaseAdmin)
    if (role !== 'teacher' && role !== 'admin' && !legacyAdminStudent) {
        return {
            error: NextResponse.json({ success: false, error: '관리자 권한이 필요합니다.' }, { status: 403 }),
        }
    }

    return adminClient ? { adminClient, user } : { databaseAdmin: true, user }
}

async function loadBaseData(adminClient: AdminClient) {
    const [studentsRes, profilesRes, progressRes] = await Promise.all([
        adminClient
            .from('students')
            .select('id, name, birthday, school, grade, class, avatar, pin, auth_user_id, status, created_at')
            .order('name', { ascending: true }),
        adminClient.from('profiles').select('id, name, display_name, email, role'),
        adminClient
            .from('study_progress')
            .select('user_id, completed_units, updated_at')
            .eq('course_id', PIN_COURSE),
    ])

    if (studentsRes.error) throw new Error(studentsRes.error.message)

    return {
        students: (studentsRes.data || []) as ParentCodeStudentRow[],
        profiles: ((profilesRes.data || []) as ParentCodeProfileRow[]).filter(profile => profile.role !== 'teacher' && profile.role !== 'admin'),
        progress: (progressRes.data || []) as ParentCodeProgressRow[],
        profileWarning: profilesRes.error?.message || null,
        progressWarning: progressRes.error?.message || null,
    }
}

async function syncProgressPin(
    adminClient: AdminClient,
    userId: string | null | undefined,
    pin: string | null,
) {
    if (!userId) return
    if (!pin) {
        const { error } = await adminClient
            .from('study_progress')
            .delete()
            .eq('user_id', userId)
            .eq('course_id', PIN_COURSE)
        if (error) throw new Error(error.message)
        return
    }

    const { error } = await adminClient.from('study_progress').upsert(
        {
            user_id: userId,
            course_id: PIN_COURSE,
            completed_units: [pin],
            updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,course_id' },
    )
    if (error) throw new Error(error.message)
}

async function upsertStudentCode(input: {
    adminClient: AdminClient
    name: string
    pin: string
    school?: string
    grade?: string
    className?: string
}) {
    assertName(input.name)
    assertPin(input.pin)

    const { students, profiles } = await loadBaseData(input.adminClient)
    const existing = students.find(student => student.name === input.name) || null
    const profile = existing
        ? findProfileForParentCodeStudent(existing, profiles)
        : profiles.find(item => item.display_name === input.name || item.name === input.name) || null
    const nextSchool = input.school !== undefined ? input.school || null : existing?.school || null
    const nextGrade = input.grade !== undefined ? input.grade || null : existing?.grade || null
    const nextClassName = input.className !== undefined ? input.className || null : existing?.class || null

    const payload = {
        name: input.name,
        birthday: existing?.birthday || '2000-01-01',
        school: nextSchool,
        grade: nextGrade,
        class: nextClassName,
        pin: input.pin,
        auth_user_id: existing?.auth_user_id || profile?.id || null,
        status: 'approved',
    }

    const query = existing
        ? input.adminClient.from('students').update(payload).eq('id', existing.id).select().single()
        : input.adminClient.from('students').insert(payload).select().single()

    const { data, error } = await query
    if (error || !data) {
        throw new Error(error?.message || '학생 코드를 저장하지 못했습니다.')
    }

    await syncProgressPin(input.adminClient, (data as ParentCodeStudentRow).auth_user_id || profile?.id || null, input.pin)
    return data as ParentCodeStudentRow
}

async function upsertStudentCodeWithDatabase(input: {
    name: string
    pin: string
    school?: string
    grade?: string
    className?: string
}) {
    assertName(input.name)
    assertPin(input.pin)

    const { students, profiles } = await loadParentCodeBaseDataFromDatabase()
    const existing = students.find(student => student.name === input.name) || null
    const profile = existing
        ? findProfileForParentCodeStudent(existing, profiles)
        : profiles.find(item => item.display_name === input.name || item.name === input.name) || null
    const nextSchool = input.school !== undefined ? input.school || null : existing?.school || null
    const nextGrade = input.grade !== undefined ? input.grade || null : existing?.grade || null
    const nextClassName = input.className !== undefined ? input.className || null : existing?.class || null

    const data = await upsertStudentCodeInDatabase({
        id: existing?.id || null,
        name: input.name,
        birthday: existing?.birthday || '2000-01-01',
        school: nextSchool,
        grade: nextGrade,
        className: nextClassName,
        pin: input.pin,
        authUserId: existing?.auth_user_id || profile?.id || null,
    })

    if (!data) throw new Error('학생 코드를 저장하지 못했습니다.')

    await syncProgressPinInDatabase(data.auth_user_id || profile?.id || null, input.pin)
    return data
}

async function loadResponse(adminClient: AdminClient) {
    const base = await loadBaseData(adminClient)
    return {
        success: true,
        canMutate: true,
        rows: buildParentCodeRows(base),
        warning: base.profileWarning || base.progressWarning || null,
    }
}

async function loadDatabaseResponse() {
    const base = await loadParentCodeBaseDataFromDatabase()
    return {
        success: true,
        canMutate: true,
        rows: buildParentCodeRows(base),
        warning: null,
    }
}

async function loadEdgeResponse(accessToken: string, payload: Record<string, unknown> = { action: 'list' }) {
    const edge = await callParentPortalEdge<EdgeParentCodeBaseData>(
        String(payload.action || 'list'),
        payload,
        accessToken,
    )
    if (!edge.ok) throw new Error(edge.error)
    return {
        success: true,
        canMutate: true,
        rows: buildParentCodeRows({
            students: edge.data.students || [],
            profiles: edge.data.profiles || [],
            progress: edge.data.progress || [],
        }),
        warning: edge.data.warning || null,
    }
}

async function loadHashedResponse(adminClient: AdminClient, actor: unknown) {
    const [studentsRes, accessCodeStatuses, display] = await Promise.all([
        adminClient
            .from('students')
            .select(HASHED_STUDENT_COLUMNS)
            .order('name', { ascending: true }),
        loadHashedStudentAccessCodeStatuses(adminClient),
        loadAdminParentCodeDisplay(adminClient, actor),
    ])
    if (studentsRes.error) throw new Error(studentsRes.error.message)

    const statusByStudentId = new Map(accessCodeStatuses.map(status => [status.studentId, status]))
    // A deleted roster entry is retained in the DB for its learning history,
    // but must not reappear in the operational list after DELETE or refresh.
    const rows = ((studentsRes.data || []) as HashedStudentRow[]).filter(student => student.status !== 'deactivated').map(student => {
        const codeIssued = statusByStudentId.get(student.id)?.parentAccessIssued === true
        const codeUsable = codeIssued && student.status === 'active'
        return {
            id: student.id,
            studentId: student.id,
            authUserId: student.auth_user_id,
            name: student.name,
            code: codeUsable ? display.codes.get(student.id) || '' : '',
            codeIssued,
            feedbackRows: 0,
            issuedAt: codeIssued ? student.updated_at : null,
            school: student.school || '',
            grade: student.grade || '',
            className: student.class || '',
            linked: Boolean(student.auth_user_id || student.profile_id),
            source: codeUsable ? 'database' as const : 'inactive' as const,
            studentStatus: student.status,
        }
    })

    return {
        success: true,
        canMutate: true,
        secureMode: true,
        rows,
        warning: display.warning,
    }
}

class RegistrationChoiceRequired extends StudentLifecycleError {
    constructor(public archivedStudents: Array<Pick<HashedStudentRow, 'id' | 'name' | 'school' | 'grade' | 'updated_at'>>) {
        super('이전 기록이 있습니다. 새로 시작할지, 이전 기록을 복원할지 선택해주세요.')
    }
}

async function upsertHashedParentCode(input: {
    adminClient: AdminClient
    name: string
    pin?: string
    school?: string
    grade?: string
    className?: string
    studentId?: string
    registrationMode?: 'new' | 'restore'
    registering?: boolean
}) {
    assertName(input.name)
    if (input.pin !== undefined) assertPin(input.pin)

    const { data: students, error: listError } = await input.adminClient
        .from('students')
        .select(HASHED_STUDENT_COLUMNS)
    if (listError) throw new Error(listError.message)

    const roster = (students || []) as HashedStudentRow[]
    const namesakes = roster.filter(student => normalizeName(student.name) === input.name)
    if (input.registering && !input.registrationMode && namesakes.length) {
        if (namesakes.some(student => student.status !== 'deactivated')) {
            throw new StudentLifecycleError('이미 등록된 학생입니다. 목록에서 정보 수정 또는 번호 재발급을 선택해주세요.')
        }
        throw new RegistrationChoiceRequired(namesakes.map(({ id, name, school, grade, updated_at }) => ({ id, name, school, grade, updated_at })))
    }
    let existing: HashedStudentRow | null = null
    if (input.registering && input.registrationMode === 'new') {
        if (namesakes.some(student => student.status !== 'deactivated')) {
            throw new StudentLifecycleError('같은 이름의 재원 학생이 있습니다. 기존 학생 정보를 먼저 확인해주세요.')
        }
    } else if (input.registering && input.registrationMode === 'restore') {
        existing = roster.find(student => student.id === input.studentId) || null
        if (!existing || normalizeName(existing.name) !== input.name || existing.status !== 'deactivated') {
            throw new StudentLifecycleError('복원할 학생 정보가 변경되었습니다. 다시 조회해주세요.')
        }
        if (namesakes.some(student => student.status !== 'deactivated')) {
            throw new StudentLifecycleError('같은 이름의 재원 학생이 있어 복원할 수 없습니다.')
        }
    } else {
        const matches = input.studentId ? roster.filter(student => student.id === input.studentId)
            : namesakes.filter(student => student.status !== 'deactivated')
        if (matches.length > 1) throw new StudentLifecycleError('같은 이름의 학생이 여러 명입니다. 수정할 학생을 직접 선택해주세요.')
        existing = matches[0] || null
        if (input.studentId && (!existing || normalizeName(existing.name) !== input.name)) {
            throw new StudentLifecycleError('선택한 학생 정보를 찾지 못했습니다.', 404)
        }
        if (existing?.status === 'deactivated' || (!existing && namesakes.length)) {
            throw new StudentLifecycleError('보관 중인 학생입니다. 학생 등록에서 새로 시작 또는 이전 기록 복원을 선택해주세요.')
        }
        if (!input.registering && !existing) throw new StudentLifecycleError('등록된 학생을 찾지 못했습니다.', 404)
    }
    const payload = {
        name: input.name,
        school: input.school !== undefined ? input.school || null : existing?.school || null,
        grade: input.grade !== undefined ? input.grade || null : existing?.grade || null,
        class: input.className !== undefined ? input.className || null : existing?.class || null,
        status: input.pin ? 'active' : existing?.status || 'pending',
        updated_at: new Date().toISOString(),
    }
    let update = existing ? input.adminClient.from('students').update(payload).eq('id', existing.id).eq('status', existing.status) : null
    if (update && existing?.updated_at) update = update.eq('updated_at', existing.updated_at)
    const query = update ? update.select(HASHED_STUDENT_COLUMNS).single()
        : input.adminClient.from('students').insert(payload).select(HASHED_STUDENT_COLUMNS).single()
    const { data, error } = await query
    if (error || !data) throw new Error(error?.message || '학생 정보를 저장하지 못했습니다.')

    const student = data as HashedStudentRow
    if (input.pin) {
        await issueHashedStudentAccessCode(input.adminClient, {
            studentId: student.id,
            purpose: 'parent_access',
            code: input.pin,
        })
    }
    return student
}

export async function GET(request: NextRequest) {
    try {
        if (!usesHashedStudentAccessCodes() && !createAdminClient() && isLocalRequest(request)) {
            return NextResponse.json({
                success: true,
                canMutate: false,
                rows: buildReferenceParentCodeRows(),
                warning: '로컬 환경에 SUPABASE_SERVICE_ROLE_KEY가 없어 기준표 목록만 표시합니다. 실제 발급/재발급/삭제는 배포 환경 또는 서비스 키가 있는 로컬에서 실행됩니다.',
            })
        }
        const context = await requireTeacherContext()
        if ('error' in context) return context.error
        if (usesHashedStudentAccessCodes()) {
            if (!hasAdminClient(context)) {
                return NextResponse.json(
                    { success: false, error: '새 인증번호 관리에는 서버 서비스 키가 필요합니다.' },
                    { status: 503 },
                )
            }
            return NextResponse.json(await loadHashedResponse(context.adminClient, context.user), { headers: NO_STORE_HEADERS })
        }
        if (hasEdgeAdmin(context)) return NextResponse.json(await loadEdgeResponse(context.accessToken))
        return NextResponse.json(hasAdminClient(context)
            ? await loadResponse(context.adminClient)
            : await loadDatabaseResponse())
    } catch (error) {
        return NextResponse.json(
            { success: false, error: error instanceof Error ? error.message : '학부모 코드 목록을 불러오지 못했습니다.' },
            { status: 500 },
        )
    }
}

export async function POST(request: NextRequest) {
    try {
        const context = await requireTeacherContext()
        if ('error' in context) return context.error

        const body = await request.json()
        if (usesHashedStudentAccessCodes()) {
            if (!hasAdminClient(context)) {
                return NextResponse.json(
                    { success: false, error: '새 인증번호 관리에는 서버 서비스 키가 필요합니다.' },
                    { status: 503 },
                )
            }
            if (body?.action === 'seedBaseline') {
                return NextResponse.json(
                    { success: false, error: '새 DB에서는 기존 기준표를 자동 복사하지 않습니다. 학생을 개별 등록해주세요.' },
                    { status: 400 },
                )
            }

            const name = normalizeName(body?.name)
            const school = typeof body?.school === 'string' ? body.school.trim().slice(0, 40) : ''
            const grade = typeof body?.grade === 'string' ? body.grade.trim().slice(0, 20) : ''
            const className = typeof body?.className === 'string' ? body.className.trim().slice(0, 60) : ''
            const isInformationOnly = body?.action === 'edit'
            const studentId = typeof body?.studentId === 'string' ? body.studentId.trim() : ''
            const registrationMode = body?.registrationMode
            if (registrationMode !== undefined && !['new', 'restore'].includes(registrationMode)) {
                throw new StudentLifecycleError('등록 방식을 다시 선택해주세요.', 400)
            }
            const pin = isInformationOnly ? undefined : normalizePin(body?.pin) || generateParentPin()
            await upsertHashedParentCode({
                adminClient: context.adminClient,
                name,
                pin,
                school,
                grade,
                className,
                studentId,
                registering: !isInformationOnly,
                registrationMode,
            })
            return NextResponse.json({
                ...await loadHashedResponse(context.adminClient, context.user),
                issuedCode: pin || null,
                issuedStudentNames: pin ? [name] : [],
            }, { headers: NO_STORE_HEADERS })
        }

        if (body?.action === 'seedBaseline') {
            if (hasEdgeAdmin(context)) {
                return NextResponse.json(await loadEdgeResponse(context.accessToken, {
                    action: 'seedBaseline',
                    rows: REFERENCE_PARENT_CODES,
                }))
            }
            for (const { name, code, className } of REFERENCE_PARENT_CODES) {
                if (hasAdminClient(context)) {
                    await upsertStudentCode({ adminClient: context.adminClient, name, pin: code, className })
                } else {
                    await upsertStudentCodeWithDatabase({ name, pin: code, className })
                }
            }
            return NextResponse.json(hasAdminClient(context)
                ? await loadResponse(context.adminClient)
                : await loadDatabaseResponse())
        }

        const name = normalizeName(body?.name)
        const pin = normalizePin(body?.pin) || generateParentPin()
        const school = typeof body?.school === 'string' ? body.school.trim().slice(0, 40) : ''
        const grade = typeof body?.grade === 'string' ? body.grade.trim() : ''
        const className = typeof body?.className === 'string' ? body.className.trim() : ''
        if (hasEdgeAdmin(context)) {
            assertName(name)
            assertPin(pin)
            return NextResponse.json(await loadEdgeResponse(context.accessToken, {
                action: 'issue',
                name,
                pin,
                school,
                grade,
                className,
            }))
        }
        if (hasAdminClient(context)) {
            await upsertStudentCode({ adminClient: context.adminClient, name, pin, school, grade, className })
            return NextResponse.json(await loadResponse(context.adminClient))
        }
        await upsertStudentCodeWithDatabase({ name, pin, school, grade, className })
        return NextResponse.json(await loadDatabaseResponse())
    } catch (error) {
        return NextResponse.json(
            { success: false, error: error instanceof Error ? error.message : '학부모 코드를 발급하지 못했습니다.',
                ...(error instanceof RegistrationChoiceRequired ? { code: 'REGISTRATION_CHOICE_REQUIRED', archivedStudents: error.archivedStudents } : {}) },
            { status: error instanceof StudentLifecycleError ? error.status : 500 },
        )
    }
}

export async function PATCH(request: NextRequest) {
    try {
        const context = await requireTeacherContext()
        if ('error' in context) return context.error

        const body = await request.json()
        if (usesHashedStudentAccessCodes()) {
            if (!hasAdminClient(context)) {
                return NextResponse.json(
                    { success: false, error: '새 인증번호 관리에는 서버 서비스 키가 필요합니다.' },
                    { status: 503 },
                )
            }

            if (body?.action === 'group') {
                const names = Array.isArray(body?.names)
                    ? body.names.map(normalizeName).filter(Boolean)
                    : String(body?.names || '').split(/[,\n]/).map(normalizeName).filter(Boolean)
                if (names.length < 2) {
                    return NextResponse.json(
                        { success: false, error: '형제/자매로 묶을 학생 이름을 2명 이상 입력해주세요.' },
                        { status: 400 },
                    )
                }
                const pin = normalizePin(body?.pin) || generateParentPin()
                assertPin(pin)
                for (const name of names) {
                    await upsertHashedParentCode({ adminClient: context.adminClient, name, pin })
                }
                return NextResponse.json({
                    ...await loadHashedResponse(context.adminClient, context.user),
                    issuedCode: pin,
                    issuedStudentNames: names,
                }, { headers: NO_STORE_HEADERS })
            }

            const name = normalizeName(body?.name)
            const pin = normalizePin(body?.pin) || generateParentPin()
            const school = typeof body?.school === 'string' ? body.school.trim().slice(0, 40) : ''
            const grade = typeof body?.grade === 'string' ? body.grade.trim().slice(0, 20) : ''
            const className = typeof body?.className === 'string' ? body.className.trim().slice(0, 60) : ''
            await upsertHashedParentCode({ adminClient: context.adminClient, name, pin, school, grade, className,
                studentId: typeof body?.studentId === 'string' ? body.studentId.trim() : '' })
            return NextResponse.json({
                ...await loadHashedResponse(context.adminClient, context.user),
                issuedCode: pin,
                issuedStudentNames: [name],
            }, { headers: NO_STORE_HEADERS })
        }

        if (body?.action === 'group') {
            const names = Array.isArray(body?.names)
                ? body.names.map(normalizeName).filter(Boolean)
                : String(body?.names || '')
                      .split(/[,\n]/)
                      .map(normalizeName)
                      .filter(Boolean)
            if (names.length < 2) {
                throw new Error('형제/자매로 묶을 학생 이름을 2명 이상 입력해주세요.')
            }
            const pin = normalizePin(body?.pin) || generateParentPin()
            assertPin(pin)
            if (hasEdgeAdmin(context)) {
                return NextResponse.json(await loadEdgeResponse(context.accessToken, {
                    action: 'group',
                    names,
                    pin,
                }))
            }
            for (const name of names) {
                if (hasAdminClient(context)) {
                    await upsertStudentCode({ adminClient: context.adminClient, name, pin })
                } else {
                    await upsertStudentCodeWithDatabase({ name, pin })
                }
            }
            return NextResponse.json(hasAdminClient(context)
                ? await loadResponse(context.adminClient)
                : await loadDatabaseResponse())
        }

        const name = normalizeName(body?.name)
        const pin = normalizePin(body?.pin) || generateParentPin()
        const school = typeof body?.school === 'string' ? body.school.trim().slice(0, 40) : ''
        const grade = typeof body?.grade === 'string' ? body.grade.trim() : ''
        const className = typeof body?.className === 'string' ? body.className.trim() : ''
        if (hasEdgeAdmin(context)) {
            assertName(name)
            assertPin(pin)
            return NextResponse.json(await loadEdgeResponse(context.accessToken, {
                action: 'reissue',
                name,
                pin,
                school,
                grade,
                className,
            }))
        }
        if (hasAdminClient(context)) {
            await upsertStudentCode({ adminClient: context.adminClient, name, pin, school, grade, className })
            return NextResponse.json(await loadResponse(context.adminClient))
        }
        await upsertStudentCodeWithDatabase({ name, pin, school, grade, className })
        return NextResponse.json(await loadDatabaseResponse())
    } catch (error) {
        return NextResponse.json(
            { success: false, error: error instanceof Error ? error.message : '학부모 코드를 변경하지 못했습니다.' },
            { status: error instanceof StudentLifecycleError ? error.status : 500 },
        )
    }
}

export async function DELETE(request: NextRequest) {
    try {
        const context = await requireTeacherContext()
        if ('error' in context) return context.error

        const body = await request.json()
        const name = normalizeName(body?.name)
        assertName(name)

        if (usesHashedStudentAccessCodes()) {
            if (!hasAdminClient(context)) {
                return NextResponse.json(
                    { success: false, error: '새 인증번호 관리에는 서버 서비스 키가 필요합니다.' },
                    { status: 503 },
                )
            }
            const { data: students, error: listError } = await context.adminClient
                .from('students')
                .select(HASHED_STUDENT_COLUMNS)
            if (listError) throw new Error(listError.message)
            const requestedStudentId = typeof body?.studentId === 'string' ? body.studentId.trim() : ''
            const matches = ((students || []) as HashedStudentRow[]).filter(student =>
                requestedStudentId ? student.id === requestedStudentId : normalizeName(student.name) === name,
            )
            if (matches.length > 1) {
                return NextResponse.json(
                    { success: false, error: '같은 이름의 학생이 여러 명입니다. 새로고침한 뒤 삭제할 학생을 다시 선택해주세요.' },
                    { status: 409 },
                )
            }
            const existing = matches[0] || null
            if (!existing) {
                return NextResponse.json({ success: false, error: '학생을 찾지 못했습니다.' }, { status: 404 })
            }
            await deactivateFreshStudent(context.adminClient, existing)
            return NextResponse.json(await loadHashedResponse(context.adminClient, context.user), { headers: NO_STORE_HEADERS })
        }

        if (hasEdgeAdmin(context)) {
            return NextResponse.json(await loadEdgeResponse(context.accessToken, {
                action: 'delete',
                name,
            }))
        }

        const { students, profiles } = hasAdminClient(context)
            ? await loadBaseData(context.adminClient)
            : await loadParentCodeBaseDataFromDatabase()
        const existing = students.find(student => student.name === name) || null
        const profile = existing
            ? findProfileForParentCodeStudent(existing, profiles)
            : profiles.find(item => item.display_name === name || item.name === name) || null

        if (existing) {
            if (hasAdminClient(context)) {
                const { error } = await context.adminClient
                    .from('students')
                    .update({
                        pin: null,
                        status: 'deactivated',
                        updated_at: new Date().toISOString(),
                    })
                    .eq('id', existing.id)
                if (error) throw new Error(error.message)
            } else {
                await databaseQuery(
                    `
                    update public.students
                    set pin = null,
                        status = 'deactivated',
                        updated_at = now()
                    where id = $1
                    `,
                    [existing.id],
                )
            }
        } else {
            const baseline = findReferenceParentCode(name)
            if (baseline) {
                if (hasAdminClient(context)) {
                    const { error } = await context.adminClient.from('students').insert({
                        name,
                        birthday: '2000-01-01',
                        grade: null,
                        class: baseline.className,
                        pin: null,
                        auth_user_id: profile?.id || null,
                        status: 'deactivated',
                    })
                    if (error) throw new Error(error.message)
                } else {
                    await databaseQuery(
                        `
                        insert into public.students (name, birthday, grade, "class", pin, auth_user_id, status)
                        values ($1, '2000-01-01', null, $2, null, $3, 'deactivated')
                        `,
                        [name, baseline.className, profile?.id || null],
                    )
                }
            }
        }
        if (hasAdminClient(context)) {
            await syncProgressPin(context.adminClient, existing?.auth_user_id || profile?.id || null, null)
            return NextResponse.json(await loadResponse(context.adminClient))
        }
        await syncProgressPinInDatabase(existing?.auth_user_id || profile?.id || null, null)

        return NextResponse.json(await loadDatabaseResponse())
    } catch (error) {
        return NextResponse.json(
            { success: false, error: error instanceof Error ? error.message : '학부모 코드를 삭제하지 못했습니다.' },
            { status: error instanceof StudentLifecycleError ? error.status : 500 },
        )
    }
}
