import { createRoot } from 'react-dom/client';
import ParentFeedbackPage from '../../src/app/parent/feedback/page';
import './screen.css';

// This isolated build never calls an API. The page's lookup is answered in memory.
const fake = {
    found: true, totalFeedbacks: 1, feedbacks: [{
        id: 'fake-mobile-only', date: '2026-09-08', status: '완료', studentName: '가짜학생',
        contentLearned: '가짜 학습 기록입니다. 반복문으로 캐릭터를 움직이는 방법을 연습했습니다.',
        homework: '가짜 과제입니다. 반복 횟수를 바꾸고 결과를 비교해보세요.',
        attitude: '가짜 수업 태도입니다. 스스로 실행해보고 질문했습니다.',
        understanding: '가짜 성취 기록입니다. 반복되는 동작을 찾아 설명할 수 있습니다.',
        notes: '휴대폰 화면 확인용이며 실제 학생의 수업 기록이 아닙니다.',
        files: [{ name: '가짜-수업-피드백-화면확인용.pdf', type: 'pdf', url: '/fake-parent-feedback.pdf', previewUrl: '/fake-parent-feedback.pdf' }],
    }],
};
window.fetch = async (input) => {
    if (typeof input === 'string' && input === '/api/parent/lookup?name=' + encodeURIComponent('가짜학생')) {
        return Response.json(fake);
    }
    throw new Error('Demo blocks all API requests');
};
localStorage.setItem('codingssok-isolated-demo-student', '가짜학생');
createRoot(document.getElementById('root')!).render(<>
    <aside className="demo-notice">휴대폰 확인용 · 모든 자료는 가짜입니다 · 저장되지 않습니다</aside>
    <header className="demo-header">코딩쏙 <span>학부모 피드백 시험</span></header>
    <main id="parent-portal-root"><ParentFeedbackPage /></main>
    <footer>확인 항목: 글자 크기 · 완료 표시 · 접기/펼치기 · PDF 새 탭<br />로그인과 실제 데이터 연결은 없는 시험 화면입니다.</footer>
</>);
