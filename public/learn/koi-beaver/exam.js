"use strict";

(() => {
  const tasks = window.BeaverTasks;
  const totalPoints = tasks.reduce((sum, task) => sum + task.points, 0);
  const key = "koi-practice-2020-middle-beaver-v1";
  const byId = id => document.getElementById(id);
  const main = byId("main");
  const dialog = byId("confirm-dialog");
  const copy = value => JSON.parse(JSON.stringify(value));
  const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  let storage;
  let record = null;
  let view = "home";
  let index = 0;
  let draft, ui = {};
  let dialogAction = null;
  let expiring = false;
  let submitting = false;

  try {
    storage = window.localStorage;
    const probe = key + "-probe";
    storage.setItem(probe, "1");
    storage.removeItem(probe);
  } catch { offlineStorage(); }
  function offlineStorage() {
    storage = null;
    byId("storage-note").hidden = false;
  }
  function latest() {
    if (!storage) return record;
    try {
      const saved = storage.getItem(key);
      if (!saved) return null;
      const value = JSON.parse(saved);
      if (value.version === 1 && typeof value.id === "string" && Number.isFinite(value.deadline) &&
          Array.isArray(value.submissions) && value.submissions.length === tasks.length &&
          value.submissions.every(s => s === null || (typeof s === "object" && s.answer !== undefined && Number.isFinite(s.time)))) return value;
    } catch { return record; }
    return null;
  }
  async function update(change) {
    const write = () => {
      const old = latest();
      const next = change(old);
      if (!next) return old;
      if (storage) {
        try { storage.setItem(key, JSON.stringify(next)); }
        catch { offlineStorage(); }
      }
      record = next;
      return next;
    };
    if (navigator.locks && window.isSecureContext && storage) return navigator.locks.request(key, write);
    return write();
  }
  function el(tag, text, css) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (css) node.className = css;
    return node;
  }
  function button(text, action, css) {
    const node = el("button", text, css);
    node.type = "button";
    node.addEventListener("click", action);
    return node;
  }
  function countSubmitted() { return record.submissions.filter(Boolean).length; }
  function clearView(next) {
    view = next;
    main.replaceChildren();
    const testing = next === "list" || next === "question";
    byId("list-button").hidden = !["question","review"].includes(next);
    byId("list-button").textContent = next === "review" ? "결과 목록" : "문제 목록";
    byId("end-button").hidden = !testing;
    byId("clock-wrap").hidden = !testing;
    if (testing) tick();
    window.scrollTo(0, 0);
    main.focus({preventScroll:true});
  }
  function confirmAction(title, text, yes, action, no = "계속 풀기") {
    if (dialog.open) dialog.close();
    byId("confirm-title").textContent = title;
    byId("confirm-text").textContent = text;
    byId("keep-button").textContent = no;
    byId("confirm-button").textContent = yes;
    dialogAction = action;
    dialog.showModal();
    byId("keep-button").focus();
  }
  byId("keep-button").onclick = () => dialog.close();
  byId("confirm-button").onclick = () => {
    const action = dialogAction;
    dialog.close();
    if (action) action();
  };
  function home() {
    clearView("home");
    main.innerHTML = '<p class="eyebrow">2020년 중등부 · 1차 1교시 유형 2</p><h1>비버챌린지 제출 연습</h1>' +
      '<p class="intro">기출문제의 점, 원판, 블록을 직접 움직여 답을 만드세요. 문제 아래의 <strong>제출</strong>을 누르면 그 순간의 답안이 이 브라우저에 저장됩니다.</p>' +
      '<section class="welcome" aria-label="연습 설정"><div><p class="numbers">8문제 · 80점</p><p class="quiet">인터랙티브 7문제와 숫자 입력 1문제</p></div><div class="actions"><label class="choice">제한 시간<select id="minutes"><option value="80">80분 (실제 1교시 길이)</option><option value="15">15분 (짧은 연습)</option></select></label><button type="button" class="primary" id="start">연습 시작</button></div></section>' +
      '<section class="steps"><h2>응시 순서</h2><ol><li>목록에서 풀고 싶은 문제 제목을 누르세요.</li><li>답을 만들고 <strong>제출</strong>을 누르세요. 풀던 중간 상태도 제출할 수 있습니다.</li><li>목록에서 <strong>제출 완료</strong>를 확인하세요. 제한 시간 안에는 답을 바꿔 다시 제출할 수 있습니다.</li></ol><p class="quiet">연습을 마치면 마지막으로 제출한 답안으로 채점합니다. 새로고침하면 제출한 답안과 남은 시간이 복원됩니다.</p></section>';
    byId("start").onclick = async () => {
      const minutes = Number(byId("minutes").value);
      byId("start").disabled = true;
      record = await update(old => {
        const now = Date.now();
        if (old && !old.finished && old.deadline > now) return null;
        return {version:1, id:now+"-"+Math.random().toString(36).slice(2), started:now, deadline:now+minutes*60000,
          finished:0, submissions:tasks.map(() => null)};
      });
      list();
    };
  }
  function statusBadge(saved) {
    return el("span", saved ? "제출 완료" : "미제출", "badge" + (saved ? " saved" : ""));
  }
  function correct(i) {
    const s = record.submissions[i];
    return s !== null && tasks[i].correct(s.answer);
  }
  function table(finished) {
    const grid = el("table", undefined, "list-grid");
    const head = grid.createTHead().insertRow();
    for (const name of ["번호","문제","배점",finished ? "복습 결과" : "현황"]) head.append(el("th",name));
    const body = grid.createTBody();
    tasks.forEach((task, i) => {
      const row = body.insertRow();
      row.insertCell().textContent = i+1;
      row.insertCell().append(button(task.title, () => openQuestion(i, finished), "name-button"));
      row.insertCell().textContent = task.points + "점";
      const status = row.insertCell();
      if (finished) status.textContent = !record.submissions[i] ? "미제출 · 0점" : correct(i) ? "정답 · "+task.points+"점" : "오답 · 0점";
      else status.append(statusBadge(record.submissions[i]));
    });
    return grid;
  }
  function list() {
    if (!record) { home(); return; }
    if (record.finished) { results(); return; }
    clearView("list");
    main.append(el("p", "2020년 중등부 · 1차 1교시 유형 2", "eyebrow"));
    const heading = el("div", undefined, "subhead");
    heading.append(el("h1","문제 목록"), el("p", "제출 완료 " + countSubmitted() + " / " + tasks.length, "quiet"));
    main.append(heading, table(false));
  }
  function baseline() { return record.submissions[index]?.answer ?? tasks[index].start(); }
  function dirty() { return view === "question" && !equal(draft, baseline()); }
  function leave(action) {
    if (submitting) return;
    if (dirty()) {
      confirmAction("현재 변경을 제출할까요?", "이동하면 방금 바꾼 내용은 사라지고 마지막으로 제출한 답안이 남습니다. 계속 풀기를 누르면 제출 버튼으로 돌아갑니다.", "제출 없이 이동", action);
    } else action();
  }
  function openQuestion(i, review = false) {
    if (i < 0 || i >= tasks.length || !record) return;
    if (record.finished && !review) { results(); return; }
    index = i;
    ui = {};
    draft = copy(baseline());
    clearView(review ? "review" : "question");
    const task = tasks[index];
    const panel = el("div", undefined, "problem-heading");
    const meta = el("div", undefined, "meta");
    meta.append(el("span", "유형 2 · "+(i+1)+"번"), el("span",undefined,"status-host"));
    panel.append(meta, el("h1",task.title), el("p", (task.kind || "인터랙티브") + " · 배점 " + task.points + "점", "quiet"));
    const statement = el("div",undefined,"statement");
    statement.innerHTML = task.statement;
    const board = el("div", undefined, "board");
    board.id = "board";
    main.append(panel, statement, board);
    if (review) {
      board.inert = true;
      board.classList.add("board-frozen");
      const info = el("div",undefined,"review-msg");
      info.append(el("strong",record.submissions[i] ? "마지막으로 제출한 답안" : "미제출 · 초기 화면"), el("p",task.solution));
      main.append(info);
    } else {
      const bar = el("div", undefined, "answer-bar");
      const note = el("p",undefined,"save-note");
      note.id = "save-note";
      note.setAttribute("role", "status");
      const actions = el("div", undefined, "actions");
      const submit = button("제출", submitAnswer, "primary");
      submit.id = "submit";
      actions.append(submit);
      bar.append(note,actions);
      main.append(bar);
    }
    const pager = el("nav",undefined,"pager");
    pager.setAttribute("aria-label","문제 이동");
    const prev = button("이전 문제", () => leave(() => openQuestion(i-1,review)));
    prev.disabled = i === 0;
    const next = i+1 < tasks.length ? button("다음 문제", () => leave(() => openQuestion(i+1,review))) :
      button(review ? "결과 목록" : "문제 목록", () => leave(review ? results : list));
    pager.append(prev,next);
    main.append(pager);
    renderBoard();
    status();
  }
  function canEdit() {
    if (view !== "question" || record?.finished || submitting) return false;
    if (Date.now() >= record.deadline) { expire(); return false; }
    return true;
  }
  function renderBoard() {
    const board = byId("board");
    if (!board) return;
    const focusKey = board.contains(document.activeElement) ? document.activeElement.dataset.focus : null;
    const scroll = board.querySelector(".scroll-x,.field-scroll");
    const left = scroll?.scrollLeft || 0;
    board.replaceChildren();
    tasks[index].render(board, {
      answer:draft, ui, review:view === "review",
      set(answer, retainInput = false) {
        if (!canEdit()) return;
        draft = answer;
        ui = {};
        if (!retainInput) renderBoard();
        status();
      },
      select(value) {
        if (!canEdit()) return;
        ui = {selected:value};
        renderBoard();
      },
      message(text) {
        if (!canEdit()) return;
        ui.note = text;
        renderBoard();
      },
      reset() {
        if (!canEdit()) return;
        const initial = tasks[index].start();
        if (equal(draft, initial)) { ui = {}; renderBoard(); return; }
        confirmAction("이 문제를 처음부터 풀까요?", "작업 화면을 초기 배치로 되돌립니다. 제출해 둔 답안은 다시 제출할 때 바뀝니다.", "다시 하기", () => {
          if (!canEdit()) return;
          draft = initial; ui = {}; renderBoard(); status();
        });
      }
    });
    const newScroll = board.querySelector(".scroll-x,.field-scroll");
    if (newScroll) newScroll.scrollLeft = left;
    if (focusKey) Array.from(board.querySelectorAll("[data-focus]")).find(item => item.dataset.focus === focusKey)?.focus({preventScroll:true});
  }
  function status(message) {
    const slot = main.querySelector(".status-host");
    if (!slot) return;
    const saved = record.submissions[index];
    slot.replaceChildren(statusBadge(saved));
    const note = byId("save-note");
    if (!note) return;
    const edited = dirty();
    note.classList.toggle("pending", edited);
    if (message) note.textContent = message;
    else if (edited) note.textContent = saved ? "제출 이후 변경한 내용이 있습니다. 반영하려면 다시 제출하세요." : "답안을 바꾸었습니다. 제출 버튼을 눌러 저장하세요.";
    else if (saved) note.textContent = "마지막 제출 " + new Date(saved.time).toLocaleTimeString("ko-KR");
    else note.textContent = "";
  }
  async function submitAnswer() {
    if (!canEdit()) return;
    const i = index, id = record.id, answer = copy(draft);
    if (tasks[i].validForSubmit && !tasks[i].validForSubmit(answer)) {
      status("숫자로 답을 입력한 다음 제출하세요.");
      byId("board").querySelector("input")?.focus();
      return;
    }
    submitting = true;
    byId("submit").disabled = true;
    try {
      record = await update(old => {
        const now = Date.now();
        if (!old || old.id !== id || old.finished) return null;
        if (now >= old.deadline) return {...old, finished:old.deadline};
        const submissions = old.submissions.slice();
        submissions[i] = {answer,time:now};
        return {...old, submissions};
      });
      if (!record || record.id !== id) { initialPage(); return; }
      if (record.finished) { results(); return; }
      status("제출 완료. 지금 보이는 답안을 저장했습니다.");
    } finally {
      submitting = false;
      if (byId("submit")) byId("submit").disabled = false;
    }
  }
  async function finish(timed = false) {
    if (!record) return;
    const id = record.id;
    record = await update(old => {
      if (!old || old.id !== id || old.finished) return null;
      return {...old, finished:timed ? old.deadline : Math.min(Date.now(),old.deadline)};
    });
    if (dialog.open) dialog.close();
    initialPage();
  }
  async function expire() {
    if (expiring || !record || record.finished) return;
    expiring = true;
    try { await finish(true); } finally { expiring = false; }
  }
  function tick() {
    if (!record || record.finished || (view !== "list" && view !== "question")) return;
    const remaining = Math.max(0, Math.ceil((record.deadline-Date.now())/1000));
    const pad = n => String(n).padStart(2,"0");
    byId("clock").textContent = [Math.floor(remaining/3600), Math.floor(remaining/60)%60, remaining%60].map(pad).join(":");
    byId("clock-wrap").classList.toggle("soon", remaining <= 300);
    if (remaining === 0) expire();
  }
  function results() {
    clearView("result");
    const score = tasks.reduce((sum,t,i) => sum + (correct(i) ? t.points : 0),0);
    main.append(el("p",record.finished === record.deadline ? "제한 시간 종료" : "연습 종료","eyebrow"));
    const head = el("div",undefined,"subhead");
    head.append(el("h1","제출 결과"),el("p",score+" / "+totalPoints+"점","result-score"));
    main.append(head,el("p","제출 "+countSubmitted()+"문제 · 미제출 "+(tasks.length-countSubmitted())+"문제. 문제 제목을 누르면 마지막 제출과 풀이를 볼 수 있습니다.","intro"),table(true));
    const actions = el("div",undefined,"answer-bar");
    actions.append(button("새 연습 준비",home));
    main.append(actions);
  }
  function initialPage() {
    if (!record) home();
    else if (record.finished) results();
    else if (Date.now() >= record.deadline) expire();
    else list();
  }
  byId("list-button").onclick = () => leave(view === "review" ? results : list);
  byId("end-button").onclick = () => {
    if (submitting || !record) return;
    confirmAction("연습을 마칠까요?", "제출 완료 "+countSubmitted()+"문제, 미제출 "+(tasks.length-countSubmitted())+"문제입니다. 마지막으로 제출한 답안으로 채점합니다. 미제출 문항은 0점입니다.", "종료하고 채점", () => finish(false));
  };
  window.addEventListener("storage", event => {
    if (event.key !== key && event.key !== null) return;
    const previous = record, wasDirty = dirty();
    record = latest();
    if (!record || !previous || previous.id !== record.id || record.finished) {
      if (dialog.open) dialog.close();
      initialPage();
    } else if (view === "question") {
      if (!wasDirty) { draft = copy(baseline()); ui = {}; renderBoard(); }
      status();
    } else if (view === "list") list();
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });
  window.addEventListener("focus", tick);
  record = latest();
  initialPage();
  window.setInterval(tick, 500);
})();
