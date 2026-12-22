// ── 창문 (바깥 구경) ────────────────────────────────
// 사내망: 서울숲 주변 교차로 CCTV(UTIC 영상 페이지를 iframe 으로), 대표는 한양대.
//         고속도로·국도(국가교통정보센터, HLS)는 보조 탭
//         우측 패널 하단에는 한양대 정지 이미지 한 장 (영상은 팝업에서만 — 지도와 함께 돌리면 끊김)
// 사외망: 고속도로·국도만. 우측 패널 하단에는 접속 시점의 화면 한 장을 캡처해 둔다
// 팝업을 보는 동안에는
// body.outside-viewing 으로 3D 렌더링·애니메이션을 멈춰 영상에 성능을 몰아준다
import { NEAR_CAMERAS } from './outside-cameras.js';

const HLS_URL = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js';
const OFFICE = { lat: 37.5444, lon: 127.0374 };
const MAX_KM = 20;          // 서울숲에서 이 거리 안의 지점만
const MAX_PER_ROAD = 8;
const LIST_TTL = 5 * 60 * 1000;
const RETRY_DELAY = 30 * 1000;
const CAPTURE_TIMEOUT = 15 * 1000;
const FIRST_RETRY_DELAY = 3 * 1000; // 영상 서버가 가끔 404 를 내서 한 번은 빨리 다시 시도

const UTIC_PLAYER = 'https://www.utic.go.kr/jsp/map/openDataCctvStream.jsp';
const UTIC_WIDTH = 420; // 영상 페이지를 이 크기로 띄운 뒤 팝업 폭에 맞춰 확대·축소

let listCache = { at: 0, promise: null };
let configPromise = null;

function getConfig() {
  configPromise ||= fetch('/api/outside')
    .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .catch(e => { configPromise = null; throw e; });
  return configPromise;
}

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
  const { apiKey } = await getConfig();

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

  const sourceEl = document.getElementById('outside-sources');
  const uticBox  = document.getElementById('outside-utic');
  const credit   = document.getElementById('outside-credit');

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

  // UTIC 영상 페이지. sandbox 에 allow-modals 를 빼서 페이지의 alert 는 막는다
  function fitUtic() {
    const frame = uticBox.firstElementChild;
    if (frame) frame.style.transform = `scale(${uticBox.clientWidth / UTIC_WIDTH})`;
  }

  // 영상 페이지는 약 30초마다 스스로 새로고침하며 계속 실시간 영상을 보여준다
  function createUticFrame(camera, key) {
    const frame = document.createElement('iframe');
    frame.title = `${camera.name} CCTV`;
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
    frame.src = `${UTIC_PLAYER}?${new URLSearchParams({
      key, cctvid: camera.cctvid, cctvName: encodeURIComponent(camera.name), kind: 'Seoul',
      cctvip: '', cctvch: camera.ch, id: camera.id, cctvpasswd: '', cctvport: '',
    })}`;
    return frame;
  }

  function showNear(camera, key) {
    current = camera;
    uticBox.replaceChildren(createUticFrame(camera, key));
    fitUtic();
    status.textContent = '실시간 영상은 화면이 뜨기까지 몇 초에서 수십 초 걸려요';
  }

  function setMode(near) {
    clearTimeout(retryTimer);
    player.stop();
    uticBox.replaceChildren();
    spotsEl.innerHTML = roadsEl.innerHTML = '';
    uticBox.hidden = !near;
    roadsEl.hidden = video.hidden = near;
    credit.textContent = near
      ? '거리는 서울숲 기준 · 출처: 경찰청 도시교통정보센터(UTIC) · 서울교통정보센터'
      : '고속도로·국도 CCTV · 거리는 서울숲 기준 · 출처: 국가교통정보센터';
  }

  function showNearList(key) {
    opened++;
    setMode(true);
    chips(spotsEl, NEAR_CAMERAS, c => `${c.name} · ${c.km.toFixed(1)}km`, c => showNear(c, key));
  }

  async function showHighway() {
    const mine = ++opened;
    setMode(false);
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

  async function open() {
    modal.hidden = false;
    const mine = ++opened;
    document.body.classList.add('outside-viewing');
    stopCapture();
    sourceEl.innerHTML = '';
    setMode(false);
    status.textContent = '불러오는 중…';
    try {
      const { apiKey, uticKey } = await getConfig();
      if (mine !== opened) return;
      sourceEl.hidden = !(uticKey && apiKey); // 사내망에서만 두 가지 중 선택
      if (!uticKey) return showHighway();
      if (!apiKey) return showNearList(uticKey);
      chips(sourceEl, [
        { label: '서울숲 주변', show: () => showNearList(uticKey) },
        { label: '고속도로·국도', show: showHighway },
      ], x => x.label, x => x.show());
    } catch (e) {
      if (mine === opened) fail();
    }
  }

  function close() {
    opened++;
    modal.hidden = true;
    clearTimeout(retryTimer);
    player.stop();
    uticBox.replaceChildren();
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
      // 사내망: UTIC 영상은 캡처할 수 없어 미리 저장해 둔 한양대 이미지를 보여준다
      if ((await getConfig()).uticKey) {
        const image = new Image();
        image.src = '/api/outside/still';
        await image.decode();
        if (mine !== captureRun) return;
        previewCanvas.width = image.naturalWidth;
        previewCanvas.height = image.naturalHeight;
        previewCanvas.getContext('2d').drawImage(image, 0, 0);
        preview.classList.add('outside-preview--near');
        previewName.textContent = `${NEAR_CAMERAS[0].name} 앞 · 저장된 화면 · 눌러서 실시간 보기`;
        captured = true;
        capturing = false;
        return;
      }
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
  window.addEventListener('resize', () => { capture(); fitUtic(); });
  preview.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });

  capture();
}
