// ── 지금 바깥 ────────────────────────────────────────────────
// /api/outside 가 주는 도로 CCTV(HLS)를 모달에서 재생. hls.js 는 처음 열 때만 로드
const HLS_URL = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js';

let hlsLoading = null;
function loadHls() {
  hlsLoading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = HLS_URL;
    s.onload = () => resolve(window.Hls);
    s.onerror = () => { hlsLoading = null; s.remove(); reject(new Error('hls.js')); };
    document.head.appendChild(s);
  });
  return hlsLoading;
}

export function initOutside() {
  const modal  = document.getElementById('outside-modal');
  const video  = document.getElementById('outside-video');
  const tabs   = document.getElementById('outside-tabs');
  const status = document.getElementById('outside-status');

  let hls = null;
  let session = 0; // 닫거나 다른 카메라를 고르면 이전 요청은 버린다

  function stop() {
    session++;
    if (hls) { hls.destroy(); hls = null; }
    video.removeAttribute('src');
    video.load();
  }

  const fail = () => { status.textContent = '영상을 불러오지 못했어요. 잠시 후 다시 열어 주세요.'; };

  async function play(camera, button) {
    stop();
    const mine = session;
    tabs.querySelectorAll('button').forEach(b => b.classList.toggle('is-active', b === button));
    status.textContent = '영상 불러오는 중…';

    // hls.js 우선, 지원하지 않는 브라우저(구형 iOS)는 <video> 기본 재생
    const Hls = await loadHls().catch(() => null);
    if (mine !== session) return;
    if (Hls?.isSupported()) {
      hls = new Hls();
      hls.on(Hls.Events.ERROR, (_, data) => { if (data.fatal) fail(); });
      hls.loadSource(camera.url);
      hls.attachMedia(video);
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = camera.url;
    } else {
      return fail();
    }
    video.play().catch(() => {});
  }

  async function open() {
    modal.hidden = false;
    stop();
    const mine = session;
    tabs.innerHTML = '';
    status.textContent = '영상 불러오는 중…';
    try {
      const r = await fetch('/api/outside');
      if (!r.ok) throw new Error(r.status);
      const { cameras } = await r.json();
      if (mine !== session) return;
      const buttons = cameras.map(c => {
        const b = document.createElement('button');
        b.className = 'outside-tab';
        b.textContent = `${c.name} · ${c.km}km`;
        b.addEventListener('click', () => play(c, b));
        tabs.appendChild(b);
        return b;
      });
      play(cameras[0], buttons[0]);
    } catch (e) {
      if (mine === session) fail();
    }
  }

  function close() {
    modal.hidden = true;
    stop();
  }

  video.addEventListener('playing', () => { status.textContent = '● 실시간'; });
  video.addEventListener('error', () => { if (video.getAttribute('src')) fail(); });
  document.getElementById('outside-btn').addEventListener('click', open);
  document.getElementById('outside-close').addEventListener('click', close);
  modal.addEventListener('click', e => { if (e.target === modal) close(); });
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && !modal.hidden) close(); });
}
