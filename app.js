// 토익 단어 암기 PWA
// 첫 화면에서 "단어"와 "콜로케이션(전치사 짝꿍)" 중 하나를 고르고, 둘 다 같은 방식으로 공부한다:
// Day별로 나눠서 "외우기 → 4지선다 테스트", 전체 랜덤 테스트, 오답 노트.
//
// words.json 형식:        [영단어, 품사 코드, 뜻, (사용 안 함)]
// collocations.json 형식: [표현, 전치사, 품사, 뜻, 출처 코드, 기출 횟수, 같이 쓸 수 있는 다른 전치사[]]
// 콜로케이션은 Part 5 대비용이라 뜻 대신 전치사를 가리고, 테스트도 빈칸에 들어갈 전치사를 고른다.

const QUIZ_MAX = 20; // 오답 노트·랜덤 테스트 문항 수 (Day 테스트는 그 Day 항목 전부)
const POS_KO = {
  n: '명사', v: '동사', adj: '형용사', adv: '부사', phr: '구',
  conj: '접속사', prep: '전치사', 'n/v': '명사/동사', 'adj/n': '형용사/명사', 'v/n': '동사/명사',
};

// ---------- 저장 ----------
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };

// 학습 기록은 덱마다 따로 저장한다. 단어 덱은 예전 키를 그대로 써서 기존 기록을 유지한다.
function makeStore(prefix) {
  const key = (k) => prefix + k;
  return {
    known: new Set(load(key('known'), [])),
    wrong: new Set(load(key('wrong'), [])),
    best: load(key('best'), {}),          // { dayNumber: 최고 점수(맞힌 개수) }
    lastDay: load(key('lastDay'), null),
    save() {
      localStorage.setItem(key('known'), JSON.stringify([...this.known]));
      localStorage.setItem(key('wrong'), JSON.stringify([...this.wrong]));
      localStorage.setItem(key('best'), JSON.stringify(this.best));
      localStorage.setItem(key('lastDay'), JSON.stringify(this.lastDay));
    },
  };
}

const prefs = {
  rev: load('reverseQ', false), // 뜻 보고 영어 고르기 (두 덱 공통)
  save() { localStorage.setItem('reverseQ', JSON.stringify(this.rev)); },
};

// ---------- 덱 ----------
const DECKS = {
  w: {
    id: 'w', name: '토익 단어', unit: '단어', file: 'words.json', partCount: 60,
    desc: '토익 빈출 단어',
    parse: ([en, pos, ko]) => ({ en, pos, ko }),
    hideLabel: '뜻을',
    store: makeStore(''),
  },
  c: {
    id: 'c', name: '콜로케이션', unit: '표현', file: 'collocations.json', partCount: 17,
    desc: '전치사와 짝을 이루는 표현 (comply with, eligible for …)',
    parse: ([en, prep, pos, ko, src, cnt, alt = []]) => ({
      en, prep, pos, ko, cnt, alt,
      head: en.split(' ').map((t) => (t === prep ? '___' : t)).join(' '), // comply ___
    }),
    prepMode: true, // 전치사 가리기 + 전치사 고르기 테스트
    hideLabel: '전치사를',
    store: makeStore('c_'),
  },
};
let D = DECKS.w; // 지금 보고 있는 덱

function setupDeck(deck, data) {
  deck.words = data.map(deck.parse);
  const n = deck.words.length;
  deck.parts = Array.from({ length: deck.partCount }, (_, i) =>
    deck.words.slice(Math.round((i * n) / deck.partCount), Math.round(((i + 1) * n) / deck.partCount)));
  deck.parts.forEach((p, i) => p.forEach((w) => (w.day = i + 1)));
  if (deck.prepMode) {
    // 같은 빈칸(agree ___)에 들어갈 수 있는 전치사는 모두 정답 후보라 오답 보기에서 뺀다
    const byHead = {};
    deck.words.forEach((w) => (byHead[w.head] = byHead[w.head] || []).push(w.prep));
    deck.words.forEach((w) => (w.valid = new Set([...byHead[w.head], ...w.alt])));
  }
}

const PREP_POOL = ['to', 'for', 'with', 'on', 'in', 'of', 'from', 'about', 'at', 'by', 'into', 'over'];

// ---------- 유틸 ----------
const app = document.getElementById('app');
const $ = (sel) => app.querySelector(sel);
const $$ = (sel) => [...app.querySelectorAll(sel)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = (arr) => {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const posLabel = (p) => POS_KO[p] || p;
const knownCount = (words, s = D.store) => words.filter((w) => s.known.has(w.en)).length;
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const bar = (p) => `<div class="bar"><div style="width:${p}%"></div></div>`;
const header = (backHref, backLabel, title, right = '') =>
  `<header class="top"><a class="back" href="${backHref}">‹ ${esc(backLabel)}</a><span class="title">${esc(title)}</span><span class="right">${right}</span></header>`;
const base = () => `#/${D.id}`; // 지금 덱의 주소 앞부분
// comply ___ 의 빈칸 자리에 html 을 넣는다
const headHtml = (w, html) => esc(w.head).replace('___', html);
const examTag = (w) => (w.cnt ? `<span class="gtag">기출 ${w.cnt}회</span>` : '');
// 덱 단위어 + 조사: 받침에 맞춰 은/는, 이/가, 을/를을 고른다 (단어를, 표현을)
const U = (josa) => {
  const code = D.unit.charCodeAt(D.unit.length - 1) - 0xac00;
  const batchim = code >= 0 && code % 28 !== 0;
  const pair = { 은: ['은', '는'], 이: ['이', '가'], 을: ['을', '를'] }[josa];
  return D.unit + (batchim ? pair[0] : pair[1]);
};

// ---------- 라우터 (#/w/day/3/words, #/c/random 형태) ----------
function route() {
  let parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  window.scrollTo(0, 0);
  if (quiz) { clearTimeout(quiz.timer); quiz = null; } // 화면을 나가면 테스트 상태 초기화

  // 예전 주소(#/day/3 등)는 단어 덱으로
  if (['day', 'random', 'wrong'].includes(parts[0])) return (location.hash = `#/w/${parts.join('/')}`);
  if (!DECKS[parts[0]]) return renderSelect();
  D = DECKS[parts[0]];
  parts = parts.slice(1);
  const s = D.store;

  if (parts[0] === 'day') {
    const d = Number(parts[1]);
    if (!(d >= 1 && d <= D.parts.length)) return (location.hash = base());
    s.lastDay = d;
    s.save();
    if (parts[2] === 'words') return renderWords(d);
    if (parts[2] === 'quiz') return startQuiz({ words: D.parts[d - 1], day: d });
    return renderDay(d);
  }
  if (parts[0] === 'random') return startQuiz({ words: D.words, random: true });
  if (parts[0] === 'wrong') {
    if (parts[1] === 'quiz') return startQuiz({ words: wrongWords(), wrongNote: true });
    return renderWrong();
  }
  renderHome();
}

const wrongWords = () => D.words.filter((w) => D.store.wrong.has(w.en));

// ---------- 첫 화면: 덱 고르기 ----------
function renderSelect() {
  const card = (deck) => {
    const k = knownCount(deck.words, deck.store);
    const n = deck.words.length;
    return `<a class="deck" href="#/${deck.id}">
      <span class="dname">${esc(deck.name)} <span class="chev">›</span></span>
      <span class="ddesc">${esc(deck.desc)} · ${n.toLocaleString()}개</span>
      <span class="dprog">외운 ${deck.unit} <b>${k}</b> / ${n.toLocaleString()}</span>
      ${bar(pct(k, n))}
    </a>`;
  };
  app.innerHTML = `
    <h1>토익 단어</h1>
    <p class="muted">무엇을 공부할까요?</p>
    ${card(DECKS.w)}
    ${card(DECKS.c)}
  `;
}

// ---------- 덱 홈 ----------
function renderHome() {
  const s = D.store;
  const known = knownCount(D.words);
  const cont = s.lastDay || 1;
  const perDay = Math.round(D.words.length / D.parts.length);
  const tiles = D.parts.map((words, i) => {
    const d = i + 1;
    const k = knownCount(words);
    const done = k === words.length;
    const best = s.best[d];
    return `<a class="tile${done ? ' done' : ''}${d === s.lastDay ? ' current' : ''}" href="${base()}/day/${d}">
      <span class="tday">Day ${d}</span>
      <span class="tsub">${done ? '완료 ✓' : `${k}/${words.length}`}</span>
      ${bar(pct(k, words.length))}
      ${best != null ? `<span class="tbest">테스트 ${best}/${words.length}</span>` : ''}
    </a>`;
  }).join('');

  app.innerHTML = `
    ${header('#/', '처음으로', D.name)}
    <div class="summary">
      <div>외운 ${D.unit} <b>${known}</b> / ${D.words.length} <span class="muted">(${pct(known, D.words.length)}%)</span></div>
      ${bar(pct(known, D.words.length))}
    </div>
    <a class="btn primary" href="${base()}/day/${cont}">${s.lastDay ? '이어서 하기' : '시작하기'} · Day ${cont} ›</a>
    <a class="btn" href="${base()}/random">전체 랜덤 테스트 <span class="muted">${QUIZ_MAX}문제</span></a>
    <a class="btn" href="${base()}/wrong">오답 노트 <b>${s.wrong.size}</b></a>
    <h2>Day 선택 <span class="muted small">하루 약 ${perDay}${D.unit === '단어' ? '단어' : '개'}</span></h2>
    <div class="grid">${tiles}</div>
    <button class="link danger" id="reset">${D.name} 학습 기록 초기화</button>
  `;
  $('#reset').addEventListener('click', () => {
    if (!confirm(`${D.name}의 외운 ${D.unit}, 오답 노트, 테스트 점수를 모두 지울까요?`)) return;
    s.known.clear();
    s.wrong.clear();
    s.best = {};
    s.lastDay = null;
    s.save();
    renderHome();
  });
  const cur = $('.tile.current');
  if (cur) cur.scrollIntoView({ block: 'nearest' });
  window.scrollTo(0, 0);
}

// ---------- Day ----------
function renderDay(d) {
  const words = D.parts[d - 1];
  const k = knownCount(words);
  const best = D.store.best[d];
  app.innerHTML = `
    ${header(base(), D.name, `Day ${d}`)}
    <div class="summary">
      <div>외운 ${D.unit} <b>${k}</b> / ${words.length} · 테스트 최고 <b>${best != null ? `${best}/${words.length}` : '–'}</b></div>
      ${bar(pct(k, words.length))}
    </div>
    <a class="step" href="${base()}/day/${d}/words">
      <span class="num">1</span>
      <span><b>${D.unit} 외우기</b><small>${D.hideLabel} 가려두고, 탭해서 확인해요</small></span>
      <span class="chev">›</span>
    </a>
    <a class="step" href="${base()}/day/${d}/quiz">
      <span class="num">2</span>
      <span><b>4지선다 테스트</b><small>${words.length}문제 · ${D.prepMode ? '빈칸에 들어갈 전치사 고르기' : `틀린 ${U('은')} 오답 노트로`}</small></span>
      <span class="chev">›</span>
    </a>
    <p class="preview muted small">${words.slice(0, 6).map((w) => esc(D.prepMode ? w.head : w.en)).join(', ')} …</p>
    <div class="two">
      ${d > 1 ? `<a class="btn" href="${base()}/day/${d - 1}">‹ Day ${d - 1}</a>` : '<span></span>'}
      ${d < D.parts.length ? `<a class="btn" href="${base()}/day/${d + 1}">Day ${d + 1} ›</a>` : '<span></span>'}
    </div>
  `;
}

// ---------- 목록 (뜻 가림) ----------
function wordRow(w, { showDay = false, open = false } = {}) {
  const s = D.store;
  const day = showDay ? `<span class="dtag">Day ${w.day}</span>` : '';
  return `<li data-en="${esc(w.en)}">
    <input type="checkbox" class="known" aria-label="외움" ${s.known.has(w.en) ? 'checked' : ''}>
    <div class="txt">
      <div><span class="w">${D.prepMode ? headHtml(w, `<span class="pp hid${open ? '' : ' covered'}">${esc(w.prep)}</span>`) : esc(w.en)}</span><span class="p">${esc(posLabel(w.pos))}</span>${examTag(w)}${s.wrong.has(w.en) ? '<span class="x">오답</span>' : ''}${day}</div>
      ${D.prepMode
        ? `<div class="m">${esc(w.ko)}</div>`
        : `<div class="m hid${open ? '' : ' covered'}">${esc(w.ko)}</div>`}
    </div>
  </li>`;
}

function bindWordList(onChange) {
  const s = D.store;
  $$('#wordList li').forEach((li) => {
    const en = li.dataset.en;
    const m = li.querySelector('.hid');
    li.querySelector('.txt').addEventListener('click', () => m.classList.toggle('covered'));
    li.querySelector('.known').addEventListener('change', (e) => {
      if (e.target.checked) { s.known.add(en); s.wrong.delete(en); }
      else s.known.delete(en);
      s.save();
      onChange && onChange();
    });
  });
}

function renderWords(d) {
  const words = D.parts[d - 1];
  app.innerHTML = `
    ${header(`${base()}/day/${d}`, `Day ${d}`, `${D.unit} 외우기`, `<button class="mini" id="toggleAll">모두 보기</button>`)}
    <p class="muted small">${U('을')} 탭하면 ${D.prepMode ? '전치사가' : '뜻이'} 보여요. 외운 ${U('은')} 체크하세요. <b id="kc">${knownCount(words)}/${words.length}</b></p>
    <ul id="wordList">${words.map((w) => wordRow(w)).join('')}</ul>
    <a class="btn primary" href="${base()}/day/${d}/quiz">테스트 보러 가기 ›</a>
  `;
  bindWordList(() => { $('#kc').textContent = `${knownCount(words)}/${words.length}`; });
  $('#toggleAll').addEventListener('click', (e) => {
    const ms = $$('#wordList .hid');
    const anyCovered = ms.some((m) => m.classList.contains('covered'));
    ms.forEach((m) => m.classList.toggle('covered', !anyCovered));
    e.target.textContent = anyCovered ? '모두 가리기' : '모두 보기';
  });
}

// ---------- 오답 노트 ----------
function renderWrong() {
  const words = wrongWords();
  app.innerHTML = `
    ${header(base(), D.name, '오답 노트', `<span class="muted">${words.length}개</span>`)}
    ${words.length
      ? `<a class="btn primary" href="${base()}/wrong/quiz">오답 테스트 (${Math.min(words.length, QUIZ_MAX)}문제) ›</a>
         <p class="muted small">테스트에서 맞히거나 체크하면 오답 노트에서 빠져요.</p>
         <ul id="wordList">${words.map((w) => wordRow(w, { showDay: true })).join('')}</ul>`
      : `<p class="empty">틀린 ${U('이')} 없어요 👍</p>`}
  `;
  bindWordList();
}

// ---------- 4지선다 테스트 ----------
// 문제/보기는 시작할 때 한 번 만들어 두고, 답한 내용은 quiz.answers 에 저장한다.
// 이전/다음으로 오가도 그대로 유지되고, 화면을 나가면(라우트 변경) 새로 시작한다.
let quiz = null;

// 정답: 단어 덱은 단어 객체, 콜로케이션은 전치사 문자열
const answerOf = (w) => (D.prepMode ? w.prep : w);

function makeOptions(w) {
  if (D.prepMode) {
    const wrong = shuffle(PREP_POOL.filter((p) => !w.valid.has(p))).slice(0, 3);
    return shuffle([w.prep, ...wrong]);
  }
  // 오답 보기: 같은 품사 우선, 뜻이 같은 항목 제외
  const pool = D.words.filter((x) => x.en !== w.en && x.ko !== w.ko);
  const distractors = shuffle(pool.filter((x) => x.pos === w.pos)).slice(0, 3);
  if (distractors.length < 3) distractors.push(...shuffle(pool.filter((x) => !distractors.includes(x))).slice(0, 3 - distractors.length));
  return shuffle([w, ...distractors]);
}

function startQuiz({ words, day = null, wrongNote = false, random = false, retry = false }) {
  const list = (wrongNote || random) && !retry ? shuffle(words).slice(0, QUIZ_MAX) : shuffle(words);
  quiz = {
    list,
    options: list.map(makeOptions),
    answers: list.map(() => null), // 고른 보기 번호, 안 풀었으면 null
    idx: 0, day, wrongNote, random, retry, timer: null,
  };
  if (!list.length) {
    app.innerHTML = `${header(`${base()}/wrong`, '오답 노트', '오답 테스트')}<p class="empty">테스트할 ${U('이')} 없어요.</p>`;
    return;
  }
  renderQuestion();
}

const isCorrect = (i) => quiz.answers[i] != null && quiz.options[i][quiz.answers[i]] === answerOf(quiz.list[i]);
const quizScore = () => quiz.list.reduce((s, _, i) => s + (isCorrect(i) ? 1 : 0), 0);
const firstUnanswered = () => quiz.answers.indexOf(null);

function quizBack() {
  if (quiz.day) return [`${base()}/day/${quiz.day}`, `Day ${quiz.day}`];
  return quiz.random ? [base(), D.name] : [`${base()}/wrong`, '오답 노트'];
}

function goQuestion(i) {
  clearTimeout(quiz.timer);
  quiz.idx = Math.max(0, Math.min(i, quiz.list.length - 1));
  renderQuestion();
}

function renderQuestion() {
  const { list, idx, options } = quiz;
  const w = list[idx];
  const opts = options[idx];
  const picked = quiz.answers[idx];
  const answered = picked != null;
  const rev = prefs.rev && !D.prepMode;
  const [bh, bl] = quizBack();
  const isLast = idx === list.length - 1;
  const left = quiz.answers.filter((a) => a == null).length;

  // 마지막 문제의 오른쪽 버튼: 다 풀었으면 결과, 아니면 안 푼 문제로
  let nextLabel = '다음 ›';
  if (isLast) nextLabel = left === 0 ? '결과 보기' : `안 푼 문제로 (${left})`;

  const dots = list.map((_, i) => {
    const cls = quiz.answers[i] == null ? '' : isCorrect(i) ? ' ok' : ' ng';
    return `<button class="dot${cls}${i === idx ? ' cur' : ''}" data-i="${i}" aria-label="${i + 1}번 문제"></button>`;
  }).join('');

  app.innerHTML = `
    ${header(bh, bl, `${idx + 1} / ${list.length}`, `<span class="muted">정답 ${quizScore()}</span>`)}
    <div class="dots">${dots}</div>
    <div class="qcard">
      ${D.prepMode
        ? `<div class="qword">${headHtml(w, `<span class="qblank">${answered ? esc(w.prep) : '&nbsp;'}</span>`)}</div>
           <div class="p">${esc(posLabel(w.pos))} · ${esc(w.ko)}</div>`
        : `<div class="qword">${esc(rev ? w.ko : w.en)}</div>
           <div class="p">${esc(posLabel(w.pos))}</div>`}
    </div>
    <div class="choices">
      ${opts.map((o, i) => {
        let cls = '';
        if (answered && o === answerOf(w)) cls = 'correct';
        else if (answered && i === picked) cls = 'wrong';
        const label = D.prepMode ? o : rev ? o.en : o.ko;
        return `<button data-i="${i}" class="${cls}" ${answered ? 'disabled' : ''}>${esc(label)}</button>`;
      }).join('')}
    </div>
    <div class="qnav">
      <button class="btn" id="prev" ${idx === 0 ? 'disabled' : ''}>‹ 이전</button>
      <button class="btn${answered ? ' primary' : ''}" id="next">${nextLabel}</button>
    </div>
    ${D.prepMode ? '' : `<label class="toggle"><input type="checkbox" id="rev" ${rev ? 'checked' : ''}> 뜻 보고 ${D.unit} 고르기</label>`}
  `;

  $$('.choices button').forEach((b) => b.addEventListener('click', () => answer(Number(b.dataset.i))));
  $$('.dot').forEach((d) => d.addEventListener('click', () => goQuestion(Number(d.dataset.i))));
  $('#prev').addEventListener('click', () => goQuestion(idx - 1));
  $('#next').addEventListener('click', nextQuestion);
  if (!D.prepMode) $('#rev').addEventListener('change', (e) => {
    prefs.rev = e.target.checked;
    prefs.save();
    renderQuestion();
  });
}

function answer(i) {
  const s = D.store;
  const idx = quiz.idx;
  if (quiz.answers[idx] != null) return;
  quiz.answers[idx] = i;
  const w = quiz.list[idx];
  const correct = isCorrect(idx);
  if (correct) {
    s.known.add(w.en);
    s.wrong.delete(w.en);
  } else {
    s.known.delete(w.en);
    s.wrong.add(w.en);
  }
  s.save();
  renderQuestion();
  // 맞히면 자동으로 다음 문제(아직 안 푼 문제가 있을 때만), 틀리면 정답 확인 후 직접 넘김
  if (correct && idx < quiz.list.length - 1) {
    const q = quiz;
    q.timer = setTimeout(() => { if (quiz === q && q.idx === idx) goQuestion(idx + 1); }, 700);
  }
}

function nextQuestion() {
  const { idx, list } = quiz;
  if (idx < list.length - 1) return goQuestion(idx + 1);
  const u = firstUnanswered();
  if (u === -1) renderResult();
  else goQuestion(u);
}

function renderResult() {
  clearTimeout(quiz.timer);
  const s = D.store;
  const { list, day, random, retry } = quiz;
  const score = quizScore();
  const wrongs = list.filter((_, i) => !isCorrect(i));
  const total = list.length;
  if (day && !retry) s.best[day] = Math.max(s.best[day] ?? 0, score);
  s.save();
  window.scrollTo(0, 0);
  const [bh, bl] = quizBack();
  const msg = score === total ? '완벽해요! 🎉' : score >= total * 0.8 ? '잘했어요!' : `틀린 ${U('을')} 한 번 더 봐요.`;
  app.innerHTML = `
    ${header(bh, bl, '결과')}
    <div class="result">
      <div class="score">${score} <span>/ ${total}</span></div>
      <p>${msg}</p>
    </div>
    ${wrongs.length ? `
      <h2>틀린 ${D.unit} <span class="muted small">${wrongs.length}개</span></h2>
      <ul class="wlist">${wrongs.map((w) => `<li><b>${esc(w.en)}</b> <span class="p">${esc(posLabel(w.pos))}</span>${random ? ` <span class="dtag">Day ${w.day}</span>` : ''}<div>${esc(w.ko)}</div></li>`).join('')}</ul>
      <button class="btn primary" id="retry">틀린 것만 다시 풀기</button>` : ''}
    <button class="btn" id="review">문제 다시 보기</button>
    <button class="btn${wrongs.length ? '' : ' primary'}" id="again">${random && !retry ? '새 문제로 다시' : '처음부터 다시'}</button>
    ${day && day < D.parts.length ? `<a class="btn" href="${base()}/day/${day + 1}">다음: Day ${day + 1} ›</a>` : ''}
  `;
  const again = { words: retry ? list : (day ? D.parts[day - 1] : random ? D.words : wrongWords()), day, wrongNote: quiz.wrongNote, random, retry };
  $('#again').addEventListener('click', () => { startQuiz(again); window.scrollTo(0, 0); });
  $('#review').addEventListener('click', () => goQuestion(0));
  if (wrongs.length) $('#retry').addEventListener('click', () => {
    startQuiz({ words: wrongs, day, wrongNote: quiz.wrongNote, random, retry: true });
    window.scrollTo(0, 0);
  });
}

// ---------- 시작 ----------
Promise.all(Object.values(DECKS).map((deck) =>
  fetch(deck.file).then((r) => r.json()).then((data) => setupDeck(deck, data))))
  .then(() => {
    // 데이터를 다 받은 뒤에만 화면을 그린다 (그 전에 주소가 바뀌어도 오류 없이 기다림)
    window.addEventListener('hashchange', route);
    route();
  })
  .catch(() => {
    app.innerHTML = '<p class="empty">데이터를 불러오지 못했어요.</p>';
  });

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js'));
}
