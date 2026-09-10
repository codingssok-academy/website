import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { PIN_COURSE } from '@/lib/parent-auth'
import { createParentSessionToken, setParentSessionCookie } from '@/lib/parent-session'
import { findReferenceParentCode } from '@/lib/parent-code-reference'
import { callParentPortalEdge } from '@/lib/parent-edge'
import { findParentAuthInDatabase, hasDatabaseAdmin } from '@/lib/postgres-admin'
import { loadAllowedStudentsByParentPin } from '@/lib/parent-session-access'
import { getLinkedStudentNames } from '@/lib/student-family'
import {
    usesHashedStudentAccessCodes,
    verifyHashedStudentAccessCode,
} from '@/lib/student-access-codes'
import { rateLimit } from '@/lib/rate-limit'

function isLocalRequest(request: NextRequest) {
    const host = request.headers.get('host') || ''
    return host.startsWith('localhost:') || host.startsWith('127.0.0.1:') || host.startsWith('[::1]:')
}

type StudentRow = {
    id: string
    name: string
    pin?: string | null
    auth_user_id?: string | null
    status?: string | null
}

type ProfileRow = {
    id: string
    name: string | null
    display_name: string | null
}

type EdgeParentAuthResponse = {
    success: true
    studentName: string
    studentId: string
}

function normalizeName(input: unknown) {
    return typeof input === 'string' ? input.trim().replace(/\s+/g, '') : ''
}

function normalizePin(input: unknown) {
    return typeof input === 'string' ? input.replace(/\D/g, '').slice(0, 5) : ''
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json()
        const name = normalizeName(body?.name)
        const pin = normalizePin(body?.pin)

        if (name.length < 2 || name.length > 20 || !/^\d{5}$/.test(pin)) {
            return NextResponse.json(
                { success: false, error: '학생 이름과 학부모 인증번호 5자리를 확인해주세요.' },
                { status: 400 },
            )
        }

        const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
        const limit = await rateLimit(`parent-auth:${ip}`, { maxRequests: 12, windowMs: 60_000 })
        if (!limit.success) {
            return NextResponse.json(
                { success: false, error: '인증 시도가 너무 많습니다. 잠시 후 다시 시도해주세요.' },
                { status: 429 },
            )
        }

        const adminClient = createAdminClient()
        if (usesHashedStudentAccessCodes()) {
            if (!adminClient) {
                return NextResponse.json(
                    { success: false, error: '새 학부모 인증 서버 설정을 확인해주세요.' },
                    { status: 503 },
                )
            }

            const verified = await verifyHashedStudentAccessCode(adminClient, {
                studentName: name,
                purpose: 'parent_access',
                code: pin,
            })
            if (verified.length !== 1) {
                return NextResponse.json(
                    { success: false, error: '학생 이름 또는 학부모 인증번호가 맞지 않습니다.' },
                    { status: 401 },
                )
            }

            const { data: student, error } = await adminClient
                .from('students')
                .select('id,name,status,updated_at')
                .eq('id', verified[0].studentId)
                .maybeSingle()
            if (error) throw new Error(error.message)
            if (!student || student.status !== 'active' || !student.updated_at) {
                return NextResponse.json(
                    { success: false, error: '학생 이름 또는 학부모 인증번호가 맞지 않습니다.' },
                    { status: 401 },
                )
            }

            const studentName = normalizeName(student.name)
            const confirmed = await verifyHashedStudentAccessCode(adminClient, {
                studentName: name, purpose: 'parent_access', code: pin,
            })
            if (confirmed.length !== 1 || confirmed[0].studentId !== student.id) {
                return NextResponse.json({ success: false, error: '학부모 인증번호가 변경되었습니다. 다시 로그인해주세요.' }, { status: 401 })
            }
            const response = NextResponse.json({
                success: true,
                studentName,
                studentId: student.id,
                mode: 'hashed',
                allowedStudents: [studentName],
            })
            setParentSessionCookie(response, createParentSessionToken({
                studentId: student.id,
                studentIds: [student.id],
                studentNames: [studentName],
                studentVersions: { [student.id]: student.updated_at },
                parentName: studentName,
            }))
            return response
        }

        if (!adminClient) {
            if (hasDatabaseAdmin()) {
                const auth = await findParentAuthInDatabase(name, pin)
                if (auth.status === 'deactivated') {
                    return NextResponse.json(
                        { success: false, error: '비활성화된 학생입니다. 선생님에게 문의해주세요.' },
                        { status: 403 },
                    )
                }
                if (auth.status === 'ok' && auth.studentId) {
                    const allowedStudents = getLinkedStudentNames(name)
                    const response = NextResponse.json({
                        success: true,
                        studentName: name,
                        studentId: auth.studentId,
                        allowedStudents,
                    })
                    setParentSessionCookie(response, createParentSessionToken({
                        studentId: auth.studentId,
                        studentNames: allowedStudents,
                        parentPin: pin,
                        parentName: name,
                    }))
                    return response
                }
                return NextResponse.json(
                    { success: false, error: '학생 이름 또는 학부모 인증번호가 맞지 않습니다.' },
                    { status: 401 },
                )
            }
            if (isLocalRequest(request)) {
                const reference = findReferenceParentCode(name)
                if (reference?.code === pin) {
                    const allowedStudents = getLinkedStudentNames(name)
                    const response = NextResponse.json({
                        success: true,
                        studentName: name,
                        studentId: `reference:${name}`,
                        mode: 'reference',
                        allowedStudents,
                    })
                    setParentSessionCookie(response, createParentSessionToken({
                        studentId: `reference:${name}`,
                        studentIds: allowedStudents.map(student => `reference:${student}`),
                        studentNames: allowedStudents,
                        parentPin: pin,
                        parentName: name,
                    }))
                    return response
                }
                if (reference) {
                    return NextResponse.json(
                        { success: false, error: '학생 이름 또는 학부모 인증번호가 맞지 않습니다.' },
                        { status: 401 },
                    )
                }
                return NextResponse.json(
                    { success: false, error: '학생 이름 또는 학부모 인증번호가 맞지 않습니다.' },
                    { status: 401 },
                )
            }
            const edgeAuth = await callParentPortalEdge<EdgeParentAuthResponse>('auth', { name, pin })
            if (edgeAuth.ok) {
                const allowedStudents = getLinkedStudentNames(edgeAuth.data.studentName || name)
                const response = NextResponse.json({
                    success: true,
                    studentName: edgeAuth.data.studentName || name,
                    studentId: edgeAuth.data.studentId,
                    mode: 'edge',
                    allowedStudents,
                })
                setParentSessionCookie(response, createParentSessionToken({
                    studentId: edgeAuth.data.studentId,
                    studentNames: allowedStudents,
                    parentPin: pin,
                    parentName: edgeAuth.data.studentName || name,
                }))
                return response
            }

            return NextResponse.json(
                { success: false, error: edgeAuth.error || '학부모 인증 서버 설정이 없습니다.' },
                { status: edgeAuth.status || 503 },
            )
        }

        const [studentsRes, profilesRes] = await Promise.all([
            adminClient.from('students').select('id, name, pin, auth_user_id, status').eq('name', name).limit(5),
            adminClient.from('profiles').select('id, name, display_name').or(`name.eq.${name},display_name.eq.${name}`).limit(5),
        ])

        if (studentsRes.error) throw new Error(studentsRes.error.message)

        const students = (studentsRes.data || []) as StudentRow[]
        const profiles = (profilesRes.data || []) as ProfileRow[]
        if (students.some(student => student.status === 'deactivated')) {
            return NextResponse.json(
                { success: false, error: '비활성화된 학생입니다. 선생님에게 문의해주세요.' },
                { status: 403 },
            )
        }

        const profileById = new Map(profiles.map(profile => [profile.id, profile]))
        const profileByName = profiles.find(profile => profile.name === name || profile.display_name === name) || null

        const matchedStudent =
            students.find(student => student.pin === pin) ||
            students.find(student => {
                const profile = student.auth_user_id ? profileById.get(student.auth_user_id) : null
                return profile && (profile.name === name || profile.display_name === name) && student.pin === pin
            }) ||
            null

        let sessionStudentId = matchedStudent?.auth_user_id || matchedStudent?.id || profileByName?.id || null

        if (!matchedStudent && profileByName) {
            const { data: progress, error: progressError } = await adminClient
                .from('study_progress')
                .select('completed_units')
                .eq('user_id', profileByName.id)
                .eq('course_id', PIN_COURSE)
                .maybeSingle()
            if (progressError) throw new Error(progressError.message)
            if (progress?.completed_units?.[0] === pin) {
                sessionStudentId = profileByName.id
            }
        }

        if (!sessionStudentId) {
            return NextResponse.json(
                { success: false, error: '학생 이름 또는 학부모 인증번호가 맞지 않습니다.' },
                { status: 401 },
            )
        }

        const allowed = matchedStudent
            ? await loadAllowedStudentsByParentPin(adminClient, pin, name)
            : { studentIds: sessionStudentId ? [sessionStudentId] : [], studentNames: getLinkedStudentNames(name) }

        const response = NextResponse.json({
            success: true,
            studentName: name,
            studentId: sessionStudentId,
            allowedStudents: allowed.studentNames,
        })
        setParentSessionCookie(response, createParentSessionToken({
            studentId: sessionStudentId,
            studentIds: allowed.studentIds,
            studentNames: allowed.studentNames,
            parentPin: pin,
            parentName: name,
        }))
        return response
    } catch (error) {
        return NextResponse.json(
            { success: false, error: error instanceof Error ? error.message : '학부모 인증 중 오류가 발생했습니다.' },
            { status: 500 },
        )
    }
}
