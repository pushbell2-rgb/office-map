// ── 창문 모드 ────────────────────────────────────────────────
// 오피스맵 없이 서울숲 주변 CCTV 를 화면 가득 본다 (사내망 전용). 3×2(6곳) ↔ 2×2(4곳)
import { NEAR_CAMERAS } from './outside-cameras.js';
import { mountUticFrame, fitUticFrame } from './outside-utic.js';

// 한꺼번에 열면 같은 확인 주소가 1초에 여러 번 호출돼 UTIC 차단 기준(1초 5회)에 가까워진다
const STAGGER = 1500;

const grid = document.getElementById('grid');
const message = document.getElementById('message');
const fitButton = document.getElementById('fit');
const layoutButton = document.getElementById('layout');
const LAYOUT_KEY = 'lf-window-layout'; // 고른 배열은 다음에 열 때도 유지

const cells = NEAR_CAMERAS.slice(0, 6).map(camera => {
  const cell = document.createElement('div');
  cell.className = 'cell';
  const label = document.createElement('span');
  label.className = 'label';
  label.textContent = `${camera.name} · ${camera.km.toFixed(1)}km`;
  cell.appendChild(label);
  grid.appendChild(cell);
  return { camera, cell, label };
});

let fill = true;
let key = null;
let count = localStorage.getItem(LAYOUT_KEY) === '4' ? 4 : 6;
const fit = () => cells.forEach(({ cell }) => fitUticFrame(cell, fill));

function stopCell(entry) {
  clearTimeout(entry.timer);
  entry.player?.stop();
  entry.player = null;
}
function startCell(entry, delay) {
  entry.timer = setTimeout(() => {
    entry.player = mountUticFrame(entry.cell, entry.camera, key, fill);
  }, delay);
}

// 탭이 뒤로 가면 끊고, 돌아오면 다시 하나씩 연다
function start() {
  cells.forEach(stopCell);
  if (!key || document.hidden) return;
  cells.slice(0, count).forEach((entry, i) => startCell(entry, i * STAGGER));
}

// 배열을 바꿀 때 계속 보이는 칸은 그대로 두고, 숨는 칸만 끊고 새로 보이는 칸만 연다
function applyLayout(next) {
  const before = count;
  count = next;
  grid.classList.toggle('grid--4', count === 4);
  layoutButton.textContent = count === 4 ? '3×2 보기' : '2×2 보기';
  cells.forEach((entry, i) => { entry.cell.hidden = i >= count; });
  if (key && !document.hidden) {
    cells.slice(count, before).forEach(stopCell);
    cells.slice(before, count).forEach((entry, i) => startCell(entry, i * STAGGER));
  }
  fit();
}
applyLayout(count);
layoutButton.addEventListener('click', () => {
  applyLayout(count === 6 ? 4 : 6);
  localStorage.setItem(LAYOUT_KEY, String(count));
});

window.addEventListener('resize', fit);
document.addEventListener('visibilitychange', start);
fitButton.addEventListener('click', () => {
  fill = !fill;
  fitButton.textContent = fill ? '전체 화면 보기' : '칸 꽉 채우기';
  fit();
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
