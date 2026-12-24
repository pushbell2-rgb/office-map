// ── 창문 모드 ────────────────────────────────────────────────
// 오피스맵 없이 서울숲 주변 CCTV 한 곳을 창문처럼 본다 (사내망 전용)
// 여러 곳 동시 재생은 UTIC 요청이 많아져 한 곳만 재생한다
import { NEAR_CAMERAS } from './outside-cameras.js';
import { mountUticFrame, fitUticFrame } from './outside-utic.js';

// 선택 상자를 방향키로 빠르게 넘겨도 영상 페이지를 연달아 열지 않게 잠깐 기다린다
const SWITCH_DELAY = 700;
// 실시간 영상은 잠깐만 재생하고 마지막 장면에 멈춘 채, 가끔 새로 불러온다 (UTIC 요청을 줄임)
const LIVE_TIME = 30 * 1000;
const REFRESH_EVERY = 10 * 60 * 1000;
// 끝날 때는 영상이 이미 끊겼거나 검은 화면일 수 있어, 잘 나오고 있는 중간에 장면을 붙잡아 둔다
const CAPTURE_AFTER = 10 * 1000;
// 저장 사진은 시간대에 따라 바뀌므로 가끔 다시 받는다
const STILL_REFRESH = 10 * 60 * 1000;

const pane = document.getElementById('pane');
const message = document.getElementById('message');
const select = document.getElementById('camera');
const idle = document.getElementById('idle');
const still = document.getElementById('still');
const status = document.getElementById('status');
const refreshButton = document.getElementById('refresh');
const notice = document.getElementById('notice');

// 목록의 첫 번째(한양대)가 기본
select.replaceChildren(...NEAR_CAMERAS.map((camera, i) =>
  new Option(`${camera.name} · ${camera.km.toFixed(1)}km`, i)));
select.value = '0';

let key = null;
let player = null;
let held = null;      // 마지막 장면을 붙잡고 있는 화면 전환
let loading = false;
let run = 0;          // 새로 불러올 때마다 늘려, 이전 요청을 버린다
let openTimer = null;
let captureTimer = null;
let freezeTimer = null;
let capturedAt = '';
let nextTimer = null;
let resizeTimer = null;
// 가로 화면은 창틀 안을 꽉 채우고(가장자리가 조금 잘림), 세로 화면은 너무 많이 잘려서 전체를 보여준다
const isWide = () => pane.clientWidth > pane.clientHeight;
let fill = isWide();

// 저장 사진은 한양대 것만 있다
function loadStill() {
  still.src = `/api/outside/still?t=${Date.now()}`;
}
function cover() {
  still.hidden = select.value !== '0';
  idle.hidden = false;
}
function setStatus(text, busy = false) {
  status.textContent = text;
  refreshButton.disabled = busy;
}

// 영상 대신 보이는 화면이 언제 모습인지 알리고, 펼치면 이유와 다시 보는 방법을 설명한다
function showNotice(title, text = '') {
  notice.classList.toggle('show', !!title);
  notice.querySelector('b').textContent = title;
  notice.querySelector('span').textContent = text;
  if (!title) notice.classList.remove('open', 'hover');
}
// 저장 사진은 찍은 시각을 알 수 없다
const sceneLabel = () => held ? `🕒 ${capturedAt} 화면` : '🖼 저장해 둔 사진';
function stopPlayer() {
  clearTimeout(openTimer);
  clearTimeout(captureTimer);
  clearTimeout(freezeTimer);
  player?.stop();
  player = null;
}
const root = document.documentElement;
const clock = () => new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
function release() {
  const transition = held;
  held = null;
  root.classList.remove('frozen');
  transition?.skipTransition();
}

// 지금 장면을 붙잡아 둔다. .frozen 이 붙기 전까지는 실시간 영상이 그대로 보인다
function capture(change = () => {}) {
  release();
  if (!document.startViewTransition) { change(); return Promise.resolve(); }
  const transition = document.startViewTransition(change);
  const since = Date.now();
  held = transition;
  capturedAt = clock();
  transition.ready.catch(() => {});
  // 창 크기 변경 등으로 브라우저가 붙잡은 장면을 놓으면, 멈춰 있던 경우에는 새로 불러온다
  transition.finished.finally(() => {
    if (held !== transition) return;
    held = null;
    const frozen = root.classList.contains('frozen');
    root.classList.remove('frozen');
    if (frozen && Date.now() - since > 1000 && !loading) refreshLater();
  });
  return transition.updateCallbackDone;
}

// 영상을 끊고 붙잡아 둔 장면을 보여준다 (붙잡은 것이 없으면 지금 붙잡는다)
function freeze() {
  const change = () => {
    stopPlayer();
    cover();
    root.classList.add('frozen');
    setStatus(held ? `${capturedAt} 화면` : '저장 사진');
    showNotice(sceneLabel(),
      `영상이 멈춘 게 아니에요. 리소스를 적게 쓰려고 사진으로 대신 보여드려요. ${REFRESH_EVERY / 60000}분마다 실시간 화면으로 바뀌어요. 지금 다시 보려면 아래 ▶ 재생 버튼을 눌러주세요.`);
  };
  if (held) { change(); return Promise.resolve(); }
  return capture(change);
}

// 새 영상은 붙잡은 장면(없으면 저장 사진) 뒤에서 준비해, 검은 화면·로딩 표시 없이 바꾼다
async function refresh(delay = 0) {
  if (!key || document.hidden) return;
  const current = ++run;
  clearTimeout(nextTimer);
  clearTimeout(openTimer);
  if (player && !loading) await freeze();
  else stopPlayer();
  if (current !== run) return;
  loading = true;
  if (!held) cover();
  showNotice(`${sceneLabel()} · 불러오는 중`, '실시간 화면이 준비되면 바로 바뀌어요.');
  setStatus(held ? '새 모습 불러오는 중…' : '영상 준비 중…', true);
  openTimer = setTimeout(() => {
    player = mountUticFrame(pane, NEAR_CAMERAS[select.value], key, fill, {
      live: LIVE_TIME,
      onReady() {
        loading = false;
        idle.hidden = true;
        showNotice('');
        release();
        setStatus('● 실시간', true);
        captureTimer = setTimeout(() => capture(), CAPTURE_AFTER);
        freezeTimer = setTimeout(finish, LIVE_TIME);
      },
      // 다음 영상이 늦으면 검은 화면이 보이기 전에 일찍 끝낸다
      onStale: finish,
    });
  }, delay);
}
function finish() {
  clearTimeout(nextTimer);
  freeze();
  nextTimer = setTimeout(refresh, REFRESH_EVERY);
}
function refreshLater() {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(refresh, SWITCH_DELAY);
}

select.addEventListener('change', () => refresh(SWITCH_DELAY));
refreshButton.addEventListener('click', () => refresh());
window.addEventListener('resize', () => {
  const changed = fill !== isWide();
  fill = isWide();
  fitUticFrame(pane, fill);
  if (root.classList.contains('frozen')) { release(); cover(); refreshLater(); }
  else if (changed && player) refreshLater();
});
// 탭이 뒤로 가면 끊고(브라우저가 붙잡은 장면도 놓는다), 돌아오면 새로 불러온다
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return refresh();
  run++;
  clearTimeout(nextTimer);
  clearTimeout(resizeTimer);
  stopPlayer();
  release();
  loading = false;
  cover();
  showNotice('');
});
document.getElementById('full').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.();
});

// ── 접었다 펴기 ──
// 크기가 바뀌는 모습을 부드럽게 이어 준다
function morph(el, change) {
  const from = el.getBoundingClientRect();
  change();
  const to = el.getBoundingClientRect();
  if (from.width === to.width && from.height === to.height) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  el.animate([{ width: `${from.width}px`, height: `${from.height}px` }, { width: `${to.width}px`, height: `${to.height}px` }],
    { duration: 350, easing: 'ease' });
}

const viewersBox = document.getElementById('viewers');
let foldTimer = null;
function foldViewers(folded) {
  clearTimeout(foldTimer);
  morph(viewersBox, () => viewersBox.classList.toggle('folded', folded));
  document.getElementById('viewers-head').setAttribute('aria-expanded', !folded);
}

// 화면을 붙잡고 있는 동안에는 그 위의 안내·접속자 상자가 클릭을 직접 받지 못해, 누른 위치로 판단한다
const inside = (el, e) => {
  const r = el.getBoundingClientRect();
  return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
};
const onNotice = e => notice.classList.contains('show') && inside(notice, e);
const onViewers = e => !viewersBox.hidden && inside(viewersBox, e);
document.addEventListener('pointermove', e => {
  const over = onNotice(e);
  if (e.pointerType === 'mouse' && over !== notice.classList.contains('hover')) {
    morph(notice, () => notice.classList.toggle('hover', over));
  }
  root.style.cursor = over || onViewers(e) ? 'pointer' : '';
});
document.addEventListener('click', e => {
  // 키보드로 누른 경우에는 위치가 없다
  const keyboard = e.detail === 0 ? e.target.closest('#notice, #viewers-head') : null;
  if (keyboard?.id === 'notice' || (e.detail && onNotice(e))) {
    morph(notice, () => notice.classList.toggle('open'));
    notice.setAttribute('aria-expanded', notice.classList.contains('open'));
  } else if (keyboard?.id === 'viewers-head' || (e.detail && onViewers(e))) {
    foldViewers(!viewersBox.classList.contains('folded'));
  }
});

// ── 지금 창문을 보고 있는 사람들 ──
function readMe() {
  try {
    const me = JSON.parse(localStorage.getItem('lf-me') || 'null');
    if (me?.name) return me;
  } catch (e) {}
  const animals = ['🐱', '🐶', '🐰', '🐻', '🦊', '🐼', '🐹', '🐧'];
  return { name: '익명', emoji: animals[Math.floor(Math.random() * animals.length)] };
}
const me = readMe();
const socket = io();
const announce = () => { if (key) socket.emit(document.hidden ? 'window-leave' : 'window-enter', me); };
socket.on('connect', announce);
document.addEventListener('visibilitychange', announce);
socket.on('window-viewers', viewers => {
  const first = viewersBox.hidden && viewers.length > 0;
  viewersBox.hidden = !viewers.length;
  document.getElementById('viewer-count').textContent = `${viewers.length}명 보는 중`;
  // 처음에는 펼쳐서 보여주고 5초 뒤 접는다
  if (first && !viewersBox.classList.contains('folded')) foldTimer = setTimeout(() => foldViewers(true), 5000);
  document.getElementById('viewer-list').replaceChildren(...viewers.map((v, i) => {
    const item = document.createElement('span');
    item.className = 'viewer';
    item.style.animationDelay = `${(i % 5) * -0.4}s`;
    const face = document.createElement('i');
    face.textContent = v.emoji;
    item.append(face, v.name);
    return item;
  }));
});

try {
  const r = await fetch('/api/outside');
  key = r.ok ? (await r.json()).uticKey : null;
  message.innerHTML = key ? '' : '창문 모드는 사내망에서만 볼 수 있어요.<br><a href="/">오피스맵으로 돌아가기</a>';
  if (key) {
    loadStill();
    setInterval(loadStill, STILL_REFRESH);
    refresh();
  }
  announce();
} catch (e) {
  message.textContent = '불러오지 못했어요. 새로고침해 주세요.';
}
