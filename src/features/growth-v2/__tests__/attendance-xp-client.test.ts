import { afterEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('@/lib/mission-tracker', () => ({ trackMission: mocks.track }));
vi.mock('@/lib/supabase', () => ({ createClient: () => { throw new Error('No direct table writes'); } }));
import { checkAttendance } from '@/lib/xp-client';

describe('login activity XP in fresh mode', () => {
    afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); mocks.track.mockReset(); });
    it('uses the server API and the Korean calendar date', async () => {
        vi.useFakeTimers(); vi.setSystemTime(new Date('2026-09-09T16:00:00Z'));
        const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ xp: 15, level: 1, delta: 15, duplicate: false, levelUp: false }) });
        vi.stubGlobal('fetch', fetcher);
        expect((await checkAttendance('fake-user')).alreadyChecked).toBe(false);
        expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ action: 'award', type: 'attendance', item_id: 'attendance:2026-09-10' });
        expect(mocks.track).toHaveBeenCalledWith('login');
    });
    it('preserves the server duplicate result without another local mission award', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ xp: 15, level: 1, delta: 0, duplicate: true, levelUp: false }) }));
        expect((await checkAttendance('fake-user')).alreadyChecked).toBe(true);
        expect(mocks.track).not.toHaveBeenCalled();
    });
    it('does not mark a failed request as attendance success', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));
        await expect(checkAttendance('fake-user')).rejects.toThrow('저장을 확인');
        expect(mocks.track).not.toHaveBeenCalled();
    });
    it('does not confirm an incomplete success response', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }));
        await expect(checkAttendance('fake-user')).rejects.toThrow('저장을 확인');
        expect(mocks.track).not.toHaveBeenCalled();
    });
});
