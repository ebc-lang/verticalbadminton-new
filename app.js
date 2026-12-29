/* ============================================
   버티컬 배드민턴 매칭 시스템 v2
   ============================================
   매칭 규칙 (자세한 내용은 README의 매칭 규칙):
   1. 비슷한 급수끼리, 팀 합 차이 1점 이내 우선
   2. 같은 상대 · 여자 혼복 · 대기 게임 수는 기다리는 인원에 따라 조절 (CONFIG.LIMITS)
   3. 남3·여1 / 여3·남1 허용 (소수 성별 급수 보정)
   4. 고정 파트너는 자동 3게임까지
   5. 혼복은 남자 급수가 높은 팀 우선
   6. 2연속까지. 오래 쉬면 우선 투입하고, 그 게임 수는 인원에 맞춰 자동 (메뉴에서 직접 선택 가능)
   7. 셔틀콕 체크 = 도착. 늦게 온 사람은 첫 게임만 조금 우선, 이후 평균에 맞춤
   직접 매칭은 제한 없이 가능하고, 고르는 동안 규칙에 맞는 인원을 추천. 대기열에서 사람을 바꿀 때도 같음
   ============================================ */

const CONFIG = {
    SHEET_ID: '13a8PaYF_DtxtqjIx9ByWOMDZAZjIMJNXWjQP21RpM-U',
    SHEET_TAB: '참가자',
    GAME_LOG_TAB: '게임매칭',
    ATT_LOG_TAB: '출석기록',
    STATE_TAB: '상태',
    // 기존 앱과 같은 저장 주소. 비우면 시트에서 참가자 명단만 읽고 아무것도 저장하지 않음 (README의 '저장을 끄려면')
    APPS_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbwkn8rg-pFcnaNz4_KFe_GgmxMeDuklGh6ln-bDpPjZk0vViCrabfTRNC8q9v4hAPs/exec',
    DEFAULT_COURTS: 3,
    LV: { A:5, B:4, C:3, D:2, E:1 },
    // 우선 투입 권장값: 평균으로 쉬는 게임 수(기다리는 인원 / 4)보다 REST_OVER게임 더 쉬면 다음 매칭에 먼저 투입. 적어도 REST_MIN게임
    REST_OVER: 3,
    REST_MIN: 6,
    // 연속 출전 최대 게임 수
    MAX_STREAK: 2,
    // 고정 파트너를 자동으로 함께 넣는 최대 게임 수
    PAIR_MAX: 3,
    // 1인당 자동 최대: 남3·여1의 여자 / 여3·남1의 모두
    THREE_ONE_MAX: 2,
    ONE_THREE_MAX: 1,
    // 혼복을 이미 한 사람은 한 게임마다 이만큼 뒤로 미룸 (몇 명에게 몰리거나 연달아 들어가지 않게)
    MIXED_AGAIN_COST: 40,
    // 최근 MIXED_RECENT 게임 중 혼복 하나마다 다음 혼복을 이만큼 뒤로 미룸 (초반에 혼복이 몰리지 않게)
    MIXED_RECENT: 5,
    MIXED_RECENT_COST: 15,
    // 늦게 온 사람의 첫 게임은 이만큼 쉰 것으로 봄
    LATE_REST_BONUS: 3,
    // 기다리는 인원(도착한 인원 - 코트당 4명)별 기준. meet: 같은 상대, mixed: 여자 혼복, queue: 자동 대기 게임
    LIMITS: [
        { minWaiting:11, meet:3, mixed:3, queue:1 },
        { minWaiting:6, meet:4, mixed:3, queue:1 },
        { minWaiting:-Infinity, meet:6, mixed:5, queue:0 },
    ],
    // 직접 매칭에서 유형별로 추천할 인원 수
    RECO_COUNT: 4,
    // 고정 파트너가 아닌데 이 게임 수 이상 함께 뛴 인원을 대기 인원 위에 표시
    REPEAT_MIN: 3,
    // 출석을 자동 저장하는 시각 (24시간 HH:MM, 빈 값이면 사용 안 함)
    ATT_AUTO_TIME: '22:30',
};

const S = {
    players: [],
    courts: [],
    queue: [],
    matchType: 'auto',
    selectedIds: [],
    pairs: [],          // 고정 파트너 [[playerId, playerId], ...]
    restPick: 0,        // 직접 고른 우선 투입 게임 수. 0이면 인원별 권장값
    sheetMembers: [],
    gameLog: [],        // 완료된 게임 기록 [{gameNum, type, court, teamA:[{name,level,gender}], teamB:[...], duration, time}]
    _cid:0, _pid:0, _gid:0,
    timers: {},
};

const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);
const genId = p => `${p}_${++S[`_${p[0]}id`]}`;
const lvVal = lv => CONFIG.LV[lv] || 0;


// ============ UTIL ============
function toast(msg, type='info') {
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    $('#toastBox').appendChild(el);
    setTimeout(() => el.remove(), 3000);
}

// 화면 전체를 덮는 로딩 오버레이 (내보내기 등 다른 조작을 막아야 하는 작업용)
function showLoading(msg) {
    const el = $('#loadingOverlay');
    if (!el) return;
    el.querySelector('.loading-msg').textContent = msg;
    el.classList.add('show');
}
function hideLoading() {
    $('#loadingOverlay')?.classList.remove('show');
}

function fmtTime(sec) {
    return `${Math.floor(sec/60).toString().padStart(2,'0')}:${(sec%60).toString().padStart(2,'0')}`;
}

function updateDate() {
    const d = new Date(), days = ['일','월','화','수','목','금','토'];
    $('#currentDate').textContent = `${d.getFullYear()}.${(d.getMonth()+1).toString().padStart(2,'0')}.${d.getDate().toString().padStart(2,'0')} (${days[d.getDay()]})`;
}

function closeModal(id) { $(`#${id}`).classList.remove('show'); }

/** 공용 안내창. main: 강조 버튼, sub: 보조 버튼({label, fn}) */
function showNotice({ title, head, info = '', desc, main, sub }) {
    $('#noticeTitle').textContent = title;
    $('#noticeHead').textContent = head;
    $('#noticeInfo').textContent = info;
    $('#noticeDesc').innerHTML = desc;
    const bind = (el, b) => {
        el.style.display = b ? '' : 'none';
        if (!b) return;
        el.textContent = b.label;
        el.onclick = () => { closeModal('modalNotice'); b.fn?.(); };
    };
    bind($('#btnNoticeSub'), sub);
    bind($('#btnNoticeMain'), main);
    $('#modalNotice').classList.add('show');
}

// 출석 내보내기(구글시트 저장) 여부 표시 N/Y
function setAttExportStatus(done) {
    const el = $('#attExportStatus');
    if (!el) return;
    el.classList.toggle('yes', !!done);
    el.classList.toggle('no', !done);
    el.textContent = done ? 'Y' : 'N';
}

// 게임 기록 시트 내보내기 여부 표시 N/Y (기록된 게임이 모두 내보내기 완료된 경우에만 Y)
function setGameExportStatus(done) {
    const el = $('#gameExportStatus');
    if (!el) return;
    el.classList.toggle('yes', !!done);
    el.classList.toggle('no', !done);
    el.textContent = done ? 'Y' : 'N';
}

// 게임 기록 전체가 내보내기 완료됐는지 판단 후 배지 갱신
function refreshGameExportStatus() {
    const done = S.gameLog.length > 0 && S.gameLog.every(g => _exportedGameNums.has(g.gameNum));
    setGameExportStatus(done);
}

// 출석 대상 인원이 없으면(게임 참여자 0명) 내보냈던 기록이 있어도 N으로 표시
function refreshAttExportStatus() {
    const hasAttendance = S.players.some(p => p.gameCount > 0);
    setAttExportStatus(hasAttendance && _attendanceExported);
}

// 매칭 기록용 키 생성 (4명 id 정렬)


// ============ GOOGLE SHEETS ============
function parseCSV(text) {
    const rows = [];
    for (const line of text.split('\n')) {
        let row = [], cell = '', inQ = false;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (ch === '"') { if (inQ && line[i+1] === '"') { cell += '"'; i++; } else inQ = !inQ; }
            else if (ch === ',' && !inQ) { row.push(cell.trim()); cell = ''; }
            else cell += ch;
        }
        row.push(cell.trim().replace(/\r$/, ''));
        if (row.some(c => c)) rows.push(row);
    }
    return rows;
}

async function fetchSheet() {
    // JSONP first (works on file://)
    for (const tab of [CONFIG.SHEET_TAB, '']) {
        try {
            const data = await fetchJSONP(tab);
            if (data?.length >= 2) return data;
        } catch {}
    }
    // Fallback: CSV fetch
    for (const url of [
        `https://docs.google.com/spreadsheets/d/${CONFIG.SHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(CONFIG.SHEET_TAB)}`,
        `https://docs.google.com/spreadsheets/d/${CONFIG.SHEET_ID}/gviz/tq?tqx=out:csv`,
        `https://docs.google.com/spreadsheets/d/${CONFIG.SHEET_ID}/export?format=csv`,
    ]) {
        try {
            const res = await fetch(url);
            if (!res.ok) continue;
            const t = await res.text();
            if (t.startsWith('<!') || t.startsWith('<html')) continue;
            const p = parseCSV(t);
            if (p?.length >= 2) return p;
        } catch {}
    }
    toast('시트 불러오기 실패. 공유 설정 확인', 'err');
    return null;
}

function fetchJSONP(tab) {
    return new Promise((resolve, reject) => {
        const cb = '_cb_' + Date.now();
        const to = setTimeout(() => { delete window[cb]; sc.remove(); reject(new Error('timeout')); }, 8000);
        window[cb] = function(r) {
            clearTimeout(to); delete window[cb]; sc.remove();
            if (!r?.table) { reject(new Error('no table')); return; }
            const cols = r.table.cols.map(c => c.label || '');
            const rows = r.table.rows.map(row => row.c.map(c => (c?.v != null) ? String(c.v).trim() : ''));
            resolve(cols.some(c => c) ? [cols, ...rows] : rows);
        };
        let url = `https://docs.google.com/spreadsheets/d/${CONFIG.SHEET_ID}/gviz/tq?tqx=responseHandler:${cb}`;
        if (tab) url += `&sheet=${encodeURIComponent(tab)}`;
        const sc = document.createElement('script');
        sc.src = url;
        sc.onerror = () => { clearTimeout(to); delete window[cb]; sc.remove(); reject(new Error('load fail')); };
        document.head.appendChild(sc);
    });
}

async function loadFromSheet() {
    $('#modalSheet').classList.add('show');
    const el = $('#sheetList');
    el.innerHTML = '<div class="loader"><div class="spin"></div><span>불러오는 중...</span></div>';
    const data = await fetchSheet();
    if (!data || data.length < 2) {
        el.innerHTML = '<div class="loader"><span>데이터를 불러올 수 없습니다.<br>시트 공유 설정을 확인하세요.</span></div>';
        return;
    }
    const members = data.slice(1).map(r => ({ name:(r[0]||'').trim(), gender:(r[1]||'').trim(), level:(r[2]||'C').trim().toUpperCase() })).filter(m => m.name && m.gender);
    // 여자 먼저(가나다) → 남자(가나다)
    members.sort((a,b) => {
        if (a.gender !== b.gender) return a.gender === '여' ? -1 : 1;
        return a.name.localeCompare(b.name, 'ko');
    });
    S.sheetMembers = members;
    const existing = new Set(S.players.map(p => p.name));
    el.innerHTML = members.map((m,i) => `
        <div class="sheet-item ${existing.has(m.name)?'checked':''}" data-idx="${i}">
            <div class="cbox"></div>
            <span style="font-weight:700;font-size:.9rem;flex:1">${m.name}</span>
            <span class="sheet-lv lv-${m.level}">${m.level}</span>
            <span class="sheet-gender ${m.gender==='남'?'male':'female'}">${m.gender}</span>
        </div>
    `).join('');
    el.querySelectorAll('.sheet-item').forEach(e => e.addEventListener('click', () => e.classList.toggle('checked')));
}

function confirmImport() {
    let count = 0;
    const existing = new Set(S.players.map(p => p.name));
    $$('#sheetList .sheet-item.checked').forEach(el => {
        const m = S.sheetMembers[+el.dataset.idx];
        if (m && !existing.has(m.name)) {
            newPlayer(m.name, m.level, m.gender);
            existing.add(m.name); count++;
        }
    });
    closeModal('modalSheet'); renderAll(); toast(`${count}명 추가됨`, 'ok');
}

// ============ ATTENDANCE ============
function showSaveModal() {
    const played = S.players.filter(p => p.gameCount > 0);
    if (!played.length) { toast('게임 참여 인원이 없습니다.', 'err'); return; }
    const d = new Date();
    const ds = `${d.getFullYear()}-${(d.getMonth()+1).toString().padStart(2,'0')}-${d.getDate().toString().padStart(2,'0')}`;
    $('#saveDesc').textContent = `${ds} 참석 ${played.length}명의 출석을 저장합니다.`;
    $('#attChips').innerHTML = played.map(p => `<span class="att-chip">${p.name} (${p.gameCount}게임)</span>`).join('');
    $('#modalSave').classList.add('show');
    checkAttendanceExportedFromSheet();
}

async function confirmSave(again = false) {
    const played = S.players.filter(p => p.gameCount > 0);
    if (_attendanceExported && again !== true) {
        closeModal('modalSave');
        showNotice({
            title:'이미 저장된 출석이 있습니다', head:'오늘 출석이 시트에 있습니다',
            desc:'다시 저장하면 같은 사람이 시트에 한 번 더 추가됩니다.<br>새로 저장하려면 시트의 오늘 기록을 먼저 지워 주세요.',
            sub:{ label:'그래도 저장', fn:() => confirmSave(true) },
            main:{ label:'저장 안 함' },
        });
        return;
    }
    if (!CONFIG.APPS_SCRIPT_URL) {
        toast(NOT_SAVED, 'info');
        closeModal('modalSave');
        return;
    }
    closeModal('modalSave');
    await saveAttendanceToSheet(played);
}

// '출석 저장' 버튼과 '운동 종료' 양쪽에서 공용으로 쓰는 출석기록 탭 저장 로직
// quiet: 자동 저장용. 화면을 가리지 않고, 결과 안내는 호출한 쪽에서 함
// 반환값: 보내기 실패면 null, 성공이면 { check } (check는 시트 재확인 결과 Promise)
async function saveAttendanceToSheet(played, quiet = false) {
    const d = new Date();
    const ds = `${d.getFullYear()}-${(d.getMonth()+1).toString().padStart(2,'0')}-${d.getDate().toString().padStart(2,'0')}`;
    _attSending = true;
    if (!quiet) showLoading('출석 내보내는 중...');
    try {
        await fetch(CONFIG.APPS_SCRIPT_URL, { method:'POST', mode:'no-cors', headers:{'Content-Type':'application/json'}, body:JSON.stringify({action:'saveAttendance',date:ds,players:played.map(p=>({name:p.name,level:p.level,gender:p.gender,gameCount:p.gameCount}))}) });
        if (!quiet) toast('출석 저장 완료!', 'ok');
        _attSentAt = Date.now();
        _attendanceExported = true;
        refreshAttExportStatus();
        saveState();
        // 시트에 실제로 반영됐는지 재확인 (지연 반영/실패 등으로 어긋나면 배지 정정)
        return { check: checkAttendanceExportedFromSheet() };
    } catch { if (!quiet) toast('저장 실패', 'err'); return null; } finally {
        _attSending = false;
        if (!quiet) hideLoading();
    }
}

// ---- 출석 자동 저장 (CONFIG.ATT_AUTO_TIME) ----
let _attSending = false, _attSentAt = 0;
let _autoAttDay = '';       // 오늘 자동 저장을 끝낸 날짜
let _autoAttRetryAt = 0;    // 보내기에 실패했을 때 다음 시도 시각
let _autoAttBusy = false;

/** 게임중인 선수는 지금 뛰는 게임까지 1게임으로 셈 */
function autoAttendanceList() {
    return S.players.filter(p => p.gameCount > 0 || p.status === 'playing')
        .map(p => ({ name:p.name, level:p.level, gender:p.gender, gameCount:p.gameCount + (p.status === 'playing' ? 1 : 0) }));
}

/** 정해진 시각이 지났고 시트에 오늘 출석이 없으면 저장. 화면이 꺼져 있었다면 다시 켰을 때 (자정 전까지) 실행됨 */
async function autoSaveAttendance() {
    if (!CONFIG.ATT_AUTO_TIME || !CONFIG.APPS_SCRIPT_URL || _sessionEnding || _autoAttBusy || _attSending) return;
    const d = new Date(), day = todayStr(), now = Date.now();
    const hm = `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
    if (hm < CONFIG.ATT_AUTO_TIME || _autoAttDay === day || now < _autoAttRetryAt || now - _attSentAt < 30000) return;
    // 어제 켜 둔 화면에 남은 명단을 오늘 출석으로 저장하지 않도록
    const list = S.lastGameDay && S.lastGameDay !== day ? [] : autoAttendanceList();
    if (!list.length) { _autoAttDay = day; return; }
    _autoAttBusy = true;
    try {
        // 시트를 못 읽으면 이 기기의 저장 기록으로 판단
        const found = await checkAttendanceExportedFromSheet();
        if (_sessionEnding) return;
        if (found ?? _attendanceExported) { _autoAttDay = day; return; }
        const sent = await saveAttendanceToSheet(list, true);
        if (!sent) {
            if (!_autoAttRetryAt) toast('출석 자동 저장 실패. 인터넷이 연결되면 다시 시도합니다.', 'err');
            _autoAttRetryAt = Date.now() + 30000;
            return;
        }
        _autoAttDay = day;
        let saved = await sent.check;
        if (saved === false) {
            await new Promise(res => setTimeout(res, 5000));
            saved = await checkAttendanceExportedFromSheet();
        }
        if (saved) toast(`출석 ${list.length}명 자동 저장 완료`, 'ok');
        else showNotice({
            title:'출석 자동 저장 확인 필요', head:`${list.length}명을 시트로 보냈습니다`,
            desc:'시트에 들어갔는지 확인하지 못했습니다.<br>구글시트의 출석기록 탭을 확인하고, 없으면 출석 저장을 눌러 주세요.',
            main:{ label:'확인' },
        });
    } finally { _autoAttBusy = false; }
}

function startAutoAttendance() {
    setInterval(autoSaveAttendance, 5000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) autoSaveAttendance(); });
    autoSaveAttendance();
}

// ============ COURTS ============
function initCourts() {
    for (let i = 1; i <= CONFIG.DEFAULT_COURTS; i++)
        S.courts.push({ id:genId('court'), name:`코트 ${i}`, game:null });
}

function addCourt() {
    const n = S.courts.length + 1;
    S.courts.push({ id:genId('court'), name:`코트 ${n}`, game:null });
    renderAll(); toast(`코트 ${n} 추가`, 'ok');
}

function removeCourt(cid) {
    const c = S.courts.find(x => x.id === cid);
    if (c?.game) { toast('게임중 코트는 삭제 불가', 'err'); return; }
    S.courts = S.courts.filter(x => x.id !== cid);
    if (S.timers[cid]) { clearInterval(S.timers[cid]); delete S.timers[cid]; }
    renderAll();
}

function startGame(cid) {
    const court = S.courts.find(x => x.id === cid);
    if (!court || court.game || !S.queue.length) return;

    // 대기열에서 시작 가능한 게임 찾기 (모든 선수가 대기 상태인 게임)
    let gameIdx = -1;
    for (let i = 0; i < S.queue.length; i++) {
        const g = S.queue[i];
        const allReady = [...g.teamA, ...g.teamB].every(pid => {
            const p = S.players.find(x => x.id === pid);
            return p?.status === 'waiting';
        });
        if (allReady) { gameIdx = i; break; }
    }

    if (gameIdx === -1) {
        const busy = S.queue.some(g => [...g.teamA, ...g.teamB].some(id => S.players.find(x => x.id === id)?.status === 'playing'));
        toast(busy ? '대기 게임의 선수가 아직 게임중입니다. 현재 게임을 먼저 종료하세요.' : '대기 게임에 뛸 수 없는 선수가 있습니다. 그 게임을 삭제하고 다시 짜 주세요.', 'err');
        return;
    }

    // 해당 게임을 큐에서 꺼내기
    const g = S.queue.splice(gameIdx, 1)[0];
    S.lastGameDay = todayStr();
    court.game = { teamA:g.teamA, teamB:g.teamB, type:g.type, startTime:Date.now(), elapsed:0, logAt:S.gameLog.length };
    [...g.teamA,...g.teamB].forEach(pid => {
        const p = S.players.find(x => x.id === pid);
        if (p) {
            p.streak = p.gameCount > 0 && p.restCount === 0 ? (p.streak || 0) + 1 : 1;
            p.status = 'playing'; p.selected = false;
        }
    });
    S.selectedIds = S.selectedIds.filter(id => !g.teamA.includes(id) && !g.teamB.includes(id));
    S.timers[cid] = setInterval(() => {
        if (court.game) {
            court.game.elapsed = Math.floor((Date.now() - court.game.startTime) / 1000);
            const el = document.querySelector(`[data-timer="${cid}"]`);
            if (el) el.textContent = fmtTime(court.game.elapsed);
        }
    }, 1000);
    renderAll(); toast(`${court.name} 게임 시작!`, 'ok');
}

function endGame(cid) {
    const court = S.courts.find(x => x.id === cid);
    if (!court?.game) return;
    clearInterval(S.timers[cid]); delete S.timers[cid];

    const pInfo = pid => {
        const p = S.players.find(x => x.id === pid);
        return p ? { name:p.name, level:p.level, gender:p.gender } : { name:'?', level:'?', gender:'?' };
    };

    // 게임 기록 저장
    S.gameLog.push({
        gameNum: S.gameLog.length + 1,
        type: court.game.type,
        court: court.name,
        teamA: court.game.teamA.map(pInfo),
        teamB: court.game.teamB.map(pInfo),
        duration: court.game.elapsed,
        time: new Date().toLocaleTimeString('ko-KR', {hour:'2-digit', minute:'2-digit'}),
    });

    const playedIds = [...court.game.teamA, ...court.game.teamB];
    playedIds.forEach(pid => {
        const p = S.players.find(x => x.id === pid);
        if (p) { p.status = 'waiting'; p.gameCount++; p.restCount = 0; p.bonus = 0; }
    });
    // 안 나간 사람 restCount++
    const playedSet = new Set(playedIds);
    S.players.forEach(p => {
        if (!playedSet.has(p.id) && p.status === 'waiting' && isHere(p)) p.restCount++;
    });
    court.game = null;
    renderAll(); toast(`${court.name} 게임 종료`, 'info');
}

/** 게임 취소 (삭제): 게임수 증가 없이 선수를 대기로 복귀 */
function cancelGame(cid) {
    const court = S.courts.find(x => x.id === cid);
    if (!court?.game) return;
    if (!confirm(`${court.name} 게임을 취소하시겠습니까?\n(게임수에 반영되지 않습니다)`)) return;
    clearInterval(S.timers[cid]); delete S.timers[cid];
    const playedIds = [...court.game.teamA, ...court.game.teamB];
    // 코트에 있는 동안 끝난 게임 수만큼 쉰 것으로 되돌림
    const missed = S.gameLog.length - (court.game.logAt ?? S.gameLog.length);
    playedIds.forEach(pid => {
        const p = S.players.find(x => x.id === pid);
        if (p) { p.status = 'waiting'; p.restCount += missed; p.streak = Math.max(0, (p.streak || 0) - 1); }
    });
    court.game = null;
    renderAll(); toast(`${court.name} 게임 취소됨 (기록 미반영)`, 'info');
}

function autoAssign() {
    while (S.queue.length > 0) {
        const empty = S.courts.find(c => !c.game);
        if (!empty) break;
        startGame(empty.id);
        if (!empty.game) break;
    }
}

// ============ PLAYER MANAGEMENT ============
function addManual() {
    const name = $('#inpName').value.trim();
    if (!name) { toast('이름을 입력하세요', 'err'); return; }
    if (S.players.some(p => p.name === name)) { toast('이미 등록된 이름', 'err'); return; }
    newPlayer(name, $('#inpLevel').value, $('#inpGender').value);
    $('#inpName').value = '';
    closeModal('modalAdd'); renderAll(); toast(`${name} 추가됨`, 'ok');
}

/** 이 선수가 들어 있는 대기 게임 */
function queuedGame(pid) { return S.queue.find(g => g.teamA.includes(pid) || g.teamB.includes(pid)); }
function dropQueuedGames(pid) { S.queue = S.queue.filter(g => !g.teamA.includes(pid) && !g.teamB.includes(pid)); }

function removePlayer(pid) {
    const p = S.players.find(x => x.id === pid);
    if (p?.status === 'playing') { toast('게임중 삭제 불가', 'err'); return; }
    dropQueuedGames(pid);
    S.players = S.players.filter(x => x.id !== pid);
    S.selectedIds = S.selectedIds.filter(x => x !== pid);
    S.pairs = S.pairs.filter(pr => !pr.includes(pid));
    renderAll();
}

// ---- 선수 삭제 확인 (실수로 X 눌러 정보 날리는 사고 방지) ----
let _pendingDelId = null;
function confirmRemovePlayer(pid) {
    const p = S.players.find(x => x.id === pid);
    if (!p) return;
    if (p.status === 'playing') { toast('게임중 삭제 불가', 'err'); return; }
    _pendingDelId = pid;
    $('#delPlayerName').textContent = p.name;
    $('#delPlayerInfo').textContent = `${p.level}급 · ${p.gender} · ${p.gameCount}게임 · ${p.restCount}쉼` + (queuedGame(pid) ? ' · 편성된 대기 게임도 취소됩니다' : '');
    $('#modalDelPlayer').classList.add('show');
}
function doRemovePlayer() {
    const pid = _pendingDelId;
    _pendingDelId = null;
    closeModal('modalDelPlayer');
    if (pid) {
        const p = S.players.find(x => x.id === pid);
        removePlayer(pid);
        if (p) toast(`${p.name} 삭제됨`, 'info');
    }
}

function toggleShuttle(pid, evt, confirmed = false) {
    evt?.stopPropagation();
    const p = S.players.find(x => x.id === pid);
    if (!p) return;
    // 늦참인데 잘못 체크했다가 해제하면 체크 전으로 되돌림 (이미 게임한 선수는 실제로 온 것이므로 제외)
    const undo = p.shuttle && !p.gameCount && p.status !== 'playing' && p.lateUndo;
    const g = undo && queuedGame(pid);
    if (g && !confirmed) { noticeQueued(p, g, '늦참', () => toggleShuttle(pid, null, true)); return; }
    const wasHere = isHere(p);
    p.shuttle = !p.shuttle;
    if (p.shuttle) {
        p.lateUndo = null;
        if (p.status === 'late') {
            if (!p.gameCount) p.lateUndo = { restCount:p.restCount, arrivedAt:p.arrivedAt || null, arrivedBy:p.arrivedBy || null, adj:p.adj || 0, bonus:p.bonus || 0, pausedAt:p.pausedAt ?? null };
            setStatus(p, 'waiting');
        }
        arrive(p, 'shuttle', wasHere);
    } else if (undo) {
        if (g) dropQueuedGames(pid);
        setStatus(p, 'late');
        Object.assign(p, undo, { lateUndo:null });
    } else if (p.arrivedBy === 'shuttle' && !p.gameCount && p.status !== 'playing') {
        // 잘못 체크했다가 해제한 경우 도착도 취소
        p.arrivedAt = null; p.adj = 0; p.bonus = 0;
    }
    renderAll();
    toast(`${p.name} 셔틀콕 ${p.shuttle ? '제출' : '미제출'}${undo ? ' · 늦참으로 되돌림' : ''}`, 'info');
}

function toggleSelect(pid, confirmed = false) {
    const p = S.players.find(x => x.id === pid);
    if (!p || p.status === 'playing' || p.status === 'late') return;
    // 대기게임(대기열)에 이미 편성된 인원은 게임중인 인원과 동일하게 선택 불가
    if (S.queue.some(g => g.teamA.includes(pid) || g.teamB.includes(pid))) {
        toast('이미 대기게임에 편성된 인원입니다', 'info');
        return;
    }
    if (!p.selected && S.selectedIds.length >= 4) { toast('4명까지 선택할 수 있습니다', 'info'); return; }
    const pair = S.pairs.find(pr => pr.includes(pid));
    if (!p.selected && !confirmed && pair && S.selectedIds.includes(partnerOf(pid)) && pairGames(pair) >= CONFIG.PAIR_MAX) {
        noticePairFull(pair, () => toggleSelect(pid, true));
        return;
    }
    setStatus(p, 'waiting');
    p.selected = !p.selected;
    if (p.selected) S.selectedIds.push(pid);
    else S.selectedIds = S.selectedIds.filter(x => x !== pid);
    renderPlayers(); renderPreview();
}

function clearSelection() {
    S.selectedIds.forEach(id => { const p = S.players.find(x => x.id === id); if (p) p.selected = false; });
    S.selectedIds = [];
    renderPlayers(); renderPreview();
}

// ---- STATUS DROPDOWN ----
let dropdownTarget = null;
function showStatusDropdown(pid, evt) {
    evt.stopPropagation();
    const p = S.players.find(x => x.id === pid);
    if (!p || p.status === 'playing') return;
    dropdownTarget = pid;
    const dd = $('#statusDropdown');
    const rect = evt.target.getBoundingClientRect();
    dd.style.top = (rect.bottom + 4) + 'px';
    dd.style.left = Math.min(rect.left, window.innerWidth - 120) + 'px';
    dd.classList.add('show');
}

function changeStatus(newStatus) {
    if (!dropdownTarget) return;
    const p = S.players.find(x => x.id === dropdownTarget);
    if (p) changeStatusDirect(p.id, newStatus);
    $('#statusDropdown').classList.remove('show');
    dropdownTarget = null;
}

/** 대기 게임에 편성된 선수의 상태를 바꾸기 전 안내 */
function noticeQueued(p, g, label, fn) {
    renderPlayers(); // 안내창을 그냥 닫아도 목록의 표시가 원래대로 남도록
    const others = [...g.teamA, ...g.teamB].filter(id => id !== p.id).map(id => S.players.find(x => x.id === id)?.name).filter(Boolean);
    showNotice({
        title:'대기 게임에 편성된 선수입니다', head:`${p.name} → ${label}`, info:`함께 편성: ${others.join(' · ')}`,
        desc:`${label}으로 바꾸면 이 대기 게임이 취소됩니다.<br>나머지 선수는 다시 편성할 수 있습니다.`,
        sub:{ label:'그대로 두기' },
        main:{ label:'게임 취소하고 변경', fn },
    });
}

/** select 드롭다운에서 직접 상태 변경 */
function changeStatusDirect(pid, newStatus, confirmed = false) {
    const p = S.players.find(x => x.id === pid);
    if (!p || p.status === 'playing') return;
    const label = newStatus === 'waiting' ? '대기' : newStatus === 'resting' ? '휴식' : '늦참';
    const g = newStatus !== 'waiting' && queuedGame(pid);
    if (g && !confirmed) {
        noticeQueued(p, g, label, () => changeStatusDirect(pid, newStatus, true));
        return;
    }
    if (g) dropQueuedGames(pid);
    p.lateUndo = null; // 직접 바꾼 상태를 우선
    setStatus(p, newStatus);
    renderAll();
    toast(`${p.name} → ${label}`, 'info');
}

// ============ 도착 · 상태 전환 ============
/** 오늘 셔틀콕 체크를 쓰는 날인지 (한 명이라도 체크했으면 체크 = 도착으로 봄) */
function shuttleMode() { return S.players.some(p => p.shuttle); }

/** 실제로 와 있는 사람인지. 아니면 자동 매칭 · 추천 · 쉼 계산에서 제외 */
function isHere(p) {
    if (p.status === 'late') return false;
    return !shuttleMode() || !!(p.shuttle || p.arrivedAt) || p.gameCount > 0 || p.status === 'playing';
}

/** 다른 사람들의 평균 게임 수에 맞춰 순서를 정하도록 가산점(adj)을 줌. 실제 게임 수는 그대로 */
function matchAverage(p) {
    const X = matchContext();
    const others = X.active.filter(x => x.id !== p.id);
    if (!others.length) return;
    const avg = others.reduce((s, x) => s + X.played(x), 0) / others.length;
    p.adj = Math.max(0, Math.round(avg) - (X.count[p.id] || 0));
}

/** 늦게 온 사람: 첫 게임만 조금 우선하고 그다음부터는 평균에 맞춤. 첫 게임이 끝나기 전이면 제때 온 사람 */
function joinLate(p) {
    if (p.gameCount > 0 || !S.gameLog.length) return;
    matchAverage(p);
    p.bonus = Math.max(0, CONFIG.LATE_REST_BONUS - p.restCount);
}

/** 도착 처리 (셔틀콕 체크 · 늦참 해제 · 직접 매칭) */
function arrive(p, by, wasHere = isHere(p)) {
    if (p.arrivedAt) return;
    p.arrivedAt = Date.now();
    p.arrivedBy = by;
    if (!wasHere) joinLate(p);
}

/** 명단에 추가. 셔틀콕을 쓰지 않는 날은 추가하면 바로 매칭 대상이라 늦게 온 사람인지 여기서 판단 */
function newPlayer(name, level, gender) {
    const p = { id:genId('player'), name, level, gender, status:'waiting', gameCount:0, restCount:0, selected:false, shuttle:false };
    S.players.push(p);
    if (!shuttleMode()) joinLate(p);
}

function setStatus(p, next) {
    const prev = p.status;
    if (prev === next) return;
    if (prev === 'waiting') p.pausedAt = S.gameLog.length;
    p.status = next;
    if (next !== 'waiting') {
        p.selected = false;
        S.selectedIds = S.selectedIds.filter(id => id !== p.id);
        return;
    }
    if (prev === 'late' && !p.arrivedAt && !p.gameCount) { arrive(p, 'status', false); return; }
    // 쉬는 동안 다른 게임이 끝났을 때만 평균에 맞춤 (잘못 눌렀다 되돌린 경우는 그대로)
    if (isHere(p) && S.gameLog.length > (p.pausedAt ?? S.gameLog.length)) { matchAverage(p); p.streak = 0; }
}

// ============ MATCHING ENGINE ============
// 점수는 낮을수록 좋은 매칭. 값은 시뮬레이션으로 정한 것이라 하나만 바꿔도 전체 균형이 달라짐
const SPREAD_COST = [0, 3, 40, 170, 450, 900];   // 급수 차이별
const DIFF_COST = [0, 3, 60, 250, 600, 900];     // 팀 합 차이별
const costAt = (table, n) => table[Math.min(n, table.length - 1)];
/** 같은 팀 남자가 여자보다 급수가 높으면 0, 같으면 6, 낮으면 큰 감점 */
const manLowCost = gap => gap > 0 ? 0 : gap === 0 ? 6 : -150 * gap;
const idKey = (a, b) => a < b ? `${a}|${b}` : `${b}|${a}`;

/** 남복 / 여복 / 혼복 / 남3·여1 / 여3·남1 */
function kindOf(four) {
    return ['여복', '여3·남1', '혼복', '남3·여1', '남복'][four.filter(p => p.gender === '남').length];
}

/** 기록 · 시트에 남기는 유형. 3:1은 기존과 같이 '혼합' */
function getGameType(four) {
    const kind = kindOf(four);
    return kind.includes('3') ? '혼합' : kind;
}

function limitsFor(waiting) { return CONFIG.LIMITS.find(l => waiting >= l.minWaiting); }

/** 완료 + 진행중 + 대기 게임에서 매칭에 필요한 집계를 한 번에 계산. edit: 사람을 바꾸는 중인 대기 게임. 아직 짜지 않은 게임으로 보고 셈 */
function matchContext(edit = null) {
    const byId = new Map(S.players.map(p => [p.id, p]));
    const byName = new Map(S.players.map(p => [p.name, p]));
    const X = { count:{}, meet:{}, partner:{}, mixed:{}, threeOne:{}, oneThree:{}, games:[], kinds:[] };
    const inc = (o, k) => { o[k] = (o[k] || 0) + 1; };
    const live = [...S.courts.map(c => c.game).filter(Boolean), ...S.queue.filter(g => g !== edit)].map(g => [g.teamA, g.teamB].map(t => t.map(id => byId.get(id))));
    const done = S.gameLog.map(g => [g.teamA, g.teamB].map(t => t.map(p => byName.get(p.name))));
    for (const teams of [...done, ...live]) {
        const [tA, tB] = teams.map(t => t.filter(Boolean)); // 삭제된 선수 제외
        const four = [...tA, ...tB];
        X.games.push(four.map(p => p.id));
        four.forEach((p, i) => {
            inc(X.count, p.id);
            four.slice(i + 1).forEach(q => inc(X.meet, idKey(p.id, q.id)));
        });
        [tA, tB].forEach(t => { if (t.length === 2) inc(X.partner, idKey(t[0].id, t[1].id)); });
        if (four.length < 4) continue;
        const kind = kindOf(four);
        X.kinds.push(kind);
        const tally = { '혼복':X.mixed, '남3·여1':X.threeOne, '여3·남1':X.oneThree }[kind];
        if (tally) four.forEach(p => inc(tally, p.id));
    }
    X.recentMixed = X.kinds.slice(-CONFIG.MIXED_RECENT).filter(k => k === '혼복').length;
    X.active = S.players.filter(p => (p.status === 'waiting' || p.status === 'playing') && isHere(p));
    X.waiting = X.active.length - 4 * S.courts.length;
    X.lim = limitsFor(X.waiting);
    X.restAuto = Math.max(CONFIG.REST_MIN, Math.floor(X.waiting / 4) + CONFIG.REST_OVER);
    X.restLimit = S.restPick || X.restAuto;
    X.played = p => (X.count[p.id] || 0) + (p.adj || 0);
    X.minPlayed = Math.min(...X.active.map(X.played));
    // 지금 짜는 게임보다 먼저 들어갈 대기 게임 수 (빈 코트에 바로 들어갈 게임은 제외)
    X.ahead = Math.max(0, (edit ? S.queue.indexOf(edit) : S.queue.length) - S.courts.filter(c => !c.game).length);
    X.rest = p => p.restCount + (p.bonus || 0) + X.ahead;
    const isActive = id => X.active.some(p => p.id === id);
    X.pairs = S.pairs.map(pr => ({ ids:pr, on:pairGames(pr) < CONFIG.PAIR_MAX && pr.every(isActive), full:pairGames(pr) >= CONFIG.PAIR_MAX }));
    return X;
}

/** 3:1에서 소수 성별의 급수 보정: 남3·여1은 여자를 한 급수 낮게, 여3·남1은 남자를 한 급수 높게 */
function handicapLevel(p, kind) {
    const lv = lvVal(p.level);
    if (kind === '남3·여1' && p.gender === '여') return lv - 1;
    if (kind === '여3·남1' && p.gender === '남') return lv + 1;
    return lv;
}

const isPair = (a, b) => S.pairs.some(pr => pr.includes(a) && pr.includes(b));

/** 4명을 두 팀으로 나누는 가장 좋은 방법. 고정 파트너는 항상 같은 팀 */
function bestSplit(four, X) {
    const kind = kindOf(four);
    const options = [[0,1,2,3], [0,2,1,3], [0,3,1,2]].map(o => o.map(i => four[i]))
        .filter(s => !S.pairs.some(pr => {
            const idx = pr.map(id => s.findIndex(p => p.id === id));
            return idx[0] >= 0 && idx[1] >= 0 && (idx[0] >> 1) !== (idx[1] >> 1);
        }));
    const isMixedTeams = s => s[0].gender !== s[1].gender && s[2].gender !== s[3].gender;
    const proper = kind === '혼복' ? options.filter(isMixedTeams) : options;
    let best = null;
    // 동성 고정 파트너가 낀 2:2는 남녀 팀으로 나눌 수 없어 직접 매칭에서만 남복조 대 여복조로 허용
    for (const s of (proper.length ? proper : options)) {
        const v = s.map(p => handicapLevel(p, kind));
        const sumA = v[0] + v[1], sumB = v[2] + v[3], diff = Math.abs(sumA - sumB);
        let cost = costAt(DIFF_COST, diff), spread = Math.max(...v) - Math.min(...v), manLow = 0;
        for (const t of [[s[0], s[1]], [s[2], s[3]]]) {
            if (!isPair(t[0].id, t[1].id)) cost += 60 * (X.partner[idKey(t[0].id, t[1].id)] || 0);
            if (t[0].gender === t[1].gender) continue;
            const man = t.find(p => p.gender === '남'), woman = t.find(p => p.gender === '여');
            const gap = lvVal(man.level) - lvVal(woman.level);
            if (kind === '남3·여1') { if (-gap > 1) cost += 100; }  // 파트너는 한 급수 아래 남자 우선
            else { cost += manLowCost(gap); if (gap < 0) manLow++; }
        }
        if (kind === '혼복' && proper.length) {
            // 혼복은 남자끼리, 여자끼리 급수를 비교
            const gapOf = g => { const [a, b] = s.filter(p => p.gender === g).map(p => lvVal(p.level)); return Math.abs(a - b); };
            const m = gapOf('남'), f = gapOf('여');
            cost += costAt(SPREAD_COST, m) + costAt(SPREAD_COST, f);
            spread = Math.max(m, f);
        } else cost += costAt(SPREAD_COST, spread);
        if (!best || cost < best.cost) best = { teamA:s.slice(0, 2), teamB:s.slice(2), sumA, sumB, diff, cost, spread, manLow, proper:!!proper.length };
    }
    return { ...best, kind };
}

/** 남3·여1에 어울리는 급수인지: 여자 C급 이상, 남자는 모두 1~2급수 아래 */
function isThreeOneOK(four) {
    const w = lvVal(four.find(p => p.gender === '여').level);
    return w >= 3 && four.every(p => p.gender === '여' || (w - lvVal(p.level) >= 1 && w - lvVal(p.level) <= 2));
}

/**
 * 4명 조합 평가 → { score, split, warns, overMet }
 * fixed: 직접 고른 사람들. 이들끼리 이미 정해진 문제는 추천을 막지 않도록 warns에서 제외
 */
/** 고정 파트너가 아닌데 같은 게임에 CONFIG.REPEAT_MIN번 이상 함께 들어간 인원. within: 이 사람들 안에서만 찾음 */
function repeatGroups(X, within = null) {
    const count = new Map();
    for (const game of X.games) {
        const ids = game.filter(id => !within || within.includes(id)).sort();
        for (let mask = 1; mask < 1 << ids.length; mask++) {
            const g = ids.filter((_, i) => mask >> i & 1);
            if (g.length > 1) count.set(g.join('|'), (count.get(g.join('|')) || 0) + 1);
        }
    }
    const kept = [];
    [...count].map(([k, n]) => ({ ids:k.split('|'), n }))
        .filter(g => g.n >= CONFIG.REPEAT_MIN && !S.pairs.some(pr => pr.every(id => g.ids.includes(id))))
        .sort((a, b) => b.ids.length - a.ids.length || b.n - a.n)
        // 3명으로 이미 보여 준 횟수를 그 안의 2명으로 또 보여 주지 않음
        .forEach(g => { if (!kept.some(k => k.n >= g.n && g.ids.every(id => k.ids.includes(id)))) kept.push(g); });
    return kept.sort((a, b) => b.n - a.n || b.ids.length - a.ids.length);
}
function repeatHtml(groups, label) {
    if (!groups.length) return '';
    const name = id => S.players.find(p => p.id === id);
    return `<div class="repeat-box">
        <div class="repeat-head"><i data-lucide="repeat"></i>계속 같이 뛴 인원${groups.length > 1 ? `<span>${groups.length}</span>` : ''}</div>
        <div class="repeat-list${groups.length > 2 ? ' many' : ''}">${groups.map(g => `<div class="repeat-row"><span class="repeat-names">${g.ids.map(id => `<span>${name(id).name}</span>`).join('')}</span><b>${label(g.n)}</b></div>`).join('')}</div>
    </div>`;
}

/** 직접 매칭의 팀 나누기. 자동 매칭 점수는 쓰지 않고 급수 합이 가장 비슷하게 (고정 파트너 · 남녀 팀은 유지, 합이 같으면 덜 뛴 파트너끼리) */
function manualSplit(four, X) {
    const kind = kindOf(four);
    return [[0,1,2,3], [0,2,1,3], [0,3,1,2]].map(o => {
        const s = o.map(i => four[i]), v = s.map(p => handicapLevel(p, kind));
        const teamA = s.slice(0, 2), teamB = s.slice(2), sumA = v[0] + v[1], sumB = v[2] + v[3];
        const apart = S.pairs.filter(pr => pr.every(id => s.some(p => p.id === id)) && ![teamA, teamB].some(t => pr.every(id => t.some(p => p.id === id)))).length;
        const sameGender = kind === '혼복' && s[0].gender === s[1].gender ? 1 : 0;
        const again = [teamA, teamB].reduce((n, t) => n + (X.partner[idKey(t[0].id, t[1].id)] || 0), 0);
        return { teamA, teamB, sumA, sumB, order:[apart, sameGender, Math.abs(sumA - sumB), again] };
    }).sort((a, b) => { const i = a.order.findIndex((x, i) => x !== b.order[i]); return i < 0 ? 0 : a.order[i] - b.order[i]; })[0];
}

function evalFour(four, X, fixed = []) {
    const split = bestSplit(four, X), kind = split.kind, lim = X.lim;
    const isFixed = (...ps) => ps.every(p => fixed.includes(p.id));
    const warns = [], counts = []; // counts: 급수와 상관없는 횟수 안내. 직접 매칭에서는 이것만 표시
    let overMet = false; // 같은 상대 기준을 넘김 (화면에는 repeatGroups로 묶어서 표시)
    let score = split.cost;
    if (kind === '혼복') score += CONFIG.MIXED_RECENT_COST * X.recentMixed;
    if (!split.proper) warns.push('고정 파트너 때문에 남녀 팀으로 나눌 수 없음');
    if (kind === '남3·여1' && !isThreeOneOK(four)) { score += 1000; warns.push('남3·여1은 여자 C급 이상과 1~2급수 아래 남자만 권장'); }
    if (split.diff >= 2) warns.push(`팀 합 차이 ${split.diff}점`);
    if (split.spread >= 3) warns.push('급수 차이가 큼');
    if (split.manLow) warns.push('남자가 파트너 여자보다 급수가 낮음');

    const over = (p, tally, max, label) => {
        const n = tally[p.id] || 0;
        if (n < max) return;
        score += 400 * (n - max + 1);
        counts.push(`${p.name} ${label} ${n + 1}게임째 (최대 ${max})`);
    };
    four.forEach((p, i) => {
        if (kind === '혼복' && p.gender === '여') over(p, X.mixed, lim.mixed, '혼복');
        if (kind === '혼복') score += CONFIG.MIXED_AGAIN_COST * (X.mixed[p.id] || 0);
        if (kind === '남3·여1' && p.gender === '여') over(p, X.threeOne, CONFIG.THREE_ONE_MAX, '남3·여1');
        if (kind === '여3·남1') over(p, X.oneThree, CONFIG.ONE_THREE_MAX, '여3·남1');

        const more = X.played(p) - X.minPlayed, rest = X.rest(p), left = X.restLimit - rest;
        score += 22 * more + 14 * more * more;
        score -= 6 * rest + (left <= 0 ? 3000 * (1 - left) : left === 1 ? 250 : left === 2 ? 60 : 0);
        if ((p.streak || 0) >= CONFIG.MAX_STREAK && rest === 0) {
            score += 20000;
            if (!isFixed(p)) counts.push(`${p.name} ${CONFIG.MAX_STREAK + 1}연속 출전`);
        }
        for (const q of four.slice(i + 1)) {
            if (isPair(p.id, q.id)) continue;
            const m = X.meet[idKey(p.id, q.id)] || 0;
            score += m >= lim.meet ? 900 * (m - lim.meet + 1) : m === lim.meet - 1 ? 45 : 6 * m * m;
            if (m >= lim.meet && !isFixed(p, q)) overMet = true;
        }
    });
    return { score, split, warns:[...warns, ...counts], counts, overMet, kind };
}

/** 고정 파트너 규칙: 3게임 전에는 항상 함께, 3게임을 채우면 자동으로는 함께 넣지 않음 */
function pairsAllowed(ids, X, fixed = [], canAdd = () => true) {
    return X.pairs.every(({ ids:[a, b], on, full }) => {
        const hasA = ids.includes(a), hasB = ids.includes(b);
        if (hasA && hasB) return !full || (fixed.includes(a) && fixed.includes(b));
        if (!on || hasA === hasB) return true;
        const inId = hasA ? a : b, outId = hasA ? b : a;
        return fixed.includes(inId) && !canAdd(outId); // 이미 고른 사람의 파트너가 게임중이면 따로 매칭
    });
}

/** base에 pool에서 필요한 만큼 채운 4명을 모두 돌며 fn 호출 */
function eachFour(base, pool, fn) {
    const walk = (picked, from) => {
        if (picked.length === 4) { fn(picked); return; }
        for (let i = from; i <= pool.length - (4 - picked.length); i++) walk([...picked, pool[i]], i + 1);
    };
    walk(base, 0);
}

const TYPE_KIND = { doubles_m:'남복', doubles_f:'여복', mixed:'혼복' };

function findBestFour(pool, X, onlyKind) {
    let best = null;
    eachFour([], pool, four => {
        const kind = kindOf(four);
        if (onlyKind && kind !== onlyKind) return;
        if (kind === '남3·여1' && !isThreeOneOK(four)) return;
        if (!pairsAllowed(four.map(p => p.id), X)) return;
        const r = evalFour(four, X);
        if (!r.split.proper) return;
        const score = r.score + Math.random() * 4; // 비슷한 조합 사이의 무작위성
        if (!best || score < best.score) best = { ...r, score };
    });
    return best;
}

/**
 * 직접 매칭 추천: 지금 고른 사람과 함께 규칙에 맞는 게임을 만들 수 있는 인원을 유형별로 정리
 * → [{ kind, people:[선수...] }] (people이 비면 규칙에 맞는 인원이 없는 유형)
 * swap: 대기열에서 사람을 바꾸는 중이면 { game, stay }. 남는 세 명을 고른 것으로 보고, 그 게임의 지금 유형을 먼저 보여줌
 */
function recommend(swap = null) {
    const sel = (swap ? swap.stay : S.selectedIds).map(id => S.players.find(p => p.id === id)).filter(Boolean);
    if (!sel.length || sel.length >= 4) return [];
    const X = matchContext(swap?.game), fixed = sel.map(p => p.id);
    const pool = getAvailable().filter(p => isHere(p) && !fixed.includes(p.id));
    const canAdd = id => pool.some(p => p.id === id);
    const only = swap ? null : TYPE_KIND[S.matchType];
    const now = swap && kindOf([...swap.game.teamA, ...swap.game.teamB].map(id => S.players.find(p => p.id === id)));
    const best = { '남복':new Map(), '여복':new Map(), '혼복':new Map(), '남3·여1':new Map(), '여3·남1':new Map() };
    eachFour(sel, pool, four => {
        const kind = kindOf(four);
        if (only && kind !== only) return;
        if (!pairsAllowed(four.map(p => p.id), X, fixed, canAdd)) return;
        const r = evalFour(four, X, fixed);
        if (r.warns.length || r.overMet) return;
        four.slice(sel.length).forEach(p => { if (!(best[kind].get(p) <= r.score)) best[kind].set(p, r.score); });
    });
    const men = sel.filter(p => p.gender === '남').length, women = sel.length - men;
    const possible = { '남복':!women, '여복':!men, '혼복':men <= 2 && women <= 2 };
    // 남녀가 모두 더 필요한 유형은 남녀를 반씩 추천
    const top = m => {
        const sorted = [...m].sort((a, b) => a[1] - b[1]).map(e => e[0]);
        const half = CONFIG.RECO_COUNT / 2, of = g => sorted.filter(p => p.gender === g);
        const [f, mm] = [of('여'), of('남')];
        return (f.length && mm.length ? [...f.slice(0, half), ...mm.slice(0, half)] : sorted.slice(0, CONFIG.RECO_COUNT));
    };
    return Object.entries(best)
        .map(([kind, m]) => ({ kind, people:top(m) }))
        .filter(g => g.people.length || (possible[g.kind] && (!only || only === g.kind)))
        .sort((a, b) => (b.kind === now) - (a.kind === now));
}

// ============ 고정 파트너 ============
function partnerOf(id) {
    const pr = S.pairs.find(x => x.includes(id));
    return pr ? pr.find(x => x !== id) : null;
}

/** 페어가 같은 팀으로 편성된 게임 수 (완료 + 진행중 + 대기열) */
function pairGames([a, b]) {
    const nameOf = id => S.players.find(p => p.id === id)?.name;
    const na = nameOf(a), nb = nameOf(b);
    const done = S.gameLog.filter(g => [g.teamA, g.teamB].some(t => t.some(p => p.name === na) && t.some(p => p.name === nb))).length;
    const live = [...S.courts.map(c => c.game).filter(Boolean), ...S.queue]
        .filter(g => [g.teamA, g.teamB].some(t => t.includes(a) && t.includes(b))).length;
    return done + live;
}

function addPair() {
    if (S.selectedIds.length !== 2 || S.selectedIds.some(partnerOf)) return;
    S.pairs.push([...S.selectedIds]);
    clearSelection(); renderAll(); toast('고정 파트너 등록', 'ok');
}

function removePair(i, evt) {
    evt.stopPropagation();
    S.pairs.splice(i, 1);
    renderAll();
}

/** 3게임을 채운 고정 파트너를 직접 매칭으로 넣을 때의 안내 */
function noticePairFull(pr, onAdd) {
    const n = pairGames(pr);
    showNotice({
        title: '고정 파트너 안내',
        head: pr.map(id => S.players.find(p => p.id === id)?.name).join(' · '),
        info: n > CONFIG.PAIR_MAX ? `고정 파트너로 ${n}게임을 함께 했습니다` : `고정 파트너 ${CONFIG.PAIR_MAX}게임을 모두 채웠습니다`,
        desc: '자동 매칭에서는 더 이상 함께 편성되지 않습니다.<br>직접 매칭으로 추가할까요?',
        sub: { label:'취소' }, main: { label:'추가', fn:onAdd },
    });
}

/** 고정 파트너 패널에서 페어 클릭 → 두 명을 한 번에 선택 (다시 누르면 해제) */
function selectPair(i, confirmed) {
    const pr = S.pairs[i];
    const ps = (pr || []).map(id => S.players.find(p => p.id === id));
    if (ps.length !== 2 || ps.some(p => !p)) return;
    if (ps.every(p => p.selected)) { ps.forEach(p => toggleSelect(p.id)); return; }
    const busy = ps.find(p => p.status === 'playing' || p.status === 'late' || S.queue.some(g => g.teamA.includes(p.id) || g.teamB.includes(p.id)));
    if (busy) { toast(`${busy.name}: 게임중 · 늦참 · 대기게임 편성 중에는 선택 불가`, 'info'); return; }
    if (S.selectedIds.filter(id => !pr.includes(id)).length > 2) { toast('남은 자리가 2명보다 적습니다', 'err'); return; }
    if (pairGames(pr) >= CONFIG.PAIR_MAX && !confirmed) { noticePairFull(pr, () => selectPair(i, true)); return; }
    ps.filter(p => !p.selected).forEach(p => toggleSelect(p.id, true));
}

function renderPairs() {
    $('#pairCount').textContent = S.pairs.length;
    const list = $('#pairList');
    if (!S.pairs.length) { list.innerHTML = '<div class="queue-empty">대기 인원에서 2명 선택 후 "파트너 고정"</div>'; return; }
    list.innerHTML = S.pairs.map((pr, i) => {
        const ps = pr.map(id => S.players.find(p => p.id === id)).filter(Boolean);
        const n = pairGames(pr), full = n >= CONFIG.PAIR_MAX;
        return `<div class="pair-chip ${ps.length === 2 && ps.every(p => p.selected) ? 'selected' : ''}" onclick="selectPair(${i})" title="클릭하면 두 명을 매칭에 추가">
            <span>${ps.map(p => p.name).join(' · ')}</span>
            <span class="pair-cnt ${full ? 'warn' : ''}">${n}/${CONFIG.PAIR_MAX}${full ? ' 완료' : '게임'}</span>
            <button class="btn-icon" onclick="removePair(${i},event)" title="고정 해제"><i data-lucide="x"></i></button>
        </div>`;
    }).join('');
}

/** 게임중 · 대기 게임 편성 · 휴식 · 늦참이 아닌 대기자 */
function getAvailable() {
    const busy = new Set([...S.courts.map(c => c.game).filter(Boolean), ...S.queue].flatMap(g => [...g.teamA, ...g.teamB]));
    return S.players.filter(p => p.status === 'waiting' && !busy.has(p.id));
}

// ---- 셔틀콕 미체크 안내 ----
let _absentSeen = ''; // 이미 안내한 미도착 명단. 명단이 바뀌면 다시 안내
function noticeAbsent(absent) {
    const list = $('#arriveList'), btn = $('#btnArriveMatch');
    $('#arriveCount').textContent = `셔틀콕 미체크 ${absent.length}명은 매칭에서 빠집니다`;
    list.innerHTML = absent.map(p => `<button class="arrive-chip" data-id="${p.id}">${p.name}</button>`).join('');
    const picked = () => [...list.querySelectorAll('.active')].map(e => S.players.find(p => p.id === e.dataset.id)).filter(Boolean);
    const label = () => { const n = picked().length; btn.textContent = n ? `${n}명 도착 처리 후 매칭` : '이대로 매칭'; };
    list.querySelectorAll('.arrive-chip').forEach(e => e.onclick = () => { e.classList.toggle('active'); label(); });
    label();
    btn.onclick = () => {
        picked().forEach(p => arrive(p, 'notice'));
        _absentSeen = absentKey(absentPlayers());
        closeModal('modalArrive'); renderAll(); autoMatch();
    };
    $('#modalArrive').classList.add('show');
}
const absentPlayers = () => S.players.filter(p => p.status === 'waiting' && !isHere(p));
const absentKey = ps => ps.map(p => p.id).sort().join(',');

/** 자동 매칭. force: 대기 게임 안내에서 '그래도 추가'를 누른 경우 */
function autoMatch(force = false) {
    const absent = absentPlayers();
    if (absent.length && absentKey(absent) !== _absentSeen) { noticeAbsent(absent); return; }

    const kind = TYPE_KIND[S.matchType];
    const pool = getAvailable().filter(isHere);
    const men = pool.filter(p => p.gender === '남').length, women = pool.length - men;
    if (pool.length < 4) {
        showNotice({ title:'매칭할 인원이 부족합니다', head:`기다리는 사람 ${pool.length}명`, desc:'4명이 필요합니다. 게임이 끝난 뒤 다시 눌러 주세요.', main:{ label:'확인' } });
        return;
    }
    if (kind === '남복' && men < 4) { toast('대기중인 남자 4명 이상 필요', 'err'); return; }
    if (kind === '여복' && women < 4) { toast('대기중인 여자 4명 이상 필요', 'err'); return; }
    if (kind === '혼복' && (men < 2 || women < 2)) { toast('남녀 각 2명 이상 필요', 'err'); return; }

    const X = matchContext();
    const emptyCourts = S.courts.filter(c => !c.game).length;
    if (!force && S.queue.length >= emptyCourts + X.lim.queue) {
        const sub = { label:'그래도 추가', fn:() => autoMatch(true) };
        if (!X.lim.queue && !S.queue.length) showNotice({
            title:'지금은 대기 게임을 짜지 않는 게 좋습니다', head:`기다리는 사람이 ${pool.length}명뿐입니다`,
            desc:'미리 짜면 같은 사람끼리 계속 묶일 수 있습니다.<br>게임이 끝난 뒤 누르면 방금 끝난 4명까지 섞어서 매칭합니다.',
            sub, main:{ label:'끝나면 짜기' },
        });
        else showNotice({
            title:'대기 게임이 이미 있습니다', head:`대기 ${S.queue.length}개 / 권장 ${emptyCourts + X.lim.queue}개`,
            desc:'대기 게임을 더 짜면 고를 수 있는 사람이 줄어듭니다.<br>대기 게임이 시작된 뒤 다시 눌러 주세요.',
            sub, main:{ label:'나중에 짜기' },
        });
        return;
    }

    const best = findBestFour(pool, X, kind);
    if (!best) { toast('조건에 맞는 매칭이 없습니다', 'err'); return; }
    addToQueue(best.split);
}

function manualMatch() {
    if (S.selectedIds.length !== 4) { toast('4명을 선택해주세요', 'err'); return; }
    const players = S.selectedIds.map(id => S.players.find(p => p.id === id)).filter(Boolean);
    players.forEach(p => arrive(p, 'manual')); // 직접 넣은 사람은 와 있는 사람
    addToQueue(manualSplit(players, matchContext()));
}

function addToQueue({ teamA, teamB }) {
    const four = [...teamA, ...teamB], type = getGameType(four);
    S.queue.push({ id:genId('game'), teamA:teamA.map(p => p.id), teamB:teamB.map(p => p.id), type });
    four.forEach(p => { p.selected = false; });
    S.selectedIds = S.selectedIds.filter(id => !four.some(p => p.id === id));
    renderAll(); toast(`${type} 대기열 추가`, 'ok');
}

function removeFromQueue(gid) { S.queue = S.queue.filter(g => g.id !== gid); renderAll(); }

/** 대기 게임의 한 명(outId)을 기다리는 사람(inId)과 바꿈. 누른 그 자리에 들어가고, 급수 합이 더 맞는 나누기가 있을 때만 직접 매칭처럼 팀을 다시 나눔 */
function swapQueued(gid, outId, inId, confirmed = false) {
    const g = S.queue.find(x => x.id === gid), find = id => S.players.find(p => p.id === id), p = find(inId);
    const ids = g ? [...g.teamA, ...g.teamB] : [];
    if (!ids.includes(outId) || p?.status !== 'waiting' || queuedGame(inId)) return;
    const four = ids.map(id => id === outId ? p : find(id)), has = id => four.some(x => x.id === id);
    const pair = S.pairs.find(pr => pr.includes(inId) && pr.every(has));
    if (pair && !confirmed && pairGames(pair) >= CONFIG.PAIR_MAX) { noticePairFull(pair, () => swapQueued(gid, outId, inId, true)); return; }
    arrive(p, 'manual'); // 직접 넣은 사람은 와 있는 사람
    const X = matchContext(g), sp = manualSplit(four, { partner:{} }), gap = Math.abs(sp.sumA - sp.sumB);
    const notes = [...(gap > 1 ? [`급수 합 ${gap}점 차이`] : []), ...evalFour(four, X).counts, ...repeatGroups(X, four.map(x => x.id)).filter(r => r.ids.includes(inId)).map(r => `${r.ids.map(id => find(id).name).join('·')} 이번이 ${r.n + 1}번째`)];
    // 팀을 다시 나눠도 새로 들어간 사람은 누른 자리에, 나머지는 되도록 있던 자리에 보이게 놓음
    const k = four.indexOf(p), o = k < 2 ? 2 : 0, [mine, other] = sp.teamA.includes(p) ? [sp.teamA, sp.teamB] : [sp.teamB, sp.teamA], seat = [];
    if (four[o] === other[1] || four[o + 1] === other[0]) other.reverse();
    seat[k] = p; seat[k ^ 1] = mine.find(x => x !== p); seat[o] = other[0]; seat[o + 1] = other[1];
    Object.assign(g, { teamA:seat.slice(0, 2).map(x => x.id), teamB:seat.slice(2).map(x => x.id), type:getGameType(four) });
    p.selected = false;
    S.selectedIds = S.selectedIds.filter(id => id !== inId);
    renderAll(); toast([`${find(outId).name} → ${p.name} 교체`, ...notes].join(' · '), 'ok');
}

// ============ RENDERING ============
function renderAll() { renderCourts(); renderPlayers(); renderQueue(); renderPreview(); if (courtsCollapsed) renderCourtsSummary(); refreshGameExportStatus(); refreshAttExportStatus(); saveState(); }

function renderCourts() {
    const el = $('#courtsRow');
    const pN = id => S.players.find(p => p.id === id)?.name || '?';
    const pL = id => S.players.find(p => p.id === id)?.level || 'C';
    const pG = id => S.players.find(p => p.id === id)?.gender || '';

    el.innerHTML = S.courts.map(c => {
        const live = !!c.game;
        const typeClass = live ? `type-${c.game.type}` : '';
        return `
        <div class="court-card ${live?'active':''} ${typeClass}">
            <div class="court-top">
                <div style="display:flex;align-items:center;gap:10px">
                    <span class="court-name">${c.name}</span>
                    ${live?`<span class="court-timer" data-timer="${c.id}">${fmtTime(c.game.elapsed)}</span>`:''}
                </div>
                <div style="display:flex;align-items:center;gap:6px">
                    ${live?`<span class="court-status live">${c.game.type} 진행중</span>`:`<span class="court-status empty">대기</span>`}
                    ${!live?`<button class="btn-icon" onclick="removeCourt('${c.id}')"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>`:''}
                </div>
            </div>
            <div class="court-body">
                ${live?`
                <div class="court-game">
                    <div class="court-team">${c.game.teamA.map(id=>`<div class="team-player"><span class="tp-lv lv-${pL(id)}">${pL(id)}</span><strong>${pN(id)}</strong></div>`).join('')}</div>
                    <div class="court-vs">VS</div>
                    <div class="court-team">${c.game.teamB.map(id=>`<div class="team-player"><span class="tp-lv lv-${pL(id)}">${pL(id)}</span><strong>${pN(id)}</strong></div>`).join('')}</div>
                </div>
                `:`<div class="court-empty">대기중</div>`}
            </div>
            <div class="court-foot">
                ${live
                    ?`<button class="btn btn-cancel" onclick="cancelGame('${c.id}')">취소</button><button class="btn btn-end" onclick="endGame('${c.id}')">종료</button>`
                    :`<button class="btn btn-start" onclick="startGame('${c.id}')" ${!S.queue.length?'disabled':''}>게임 시작</button>`}
            </div>
        </div>`;
    }).join('');
}

function getLastGameTypes(name, count = 5) {
    const types = [];
    for (let i = S.gameLog.length - 1; i >= 0 && types.length < count; i--) {
        const g = S.gameLog[i];
        if ([...g.teamA, ...g.teamB].some(p => p.name === name)) types.push(g.type);
    }
    return types;
}

function getLastGames(name, count = 5) {
    const games = [];
    for (let i = S.gameLog.length - 1; i >= 0 && games.length < count; i--) {
        const g = S.gameLog[i];
        if ([...g.teamA, ...g.teamB].some(p => p.name === name)) games.push(g);
    }
    return games;
}

function playerChip(p, name) {
    const genderCls = p.gender === '남' ? 'male' : 'female';
    return `<span class="log-player ${genderCls}${p.name===name?' me':''}">
        <span class="log-player-lv lv-${p.level}">${p.level}</span>
        ${p.name}
    </span>`;
}

function showPlayerGames(name, idx) {
    const g = getLastGames(name, Infinity)[idx];
    $('#playerGamesTitle').textContent = `${name} · 게임 상세`;
    const list = $('#playerGamesList');
    if (!g) {
        list.innerHTML = '<div style="text-align:center;padding:20px;color:var(--txt3)">게임 기록을 찾을 수 없습니다</div>';
    } else {
        list.innerHTML = `
            <div class="log-item">
                <div class="log-item-head">
                    <div style="display:flex;gap:6px;align-items:center">
                        <span class="log-item-num">#${g.gameNum}</span>
                        <span class="log-item-type ${g.type}">${g.type}</span>
                        <span class="log-item-court">${g.court}</span>
                    </div>
                    <div style="display:flex;gap:8px;align-items:center">
                        <span class="log-item-time">⏱ ${fmtTime(g.duration)}</span>
                        <span class="log-item-time">${g.time}</span>
                    </div>
                </div>
                <div class="log-teams">
                    <div class="log-team">${g.teamA.map(p => playerChip(p, name)).join('')}</div>
                    <span class="log-vs">VS</span>
                    <div class="log-team">${g.teamB.map(p => playerChip(p, name)).join('')}</div>
                </div>
            </div>
        `;
    }
    $('#modalPlayerGames').classList.add('show');
}

let _reco = []; // 직접 매칭 추천 (목록과 매칭 패널이 함께 사용)
function renderPlayers() {
    _reco = recommend();
    const list = $('#playerList');
    const filter = $('.chip.active')?.dataset.filter || 'all', { restLimit } = matchContext();

    // 대기열에 편성된 인원 id (게임중과 동일하게 선택 불가 처리)
    const queuedIds = new Set();
    S.queue.forEach(g => { g.teamA.forEach(id => queuedIds.add(id)); g.teamB.forEach(id => queuedIds.add(id)); });

    let arr = S.players.filter(p => {
        if (filter !== 'all' && p.status !== filter) return false;
        return true;
    });

    // 여자 먼저(가나다) → 남자(가나다)
    arr.sort((a,b) => {
        if (a.gender !== b.gender) return a.gender === '여' ? -1 : 1;
        return a.name.localeCompare(b.name, 'ko');
    });

    if (!arr.length) {
        list.innerHTML = `<div style="text-align:center;padding:24px;color:var(--txt3);font-size:.82rem">${S.players.length ? '조건에 맞는 인원 없음' : '시트에서 회원을 불러오세요'}</div>`;
    } else {
        const header = `<div class="pr-header">
            <span class="h-name">이름</span>
            <span class="h-lv">급수</span>
            <span class="h-gender">성별</span>
            <span class="h-shuttle">콕</span>
            <span class="h-games">게임</span>
            <span class="h-rest">쉼</span>
            <span class="h-status">상태</span>
        </div>`;
        list.innerHTML = header + header.replace('pr-header', 'pr-header pr-header-dup') + arr.map(p => {
            const genderCls = p.gender === '남' ? 'male' : 'female';
            const isQueued = queuedIds.has(p.id) && p.status === 'waiting';
            const restVal = (p.status === 'waiting' || p.status === 'playing') && isHere(p) ? p.restCount : '-';
            const restCls = (p.restCount >= restLimit && p.status === 'waiting') ? 'urgent' : '';
            const typeClsMap = { '남복':'male', '여복':'female', '혼복':'mixed', '혼합':'special' };
            const recoKinds = _reco.filter(g => g.people.includes(p)).map(g => g.kind);
            const lastTypes = getLastGameTypes(p.name, Infinity);
            return `
            <div class="pr ${p.selected?'selected':''} ${recoKinds.length?'reco':''} ${p.status} ${isQueued?'queued':''} gender-${genderCls}" onclick="toggleSelect('${p.id}')">
                <span class="pr-main">
                    <span class="pr-name-wrap">
                        <span class="pr-name">${p.name}</span>
                        ${partnerOf(p.id) ? `<i data-lucide="link" class="pr-pair" title="고정 파트너: ${S.players.find(x => x.id === partnerOf(p.id))?.name || ''}"></i>` : ''}
                    </span>
                    ${recoKinds.length ? `<span class="pr-reco"><b>추천</b>${[...new Set(recoKinds.map(k => k.includes('3') ? '3:1' : k))].map(k => `<span class="reco-kind ${KIND_CLS[k]}">${k}</span>`).join('')}</span>` : ''}
                    <span class="pr-lv lv-${p.level}">${p.level}</span>
                    <span class="pr-gender ${genderCls}">${p.gender}</span>
                    <label class="pr-shuttle-hit" onclick="event.stopPropagation()"><input type="checkbox" class="pr-shuttle" ${p.shuttle?'checked':''} onclick="event.stopPropagation();toggleShuttle('${p.id}',event)" title="셔틀콕 제출"></label>
                    <span class="pr-games${p.gameCount > 0 ? ' has-games' : ''}">${p.gameCount}</span>
                    <span class="pr-rest ${restCls}">${restVal}쉼</span>
                    <select class="pr-status-select" onclick="event.stopPropagation()" onchange="changeStatusDirect('${p.id}',this.value)">
                        <option value="waiting" ${p.status==='waiting'?'selected':''}>대기</option>
                        <option value="playing" ${p.status==='playing'?'selected':''} disabled>게임중</option>
                        <option value="resting" ${p.status==='resting'?'selected':''}>휴식</option>
                        <option value="late" ${p.status==='late'?'selected':''}>늦참</option>
                    </select>
                    ${p.status!=='playing'?`<button class="pr-del" onclick="event.stopPropagation();confirmRemovePlayer('${p.id}')">×</button>`:''}
                </span>
                ${lastTypes.length ? `<span class="pr-lastgames">${lastTypes.map((t,idx) => `<span class="pr-lastgame type-${typeClsMap[t]||''}" onclick="event.stopPropagation();showPlayerGames('${p.name}',${idx})" title="클릭하면 매칭 상대 확인">${t}</span>`).join('')}</span>` : ''}
            </div>`;
        }).join('');
    }
    // 편성 가능: 와 있고 대기 게임에 없는 사람 / 예약: 대기 게임에 편성 / 미도착: 늦참이거나 셔틀콕 미체크
    const waiting = S.players.filter(p => p.status === 'waiting');
    const reserved = waiting.filter(p => queuedIds.has(p.id)).length;
    const free = waiting.filter(p => !queuedIds.has(p.id) && isHere(p)).length;
    $('#repeatSlot').innerHTML = repeatHtml(repeatGroups(matchContext()), n => `${n}게임`);
    $('#cntFree').textContent = free;
    $('#cntReserved').textContent = reserved;
    $('#cntAbsent').textContent = waiting.length - reserved - free + S.players.filter(p => p.status === 'late').length;
}

const KIND_CLS = { '남복':'k-m', '여복':'k-f', '혼복':'k-mix', '남3·여1':'k-sp', '여3·남1':'k-sp', '3:1':'k-sp' };

function renderPreview() {
    const area = $('#previewArea');
    const players = S.selectedIds.map(id => S.players.find(p => p.id === id)).filter(Boolean);
    const count = players.length;
    renderPairs(); // 선택 상태·같이 뛴 횟수가 바뀌는 시점이 미리보기와 같음
    renderRuleInfo();
    $('.panel-match').classList.toggle('selecting', count > 0); // 낮은 화면에서 추천 공간 확보용

    if (count === 0) {
        area.innerHTML = `<div class="preview-empty"><p>대기 인원에서 한 명을 고르면 함께 칠 인원을 추천합니다<br>자동 매칭은 위 버튼을 사용하세요</p></div>`;
        return;
    }
    if (count === 4) {
        const X = matchContext(), { counts, kind } = evalFour(players, X), split = manualSplit(players, X);
        const repeats = repeatGroups(X, S.selectedIds);
        const team = (label, t, sum) => `
                <div class="preview-team">
                    <div class="preview-team-label">${label} (${sum})</div>
                    ${t.map(p=>`<button class="team-player" onclick="toggleSelect('${p.id}')" title="${p.name} 빼기"><span class="pr-lv lv-${p.level}">${p.level}</span><span class="tp-name">${p.name}</span><i data-lucide="x"></i></button>`).join('')}
                </div>`;
        area.innerHTML = `
        <div class="preview-game">
            <span class="preview-label">다음 게임 미리보기</span>
            <span class="preview-type">${kind}</span>
            <div class="preview-teams">
                ${team('TEAM A', split.teamA, split.sumA)}
                <div class="preview-vs">VS</div>
                ${team('TEAM B', split.teamB, split.sumB)}
            </div>
            ${repeatHtml(repeats, n => `이번이 ${n + 1}번째`)}
            ${counts.length ? `<div class="preview-check warn">
                <i data-lucide="alert-triangle"></i>
                <div>${counts.map(w => `<div>${w}</div>`).join('')}</div>
            </div>` : ''}
            <div class="preview-actions">
                <button class="btn btn-ghost-sm" onclick="clearSelection()">취소</button>
                <button class="btn btn-primary-sm" onclick="manualMatch()">대기열 추가</button>
            </div>
        </div>`;
        return;
    }
    const chip = (p, cls) => `<button class="reco-chip ${p.gender === '남' ? 'male' : 'female'} ${cls}" onclick="toggleSelect('${p.id}')" title="${cls ? '선택 해제' : `${p.gameCount}게임 · ${p.restCount}쉼`}"><span class="pr-lv lv-${p.level}">${p.level}</span>${p.name}${cls ? '<i data-lucide="x"></i>' : ''}</button>`;
    area.innerHTML = `
        <div class="reco-box">
            <div class="reco-head">
                <span class="count">${count} / 4</span>
                <span class="reco-guide">${4 - count}명 더 선택하세요</span>
                ${count === 2 && !S.selectedIds.some(partnerOf) ? '<button class="btn btn-ghost-sm" onclick="addPair()"><i data-lucide="link"></i>파트너 고정</button>' : ''}
            </div>
            <div class="reco-chips">${players.map(p => chip(p, 'picked')).join('')}</div>
            <div class="reco-rows">${_reco.map(g => `
                <div class="reco-row">
                    <span class="reco-kind ${KIND_CLS[g.kind]}">${g.kind}</span>
                    <div class="reco-chips">${g.people.length ? g.people.map(p => chip(p, '')).join('') : '<span class="reco-none">규칙에 맞는 인원이 없습니다</span>'}</div>
                </div>`).join('')}
            </div>
        </div>`;
}

/** 지금 인원에 적용되는 기준 표시 */
function renderRuleInfo() {
    const { active, lim, restAuto, restLimit } = matchContext(), auto = !S.restPick, slider = $('#restThreshold');
    slider.value = restLimit;
    slider.disabled = auto;
    $('#restThresholdVal').textContent = `${restLimit}게임`;
    [['#btnRestAuto', auto], ['#btnRestPick', !auto]].forEach(([id, on]) => { $(id).classList.toggle('on', on); $(id).setAttribute('aria-pressed', on); });
    $('#restInfo').textContent = auto ? `${active.length}명 권장값` : `${active.length}명 권장은 ${restAuto}게임`;
    $('#ruleInfo').innerHTML = `참석 <b>${active.length}명</b> 기준: 같은 상대 <b>${lim.meet}번</b> · 여자 혼복 <b>${lim.mixed}게임</b> · 대기 게임 <b>${lim.queue}개</b>`;
}

function renderQueue() {
    const list = $('#queueList');
    $('#queueCount').textContent = S.queue.length;

    const pCard = (id, isPlaying) => {
        const p = S.players.find(p=>p.id===id);
        if (!p) return '<span class="q-player">?</span>';
        const playIcon = (isPlaying || p.status === 'playing') ? ' 🎮' : '';
        const genderCls = p.gender === '남' ? 'male' : 'female';
        return `<span class="q-player ${genderCls}${p.status === 'playing' ? ' is-playing' : ''}">
            <span class="level-dot ${p.level}"></span>
            <span class="q-player-name">${p.name}${playIcon}</span>
            <span class="q-player-info">${p.level}/${p.gender}</span>
        </span>`;
    };

    if (!S.queue.length) { list.innerHTML = '<div class="queue-empty">예정된 게임이 없습니다</div>'; return; }

    list.innerHTML = S.queue.map((g,i) => {
        const allIds = [...g.teamA, ...g.teamB];
        const allReady = allIds.every(id => {
            const p = S.players.find(x => x.id === id);
            return p?.status === 'waiting';
        });
        const statusCls = allReady ? 'ready' : 'waiting';
        const blocked = allIds.some(id => !['waiting', 'playing'].includes(S.players.find(x => x.id === id)?.status));
        const statusText = allReady ? '● 시작가능' : blocked ? '시작 불가' : '⏳ 게임중 대기';

        return `
    <div class="q-game ${statusCls}">
        <div class="q-game-header">
            <span class="q-game-num">${i+1}</span>
            <span class="q-game-type type-${g.type}">${g.type}</span>
            <span class="q-game-status ${statusCls}">${statusText}</span>
            <button class="btn-icon" onclick="removeFromQueue('${g.id}')" title="대기열 삭제"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
        </div>
        <div class="q-game-body">
            <div class="q-team">
                ${g.teamA.map(id => pCard(id)).join('')}
            </div>
            <span class="q-vs">VS</span>
            <div class="q-team">
                ${g.teamB.map(id => pCard(id)).join('')}
            </div>
        </div>
    </div>`;
    }).join('');
}

// ============ GAME LOG ============
function showGameLog() {
    $('#modalGameLog').classList.add('show');
    renderGameLog();
    checkGameLogExportedFromSheet();
}

function renderGameLog() {
    const summary = $('#logSummary');
    const list = $('#logList');
    const today = new Date().toLocaleDateString('ko-KR');

    // 통계
    const totalGames = S.gameLog.length;
    const uniquePlayers = new Set();
    S.gameLog.forEach(g => { [...g.teamA,...g.teamB].forEach(p => uniquePlayers.add(p.name)); });
    const typeCount = {};
    S.gameLog.forEach(g => { typeCount[g.type] = (typeCount[g.type]||0) + 1; });

    summary.innerHTML = `
        <div class="log-stat"><span class="log-stat-num">${totalGames}</span><span class="log-stat-label">총 게임</span></div>
        <div class="log-stat"><span class="log-stat-num">${uniquePlayers.size}</span><span class="log-stat-label">참여 인원</span></div>
        ${Object.entries(typeCount).map(([t,c]) => `<div class="log-stat"><span class="log-stat-num">${c}</span><span class="log-stat-label">${t}</span></div>`).join('')}
    `;

    if (!S.gameLog.length) {
        list.innerHTML = '<div style="text-align:center;padding:20px;color:var(--txt3)">아직 완료된 게임이 없습니다</div>';
        return;
    }

    list.innerHTML = S.gameLog.map(g => `
        <div class="log-item">
            <div class="log-item-head">
                <div style="display:flex;gap:6px;align-items:center">
                    <span class="log-item-num">#${g.gameNum}</span>
                    <span class="log-item-type ${g.type}">${g.type}</span>
                    <span class="log-item-court">${g.court}</span>
                </div>
                <div style="display:flex;gap:8px;align-items:center">
                    <span class="log-item-time">⏱ ${fmtTime(g.duration)}</span>
                    <span class="log-item-time">${g.time}</span>
                </div>
            </div>
            <div class="log-teams">
                <div class="log-team">${g.teamA.map(p => `<span class="log-player"><span class="lv lv-${p.level}"></span>${p.name}(${p.level})</span>`).join('')}</div>
                <span class="log-vs">VS</span>
                <div class="log-team">${g.teamB.map(p => `<span class="log-player"><span class="lv lv-${p.level}"></span>${p.name}(${p.level})</span>`).join('')}</div>
            </div>
        </div>
    `).join('');
}

// 게임 기록을 구글시트(시트5)에 내보내기
let _exportingGames = false;
let _exportedGameNums = new Set(); // 이미 내보낸 게임번호
async function exportGamesToSheet() {
    if (_exportingGames) { toast('내보내기 진행중...', 'info'); return; }
    if (!S.gameLog.length) { toast('내보낼 게임 기록이 없습니다', 'err'); return; }

    // 아직 안 보낸 게임만 필터
    const newGames = S.gameLog.filter(g => !_exportedGameNums.has(g.gameNum));
    if (!newGames.length) { toast('이미 모든 게임이 내보내기 완료되었습니다', 'info'); return; }

    const today = new Date();
    const ds = `${today.getFullYear()}-${(today.getMonth()+1).toString().padStart(2,'0')}-${today.getDate().toString().padStart(2,'0')}`;

    if (!CONFIG.APPS_SCRIPT_URL) {
        toast(NOT_SAVED, 'info');
        return;
    }

    _exportingGames = true;
    showLoading('게임 기록 내보내는 중...');

    try {
        const payload = {
            action: 'saveGameLog',
            sheetTab: CONFIG.GAME_LOG_TAB,
            date: ds,
            games: newGames.map(g => ({
                gameNum: g.gameNum,
                type: g.type,
                court: g.court,
                teamA: g.teamA.map(p => p.name).join(', '),
                teamA_levels: g.teamA.map(p => p.level).join(', '),
                teamB: g.teamB.map(p => p.name).join(', '),
                teamB_levels: g.teamB.map(p => p.level).join(', '),
                duration: fmtTime(g.duration),
                time: g.time,
            }))
        };
        await fetch(CONFIG.APPS_SCRIPT_URL, { method:'POST', mode:'no-cors', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload) });
        // 내보낸 게임번호 기록
        newGames.forEach(g => _exportedGameNums.add(g.gameNum));
        refreshGameExportStatus();
        saveState();
        toast(`게임 기록 ${newGames.length}건 시트 내보내기 완료!`, 'ok');
        // 시트에 실제로 반영됐는지 재확인 (지연 반영/실패 등으로 어긋나면 배지 정정)
        checkGameLogExportedFromSheet();
    } catch(e) {
        toast('게임 기록 내보내기 실패: ' + e.message, 'err');
    } finally {
        _exportingGames = false;
        hideLoading();
        hideLoading();
    }
}

let _attendanceExported = false; // 오늘 출석 내보내기 완료 여부

// ============ COURT TOGGLE ============
let courtsCollapsed = false;
function toggleCourts() {
    courtsCollapsed = !courtsCollapsed;
    $('#courtsRow').classList.toggle('hidden', courtsCollapsed);
    $('#courtsSummary').classList.toggle('hidden', !courtsCollapsed);
    $('#btnToggleCourts').classList.toggle('collapsed', courtsCollapsed);
    $('#btnToggleCourts').innerHTML = '<i data-lucide="chevron-down"></i>';
    if (courtsCollapsed) renderCourtsSummary();
}

function renderCourtsSummary() {
    const el = $('#courtsSummary');
    const pN = id => S.players.find(p => p.id === id)?.name || '?';
    el.innerHTML = S.courts.map(c => {
        const live = !!c.game;
        if (live) {
            const names = [...c.game.teamA, ...c.game.teamB].map(pN).join(' · ');
            return `<div class="court-chip">
                <span class="cc-name">${c.name}</span>
                <span class="cc-type t-${c.game.type}">${c.game.type}</span>
                <span class="cc-timer" data-timer="${c.id}">${fmtTime(c.game.elapsed)}</span>
                <button class="cc-btn" onclick="endGame('${c.id}')" title="종료"><i data-lucide="flag"></i></button>
                <button class="cc-btn" onclick="cancelGame('${c.id}')" title="취소"><i data-lucide="x"></i></button>
            </div>`;
        } else {
            return `<div class="court-chip">
                <span class="cc-name">${c.name}</span>
                <span class="cc-empty">대기</span>
                <button class="cc-btn" onclick="startGame('${c.id}')" title="시작" ${!S.queue.length?'disabled':''}><i data-lucide="play"></i></button>
            </div>`;
        }
    }).join('');
}

// ============ PLAYER PANEL TOGGLE ============
function togglePlayerPanel() {
    const panel = $('#sectionRight');
    const btn = $('#btnTogglePlayers');
    panel.classList.toggle('collapsed');
    btn.innerHTML = panel.classList.contains('collapsed') ? '<i data-lucide="menu"></i>' : '<i data-lucide="x"></i>';
}

// ============ 우선 투입 기준 ============
/** 직접 고른 게임 수로 바꿈. 0이면 인원별 권장값(자동) */
function setRestThreshold(val) {
    const n = parseInt(val, 10);
    if (isNaN(n)) return;
    S.restPick = n;
    renderPlayers(); renderPreview(); // 쉼 강조(urgent) 표시와 추천 갱신
    saveState();
}

// ============ 자동 저장 / 복원 (추가 기능: localStorage) ============
// 기존 앱과 같은 이름이라, 어느 앱으로 열어도 오늘 하던 곳에서 이어짐. 저장을 끈 테스트 기록은 다른 이름에 두어 실제 기록과 섞이지 않음
const STORAGE_KEY = CONFIG.APPS_SCRIPT_URL ? 'vertical_badminton_state_v1' : 'vertical_badminton_new_state_v1';

function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${(d.getMonth()+1).toString().padStart(2,'0')}-${d.getDate().toString().padStart(2,'0')}`;
}

const NOT_SAVED = '테스트 중이라 시트에 저장하지 않습니다';
/** 화면 위 저장 상태. saved: 시트에서 다시 읽어 확인됨 */
const SAVE_TEXT = { saving:'저장 중', saved:'시트 저장됨', local: CONFIG.APPS_SCRIPT_URL ? '기기에만 저장' : '테스트 · 시트 저장 안 함', unchecked:'시트 확인 안 됨', fail:'저장 안 됨' };
const SAVE_TITLE = {
    saving:'시트에 저장하고 있습니다', saved:'시트에 저장된 것을 확인했습니다',
    local: CONFIG.APPS_SCRIPT_URL ? '이 기기에는 저장됐지만 시트로 보내지 못했습니다. 누르면 다시 보냅니다' : '테스트 중이라 이 기기에만 저장합니다. 시트의 기록은 바뀌지 않습니다',
    unchecked:'시트로 보냈지만 저장됐는지 확인하지 못했습니다. 누르면 다시 보냅니다',
    fail:'이 기기에도 저장하지 못했습니다. 누르면 다시 시도합니다',
};
let _lastSavedAt = 0, _saveKind = '';
function setSaveStatus(kind) {
    _saveKind = kind;
    const el = $('#saveStatus');
    if (!el) return;
    el.className = `save-status ${kind}`;
    el.title = SAVE_TITLE[kind];
    $('#saveStatusText').textContent = SAVE_TEXT[kind];
}
function retrySave() {
    if (_saveKind === 'saved' || _saveKind === 'saving' || (_saveKind === 'local' && !CONFIG.APPS_SCRIPT_URL)) { toast(SAVE_TITLE[_saveKind], 'info'); return; }
    if (!S.players.length) { toast('저장할 명단이 없습니다', 'info'); return; } // 빈 명단으로 시트를 덮어쓰지 않도록
    toast('다시 저장합니다', 'info');
    saveState();
}

function saveState() {
    try {
        const data = {
            savedDate: todayStr(),
            savedAt: (_lastSavedAt = Math.max(Date.now(), _lastSavedAt + 1)),
            players: S.players,
            courts: S.courts,        // court.game.startTime(절대 ms) 포함 → 복원 시 경과시간 재계산
            queue: S.queue,
            pairs: S.pairs,
            gameLog: S.gameLog,
            _cid: S._cid, _pid: S._pid, _gid: S._gid,
            restPick: S.restPick,
            attExported: _attendanceExported,
            lastGameDay: S.lastGameDay,
            exportedGameNums: [..._exportedGameNums],
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        setSaveStatus(CONFIG.APPS_SCRIPT_URL ? 'saving' : 'local');
        scheduleSyncToSheet(data);
    } catch (e) { setSaveStatus('fail'); /* 저장 실패(용량 등) — 매칭은 계속 가능 */ }
}

/** localStorage/시트에서 읽은 저장 데이터를 S에 반영. 다른 날짜 데이터는 폐기(출석 오염 방지) */
function applyStateData(data) {
    if (!data || data.savedDate !== todayStr()) return false;
    if (!Array.isArray(data.players)) return false;
    S.players = data.players;
    S.courts = Array.isArray(data.courts) ? data.courts : [];
    S.queue = Array.isArray(data.queue) ? data.queue : [];
    S.pairs = Array.isArray(data.pairs) ? data.pairs : [];
    S.gameLog = Array.isArray(data.gameLog) ? data.gameLog : [];
    S._cid = data._cid || 0; S._pid = data._pid || 0; S._gid = data._gid || 0;
    S.restPick = data.restPick || 0;
    S.lastGameDay = data.lastGameDay || '';
    _attendanceExported = !!data.attExported;
    _exportedGameNums = new Set(Array.isArray(data.exportedGameNums) ? data.exportedGameNums : []);
    return S.courts.length > 0 || S.players.length > 0;
}

function loadState() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return false;
        const data = JSON.parse(raw);
        const ok = applyStateData(data);
        // 다른 날짜 데이터면 로컬 저장분 정리
        if (!ok && data.savedDate !== todayStr()) localStorage.removeItem(STORAGE_KEY);
        return ok;
    } catch (e) { return false; }
}

// ---- 구글시트를 진짜 저장소로: 상태 전체를 JSON으로 동기화 ----
let _syncTimer = null;
// 운동 종료/초기화 진행 중에는 뒤늦게 도착하는 saveState 동기화가
// clearState를 덮어써서 '상태' 탭이 다시 채워지는 레이스가 생길 수 있어 차단용 플래그로 막는다.
let _sessionEnding = false;
function scheduleSyncToSheet(data) {
    if (!CONFIG.APPS_SCRIPT_URL || _sessionEnding) return;
    clearTimeout(_syncTimer);
    _syncTimer = setTimeout(() => syncStateToSheet(data), 1500);
}

async function syncStateToSheet(data) {
    if (!CONFIG.APPS_SCRIPT_URL) return;
    try {
        await fetch(CONFIG.APPS_SCRIPT_URL, {
            method: 'POST', mode: 'no-cors',
            headers: {'Content-Type':'application/json'},
            body: JSON.stringify({ action:'saveState', sheetTab: CONFIG.STATE_TAB, state: JSON.stringify(data) }),
        });
    } catch (e) {
        // 오프라인. localStorage엔 이미 저장됨 — 다음 변경 시 재동기화
        if (data.savedAt === _lastSavedAt) setSaveStatus('local');
        return;
    }
    confirmStateSaved(data.savedAt);
}

/** no-cors라 응답을 못 읽으므로, 시트를 다시 읽어 방금 보낸 내용인지 비교 (읽은 값은 화면에 적용하지 않음) */
async function confirmStateSaved(at) {
    for (const wait of [1000, 5000]) {
        await new Promise(res => setTimeout(res, wait));
        if (at !== _lastSavedAt || _sessionEnding) return; // 그사이 새로 저장했으면 그쪽에서 확인
        const got = await fetchStateFromSheet();
        if (at !== _lastSavedAt || _sessionEnding) return;
        if (got?.savedAt === at) { setSaveStatus('saved'); return; }
    }
    setSaveStatus('unchecked');
}

/**
 * 시트에 저장된 상태 JSON을 가져옴 (기기/브라우저 무관하게 복원하기 위함)
 * Apps Script exec URL은 <script> 태그로 불러오면 실행되지 않아(다운로드 응답 처리 등) JSONP가 안 통함.
 * 대신 참가자 명단 로딩(fetchJSONP)과 동일하게, 구글의 gviz/tq 엔드포인트로 '상태' 탭 A1 셀 값을 직접 읽는다.
 */
function fetchStateFromSheet() {
    return new Promise((resolve) => {
        if (!CONFIG.APPS_SCRIPT_URL) { resolve(null); return; } // 저장을 끈 동안에는 기존 앱의 진행 상태를 가져오지 않음
        const cb = '_state_cb_' + Date.now();
        const to = setTimeout(() => { delete window[cb]; sc.remove(); resolve(null); }, 8000);
        window[cb] = function(r) {
            clearTimeout(to); delete window[cb]; sc.remove();
            // 헤더 없는 단일 셀이라 gviz가 그 값을 컬럼 라벨로 인식하는 경우와, 데이터 행으로 인식하는 경우 둘 다 처리
            const json = r?.table?.rows?.[0]?.c?.[0]?.v ?? r?.table?.cols?.[0]?.label;
            if (!json) { resolve(null); return; }
            try { resolve(JSON.parse(json)); } catch (e) { resolve(null); }
        };
        const url = `https://docs.google.com/spreadsheets/d/${CONFIG.SHEET_ID}/gviz/tq?tqx=responseHandler:${cb}&sheet=${encodeURIComponent(CONFIG.STATE_TAB)}`;
        const sc = document.createElement('script');
        sc.src = url;
        sc.onerror = () => { clearTimeout(to); delete window[cb]; sc.remove(); resolve(null); };
        document.head.appendChild(sc);
    });
}

/** gviz 셀 값에서 날짜(YYYY-MM-DD)를 뽑아냄. 시트가 문자열을 날짜로 자동 변환한 경우(Date(y,m,d) 형식)도 처리 */
function gvizCellDateStr(cell) {
    if (!cell) return '';
    const v = cell.v;
    if (typeof v === 'string') {
        const m = v.match(/^Date\((\d+),(\d+),(\d+)/);
        if (m) return `${m[1]}-${String(Number(m[2])+1).padStart(2,'0')}-${String(m[3]).padStart(2,'0')}`;
        return v.slice(0, 10);
    }
    return String(v ?? '').slice(0, 10);
}

/**
 * 구글시트 '게임매칭' 탭을 직접 조회해 오늘 날짜로 실제 저장된 게임번호를 확인.
 * 시트에서 행을 지워도 로컬 _exportedGameNums가 그대로 남아 배지가 어긋나는 문제를 막기 위해,
 * 조회 결과로 _exportedGameNums를 오늘자 실제 시트 상태로 교체하고 배지를 갱신한다.
 */
function checkGameLogExportedFromSheet() {
    return new Promise((resolve) => {
        if (!CONFIG.APPS_SCRIPT_URL) { resolve(null); return; }
        const cb = '_gamelog_cb_' + Date.now();
        const to = setTimeout(() => { delete window[cb]; sc.remove(); resolve(null); }, 8000);
        window[cb] = function(r) {
            clearTimeout(to); delete window[cb]; sc.remove();
            try {
                const rows = r?.table?.rows || [];
                const today = todayStr();
                const nums = new Set();
                rows.forEach(row => {
                    const c = row.c || [];
                    const dateStr = gvizCellDateStr(c[0]);
                    const numVal = c[1]?.v;
                    if (dateStr === today && numVal != null) nums.add(Number(numVal));
                });
                _exportedGameNums = nums;
                refreshGameExportStatus();
                saveState();
                resolve(nums);
            } catch (e) { resolve(null); }
        };
        const url = `https://docs.google.com/spreadsheets/d/${CONFIG.SHEET_ID}/gviz/tq?tqx=responseHandler:${cb}&sheet=${encodeURIComponent(CONFIG.GAME_LOG_TAB)}`;
        const sc = document.createElement('script');
        sc.src = url;
        sc.onerror = () => { clearTimeout(to); delete window[cb]; sc.remove(); resolve(null); };
        document.head.appendChild(sc);
    });
}

/**
 * 구글시트 '출석기록' 탭을 직접 조회해 오늘 날짜 출석이 실제로 저장돼 있는지 확인.
 * 시트에서 오늘자 행을 지워도 로컬 _attendanceExported가 그대로 남아 배지가 어긋나는 문제를 막기 위해,
 * 조회 결과로 _attendanceExported를 오늘자 실제 시트 상태로 교체하고 배지를 갱신한다.
 */
function checkAttendanceExportedFromSheet() {
    return new Promise((resolve) => {
        if (!CONFIG.APPS_SCRIPT_URL) { resolve(null); return; }
        const cb = '_att_cb_' + Date.now();
        const to = setTimeout(() => { delete window[cb]; sc.remove(); resolve(null); }, 8000);
        window[cb] = function(r) {
            clearTimeout(to); delete window[cb]; sc.remove();
            try {
                if (r?.status === 'error') { resolve(null); return; }
                const rows = r?.table?.rows || [];
                const today = todayStr();
                const found = rows.some(row => gvizCellDateStr((row.c || [])[0]) === today);
                _attendanceExported = found;
                refreshAttExportStatus();
                saveState();
                resolve(found);
            } catch (e) { resolve(null); }
        };
        const url = `https://docs.google.com/spreadsheets/d/${CONFIG.SHEET_ID}/gviz/tq?tqx=responseHandler:${cb}&sheet=${encodeURIComponent(CONFIG.ATT_LOG_TAB)}`;
        const sc = document.createElement('script');
        sc.src = url;
        sc.onerror = () => { clearTimeout(to); delete window[cb]; sc.remove(); resolve(null); };
        document.head.appendChild(sc);
    });
}

/** 시트에 저장된 상태 JSON을 삭제 (운동 종료 시 사용 — 안 지우면 새로고침 시 시트에서 되살아남) */
async function clearStateFromSheet() {
    if (!CONFIG.APPS_SCRIPT_URL) return;
    clearTimeout(_syncTimer); // 예약된 재동기화가 삭제 직후 덮어쓰지 않도록 취소
    try {
        await fetch(CONFIG.APPS_SCRIPT_URL, {
            method: 'POST', mode: 'no-cors',
            headers: {'Content-Type':'application/json'},
            body: JSON.stringify({ action:'clearState', sheetTab: CONFIG.STATE_TAB }),
        });
    } catch (e) { /* 오프라인이면 무시 */ }
}

/** 복원 후 진행중 게임의 타이머를 다시 가동 */
function restoreTimers() {
    S.courts.forEach(c => {
        if (c.game && c.game.startTime) {
            c.game.elapsed = Math.floor((Date.now() - c.game.startTime) / 1000);
            S.timers[c.id] = setInterval(() => {
                if (c.game) {
                    c.game.elapsed = Math.floor((Date.now() - c.game.startTime) / 1000);
                    const el = document.querySelector(`[data-timer="${c.id}"]`);
                    if (el) el.textContent = fmtTime(c.game.elapsed);
                }
            }, 1000);
        }
    });
}

function showResetModal() { $('#modalReset').classList.add('show'); }
function doResetData() {
    _sessionEnding = true;
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
    // 시트 상태도 같이 지워야 함 — 안 지우면 새로고침 시 시트 상태로 되살아남 (기기 무관 복원 로직 때문)
    clearStateFromSheet().finally(() => { closeModal('modalReset'); location.reload(); });
}

/** 운동 종료: 오늘 데이터를 로컬 + 시트에서 완전히 삭제하고 처음 상태로 */
function showEndSessionModal(confirmed = false) {
    // 오늘 매칭한 흔적(끝난 게임 · 진행 중 · 대기 게임)이 하나라도 있으면 먼저 알림
    const playing = S.courts.filter(c => c.game).length;
    const traces = [
        S.gameLog.length && `끝난 게임 ${S.gameLog.length}개`,
        playing && `진행 중 ${playing}개`,
        S.queue.length && `대기 게임 ${S.queue.length}개`,
    ].filter(Boolean);
    if (traces.length && confirmed !== true) {
        const gamesDone = S.gameLog.every(g => _exportedGameNums.has(g.gameNum));
        showNotice({
            title:'오늘 매칭한 기록이 있습니다', head:traces.join(' · '),
            info:S.gameLog.length ? `출석 저장 ${_attendanceExported ? '완료' : '안 됨'} · 게임 기록 내보내기 ${gamesDone ? '완료' : '안 됨'}` : '',
            desc:`종료하면 앱에서 모두 지워집니다.${playing ? '<br>진행 중인 게임은 끝내야 기록에 남습니다.' : ''}`,
            sub:{ label:'그래도 종료', fn:() => showEndSessionModal(true) },
            main:{ label:'돌아가기' },
        });
        return;
    }
    const warn = $('#endSessionWarn');
    if (warn) {
        const notExported = !_attendanceExported;
        warn.innerHTML = !CONFIG.APPS_SCRIPT_URL ? '이 기기의 테스트 기록만 지웁니다.<br>시트에 있는 기록은 그대로입니다.'
            : `오늘 저장된 모든 데이터(인원 · 게임 기록 · 코트 진행상황)가<br>구글시트에서도 삭제되고 처음 상태로 돌아갑니다.`
            + (notExported ? `<br><span style="color:var(--amber);font-weight:700">아직 출석 저장을 하지 않았습니다!</span>` : '');
    }
    $('#modalEndSession').classList.add('show');
}
async function doEndSession() {
    const withExport = !!CONFIG.APPS_SCRIPT_URL && confirm('출석 저장 / 게임 기록 내보내기도 같이 진행할까요?');
    showLoading('게임 종료 중...');
    try {
        if (withExport) {
            const played = S.players.filter(p => p.gameCount > 0);
            // 자동 저장 등으로 이미 시트에 있으면 중복으로 넣지 않음
            if (played.length && CONFIG.APPS_SCRIPT_URL && !((await checkAttendanceExportedFromSheet()) ?? _attendanceExported)) await saveAttendanceToSheet(played);
            await exportGamesToSheet();
            showLoading('게임 종료 중...');
        }
        // 위 내보내기 과정에서 걸린 saveState()가 뒤늦게(1500ms 디바운스 + GAS 지연) 도착해
        // 방금 지운 '상태' 탭을 다시 채우는 일이 없도록, 지우기 직전에 동기화를 완전히 차단한다.
        _sessionEnding = true;
        clearTimeout(_syncTimer);
        try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
        await clearStateFromSheet();
        closeModal('modalEndSession');
        toast('운동 종료. 오늘 데이터를 모두 삭제했습니다.', 'info');
        location.reload();
    } finally {
        hideLoading();
    }
}

// ============ EVENTS ============
function initEvents() {
    $('#btnLoadSheet').onclick = loadFromSheet;
    $('#btnSaveAttendance').onclick = showSaveModal;
    $('#btnGameLog').onclick = showGameLog;
    $('#btnExportGames').onclick = exportGamesToSheet;
    $('#btnAddCourt').onclick = addCourt;
    $('#btnSelectAll').onclick = () => $$('#sheetList .sheet-item').forEach(e => e.classList.add('checked'));
    $('#btnDeselectAll').onclick = () => $$('#sheetList .sheet-item').forEach(e => e.classList.remove('checked'));
    $('#btnConfirmImport').onclick = confirmImport;
    $('#btnAddManual').onclick = () => $('#modalAdd').classList.add('show');
    $('#btnConfirmAdd').onclick = addManual;
    $('#inpName').onkeydown = e => { if (e.key==='Enter') addManual(); };
    $('#btnConfirmSave').onclick = confirmSave;
    $('#btnAutoMatch').onclick = () => autoMatch();

    // 우선 투입: 자동(인원별 권장값) / 직접 선택
    $('#restThreshold').oninput = e => setRestThreshold(e.target.value);
    $('#btnRestAuto').onclick = () => setRestThreshold(0);
    $('#btnRestPick').onclick = () => setRestThreshold($('#restThreshold').value);

    // 선수 삭제 확인 / 데이터 초기화 (추가 기능)
    $('#btnConfirmDelPlayer').onclick = doRemovePlayer;
    $('#btnResetData').onclick = showResetModal;
    $('#btnConfirmReset').onclick = doResetData;
    $('#btnEndSession').onclick = showEndSessionModal;
    $('#btnConfirmEndSession').onclick = doEndSession;

    $$('.type-tab').forEach(btn => btn.onclick = () => {
        $$('.type-tab').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        S.matchType = btn.dataset.type;
        // 수동 모드면 버튼 텍스트 변경
        $('#btnAutoMatch').innerHTML = btn.dataset.type === 'manual' ? '<i data-lucide="pencil"></i>선택 매칭' : '<i data-lucide="zap"></i>자동 매칭';
        if (btn.dataset.type === 'manual') {
            $('#btnAutoMatch').onclick = manualMatch;
        } else {
            $('#btnAutoMatch').onclick = () => autoMatch();
        }
        renderPlayers(); renderPreview(); // 유형에 맞춰 추천 갱신
    });

    $$('.chip').forEach(c => c.onclick = () => {
        $$('.chip').forEach(x => x.classList.remove('active'));
        c.classList.add('active');
        renderPlayers();
    });


    // 모달 닫기
    $$('.modal-bg').forEach(bg => bg.onclick = e => { if (e.target === bg) bg.classList.remove('show'); });
    document.onkeydown = e => { if (e.key==='Escape') { $$('.modal-bg.show').forEach(m => m.classList.remove('show')); $('#statusDropdown').classList.remove('show'); } };

    // Status dropdown items
    $$('.sd-item').forEach(item => item.onclick = () => changeStatus(item.dataset.status));

    // Click outside closes dropdown
    document.addEventListener('click', e => {
        if (!e.target.closest('.status-dropdown') && !e.target.closest('.p-status-btn')) {
            $('#statusDropdown').classList.remove('show');
        }
    });
}

// ============ INIT ============
document.addEventListener('DOMContentLoaded', async () => {
    updateDate();
    initEvents();

    // 기기/브라우저에 무관하게 복원되도록 시트를 먼저 시도, 실패(오프라인 등)하면 localStorage로 폴백
    let restored = false;
    const sheetData = await fetchStateFromSheet();
    if (sheetData) restored = applyStateData(sheetData);
    if (!restored) restored = loadState();

    if (restored) {
        restoreTimers();
        setAttExportStatus(_attendanceExported);
        renderAll();
        checkGameLogExportedFromSheet();
        checkAttendanceExportedFromSheet();
        toast('이전 데이터를 복원했습니다', 'ok');
    } else {
        setAttExportStatus(false);
        initCourts();
        renderAll();
    }
    startAutoAttendance();
});
