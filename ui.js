// 사람이 주인공인 화면. app.js의 그리기 함수만 바꾸고 로직은 그대로 씀
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const who = id => S.players.find(p => p.id === id) || { name:'?', level:'?', gender:'' };
const sexCls = p => p.gender === '여' ? 'f' : 'm';
const _svg = {};
/** Lucide 아이콘을 바로 그림. 목록을 다시 그릴 때 깜빡이지 않음 */
const icon = n => _svg[n] ||= (() => {
    const el = lucide.createElement(lucide.icons[n.replace(/(^|-)(\w)/g, (m, a, c) => c.toUpperCase())]);
    el.classList.add('lucide');
    el.setAttribute('aria-hidden', 'true');
    return el.outerHTML;
})();
// Lucide의 shuttlecock. 앱이 쓰는 0.454.0에는 아직 없어 선 모양을 옮겨 둠
const COCK = '<svg class="ck" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 18-6-6-2.796 2.796a1 1 0 0 0 6 6z"/><path d="m19 10 2.316.772a1 1 0 0 1 .684.949v2.535a1 1 0 0 1-.713.958L12 18"/><path d="m3.204 14.796 6 6"/><path d="m6 12 2.786-9.287A1 1 0 0 1 9.744 2h2.535a1 1 0 0 1 .949.684L14 5"/><path d="m8 14 6-9h4a1 1 0 0 1 1 1v4l-9 6"/></svg>';
const openSheetUI = id => $('#' + id).classList.add('show');
const inQueue = id => S.queue.some(g => g.teamA.includes(id) || g.teamB.includes(id));
const isReady = g => [...g.teamA, ...g.teamB].every(id => who(id).status === 'waiting');
/** 휴식 · 늦참인 사람이 끼어 있어 그대로는 시작할 수 없는 게임 */
const isStuck = g => [...g.teamA, ...g.teamB].some(id => !['waiting', 'playing'].includes(who(id).status));
const long = p => p.name.length > 4 ? ' long' : '';
const badge = p => `<i class="av ${sexCls(p)}">${esc(p.level)}</i>`;
/** 색 이름. 3:1은 기록과 같이 '혼합' */
const typeOf = k => k.includes('3') ? '혼합' : k;

/** 급수 · 이름 아래 한 줄에 보여 줄 지난 게임 수. 아래쪽 좁은 줄(대기열 · 게임중)은 적게 */
const PAST_MAX = 10, PAST_NARROW = 6;
const showPast = (id, i) => showPlayerGames(who(id).name, i);
/** 급수 · 이름 아래 지난 게임. 기존 앱처럼 최근 게임이 맨 앞이고, 누르면 그 게임의 상대가 보임. 한 줄을 넘으면 남은 수를 적고 인원 창에서 모두 보여줌 */
const pastTags = (p, types, max = PAST_MAX) => {
    const n = types.length > max ? max - 1 : types.length;
    return n ? `<div class="tags">${types.slice(0, n).map((t, i) => `<button data-t="${t}" onclick="showPast('${p.id}',${i})" aria-label="${esc(p.name)} ${i ? `${i + 1}번째 전` : '바로 전'} 게임 ${t}, 상대 보기">${t}</button>`).join('')}${types.length > n ? `<button onclick="openPerson('${p.id}')" aria-label="${esc(p.name)} 지난 게임 모두 보기">+${types.length - n}</button>` : ''}</div>` : '';
};

/** 코트 · 다음 게임에 들어가는 한 팀. 코트에서는 누르면 그 사람의 기록, 대기열(g)에서는 누르면 다른 사람으로 바꾸기 */
const side = (ids, g) => `<div class="side">${ids.map(id => {
    const p = who(id), owes = shuttleMode() && !p.shuttle, label = [g && '바꾸기', owes && '셔틀콕 미제출'].filter(Boolean).join(', ');
    return `<button class="pl${long(p)}${p.status === 'playing' ? ' busy' : ''}${g && _swap?.out === id ? ' out' : ''}${g && _swapped === id ? ' in' : ''}" onclick="${g ? `tapQueued('${g.id}','${id}')` : `openPerson('${id}')`}"${label ? ` aria-label="${esc(p.name)} ${label}"` : ''}>${badge(p)}<span>${esc(p.name)}</span>${owes ? COCK : ''}</button>`;
}).join('')}</div>`;

/* ---- 대기열에서 사람 바꾸기: 대기열의 이름을 누르고, 대기 명단이나 추천에서 넣을 사람을 누르면 바로 바뀜 ---- */
let _swap = null, _swapped = null; // _swap = 바꾸는 중인 자리 { gid, out }, _swapped = 방금 들어간 사람
/** 바꾸는 중인 대기 게임과 남는 세 명. 바꿨거나 그 게임이 시작 · 삭제됐으면 바꾸기도 끝남 */
function swapNow() {
    const game = _swap && S.queue.find(g => g.id === _swap.gid && [...g.teamA, ...g.teamB].includes(_swap.out));
    if (!game) { _swap = null; return null; }
    return { game, out:_swap.out, stay:[...game.teamA, ...game.teamB].filter(id => id !== _swap.out) };
}
const drawSwap = () => { renderQueue(); renderPlayers(); renderPreview(); };
function endSwap() { _swap = null; drawSwap(); }
/** 고정 파트너를 누르면 바꾸기를 그만두고 직접 짜기로 */
function tapPair(i) { if (_swap) endSwap(); selectPair(i); }
/** 대기열의 이름. 같은 이름을 다시 누르면 취소 */
function tapQueued(gid, out) { _swap = _swap?.out === out ? null : { gid, out }; drawSwap(); }
function swapIn(id) {
    const sw = swapNow();
    _swapped = id; swapQueued(sw.game.id, sw.out, id); _swapped = null;
}
/** 자리가 바뀐 직후 잠깐 막음. 두 번 누른 것이 그 자리에 막 온 버튼이나 사람에 닿지 않게 */
const holdTap = el => { el.inert = true; clearTimeout(el._hold); el._hold = setTimeout(() => { el.inert = false; }, 350); };

/** 오늘 끝난 게임의 평균 시간(초). 3게임이 넘어야 씀 */
const avgTime = () => S.gameLog.length < 3 ? 0 : S.gameLog.reduce((s, g) => s + (g.duration || 0), 0) / S.gameLog.length;
function fillBars() {
    const avg = avgTime();
    S.courts.forEach(c => {
        const el = document.querySelector(`[data-court="${c.id}"]`);
        if (!el || !c.game) return;
        el.style.setProperty('--p', avg ? Math.min(100, 100 * c.game.elapsed / avg) + '%' : '0%');
        el.classList.toggle('over', !!avg && c.game.elapsed >= avg);
    });
}
setInterval(fillBars, 1000);

renderCourts = () => {
    // 짠 게임은 대기열에만 보여줌. 빈 코트에서 시작을 누르면 대기열 앞 게임부터 그 코트에 들어감
    const ready = S.queue.some(isReady), firstOpen = S.courts.find(c => !c.game);
    const idle = !ready && S.queue.some(g => !isStuck(g)) ? '앞 게임 종료 후 시작' : '비어 있음';
    $('#courtsRow').innerHTML = S.courts.map(c => {
        const g = c.game, name = esc(c.name);
        if (g) return `<article class="court live" data-court="${c.id}" data-t="${g.type}"><div class="mat">${side(g.teamA)}${side(g.teamB)}</div>
            <div class="ops"><p><small>${name} · ${g.type}</small><b class="time" data-timer="${c.id}">${fmtTime(g.elapsed)}</b></p><button class="undo" onclick="cancelGame('${c.id}')">취소</button><button class="end" onclick="endGame('${c.id}')">종료</button></div></article>`;
        return `<article class="court empty" data-court="${c.id}"><div class="mat"></div><div class="ops"><p><small>${name}</small><b>${idle}</b></p>${ready ? `<button class="${c === firstOpen ? 'start' : 'here'}" onclick="startGame('${c.id}')" aria-label="${name}에서 시작">시작</button>` : ''}</div></article>`;
    }).join('');
    $('#courtTools').innerHTML = S.courts.filter(c => !c.game).map(c => `<button class="item" onclick="removeCourt('${c.id}')">${icon('minus')}${esc(c.name)} 빼기</button>`).join('');
    fillBars();
};

const queueBox = $('#queueList');
renderQueue = () => {
    const n = S.queue.length;
    swapNow();
    $('#queueCount').textContent = n;
    $('#queueHint').hidden = !n;
    // 검은 버튼은 지금 할 일 하나에만. 대기 게임이 있거나 사람이 모자라면 자동 매칭은 흰 버튼
    $('.dock').classList.toggle('later', n > 0 || S.players.length < 4);
    queueBox.innerHTML = n ? S.queue.map((g, i) => {
        const stuck = isStuck(g);
        return `<article class="duo next" data-t="${g.type}">${side(g.teamA, g)}<p class="mid${stuck ? ' stuck' : ''}"><small>${stuck ? '시작 불가' : n > 1 ? `다음 ${i + 1}` : '다음'}</small><b>${g.type}</b></p>${side(g.teamB, g)}<button class="x" onclick="removeFromQueue('${g.id}')" aria-label="대기 게임 삭제">${icon('x')}</button></article>`;
    }).join('') : '<p class="none">대기 게임이 없습니다</p>';
    fitQueue();
};
/** 카드(최소 44px, 사이 6px)로 다 들어가지 않으면 한 게임을 한 줄로. 추천이 자리를 많이 써서 한 줄도 안 들어가면 개수만 보여줌 */
function fitQueue() {
    const h = queueBox.clientHeight;
    queueBox.classList.toggle('slim', Math.max(1, S.queue.length) * 50 - 6 > h);
    queueBox.classList.toggle('tight', h < 30);
}
new ResizeObserver(fitQueue).observe(queueBox);

/* ---- 대기 명단 ---- */
let _shown = [], _hold = 0, _holdTimer = 0, _popped = null, _touching = false;
addEventListener('pointerdown', () => { _touching = true; }, true);
['pointerup', 'pointercancel'].forEach(t => addEventListener(t, () => { _touching = false; }, true));
/** 셔틀콕 체크. 이어서 누르기 쉽게 2초 동안 줄 순서를 그대로 둠 */
function tapCock(id, evt) {
    _hold = Date.now() + 2000; _popped = id;
    toggleShuttle(id, evt);
    const settle = () => {
        // 손가락이 닿아 있는 동안 줄을 바꾸면 누른 것이 사라지므로 뗄 때까지 기다림
        if (_touching) { _holdTimer = setTimeout(settle, 300); return; }
        _hold = 0; renderPlayers();
    };
    clearTimeout(_holdTimer);
    _holdTimer = setTimeout(settle, 2050);
}
/** 대기열 · 코트에 들어가 있는 사람과 그 자리 이름. 들어간 게임 순서대로 */
function seats() {
    const at = new Map(), put = (g, name) => [...g.teamA, ...g.teamB].forEach(id => at.set(id, name));
    S.queue.forEach(g => put(g, '대기열'));
    S.courts.forEach(c => c.game && put(c.game, c.name));
    return at;
}
/** 직접 고를 수 있는 사람. 추천이 아니어도 고를 수 있음 */
const canPick = p => p.status === 'waiting' && !inQueue(p.id);
/** 휴식 · 늦참 · 대기열 · 게임중인 사람은 고르지 않고 상태와 기록을 보여줌. 대기열에서 바꾸는 중이면 그 자리에 바로 넣음 */
function tapName(id) {
    if (!canPick(who(id))) openPerson(id);
    else if (swapNow()) swapIn(id);
    else toggleSelect(id);
}
const bench = $('.bench');
const HEAD = 40, PEEK = 44, ROW_MIN = 40, ROW_MAX = 60; // HEAD = 머리줄과 아래 여백, PEEK = 아래쪽 명단의 머리글과 첫 줄이 걸쳐 보일 자리
/** 기다리는 사람 수에 맞춰 한 줄 높이를 정함. 많으면 한 화면에 들어오게 낮추고, 아래에 명단이 더 있는 것도 보이게 함 */
function fitRows() {
    const rows = c => Math.max(0, ...[...$$(`.col.${c} .list`)].map(l => l.children.length));
    const w = rows('w'), m = rows('m'), room = bench.clientHeight - HEAD - (innerWidth > 600 && $('#busyList').firstChild ? PEEK : 0);
    const h = Math.min(w ? (room - $('.foot').offsetHeight) / w : ROW_MAX, m ? room / m : ROW_MAX);
    bench.style.setProperty('--h', Math.max(ROW_MIN, Math.min(ROW_MAX, Math.floor(h))) + 'px');
}
/** 여자 · 남자를 몇 줄씩 세울지 [여자, 남자]. 가장 긴 줄이 짧아지면 많은 쪽을 두 줄로 나눔 */
function split(w, m) {
    const tall = ([a, b]) => Math.max(Math.ceil(w / a), Math.ceil(m / b));
    return [[1, 1], [1, 2], [2, 1]].reduce((a, b) => tall(b) < tall(a) ? b : a);
}

function drawPlayers(still) {
    const sw = swapNow();
    _reco = recommend(sw);
    const X = matchContext();
    const picking = !!sw || S.selectedIds.length > 0 && S.selectedIds.length < 4;
    // 첫 게임 전에는 숫자가 모두 0이라 빼고, 도착 체크를 이어서 하도록 이름 순서를 그대로 둠
    const prep = !S.gameLog.length && !S.courts.some(c => c.game);
    const isFree = p => p.status === 'waiting' && isHere(p);
    const byName = (a, b) => a.name.localeCompare(b.name, 'ko');
    const group = p => isFree(p) ? 0 : p.status === 'resting' ? 1 : 2;
    // 대기열 · 게임중인 사람은 아래에 따로 보여줌. 대기열 다음에 코트 순서
    const seat = seats(), order = [...seat.keys()], isBusy = p => p.status === 'playing' || seat.has(p.id);
    const busy = S.players.filter(isBusy).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    const list = S.players.filter(p => !isBusy(p));
    list.sort(prep ? byName : (a, b) => group(a) - group(b) || (group(a) ? 0 : b.restCount - a.restCount || a.gameCount - b.gameCount) || byName(a, b));
    if (Date.now() < _hold) {
        const at = p => { const i = _shown.indexOf(p.id); return i < 0 ? 999 : i; };
        list.sort((a, b) => at(a) - at(b));
    }
    _shown = list.map(p => p.id);

    const row = p => {
        const at = isBusy(p) ? esc(seat.get(p.id) || '게임중') : '', free = !at && isFree(p), first = free && p.restCount >= X.restLimit;
        const types = prep ? [] : getLastGameTypes(p.name, Infinity), past = pastTags(p, types, at ? PAST_NARROW : PAST_MAX);
        const reco = _reco.some(g => g.people.includes(p)), tip = reco ? '<em class="why tip"><b>추천</b></em>' : ''; // 어떤 복식인지는 왼쪽 추천 칸에만
        const info = at ? (prep ? `<em class="why">${at}</em>` : `<span class="gm"><b>${p.gameCount}</b></span><em class="rs">${at}</em>`)
            : !free ? (prep && p.status === 'waiting' ? '' : `<em class="why">${p.status === 'resting' ? '휴식' : p.status === 'late' ? '늦참' : '미도착'}</em>`)
            : prep ? '' : `<span class="gm"><b>${p.gameCount}</b></span><span class="rs"><b>${p.restCount}</b></span>`;
        const on = p.selected && !sw; // 바꾸는 동안에는 직접 짜기에 골라 둔 표시를 잠시 감춤
        return `<div class="row ${sexCls(p)}${long(p)}${on ? ' on' : ''}${reco ? ' fit' : ''}${picking && !canPick(p) ? ' dim' : ''}${first ? ' first' : ''}${free ? '' : ' away'}${past ? ' played' : ''}" data-id="${p.id}">
            <button class="pick" onclick="tapName('${p.id}')" ${at ? 'aria-haspopup="dialog"' : `aria-pressed="${on}"`}><span class="lv">${badge(p)}${partnerOf(p.id) ? icon('link') : ''}</span><strong>${esc(p.name)}</strong>${tip}${info}</button>${past}
            <button class="cock${p.shuttle ? ' in' : ''}${_popped === p.id ? ' pop' : ''}" role="checkbox" aria-checked="${!!p.shuttle}" aria-label="${esc(p.name)} 셔틀콕 제출" onclick="tapCock('${p.id}',event)"><span>${COCK}</span></button>
            ${at ? '' : `<button class="more" onclick="openPerson('${p.id}')" aria-label="${esc(p.name)} 상태와 기록">${icon('ellipsis-vertical')}</button>`}</div>`;
    };

    const W = list.filter(p => p.gender === '여'), M = list.filter(p => p.gender !== '여');
    // 여자 왼쪽, 남자 오른쪽은 항상 같음. 시작 전에 인원이 많으면 많은 쪽을 두 줄로 나눔
    const [wc, mc] = prep && Math.max(W.length, M.length) * ROW_MAX > bench.clientHeight - HEAD ? split(W.length, M.length) : [1, 1];
    const cards = (ps, n) => {
        const k = Math.ceil(ps.length / n), lists = Array.from({ length:n }, (_, i) => ps.slice(i * k, (i + 1) * k)).filter(a => a.length);
        return `<div class="lists" style="--n:${n}">${lists.map(a => `<div class="list">${a.map(row).join('')}</div>`).join('')}</div>`;
    };
    const col = (label, cls, ps, n) => `<section class="col ${cls}"><header><h2>${label} <b>${ps.filter(isFree).length}</b>${prep && shuttleMode() ? `<small>/ ${ps.length}</small>` : ''}</h2>${prep ? (cls === 'm' ? '<p>셔틀콕을 낸 사람을 체크하세요</p>' : '') : '<span>게임</span><span>쉼</span><span>콕</span>'}</header>
            ${ps.length ? cards(ps, n) : '<p class="nobody">지금 기다리는 사람이 없습니다</p>'}</section>`;
    // 아래쪽은 명단 전체를 보고 나눔. 누가 들어가 있든 칸이 바뀌지 않게
    const women = S.players.filter(p => p.gender === '여').length, [bw, bm] = split(women, S.players.length - women);
    const under = (label, ps, n) => {
        const inGame = ps.filter(p => p.status === 'playing').length, count = (t, k) => k ? `<span>${t} <b>${k}</b></span>` : '';
        return `<section style="--n:${n}">${ps.length ? `<h3>${label}${count('대기열', ps.length - inGame)}${count('게임중', inGame)}</h3>${cards(ps, n)}` : ''}</section>`;
    };

    const before = new Map([...$$('.row')].map(r => [r.dataset.id, r.getBoundingClientRect()]));
    const playing = S.players.filter(p => p.status === 'playing').length, avg = avgTime();
    $('#liveStat').innerHTML = S.players.length ? `<span>대기 <b>${list.filter(isFree).length}</b></span><span>게임중 <b>${playing}</b></span><span>끝난 게임 <b>${S.gameLog.length}</b></span>${avg ? `<span class="wide-only">평균 <b>${Math.round(avg / 60)}</b>분</span>` : ''}` : '';
    bench.className = `bench${prep ? ' prep' : ''}${wc + mc > 2 ? ` c${wc}${mc}` : ''}`;
    $('#playerList').innerHTML = S.players.length ? col('여자', 'w', W, wc) + col('남자', 'm', M, mc)
        : `<div class="begin"><h2>오늘 온 사람을 불러오세요</h2><button class="go" onclick="loadFromSheet()">시트 불러오기</button><button class="plain" onclick="$('#btnAddManual').click()">한 명씩 직접 추가</button></div>`;
    $('#busyList').style.setProperty('--n', bw + bm);
    $('#busyList').innerHTML = busy.length ? under('여자', busy.filter(p => p.gender === '여'), bw) + under('남자', busy.filter(p => p.gender !== '여'), bm) : '';
    $('#repeatSlot').innerHTML = repeatHtml(repeatGroups(X), n => `${n}게임`);
    _popped = null;
    fitRows();
    if (!still && !matchMedia('(prefers-reduced-motion:reduce)').matches) $$('.row').forEach(r => {
        const was = before.get(r.dataset.id), now = r.getBoundingClientRect();
        const dx = was ? was.left - now.left : 0, dy = was ? was.top - now.top : 0;
        if (Math.abs(dx) + Math.abs(dy) > 1) r.animate([{ transform:`translate(${dx}px,${dy}px)` }, { transform:'none' }], { duration:260, easing:'cubic-bezier(.2,.8,.2,1)' });
    });
    if ($('#personSheet').classList.contains('show')) openPerson(_personId);
}
renderPlayers = () => drawPlayers();
new ResizeObserver(() => S.players.length && drawPlayers(true)).observe(bench); // 가로 · 세로로 돌렸을 때

let _personId = null;
function openPerson(id) {
    const p = S.players.find(x => x.id === id);
    if (!p) { closeModal('personSheet'); return; }
    _personId = id;
    const types = getLastGameTypes(p.name, Infinity), mate = partnerOf(id);
    $('#personTitle').innerHTML = `${badge(p)}${esc(p.name)}`;
    const st = (v, t) => `<button class="${p.status === v ? 'on' : ''}" onclick="changeStatusDirect('${id}','${v}')">${t}</button>`;
    $('#personBody').innerHTML = `<div class="nums"><p><b>${p.gameCount}</b>게임</p><p><b>${p.restCount}</b>쉼</p>${mate ? `<p class="mate">${icon('link')}${esc(who(mate).name)}<small>고정 파트너</small></p>` : ''}</div>
        ${p.status === 'playing' ? '<p class="note">지금 게임중이라 고르거나 상태를 바꿀 수 없습니다</p>' : `${inQueue(id) ? '<p class="note">대기열에 있어 지금은 고를 수 없습니다</p>' : ''}<div class="seg">${st('waiting', '대기')}${st('resting', '휴식')}${st('late', '늦참')}</div>`}
        <button class="shuttle-row ${p.shuttle ? 'in' : ''}" role="switch" aria-checked="${!!p.shuttle}" onclick="toggleShuttle('${id}',event)">${COCK}셔틀콕 ${p.shuttle ? '냈습니다' : '아직 안 냈습니다'}<i></i></button>
        <h4>지난 게임 <small>누르면 상대가 보입니다</small></h4>
        <div class="past">${types.length ? types.map((t, i) => `<button data-t="${t}" onclick="showPast('${id}',${i})">${t}</button>`).join('') : '<p class="note">아직 없습니다</p>'}</div>
        ${p.status === 'playing' ? '' : `<button class="del" onclick="closeModal('personSheet');confirmRemovePlayer('${id}')">명단에서 삭제</button>`}`;
    openSheetUI('personSheet');
}

renderPairs = () => {
    $('#pairCount').textContent = S.pairs.length;
    $('.pairs').hidden = !S.pairs.length;
    $('#pairList').innerHTML = S.pairs.map((pr, i) => {
        const ps = pr.map(who), n = pairGames(pr);
        return `<span class="pair ${!_swap && ps.every(p => p.selected) ? 'on' : ''}"><button onclick="tapPair(${i})">${ps.map(p => esc(p.name)).join(' · ')} <b>${n}/${CONFIG.PAIR_MAX}</b></button><button onclick="removePair(${i},event)" aria-label="고정 해제">${icon('x')}</button></span>`;
    }).join('');
    fitRows();
};

repeatHtml = (groups, label) => groups.length ? `<div class="line again"><h3>계속 같이 뜀</h3><div>${groups.map(g => `<span>${g.ids.map(id => esc(who(id).name)).join(' · ')} <b>${label(g.n)}</b></span>`).join('')}</div></div>` : '';

/* ---- 게임 짜기 ---- */
let _lastPick = 0, _lastSwap = null;
// 기존 앱처럼 유형마다 한 줄. 맞는 사람이 없는 유형도 알려 줌
const NO_RECO = '<p>규칙에 맞는 인원이 없습니다</p>';
const recoLines = () => `<div class="reco">${_reco.map(g => `<div data-t="${typeOf(g.kind)}"><b>${g.kind}</b>${g.people.map(p => `<button class="${sexCls(p)}${long(p)}" onclick="tapName('${p.id}')" aria-label="${esc(p.name)} ${p.level} 추천, 고르기"><i>${p.level}</i>${esc(p.name)}</button>`).join('') || NO_RECO}</div>`).join('') || NO_RECO}</div>`;
renderPreview = () => {
    renderPairs(); renderRuleInfo();
    const ps = S.selectedIds.map(who), n = ps.length, grew = n > _lastPick, dock = $('.dock'), sw = swapNow(), out = sw && sw.out;
    // 고른 인원이나 바꿀 사람이 달라지면 추천, 버튼, 대기열의 자리가 바뀜
    if (n !== _lastPick || out !== _lastSwap) holdTap(dock);
    if (_lastSwap && !sw) holdTap(bench); // 바꾸고 나면 명단의 줄도 바뀜
    _lastPick = n; _lastSwap = out;
    dock.classList.toggle('selecting', !!sw || n > 0);
    dock.classList.toggle('picking', !!sw || n > 0 && n < 4);
    if (sw) {
        const p = who(sw.out);
        $('#previewArea').innerHTML = `<article class="duo make swap" data-t="${sw.game.type}"><p><small>빼는 사람</small><b class="pl out${long(p)}">${badge(p)}<span>${esc(p.name)}</span></b></p>${icon('arrow-right')}<p><small>넣을 사람</small><b class="pl slot blank"><span>명단에서 선택</span></b></p><button class="plain" onclick="endSwap()">취소</button></article>`;
        $('#pickCtl').innerHTML = `${recoLines()}<p class="tail">추천이 아닌 사람도 명단에서 고를 수 있습니다</p>`;
        return;
    }
    const slot = p => p ? `<button class="pl slot${long(p)}${grew && p === ps[n - 1] ? ' new' : ''}" onclick="toggleSelect('${p.id}')" aria-label="${esc(p.name)} 빼기">${badge(p)}<span>${esc(p.name)}</span>${icon('x')}</button>` : `<span class="pl slot blank"></span>`;
    let a = [ps[0], ps[1]], b = [ps[2], ps[3]], mid = `<small>직접 짜기</small><b>${n}/4</b>`, kind = '', ctl = '';
    if (n === 4) {
        const X = matchContext(), r = evalFour(ps, X), sp = manualSplit(ps, X), gap = Math.abs(sp.sumA - sp.sumB);
        a = sp.teamA; b = sp.teamB; kind = r.kind; mid = `<small>급수 합</small><b>${sp.sumA}:${sp.sumB}</b>`;
        const warn = [...r.counts, ...repeatGroups(X, S.selectedIds).map(g => `${g.ids.map(id => who(id).name).join('·')} 이번이 ${g.n + 1}번째`)];
        ctl = `<p class="say"><b>${kind}</b> ${gap ? `급수 합 ${gap}점 차이` : '두 팀 급수 합이 같습니다'}${warn.length ? `<small>${warn.map(esc).join(' / ')}</small>` : ''}</p><button class="plain" onclick="clearSelection()">비우기</button><button class="go" onclick="manualMatch()">대기열 추가</button>`;
    } else if (n) {
        ctl = `<p class="more-pick"><b>${4 - n}명</b> 더 선택하세요</p>${n === 2 && !S.selectedIds.some(partnerOf) ? '<button class="plain" onclick="addPair()">파트너 고정</button>' : ''}<button class="plain" onclick="clearSelection()">비우기</button>${recoLines()}`;
    }
    $('#previewArea').innerHTML = !n ? '<p class="make guide"><b>직접 짜기</b>대기 인원에서 한 명을 고르면<br>함께 칠 인원을 추천합니다</p>' : `<article class="duo make${n ? ' busy' : ''}"${kind ? ` data-t="${typeOf(kind)}"` : ''}><div class="side">${slot(a[0])}${slot(a[1])}</div><p class="mid">${mid}</p><div class="side">${slot(b[0])}${slot(b[1])}</div></article>`;
    $('#pickCtl').innerHTML = ctl;
};
