// ── 창문 모드 ────────────────────────────────────────────────
// 오피스맵 없이 서울숲 주변 CCTV 한 곳을 창문처럼 본다 (사내망 전용)
// 여러 곳 동시 재생은 UTIC 요청이 많아져 한 곳만 재생한다
import { NEAR_CAMERAS } from './outside-cameras.js';
import { createScene } from './outside-scene.js';

// 선택 상자를 방향키로 빠르게 넘겨도 영상 페이지를 연달아 열지 않게 잠깐 기다린다
const SWITCH_DELAY = 700;
// 실시간 영상은 잠깐만 재생하고 마지막 장면에 멈춘 채, 가끔 새로 불러온다 (UTIC 요청을 줄임)
const REFRESH_EVERY = 10 * 60 * 1000;

const pane = document.getElementById('pane');
const message = document.getElementById('message');
const select = document.getElementById('camera');
const status = document.getElementById('status');
const refreshButton = document.getElementById('refresh');
const notice = document.getElementById('notice');
const switching = document.getElementById('switching');

// 목록의 첫 번째(한양대)가 기본
select.replaceChildren(...NEAR_CAMERAS.map((camera, i) =>
  new Option(`${camera.name} · ${camera.km.toFixed(1)}km`, i)));
select.value = '0';

let key = null;
let keyless = false; // 사내망이 아니어서 영상을 볼 수 없음
let openTimer = null;
let nextTimer = null;
// 가로 화면은 꽉 채우고(가장자리가 조금 잘림), 세로 화면은 너무 많이 잘려서 전체를 보여준다
const isWide = () => pane.clientWidth > pane.clientHeight;
let fill = isWide();

function setStatus(text, busy = false) {
  status.textContent = text;
  status.classList.toggle('live', text.startsWith('●')); // 실시간 표시의 동그라미만 빨갛게
  refreshButton.disabled = busy;
}

// 영상 대신 보이는 화면이 언제 모습인지 알리고, 펼치면 이유와 다시 보는 방법을 설명한다
function showNotice(title, text = '', loading = false) {
  notice.classList.toggle('show', !!title);
  notice.classList.toggle('loading', loading);
  notice.querySelector('b').textContent = title;
  notice.querySelector('span').textContent = text;
  if (!title) notice.classList.remove('open', 'hover');
}
// 저장 사진은 찍은 시각을 알 수 없고, 한양대 것만 있다
const sceneLabel = () => scene.time ? `🕒 ${scene.time} 화면` : scene.hasStill ? '🖼 저장해 둔 사진' : '🪟 창밖';

const root = document.documentElement;
const scene = createScene(pane, {
  onLive() {
    switching.classList.remove('show');
    showNotice('');
    setStatus('● 실시간', true);
  },
  onEnd() {
    setStatus(scene.time ? `${scene.time} 화면` : '');
    showNotice(sceneLabel(),
      `영상이 멈춘 게 아니에요. 리소스를 적게 쓰려고 사진으로 대신 보여드려요. ${REFRESH_EVERY / 60000}분마다 실시간 화면으로 바뀌어요. 지금 다시 보려면 아래 ▶ 재생 버튼을 눌러주세요.`);
    nextTimer = setTimeout(refresh, REFRESH_EVERY);
  },
  onLost: () => refresh(SWITCH_DELAY),
});

// 새 영상은 멈춘 장면(없으면 저장 사진) 뒤에서 준비해 바꾼다
function refresh(delay = 0) {
  clearTimeout(nextTimer);
  clearTimeout(openTimer);
  if (!key || document.hidden) return;
  openTimer = setTimeout(() => {
    scene.play(NEAR_CAMERAS[select.value], key, { fill });
    const now = scene.time ? `지금 보이는 건 ${scene.time} 화면이에요. ` : scene.hasStill ? '지금 보이는 건 저장해 둔 사진이에요. ' : '';
    showNotice('실시간 영상 불러오는 중', `${now}준비되면 실시간 영상으로 바뀌어요.`, true);
    setStatus('실시간 영상 불러오는 중…', true);
  }, delay);
}

select.addEventListener('change', () => {
  if (keyless) return;
  // 이전 카메라 화면이 남아 있으므로, 바꾸는 중이라는 것을 바로 알린다
  switching.textContent = `${NEAR_CAMERAS[select.value].name} 영상 불러오는 중`;
  switching.classList.add('show');
  message.textContent = '';
  refresh(SWITCH_DELAY);
});
refreshButton.addEventListener('click', () => refresh());
window.addEventListener('resize', () => {
  fill = isWide();
  scene.fit(fill);
});
// 탭이 뒤로 가면 끊고(브라우저가 붙잡은 장면도 놓는다), 돌아오면 새로 불러온다
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return refresh();
  clearTimeout(nextTimer);
  clearTimeout(openTimer);
  scene.stop(true);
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
    refresh();
  }
  keyless = !key;
  if (keyless) switching.classList.remove('show');
  announce();
} catch (e) {
  keyless = true;
  switching.classList.remove('show');
  message.textContent = '불러오지 못했어요. 새로고침해 주세요.';
}
