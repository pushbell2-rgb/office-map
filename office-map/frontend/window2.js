// ── 창문 모드 연구용 (/window2.html) ─────────────────────────
// 영상 페이지는 뜬 지 30초가 되면 스스로 새로고침한다.
// 화면의 것이 뜬 지 after 초에 다음 것을 뒤에서 열고, 다 뜨면(+ 영상이 나올 warm 초) 교체한다
import { NEAR_CAMERAS } from './outside-cameras.js';
import { createUticFrame, fitUticFrame } from './outside-utic.js';

const params = new URLSearchParams(location.search);
const num = (name, fallback) => (params.has(name) && Number(params.get(name)) >= 0 ? Number(params.get(name)) : fallback);
const AFTER = Math.max(num('after', 20), 10); // 너무 짧으면 호출이 잦아져 차단 위험
const WARM = num('warm', 4); // iframe load 뒤에도 영상이 나오기까지 1~4초 걸린다 (다른 출처라 재생 여부는 알 수 없음)

const pane = document.getElementById('pane');
const select = document.getElementById('camera');
const stats = document.getElementById('stats');
select.replaceChildren(...NEAR_CAMERAS.map((c, i) => new Option(`${c.name} · ${c.km.toFixed(1)}km`, i)));

let key = null;
let current = null;
let timers = [];
let count;
const later = (fn, sec) => timers.push(setTimeout(fn, sec * 1000));

function render() {
  const min = (Date.now() - count.since) / 60000;
  stats.textContent = [
    `설정: 뜬 지 ${AFTER}초에 다음 호출, 뜬 뒤 ${WARM}초에 교체`,
    `영상 페이지 호출 ${count.open}회 (분당 ${min >= 1 ? (count.open / min).toFixed(1) : '-'})`,
    `마지막 로딩 ${count.load == null ? '-' : count.load.toFixed(1) + '초'}`,
    `교체 전에 스스로 새로고침(낭비·검은 화면) ${count.reload}회`,
  ].join('\n');
}

function open() {
  const frame = createUticFrame(NEAR_CAMERAS[select.value], key);
  const asked = Date.now();
  let loads = 0;
  count.open++;
  frame.addEventListener('load', () => {
    if (++loads > 1) { count.reload++; return render(); } // 같은 iframe 이 다시 load = 페이지 자체 새로고침
    count.load = (Date.now() - asked) / 1000;
    later(open, AFTER);
    if (current) later(() => { current.remove(); current = frame; }, WARM);
    else current = frame;
    render();
  });
  pane.prepend(frame); // 새 것은 뒤에 깔린다
  fitUticFrame(pane);
  render();
}

function start() {
  timers.forEach(clearTimeout);
  timers = [];
  pane.replaceChildren();
  current = null;
  count = { since: Date.now(), open: 0, reload: 0, load: null };
  if (key && !document.hidden) open();
}

select.addEventListener('change', () => { timers.forEach(clearTimeout); later(start, 0.7); });
window.addEventListener('resize', () => fitUticFrame(pane));
document.addEventListener('visibilitychange', start);
setInterval(() => { if (current) render(); }, 1000);

const r = await fetch('/api/outside');
key = r.ok ? (await r.json()).uticKey : null;
if (key) start();
else stats.textContent = '사내망에서만 볼 수 있어요.';
