// ── 창밖 장면 ────────────────────────────────────────────────
// UTIC 영상 한 곳을 정해진 시간만 재생하고, 끝나면 마지막 장면에 멈춰 둔다. 검은 화면은 보이지 않게 한다.
//
// 영상은 다른 출처의 iframe 이라 지금 검은지 코드로 알 수 없고 캡처도 할 수 없다. 그래서
// - 마지막 장면은 화면 전환(View Transitions)의 이전 화면을 끝내지 않고 남겨 붙잡아 둔다
// - 재생 중에는 그 장면을 어둡게 깔고 영상을 '밝은 쪽만 보이게'(lighten) 겹친다. 영상이 나오면 영상만,
//   검게 끊기면 뒤의 장면이 보인다 (outside-scene.css)
import { NEAR_CAMERAS } from './outside-cameras.js';
import { mountUticFrame, fitUticFrame } from './outside-utic.js';

export const LIVE_TIME = 2 * 60 * 1000;

const root = document.documentElement;
const clock = () => new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });

// onLive: 실시간 영상이 보이기 시작 / onEnd: 마지막 장면에 멈춤 / onLost: 멈춘 장면을 브라우저가 놓음
export function createScene(box, { onLive, onEnd, onLost }) {
  const cover = document.createElement('div');
  cover.className = 'scene-cover';
  const still = document.createElement('img');
  still.alt = '한양대입구 저장 사진';
  const waiting = document.createElement('p');
  waiting.textContent = '창밖을 불러오고 있어요';
  cover.append(still, waiting);

  let player = null;
  let camera = null;
  let live = false;
  let fill = false;
  let endTimer = null;
  let holdTimer = null;
  let held = null;       // 장면을 붙잡고 있는 화면 전환
  let heldCamera = null;
  let heldAt = '';

  // 저장 사진은 첫 번째(한양대) 것만 있다
  function showCover() {
    still.hidden = camera !== NEAR_CAMERAS[0];
    waiting.hidden = !still.hidden;
    if (!still.hidden) still.src = `/api/outside/still?t=${Date.now()}`;
    cover.classList.remove('is-behind');
    box.prepend(cover);
  }

  function release() {
    const transition = held;
    held = null;
    root.classList.remove('frozen');
    transition?.skipTransition();
  }

  // 지금 장면을 붙잡는다. .frozen 이 붙기 전까지는 영상 뒤에 어둡게 깔린다
  // 하필 그때 영상이 검으면 검은 장면이 남으므로, 대기 중인 다음 영상을 옅게 겹쳐 함께 붙잡는다
  function hold() {
    if (!document.startViewTransition || document.hidden) return;
    const backup = box.querySelector('.is-waiting');
    if (!backup && held && heldCamera === camera) return; // 받쳐 줄 영상이 없으면 이미 있는 장면을 계속 쓴다
    backup?.classList.add('is-backup');
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => holdNow(backup), 100); // 겹친 모습이 그려진 뒤
  }

  function holdNow(backup) {
    release();
    const transition = document.startViewTransition(() => {
      backup?.classList.remove('is-backup');
      cover.remove();
    });
    held = transition;
    heldCamera = camera;
    heldAt = clock();
    transition.ready.catch(() => {});
    // 창 크기가 바뀌거나 탭이 가려지면 브라우저가 붙잡은 장면을 놓는다
    transition.finished.finally(() => {
      if (held !== transition) return;
      held = null;
      const frozen = root.classList.contains('frozen');
      root.classList.remove('frozen');
      if (!frozen) return;
      showCover();
      onLost();
    });
  }

  function stopPlayer() {
    clearTimeout(endTimer);
    clearTimeout(holdTimer);
    player?.stop();
    player = null;
    live = false;
  }

  function end() {
    if (held) root.classList.add('frozen');
    else showCover();
    stopPlayer();
  }

  return {
    // 붙잡은 장면의 시각. 저장 사진이나 빈 화면이면 ''
    get time() { return held ? heldAt : ''; },
    get hasStill() { return camera === NEAR_CAMERAS[0]; },

    play(next, key, options = {}) {
      if (live) end();
      else stopPlayer();
      camera = next;
      fill = !!options.fill;
      if (!held) showCover();
      player = mountUticFrame(box, camera, key, {
        fill,
        live: LIVE_TIME,
        onReady() {
          live = true;
          // 다른 카메라의 장면을 뒤에 깔면 안 된다
          if (held && heldCamera !== camera) { release(); showCover(); }
          root.classList.remove('frozen');
          cover.classList.add('is-behind'); // 첫 장면을 붙잡을 때까지 영상 뒤에 깔아 둔다
          endTimer = setTimeout(() => { end(); onEnd(); }, LIVE_TIME);
          onLive();
        },
        onSettled: hold,
      });
    },

    // 모두 끊는다. keepCover: 저장 사진으로 덮어 둔다
    stop(keepCover = false) {
      stopPlayer();
      release();
      if (keepCover && camera) showCover();
      else cover.remove();
    },

    fit(nextFill = fill) {
      fill = nextFill;
      fitUticFrame(box, fill);
    },
  };
}
