// UTIC 영상 페이지를 iframe 으로 띄우고, 페이지 안의 영상 부분만 칸에 맞춰 보여준다
const UTIC_PLAYER = 'https://www.utic.go.kr/jsp/map/openDataCctvStream.jsp';
// 영상 페이지를 420×330 으로 띄웠을 때 영상이 놓이는 자리
const VIDEO = { x: 51, y: 66, w: 320, h: 180 };

// sandbox 에 allow-modals 를 빼서 페이지의 alert 는 막는다.
// 영상 페이지는 약 30초마다 스스로 새로고침하며 계속 실시간 영상을 보여준다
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
  const frame = box.querySelector('.utic-frame');
  if (!frame) return;
  const scale = (fill ? Math.max : Math.min)(box.clientWidth / VIDEO.w, box.clientHeight / VIDEO.h);
  const x = (box.clientWidth - VIDEO.w * scale) / 2 - VIDEO.x * scale;
  const y = (box.clientHeight - VIDEO.h * scale) / 2 - VIDEO.y * scale;
  frame.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  // 영상 바깥(페이지의 제목·안내 문구)은 가린다
  frame.style.clipPath = `inset(${VIDEO.y}px ${420 - VIDEO.x - VIDEO.w}px ${330 - VIDEO.y - VIDEO.h}px ${VIDEO.x}px)`;
}
