"use strict";

window.BeaverTasks = (() => {
  const make = (tag, css, value) => {
    const item = document.createElement(tag);
    if (css) item.className = css;
    if (value !== undefined) item.textContent = value;
    return item;
  };
  function button(label, action, css, key) {
    const item = make("button", css, label);
    item.type = "button";
    if (key !== undefined) item.dataset.focus = key;
    item.addEventListener("click", action);
    return item;
  }
  function pressed(item, value) {
    item.setAttribute("aria-pressed", String(value));
    return item;
  }
  function dragSource(item, value) {
    item.draggable = true;
    item.addEventListener("dragstart", event => {
      event.dataTransfer.setData("text/plain", value);
      event.dataTransfer.effectAllowed = "move";
    });
  }
  function dropTarget(item, action) {
    item.addEventListener("dragover", event => event.preventDefault());
    item.addEventListener("drop", event => {
      event.preventDefault();
      action(event.dataTransfer.getData("text/plain"));
    });
  }
  function toolbar(root, text, ctx, canReset = true) {
    const row = make("div", "tools");
    row.append(make("strong", "", text));
    if (canReset && !ctx.review) row.append(button("다시 하기", ctx.reset, "compact", "reset"));
    root.append(row);
  }
  function hint(root, value) {
    const note = make("p", "help", value);
    note.setAttribute("aria-live", "polite");
    root.append(note);
  }
  const startingDots = [1, 9, 15, 17, 34, 48];
  const letters = "ABCDEF";
  function dotDistance(values) {
    return values.reduce((sum, current, i) => sum + Math.abs(current - startingDots[i]), 0);
  }
  function evenSpacing(values) {
    const ordered = [0, ...values].sort((a, b) => a - b);
    return ordered[1] > 0 && ordered.slice(1).every((n, i) => n - ordered[i] === ordered[1]);
  }
  function dots(root, ctx) {
    const values = ctx.answer;
    const active = ctx.ui.selected;
    toolbar(root, "현재 이동 거리 " + dotDistance(values), ctx);
    const status = evenSpacing(values) ? "모든 점의 간격이 같습니다. " : "";
    hint(root, status + (Number.isInteger(active) ? letters[active] + "를 놓을 눈금을 선택하세요." : "옮길 점을 선택한 뒤 아래 수직선의 눈금을 누르세요."));
    const chips = make("div", "chips");
    values.forEach((v, i) => {
      chips.append(pressed(button(letters[i] + " · " + v, () => ctx.select(i), "", "dot" + i), active === i));
    });
    const viewport = make("div", "scroll-x");
    const line = make("div", "ruler");
    for (let n = 0; n <= 50; n++) {
      const onTick = values.map((v, i) => v === n ? letters[i] : "").join("");
      const tick = button("", () => {
        if (n === 0) return;
        if (Number.isInteger(active)) {
          const next = values.slice();
          next[active] = n;
          ctx.set(next);
        } else if (onTick) ctx.select(letters.indexOf(onTick[0]));
      }, "", "tick" + n);
      tick.disabled = n === 0;
      tick.setAttribute("aria-label", "눈금 " + n + (onTick ? ", 점 " + onTick : ""));
      tick.append(make("span", "", n === 0 ? "●" : (onTick || "│")), make("small", "", n));
      line.append(tick);
    }
    viewport.append(line);
    root.append(chips, viewport);
  }

  const friends = "ABCDEFGH";
  function validSeats(arr) {
    if (new Set(arr).size !== 8 || !arr.every(v => v && friends.includes(v)) || arr[0] !== "A") return false;
    const at = who => arr.indexOf(who);
    const gap = (a, b) => Math.min(Math.abs(at(a) - at(b)), 8 - Math.abs(at(a) - at(b)));
    return gap("A", "D") === 4 && gap("H", "G") === 1 && gap("H", "E") === 1 &&
      gap("F", "A") !== 1 && gap("F", "D") !== 1 && gap("G", "C") === 2 &&
      at("E") === (at("D") + 1) % 8;
  }
  function seats(root, ctx) {
    const arr = ctx.answer;
    toolbar(root, "배치한 친구 " + arr.filter(Boolean).length + " / 8", ctx);
    hint(root, ctx.ui.selected ? ctx.ui.selected + "가 앉을 빈 의자를 선택하세요." : "아래 친구를 빈 의자로 드래그하세요. 친구와 의자를 차례로 눌러도 됩니다.");
    const ring = make("div", "seat-ring");
    function assign(person, seat) {
      if (!person || person.length !== 1 || !"BCDEFGH".includes(person) || seat === 0 || arr[seat]) return;
      const next = arr.map(v => v === person ? "" : v);
      next[seat] = person;
      ctx.set(next);
    }
    arr.forEach((person, i) => {
      const target = button(person || "·", () => {
        if (i === 0) return;
        if (!person) assign(ctx.ui.selected, i);
        else ctx.set(arr.map((v, k) => k === i ? "" : v));
      }, "seat" + (i === 0 ? " fixed" : ""), "seat" + i);
      target.style.left = (50 + 38 * Math.sin(Math.PI * i / 4)) + "%";
      target.style.top = (50 - 38 * Math.cos(Math.PI * i / 4)) + "%";
      target.setAttribute("aria-label", (i + 1) + "번 의자, " + (person || "빈자리"));
      target.disabled = i === 0;
      if (person && i) dragSource(target, person);
      if (i) dropTarget(target, p => assign(p, i));
      ring.append(target);
    });
    const bench = make("div", "chips");
    for (const person of friends.slice(1)) {
      if (arr.includes(person)) continue;
      const chip = pressed(button(person, () => ctx.select(person), "token", "friend" + person), ctx.ui.selected === person);
      dragSource(chip, person);
      bench.append(chip);
    }
    root.append(ring, bench);
  }

  const crops = [3,5,6,7,8,9,11,12,16,17,18,20,21,22,23,25,27,28,30];
  function protectedBed(centers, n) {
    return centers.some(c => Math.abs(c - n) <= 2);
  }
  function field(root, ctx) {
    const centers = ctx.answer;
    toolbar(root, "설치한 바람막이 " + centers.length + "개", ctx);
    hint(root, "파란 이랑에 채소가 있습니다. 덮을 다섯 칸의 가운데를 누르세요. 선택한 가운데를 다시 누르면 걷어냅니다.");
    const viewport = make("div", "field-scroll");
    const stage = make("div", "field");
    const awnings = make("div", "awnings");
    centers.forEach((c, i) => {
      const span = make("span", "awning");
      span.style.left = ((c - 3) / 32 * 100) + "%";
      span.style.width = (5 / 32 * 100) + "%";
      span.style.bottom = (.15 + .38 * (i % 3)) + "rem";
      awnings.append(span);
    });
    const row = make("div", "beds");
    for (let n = 1; n <= 32; n++) {
      const isCrop = crops.includes(n), isCenter = centers.includes(n);
      const classes = ["bed", isCrop && "crop", isCenter && "center", protectedBed(centers,n) && "covered"].filter(Boolean).join(" ");
      const btn = pressed(button("", () => {
        ctx.set(isCenter ? centers.filter(x => x !== n) : [...centers, n].sort((a,b) => a-b));
      }, classes, "bed" + n), isCenter);
      btn.disabled = n < 3 || n > 30;
      btn.setAttribute("aria-label", n + "번 이랑, " + (isCrop ? "채소 있음" : "빈 이랑") + (isCenter ? ", 바람막이 중심" : ""));
      btn.append(make("span","ridge"),make("span","",n));
      row.append(btn);
    }
    stage.append(awnings, row);
    viewport.append(stage);
    root.append(viewport);
  }

  function warehouse(root, ctx) {
    const table = make("table", "mini-table");
    table.setAttribute("aria-label", "고객별 창고 배정 예시");
    const rows = [["고객", "1번", "5번", "6번", "7번"], ["기존 창고",1,5,1,2], ["새 창고",1,5,6,1]];
    for (const [index, row] of rows.entries()) {
      const tr = make("tr");
      row.forEach((v, col) => tr.append(make(index === 0 || col === 0 ? "th" : "td", "", v)));
      table.append(tr);
    }
    const label = make("label", "input-answer", "답안");
    const input = make("input");
    input.type = "text";
    input.inputMode = "numeric";
    input.autocomplete = "off";
    input.maxLength = 24;
    input.placeholder = "고객 수를 숫자로 입력하세요";
    input.value = ctx.answer;
    input.dataset.focus = "answer";
    input.addEventListener("input", () => ctx.set(input.value, true));
    label.append(input);
    root.append(table, label);
  }

  const targetPegs = [[5,1],[3],[4,2]];
  function discs(root, ctx) {
    function transfer(from, to) {
      if (!Number.isInteger(from) || from < 0 || from > 2 || from === to) return;
      const disk = ctx.answer[from].at(-1);
      if (!disk) return;
      if ((ctx.answer[to].at(-1) ?? 6) < disk) {
        ctx.message("작은 원판 위에는 더 큰 원판을 놓을 수 없습니다.");
        return;
      }
      const next = ctx.answer.map(stack => stack.slice());
      next[from].pop();
      next[to].push(disk);
      ctx.set(next);
    }
    function drawRow(stacks, playable) {
      const row = make("div", "peg-row" + (playable ? "" : " goal-pegs"));
      stacks.forEach((stack, i) => {
        const peg = playable ? pressed(button("", () => {
          if (Number.isInteger(ctx.ui.selected) && ctx.ui.selected !== i) transfer(ctx.ui.selected, i);
          else ctx.select(ctx.ui.selected === i || !stack.length ? null : i);
        }, "peg", "peg" + i), ctx.ui.selected === i) : make("div", "peg");
        const name = (i+1) + "번 막대";
        peg.setAttribute("aria-label", name + ", 아래부터 " + (stack.join(", ") || "비어 있음"));
        peg.append(make("b", "", name));
        stack.forEach((d, height) => {
          const disc = make("span", "disc", d);
          disc.style.width = (16 + d * 12) + "%";
          disc.style.bottom = (1.7 + height * .85) + "rem";
          disc.style.background = ["","#ffc6bd","#ffa69d","#f68176","#df6258","#c95049"][d];
          peg.append(disc);
        });
        if (playable) {
          if (stack.length) dragSource(peg, "peg-" + i);
          dropTarget(peg, key => { if (/^peg-[012]$/.test(key)) transfer(Number(key.slice(-1)), i); });
        }
        row.append(peg);
      });
      return row;
    }
    root.append(make("h3","","목표 배치"),drawRow(targetPegs,false));
    toolbar(root,"현재 배치",ctx);
    hint(root, ctx.ui.note || "맨 위 원판을 다른 막대로 드래그하거나 출발 막대와 도착 막대를 차례로 누르세요. 숫자가 클수록 큰 원판입니다.");
    root.append(drawRow(ctx.answer,true));
  }

  const gifts = [9,3,5,7,5,8, 1,4,4,7,9,4, 9,1,8,6,2,1, 8,4,1,4,3,7, 5,4,5,3,7,3, 8,2,5,3,9,5];
  function giftPaths(moves) {
    const paths = [[0],[5]];
    moves.forEach((cell, i) => paths[i % 2].push(cell));
    return paths;
  }
  function giftScore(path) { return path.reduce((sum, c) => sum + gifts[c], 0); }
  function nextCells(paths, actor) {
    const current = paths[actor];
    const last = current.at(-1), col = last % 6;
    const options = [];
    if (actor === 0 && col < 5) options.push(last + 1);
    if (actor === 1 && col > 0) options.push(last - 1);
    if (last < 30) options.push(last + 6);
    const other = paths[1-actor];
    const alreadyCrossed = current.some(v => other.includes(v));
    return options.filter(v => !alreadyCrossed || !other.includes(v));
  }
  function giftBoard(root, ctx) {
    const moves = ctx.answer, paths = giftPaths(moves), actor = moves.length % 2;
    const scores = paths.map(giftScore);
    toolbar(root, "모은 선물 " + (scores[0]+scores[1]) + "  (A " + scores[0] + ", B " + scores[1] + ")", ctx);
    const options = moves.length === 20 ? [] : nextCells(paths, actor);
    let prompt = "A와 B가 모두 도착했습니다. 현재 경로를 제출할 수 있습니다.";
    if (moves.length < 20) prompt = options.length ? ("AB"[actor] + "가 갈 초록 테두리 칸을 누르세요.") : "한 칸만 겹치는 조건으로 더 갈 곳이 없습니다. 한 수를 되돌려 보세요.";
    hint(root, prompt);
    const grid = make("div", "grid-board");
    gifts.forEach((amount, cell) => {
      const a = paths[0].includes(cell), b = paths[1].includes(cell);
      const next = options.includes(cell);
      const css = ["grid-cell",a && "a",b && "b",a && b && "both",next && "next"].filter(Boolean).join(" ");
      const btn = button(amount, () => ctx.set([...moves,cell]), css, "cell"+cell);
      btn.disabled = !next;
      const here = ["A","B"].filter((v,i) => paths[i].at(-1) === cell).join("·");
      if (here) btn.append(make("small", "", here));
      btn.setAttribute("aria-label", (Math.floor(cell/6)+1) + "행 " + (cell%6+1) + "열, 선물 " + amount + (next ? ", 이동 가능" : ""));
      grid.append(btn);
    });
    root.append(grid);
    if (moves.length && !ctx.review) root.append(button("한 수 되돌리기", () => ctx.set(moves.slice(0,-1)), "compact", "undo"));
  }

  const blocks = [9,4,6,8,4,7,3,4,1,6];
  function places(moves) {
    const left = [], right = [];
    for (let i = 0; i < moves.length; i++) {
      if (moves[i] === "L") left.unshift(blocks[i]);
      else right.push(blocks[i]);
    }
    return [left, right];
  }
  function blockBoard(root, ctx) {
    const moves = ctx.answer;
    const [left, right] = places(moves);
    toolbar(root, "바닥에 놓은 수 " + ([...left, ...right].join("") || "없음"), ctx);
    const stage = make("div","block-board");
    function tiles(digits, css) {
      const holder = make("div",css);
      digits.forEach(n => holder.append(make("span","tile",n)));
      return holder;
    }
    stage.append(tiles(left, "lands left"), tiles(blocks.slice(moves.length), "block-stack"), tiles(right, "lands"));
    root.append(stage);
    if (moves.length < blocks.length && !ctx.review) {
      const row = make("div","chips");
      row.append(button("왼쪽에 놓기", () => ctx.set(moves+"L"), "", "left"), button("오른쪽에 놓기", () => ctx.set(moves+"R"), "", "right"));
      root.append(row);
    }
  }

  const secret = [4,3,7,1,9,8,5,6,10,2,11];
  function difference(arr) {
    return arr.reduce((sum,v,i) => sum + Math.abs(v - secret[i]), 0);
  }
  function swapBoard(root, ctx) {
    const values = ctx.answer;
    toolbar(root, "현재 차이의 합 " + difference(values), ctx);
    hint(root, difference(values) === 0 ? "차이가 0인 배열을 만들었습니다. 답안을 제출하세요." : "서로 바꿀 두 칸을 차례로 누르세요.");
    const row = make("div","sequence");
    values.forEach((v, i) => row.append(pressed(button(v, () => {
      const first = ctx.ui.selected;
      if (!Number.isInteger(first)) { ctx.select(i); return; }
      if (first === i) { ctx.select(null); return; }
      const next = values.slice();
      [next[first], next[i]] = [next[i], next[first]];
      ctx.set(next);
    }, "", "swap"+i), i === ctx.ui.selected)));
    root.append(row);
  }

  return [
    {title:"점 사이의 간격", points:9, start:() => startingDots.slice(), render:dots,
      statement:"<p>수직선 위에 점 7개가 있습니다. 0에 있는 검은 점은 고정되어 있습니다. A부터 F까지를 1~50 사이 정수 눈금으로 옮겨 이웃한 모든 점의 간격을 같게 만드세요.</p><p>각 점의 처음 위치와 마지막 위치 사이의 거리를 더한 값이 가장 작아야 합니다.</p>",
      correct:a => evenSpacing(a) && dotDistance(a) === 34,
      solution:"점들을 0, 6, 12, 18, 24, 30, 36에 놓으면 이동 거리 합이 34입니다. 가능한 간격 1~8을 하나씩 비교해 보면 34가 가장 작습니다."},
    {title:"둥근 식탁의 여덟 친구", points:9, start:() => ["A","","","","","","",""], render:seats,
      statement:"<p>여덟 친구가 모두 식탁의 중심을 바라보고 앉습니다. A는 맨 위에 앉아 있습니다. 다음 조건을 모두 만족하도록 나머지 일곱 친구를 배치하세요.</p><ul><li>A와 D는 마주 봅니다.</li><li>H의 양옆에는 G와 E가 앉습니다.</li><li>F는 A, D 어느 쪽과도 이웃하지 않습니다.</li><li>G와 C 사이에는 한 명이 앉습니다.</li><li>E는 D가 바라보는 방향을 기준으로 D의 바로 왼쪽에 앉습니다.</li></ul><p>의자에 놓은 친구를 다시 누르면 자리에서 일어납니다.</p>",
      correct:validSeats, solution:"A에서 시계 방향으로 A, C, F, B, D, E, H, G입니다. D는 중심을 바라보므로 D의 왼쪽은 그림에서도 왼쪽입니다."},
    {title:"채소밭 바람막이", points:9, start:() => [], render:field,
      statement:"<p>파란 이랑의 채소를 바람에서 지켜주세요. 바람막이를 하나 설치하면 가운데 이랑과 양옆 두 칸씩, 연속한 다섯 이랑이 덮입니다.</p><p>파란 이랑을 모두 덮으면서 바람막이의 수를 가장 적게 만드세요.</p>",
      correct:a => a.length === 5 && crops.every(n => protectedBed(a,n)),
      solution:"5개로 모든 채소를 덮을 수 있습니다. 예를 들어 5, 10, 18, 23, 28번 이랑을 중심으로 고르면 됩니다. 다른 배치도 5개로 모두 덮으면 정답입니다."},
    {title:"창고를 바꾸지 않는 고객", points:10, kind:"주관식", start:() => "", render:warehouse,
      statement:"<p>고객 64명을 번호 순서대로 1~5번 창고에 한 명씩 돌아가며 배정했습니다. 이제 같은 방법으로 1~6번 창고를 사용합니다.</p><p>예를 들어 1번 고객은 두 번 모두 1번 창고이고, 6번 고객은 1번에서 6번 창고로 옮깁니다. 창고가 그대로인 고객은 모두 몇 명인가요?</p>",
      validForSubmit:a => /^\d+$/.test(a.trim()), correct:a => /^\d+$/.test(a.trim()) && Number(a) === 14,
      solution:"1~30번에서 1~5번의 다섯 명이 그대로입니다. 31~60번에서도 다섯 명, 61~64번에서는 네 명이므로 14명입니다."},
    {title:"세 막대의 원판", points:10, start:() => [[3],[5,2],[4,1]], render:discs,
      statement:"<p>아래 목표와 똑같이 다섯 원판을 배치하세요. 한 번에 한 막대의 맨 위 원판 하나만 옮길 수 있습니다. 큰 원판은 작은 원판 위에 올릴 수 없습니다.</p><p>옮기는 횟수는 자유입니다. 완성했다고 생각하면 현재 모양을 제출하세요.</p>",
      correct:a => JSON.stringify(a) === JSON.stringify(targetPegs),
      solution:"바닥부터 1번 막대는 5·1, 2번 막대는 3, 3번 막대는 4·2입니다. 옮긴 횟수는 채점에 영향을 주지 않습니다."},
    {title:"두 친구의 선물 길", points:11, start:() => [], render:giftBoard,
      statement:"<p>A는 왼쪽 위에서 오른쪽 아래까지 오른쪽이나 아래로, B는 오른쪽 위에서 왼쪽 아래까지 왼쪽이나 아래로 걷습니다. 각 칸에는 표시된 값의 선물이 두 개씩 있어 둘 다 그 칸에 오면 각자 하나씩 받습니다.</p><p>두 길에서 함께 밟은 칸은 최대 한 칸입니다. 두 사람의 선물 값 합계가 가장 큰 두 길을 만드세요. 화면에서 A와 B의 다음 칸을 번갈아 선택합니다.</p>",
      correct:a => {
        if (a.length !== 20) return false;
        const [first, second] = giftPaths(a);
        return first.at(-1) === 35 && second.at(-1) === 30 && first.filter(n => second.includes(n)).length <= 1 && giftScore(first)+giftScore(second) === 137;
      },
      solution:"두 사람이 모두 도착하고 두 길이 한 칸 이하에서 겹칠 때 가능한 최대 합은 137입니다. 한 가지 예는 A가 65, B가 72를 모으는 길입니다."},
    {title:"숫자 블록 쌓기", points:11, start:() => "", render:blockBoard,
      statement:"<p>책상 위의 블록을 맨 위부터 하나씩 내립니다. 왼쪽을 고르면 지금까지 놓은 수의 맨 앞에, 오른쪽을 고르면 맨 뒤에 붙습니다.</p><p>예를 들어 바닥의 수가 73일 때 1을 왼쪽에 놓으면 173이 됩니다. 열 개의 블록을 모두 사용해 가장 작은 수를 만드세요.</p>",
      correct:a => a.length === 10 && places(a).flat().join("") === "1344968746",
      solution:"가장 작은 수는 1344968746입니다. 블록을 놓는 순서가 달라도 최종 숫자가 같으면 정답입니다."},
    {title:"숨은 수열 맞히기", points:11, start:() => [4,11,6,5,3,7,10,8,9,2,1], render:swapBoard,
      statement:"<p>1부터 11까지를 한 번씩 쓴 숨은 수열이 있습니다. 두 칸을 골라 숫자를 맞바꿀 때마다, 각 칸에서 숨은 수와 내 수가 얼마나 떨어져 있는지를 모두 더한 값을 보여줍니다.</p><p>예를 들어 숨은 수가 7이고 내 수가 4인 한 칸은 3을 더합니다. 교환 횟수는 자유입니다. 차이의 합을 0으로 만들고 제출하세요. 다시 시작해도 숨은 수열은 그대로입니다.</p>",
      correct:a => difference(a) === 0, solution:"숨은 수열은 4, 3, 7, 1, 9, 8, 5, 6, 10, 2, 11입니다. 모든 칸의 차이가 0이어야 합이 0이 됩니다."}
  ];
})();
