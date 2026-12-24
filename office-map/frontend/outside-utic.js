// UTIC 영상 페이지를 iframe 으로 띄우고, 페이지 안의 영상 부분만 칸에 맞춰 보여준다
const UTIC_PLAYER = 'https://www.utic.go.kr/jsp/map/openDataCctvStream.jsp';
// 영상 페이지를 420×330 으로 띄웠을 때 영상이 놓이는 자리
const VIDEO = { x: 51, y: 66, w: 320, h: 180 };

// 영상 페이지는 뜬 지 30초쯤 지나면 스스로 새로고침해 몇 초간 검은 화면·로딩 표시가 보인다.
// 그 전에 다음 페이지를 뒤에서 충분히 돌려 두었다가 바꾼다. 영상 시작은 보통 1~4초, 느리면 10초를 넘긴다.
// 시각은 페이지를 연 때부터 잰다
const FIRST_AT = 10 * 1000;   // 첫 영상을 보여주기 시작하는 가장 이른 때
const FIRST_WARMUP = 6 * 1000; // 첫 페이지가 뜬 뒤 최소한 기다리는 시간
const NEXT_AT = 13 * 1000;    // 다음 페이지를 여는 때
const SETTLED_AT = 25 * 1000; // 영상이 가장 안정적으로 나오는 때 (장면을 붙잡기 좋다)
const SWAP_AT = 28 * 1000;    // 다음 페이지로 바꾸는 때
const WARMUP = 5 * 1000;      // 다음 페이지가 뜬 뒤 최소한 기다리는 시간
const USUAL_LOAD = 3 * 1000;  // 페이지가 뜨는 데 보통 걸리는 시간

// live: 영상을 보여주는 시간. 그 뒤에 버려질 페이지는 열지 않는다. 멈추는 것은 부른 쪽에서 한다.
// onReady: 영상을 보여줘도 될 때 / onSettled: 페이지마다 한 번, 바꾸기 직전의 안정된 때
export function mountUticFrame(box, camera, key, { fill = false, live, onReady, onSettled }) {
  const timers = new Set();
  let stopped = false;
  let current = null;
  let born = 0;          // 화면에 있는 페이지가 시작한 시각
  let endAt = Infinity;  // 영상을 끊을 시각

  const at = (time, fn) => {
    const timer = setTimeout(() => { timers.delete(timer); fn(); }, Math.max(0, time - Date.now()));
    timers.add(timer);
  };

  function show(frame, startedAt) {
    current?.remove();
    current = frame;
    born = startedAt;
    frame.classList.remove('is-waiting');
    at(born + SETTLED_AT, () => onSettled?.());
    at(born + NEXT_AT, open);
  }

  function open() {
    if (current && born + SWAP_AT >= endAt) return;
    const frame = createUticFrame(camera, key);
    frame.classList.add('is-waiting');
    const openedAt = Date.now();
    frame.addEventListener('load', () => {
      if (stopped) return;
      // 페이지의 30초 타이머는 페이지가 도착해야 시작하므로, 로딩이 느렸으면 그만큼 늦춰 잡는다
      const startedAt = Math.max(openedAt, Date.now() - USUAL_LOAD);
      if (current) return at(Math.max(born + SWAP_AT, Date.now() + WARMUP), () => show(frame, startedAt));
      const readyAt = Math.max(startedAt + FIRST_AT, Date.now() + FIRST_WARMUP);
      endAt = readyAt + live;
      at(readyAt, () => { show(frame, startedAt); onReady?.(); });
    }, { once: true });
    box.appendChild(frame);
    fitUticFrame(box, fill);
  }

  open();
  return {
    stop() {
      stopped = true;
      timers.forEach(clearTimeout);
      box.querySelectorAll('.utic-frame').forEach(f => f.remove());
    },
  };
}

// sandbox 에 allow-modals 를 빼서 페이지의 alert 는 막는다
export function createUticFrame(camera, key) {
  const frame = document.createElement('iframe');
  frame.className = 'utic-frame';
  frame.title = `${camera.name} CCTV`;
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
  frame.src = `${UTIC_PLAYER}?${new URLSearchParams({
    key, cctvid: camera.cctvid, cctvName: encodeURIComponent(camera.name), kind: 'Seoul',
    cctvip: '', cctvch: camera.ch, id: camera.id, cctvpasswd: '', cctvport: '',
  })}`;
  return frame;
}

// fill: 칸을 빈틈없이 채움(가장자리 잘림) / 아니면 영상 전체가 보이게
export function fitUticFrame(box, fill = false) {
  const scale = (fill ? Math.max : Math.min)(box.clientWidth / VIDEO.w, box.clientHeight / VIDEO.h);
  const x = (box.clientWidth - VIDEO.w * scale) / 2 - VIDEO.x * scale;
  const y = (box.clientHeight - VIDEO.h * scale) / 2 - VIDEO.y * scale;
  box.querySelectorAll('.utic-frame').forEach(frame => {
    frame.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    // 영상 바깥(페이지의 제목·안내 문구)은 가린다
    frame.style.clipPath = `inset(${VIDEO.y}px ${420 - VIDEO.x - VIDEO.w}px ${330 - VIDEO.y - VIDEO.h}px ${VIDEO.x}px)`;
  });
}
