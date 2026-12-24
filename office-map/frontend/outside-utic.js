// UTIC 영상 페이지를 iframe 으로 띄우고, 페이지 안의 영상 부분만 칸에 맞춰 보여준다
const UTIC_PLAYER = 'https://www.utic.go.kr/jsp/map/openDataCctvStream.jsp';
// 영상 페이지를 420×330 으로 띄웠을 때 영상이 놓이는 자리
const VIDEO = { x: 51, y: 66, w: 320, h: 180 };

// 영상 페이지는 뜬 지 30초가 되면 스스로 새로고침해 검은 화면·로딩 표시가 보인다.
// 그 전에 다음 페이지를 뒤에 겹쳐 띄우고, 영상이 시작될 시간을 넉넉히 준 뒤 앞의 것을 걷어낸다.
// 페이지가 뜬 뒤 영상이 나오기까지는 보통 1~4초지만 느리면 10초 가까이 걸린다
const WARMUP = 5 * 1000;      // 페이지가 뜬 뒤 최소한 기다리는 시간
const NEXT_AFTER = 17 * 1000; // 계속 재생할 때, 화면에 있는 페이지가 뜬 뒤 다음 페이지를 여는 시점
// 아래 셋은 잠깐만 보여줄 때 쓰며, 페이지를 연 때부터 잰다
const FIRST_AT = 10 * 1000;   // 첫 영상을 보여주기 시작하는 가장 이른 때
const SWAP_AT = 27 * 1000;    // 다음 페이지로 바꾸는 때 (최대한 늦게)
const RELOADS_AT = 29 * 1000; // 이때부터는 스스로 새로고침할 수 있다

// live: 이 시간만 보여주고 끊을 때. 다음 페이지를 일찍 열어 두고, 그 뒤에 버려질 페이지는 열지 않는다.
// onStale: 다음 페이지가 늦어, 화면의 페이지가 곧 새로고침(검은 화면)될 때
export function mountUticFrame(box, camera, key, fill = false, { live = Infinity, onReady, onStale } = {}) {
  let timer = null;
  let readyTimer = null;
  let staleTimer = null;
  let stopped = false;
  let current = null;
  let born = 0;          // 화면에 있는 페이지를 연 시각
  let endAt = Infinity;  // 영상을 끊을 시각

  const after = (time, fn) => setTimeout(fn, Math.max(0, time - Date.now()));

  function watch() {
    clearTimeout(staleTimer);
    if (onStale && born + RELOADS_AT < endAt) staleTimer = after(born + RELOADS_AT, onStale);
  }

  function open() {
    if (current && born + RELOADS_AT >= endAt) return;
    const frame = createUticFrame(camera, key);
    const openedAt = Date.now();
    frame.addEventListener('load', () => {
      if (stopped) return;
      if (!current) {
        current = frame;
        born = openedAt;
        const readyAt = Math.max(born + FIRST_AT, Date.now() + WARMUP); // 첫 영상이 나올 즈음
        readyTimer = after(readyAt, () => {
          endAt = Date.now() + live;
          watch();
          onReady?.();
        });
        timer = after(live === Infinity ? Date.now() + NEXT_AFTER : readyAt + 3000, open);
        return;
      }
      const warm = Date.now() + WARMUP;
      timer = after(live === Infinity ? warm : Math.max(born + SWAP_AT, warm), () => {
        current.remove();
        current = frame;
        born = openedAt;
        watch();
        timer = after(Date.now() + NEXT_AFTER - WARMUP, open);
      });
    }, { once: true });
    box.prepend(frame); // 먼저 온 형제가 뒤에 깔린다 (iframe 은 옮기면 다시 로딩되므로 자리를 바꾸지 않음)
    fitUticFrame(box, fill);
  }

  open();
  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(readyTimer);
      clearTimeout(staleTimer);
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
