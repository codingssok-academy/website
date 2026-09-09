import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const sql = readFileSync('supabase/fresh-start/017_student_approval.sql', 'utf8');
test('both fresh functions enforce approved administrator identity', () => {
    assert.equal((sql.match(/if not public\.codingssok_is_admin\(\)/g) || []).length, 2);
    assert.equal((sql.match(/security definer set search_path = ''/g) || []).length, 2);
    assert.match(sql, /from public, anon/);
});
test('decision locks pending student and updates both records', () => {
    assert.match(sql, /p\.role = 'student' and p\.approval_status = 'pending'/);
    assert.match(sql, /s\.auth_user_id = p_user_id and s\.status = 'pending' for update/);
    assert.match(sql, /update public\.profiles set approval_status/);
    assert.match(sql, /update public\.students set status/);
    assert.match(sql, /if not found then/);
    assert.doesNotMatch(sql, /delete from|set role =/i);
});
