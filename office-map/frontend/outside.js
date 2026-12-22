// ── 바깥 구경 (출퇴근 교통길) ────────────────────────────────
// 국가교통정보센터 도로 CCTV(HLS). 우측 패널 하단에는 접속 시점의 화면 한 장만 캡처해 두고,
// 누르면 팝업에서 서울숲 기준 가까운 도로·지점을 골라 본다. 팝업을 보는 동안에는
// body.outside-viewing 으로 3D 렌더링·애니메이션을 멈춰 영상에 성능을 몰아준다
const HLS_URL = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js';
const OFFICE = { lat: 37.5444, lon: 127.0374 };
const MAX_KM = 20;          // 서울숲에서 이 거리 안의 지점만
const MAX_PER_ROAD = 8;
const LIST_TTL = 5 * 60 * 1000;
const RETRY_DELAY = 30 * 1000;
const CAPTURE_TIMEOUT = 15 * 1000;
const FIRST_RETRY_DELAY = 3 * 1000; // 영상 서버가 가끔 404 를 내서 한 번은 빨리 다시 시도

let listCache = { at: 0, promise: null };

// 도로별로 묶은 목록. 도로는 가장 가까운 지점 순, 지점도 가까운 순
function getRoads() {
  if (!listCache.promise || Date.now() - listCache.at > LIST_TTL) {
    const promise = fetchRoads();
    listCache = { at: Date.now(), promise };
    promise.catch(() => { listCache.promise = null; });
  }
  return listCache.promise;
}

async function fetchRoads() {
  const config = await fetch('/api/outside');
  if (!config.ok) throw new Error(config.status);
  const { apiKey } = await config.json();

  // ex: 고속도로, its: 국도
  const results = await Promise.allSettled(['ex', 'its'].map(async type => {
    const params = new URLSearchParams({
      apiKey, type, cctvType: '4', getType: 'json',
      minX: '126.80', maxX: '127.30', minY: '37.35', maxY: '37.75',
    });
    const r = await fetch(`https://openapi.its.go.kr:9443/cctvInfo?${params}`, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(r.status);
    return (await r.json()).response?.data || [];
  }));

  const cameras = results
    .flatMap(r => r.status === 'fulfilled' ? r.value : [])
    .map(c => {
      const [, road = '기타', spot] = c.cctvname.trim().match(/^(?:\[(.+?)\])?\s*(.*)$/);
      return {
        road: road.replace(/\s/g, '').replace(/^국도(\d+)$/, '국도$1호선'),
        spot: spot || road,
        url: c.cctvurl,
        km: Math.hypot((c.coordy - OFFICE.lat) * 111, (c.coordx - OFFICE.lon) * 88.2),
      };
    })
    .filter(c => c.km <= MAX_KM && !c.spot.includes('터널')) // 터널 안은 바깥이 안 보임
    .sort((a, b) => a.km - b.km);

  const roads = new Map();
  for (const c of cameras) {
    if (!roads.has(c.road)) roads.set(c.road, []);
    if (roads.get(c.road).length < MAX_PER_ROAD) roads.get(c.road).push(c);
  }
  if (!roads.size) throw new Error('CCTV 0건');
  return [...roads].map(([name, list]) => ({ name, cameras: list }));
}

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

// <video> 하나를 맡는 재생기
function createPlayer(video, onFail) {
  let hls = null;
  let session = 0; // 멈추거나 다른 영상을 고르면 이전 요청은 버린다

  function stop() {
    session++;
    if (hls) { hls.destroy(); hls = null; }
    video.removeAttribute('src');
    video.load();
  }

  async function play(url) {
    stop();
    const mine = session;
    // hls.js 우선, 지원하지 않는 브라우저(구형 iOS)는 <video> 기본 재생
    const Hls = await loadHls().catch(() => null);
    if (mine !== session) return;
    if (Hls?.isSupported()) {
      hls = new Hls();
      hls.on(Hls.Events.ERROR, (_, data) => { if (data.fatal) onFail(); });
      hls.loadSource(url);
      hls.attachMedia(video);
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = url;
    } else {
      return onFail();
    }
    video.play().catch(() => {});
  }

  video.addEventListener('error', () => { if (video.getAttribute('src')) onFail(); });
  return { play, stop };
}

export function initOutside() {
  const modal   = document.getElementById('outside-modal');
  const video   = document.getElementById('outside-video');
  const roadsEl = document.getElementById('outside-roads');
  const spotsEl = document.getElementById('outside-spots');
  const status  = document.getElementById('outside-status');

  const preview       = document.getElementById('outside-preview');
  const previewCanvas = document.getElementById('outside-preview-canvas');
  const previewName   = document.getElementById('outside-preview-name');

  // ── 팝업 ──
  let opened = 0; // 닫은 뒤 도착한 목록 응답은 무시
  const fail = () => { status.textContent = '영상을 불러오지 못했어요. 다른 지점을 고르거나 잠시 후 다시 열어 주세요.'; };
  let current = null;  // 팝업에서 보는 지점
  let retried = false;
  let retryTimer = null;
  const player = createPlayer(video, () => {
    if (retried) return fail();
    retried = true;
    status.textContent = '다시 연결하는 중…';
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => player.play(current.url), FIRST_RETRY_DELAY);
  });

  function chips(container, items, label, onPick) {
    container.innerHTML = '';
    const buttons = items.map(item => {
      const b = document.createElement('button');
      b.className = 'outside-tab';
      b.textContent = label(item);
      b.addEventListener('click', () => {
        buttons.forEach(x => x.classList.toggle('is-active', x === b));
        onPick(item);
      });
      container.appendChild(b);
      return b;
    });
    buttons[0].click();
  }

  function showCamera(camera) {
    clearTimeout(retryTimer);
    current = camera;
    retried = false;
    status.textContent = '영상 불러오는 중…';
    player.play(camera.url);
  }

  async function open() {
    modal.hidden = false;
    const mine = ++opened;
    document.body.classList.add('outside-viewing');
    stopCapture();
    roadsEl.innerHTML = spotsEl.innerHTML = '';
    status.textContent = '도로 목록 불러오는 중…';
    try {
      const roads = await getRoads();
      if (mine !== opened) return;
      chips(roadsEl, roads, r => r.name, road =>
        chips(spotsEl, road.cameras, c => `${c.spot} · ${c.km.toFixed(1)}km`, showCamera));
    } catch (e) {
      if (mine === opened) fail();
    }
  }

  function close() {
    opened++;
    modal.hidden = true;
    clearTimeout(retryTimer);
    player.stop();
    document.body.classList.remove('outside-viewing');
    capture();
  }

  // ── 우측 패널 하단 미리보기: 대표(서울숲에서 가장 가까운 지점) 화면 한 장 ──
  // 화면에 없는 <video> 로 첫 프레임만 받아 canvas 에 옮기고 바로 끊는다
  const grabber = document.createElement('video');
  grabber.muted = true;
  grabber.playsInline = true;
  let captured = false;
  let capturing = false;
  let captureRun = 0;
  let fails = 0;
  let timer = null;
  let label = '';

  const grabPlayer = createPlayer(grabber, () => retryCapture());

  function stopCapture() {
    captureRun++;
    capturing = false;
    clearTimeout(timer);
    grabPlayer.stop();
  }

  function retryCapture() {
    stopCapture();
    previewName.textContent = '화면을 다시 가져오는 중…';
    listCache.promise = null;
    timer = setTimeout(capture, fails++ ? RETRY_DELAY : FIRST_RETRY_DELAY);
  }

  // 패널이 보일 때 한 번만 (모바일은 패널이 숨겨져 있어 받지 않음)
  async function capture() {
    if (captured || capturing || !modal.hidden || preview.offsetParent === null) return;
    capturing = true;
    clearTimeout(timer);
    const mine = ++captureRun;
    try {
      const [camera] = (await getRoads())[0].cameras;
      if (mine !== captureRun) return;
      label = `${camera.road} ${camera.spot} · ${camera.km.toFixed(1)}km`;
      grabPlayer.play(camera.url);
      timer = setTimeout(retryCapture, CAPTURE_TIMEOUT); // 오류 없이 멈춰 있는 경우
    } catch (e) {
      if (mine === captureRun) retryCapture();
    }
  }

  grabber.addEventListener('loadeddata', () => {
    if (!capturing) return;
    previewCanvas.width = grabber.videoWidth;
    previewCanvas.height = grabber.videoHeight;
    previewCanvas.getContext('2d').drawImage(grabber, 0, 0);
    captured = true;
    const time = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
    previewName.textContent = `${label} · ${time} 화면 · 눌러서 실시간 보기`;
    stopCapture();
  });

  video.addEventListener('playing', () => { status.textContent = '● 실시간'; });
  document.getElementById('outside-btn').addEventListener('click', open);
  preview.addEventListener('click', open);
  document.getElementById('outside-close').addEventListener('click', close);
  modal.addEventListener('click', e => { if (e.target === modal) close(); });
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && !modal.hidden) close(); });
  window.addEventListener('resize', capture);

  capture();
}
