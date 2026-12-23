// ── 창문 모드 ────────────────────────────────────────────────
// 오피스맵 없이 서울숲 주변 CCTV 한 곳을 창문처럼 본다 (사내망 전용)
// 여러 곳 동시 재생은 UTIC 요청과 송출 PC 부담이 커서 한 곳만 재생한다
import { NEAR_CAMERAS } from './outside-cameras.js';
import { mountUticFrame, fitUticFrame } from './outside-utic.js';
import { initCastHost } from './cast-host.js';

// 선택 상자를 방향키로 빠르게 넘겨도 영상 페이지를 연달아 열지 않게 잠깐 기다린다
const SWITCH_DELAY = 700;

const pane = document.getElementById('pane');
const message = document.getElementById('message');
const select = document.getElementById('camera');

// 목록의 첫 번째(한양대)가 기본
select.replaceChildren(...NEAR_CAMERAS.map((camera, i) =>
  new Option(`${camera.name} · ${camera.km.toFixed(1)}km`, i)));
select.value = '0';

let key = null;
let player = null;
let timer = null;
let casting = false;

// 탭이 뒤로 가면 끊고, 돌아오면 다시 연다
function stop() {
  clearTimeout(timer);
  player?.stop();
  player = null;
}
function start(delay = 0) {
  stop();
  if (!key || (document.hidden && !casting)) return;
  timer = setTimeout(() => {
    player = mountUticFrame(pane, NEAR_CAMERAS[select.value], key);
  }, delay);
}

select.addEventListener('change', () => start(SWITCH_DELAY));
window.addEventListener('resize', () => fitUticFrame(pane));
document.addEventListener('visibilitychange', () => {
  if (casting && player) return; // 송출 중에는 다른 탭을 봐도 계속 재생
  start();
});
document.getElementById('full').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.();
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
initCastHost(socket, document.getElementById('cast'), on => { casting = on; if (!on && document.hidden) start(); });
document.addEventListener('visibilitychange', announce);
socket.on('window-viewers', viewers => {
  document.getElementById('viewers').hidden = !viewers.length;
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
  start();
  announce();
} catch (e) {
  message.textContent = '불러오지 못했어요. 새로고침해 주세요.';
}
