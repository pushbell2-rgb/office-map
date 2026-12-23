// UTIC 영상 페이지를 iframe 으로 띄우고, 페이지 안의 영상 부분만 칸에 맞춰 보여준다
const UTIC_PLAYER = 'https://www.utic.go.kr/jsp/map/openDataCctvStream.jsp';
// 영상 페이지를 420×330 으로 띄웠을 때 영상이 놓이는 자리
const VIDEO = { x: 51, y: 66, w: 320, h: 180 };

// 영상 페이지는 뜬 지 30초가 되면 스스로 새로고침해 검은 화면·로딩 표시가 보인다.
// 그 전에 다음 페이지를 뒤에 겹쳐 띄우고, 영상이 시작될 시간을 준 뒤 앞의 것을 걷어낸다
const NEXT_AFTER = 17 * 1000; // 화면에 있는 페이지가 뜬 뒤 다음 페이지를 여는 시점
const WARMUP = 5 * 1000;      // 페이지가 뜬 뒤 영상이 나오기까지 (실측 1~4초)

// until: 이 시각에 끊을 예정이면, 곧 버려질 다음 페이지는 열지 않는다
export function mountUticFrame(box, camera, key, fill = false, until = Infinity, onReady) {
  let timer = null;
  let readyTimer = null;
  let stopped = false;
  let current = null;

  function open() {
    if (current && Date.now() > until - 2 * WARMUP) return;
    const frame = createUticFrame(camera, key);
    frame.addEventListener('load', () => {
      if (stopped) return;
      if (!current) {
        current = frame;
        if (onReady) readyTimer = setTimeout(onReady, WARMUP); // 첫 영상이 나올 즈음
        timer = setTimeout(open, NEXT_AFTER);
        return;
      }
      timer = setTimeout(() => {
        current.remove();
        current = frame;
        timer = setTimeout(open, NEXT_AFTER - WARMUP);
      }, WARMUP);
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
