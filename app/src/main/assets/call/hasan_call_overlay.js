(function () {
  if (window.__HASAN_CALL_OVERLAY_INIT__) return;

  // 1. Mobile-safe viewport enforcement (safe at document_start when document.head may be null)
  function ensureViewport() {
    if (!document.head) return;
    let meta = document.querySelector('meta[name="viewport"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'viewport';
      document.head.appendChild(meta);
    }
    meta.content = 'width=device-width, initial-scale=1.0, maximum-scale=3.0, user-scalable=yes, viewport-fit=cover';
  }
  ensureViewport();

  const APP_NAME = '𝗛𝗔𝗦𝗔𝗡 𝗢𝗟𝗗 𝗠𝗘𝗦𝗦𝗘𝗡𝗚𝗘𝗥';
  const TELEGRAM_ID = '@Md_Hasan_Vip';
  const avatarCache = new Map(); // name -> { url, score }
  const removedUntilMap = new Map();
  const memberOrderMap = new Map(); // key -> fixed serial number for neat non-jumping order
  let nextMemberSerial = 1;
  let overlayActive = false;
  let userManuallyMinimized = false;
  let autoOpenedForCurrentCall = false;
  let minimizedMode = false;
  let emojiOpen = false;
  let lastRenderSignature = '';
  let speakerOn = false;
  let speakerUserToggled = false;
  let renderTimer = null;
  let toastTimer = null;
  let keepAliveCtx = null;
  let keepAliveStarted = false;
  let visibilityGuarded = false;
  let currentActionParticipant = null;
  let detectedGroupName = '';
  let detectedGroupAvatarKey = '';
  let detectedGroupAvatarUrl = '';
  const detectedGroupAvatarKeys = new Set();
  let cameraFacingMode = 'user';
  let hookedPeerConnections = [];
  let peerHookInstalled = false;

  const ALL_EMOJIS = [
    '❤️','😂','😮','😢','😡','👍','🔥','👏','🎉','😍','🙏','💯','🤩','🥳','😭','🤣',
    '😀','😃','😄','😁','😆','😅','😊','😇','🙂','😉','😌','🥰','😘','😋','😜','🤪',
    '🤗','🤭','🤫','🤔','😏','🙄','😬','😔','😴','🥵','🥶','🤯','😎','🥺','😱','😤',
    '👎','👌','✌️','🤞','🤟','🤘','🤙','👋','🙌','🤝','💪','👊','✊','👑','💎','🚀',
    '🧡','💛','💚','💙','💜','🖤','🤍','💔','💕','💞','💓','💗','💖','💘','💝','✨',
    '⚡','💥','🎊','🎈','🎁','🏆','🥇','🎵','🎶','🎤','🎧','🌹','🌸','⭐','🌟','🌈'
  ];

  function showToast(msg) {
    const el = document.getElementById('hm-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('hm-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('hm-show');
    }, 2200);
  }

  function clampMiniBarPosition() {
    const bar = document.getElementById('hm-mini-bar');
    if (!bar || bar.style.display === 'none') return;
    if (bar.style.left && bar.style.left !== 'auto') {
      const leftVal = parseFloat(bar.style.left) || 8;
      const topVal = parseFloat(bar.style.top) || 64;
      bar.style.left = Math.max(8, Math.min(window.innerWidth - bar.offsetWidth - 8, leftVal)) + 'px';
      bar.style.top = Math.max(8, Math.min(window.innerHeight - bar.offsetHeight - 8, topVal)) + 'px';
    }
  }

  function installCameraFlipHook() {
    if (peerHookInstalled) return;
    peerHookInstalled = true;
    try {
      const OrigPC = window.RTCPeerConnection;
      if (!OrigPC || OrigPC.__hmWrapped) return;
      const WrappedPC = function (...args) {
        const pc = new OrigPC(...args);
        try {
          hookedPeerConnections.push(pc);
          pc.addEventListener('connectionstatechange', () => {
            if (pc.connectionState === 'closed') {
              hookedPeerConnections = hookedPeerConnections.filter((item) => item !== pc);
            }
          });
        } catch (e) {}
        return pc;
      };
      WrappedPC.prototype = OrigPC.prototype;
      Object.setPrototypeOf(WrappedPC, OrigPC);
      WrappedPC.__hmWrapped = true;
      window.RTCPeerConnection = WrappedPC;
    } catch (e) {}
  }

  function installBackgroundCallGuard() {
    installCameraFlipHook();
    if (visibilityGuarded) return;
    visibilityGuarded = true;

    try {
      const origHiddenDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');
      const origVisDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState');

      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: function () {
          if (isInCall()) return false;
          return origHiddenDesc && origHiddenDesc.get ? origHiddenDesc.get.call(this) : false;
        }
      });

      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: function () {
          if (isInCall()) return 'visible';
          return origVisDesc && origVisDesc.get ? origVisDesc.get.call(this) : 'visible';
        }
      });
    } catch (e) {}

    const blockIfInCall = (e) => {
      if (isInCall()) {
        e.stopImmediatePropagation();
        ensureMediaPlaying();
        activateMediaSession();
        if (overlayActive && !minimizedMode && (window.innerHeight < 300 || window.innerWidth < 300)) {
          setMinimized(true);
        }
      }
    };

    document.addEventListener('visibilitychange', blockIfInCall, true);
    document.addEventListener('webkitvisibilitychange', blockIfInCall, true);
    window.addEventListener('pagehide', () => {
      if (isInCall()) ensureMediaPlaying();
    }, true);
    window.addEventListener('blur', () => {
      if (isInCall()) {
        ensureMediaPlaying();
        setTimeout(ensureMediaPlaying, 250);
      }
    }, true);
    window.addEventListener('focus', () => {
      if (isInCall()) ensureMediaPlaying();
    }, true);
    window.addEventListener('resize', () => {
      clampMiniBarPosition();
    });
  }

  // Immediately intercept clicks on Messenger Call buttons so Android Call List opens with ZERO extra button tap!
  document.addEventListener('click', (ev) => {
    const target = ev.target && ev.target.closest ? ev.target.closest('button, [role="button"], a[href*="/groupcall"], a[href*="/call"]') : null;
    if (!target) return;
    if (target.closest('#hm-call-overlay') || target.closest('#hm-mini-bar') || target.id === 'hm-top-dots-btn') return;

    const lbl = (
      (target.getAttribute('aria-label') || '') + ' ' +
      (target.getAttribute('title') || '') + ' ' +
      (target.innerText || '')
    ).toLowerCase();

    const href = (target.getAttribute && target.getAttribute('href')) || '';
    const isCallTrigger =
      href.includes('/groupcall') ||
      href.includes('/call') ||
      ((lbl.includes('start a voice call') || lbl.includes('start a video call') ||
        lbl.includes('audio call') || lbl.includes('video call') ||
        lbl.includes('join call') || lbl.includes('join room') ||
        lbl.includes('call group') || lbl === 'call') &&
        !lbl.includes('end call') && !lbl.includes('leave call') && !lbl.includes('decline'));

    if (isCallTrigger) {
      captureActiveThreadGroupMeta();
      userManuallyMinimized = false;
      autoOpenedForCurrentCall = true;
      setTimeout(() => {
        if (isInCall()) {
          ensureMediaPlaying();
          startAudioKeepAlive();
          activateMediaSession();
          toggleOverlay(true);
        }
      }, 900);
      setTimeout(() => {
        if (!overlayActive && !userManuallyMinimized && isInCall()) toggleOverlay(true);
      }, 2200);
    }
  }, true);

  function startAudioKeepAlive() {
    if (keepAliveStarted) {
      if (keepAliveCtx && keepAliveCtx.state === 'suspended') {
        keepAliveCtx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      keepAliveCtx = new AudioCtx();
      const osc = keepAliveCtx.createOscillator();
      const gain = keepAliveCtx.createGain();
      gain.gain.value = 0.00001;
      osc.frequency.value = 1;
      osc.connect(gain);
      gain.connect(keepAliveCtx.destination);
      osc.start();
      keepAliveStarted = true;
    } catch (e) {}
  }

  function activateMediaSession() {
    try {
      if ('mediaSession' in navigator) {
        if (window.MediaMetadata) {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: detectedGroupName || APP_NAME,
            artist: 'Active Call · ' + TELEGRAM_ID,
            album: APP_NAME
          });
        }
        navigator.mediaSession.playbackState = 'playing';
      }
    } catch (e) {}
  }

  function applySpeakerOutputState(forceHardwareCall) {
    if (forceHardwareCall) {
      try {
        if (window.Android && typeof window.Android.setSpeakerphoneOn === 'function') {
          window.Android.setSpeakerphoneOn(speakerOn);
        }
      } catch (e) {}
    }

    if (!speakerUserToggled) return;
    const targetVolume = speakerOn ? 1.0 : 0.25;
    document.querySelectorAll('audio, video').forEach((m) => {
      if (m.closest('#hm-call-overlay')) {
        if (m.tagName === 'VIDEO') m.muted = true;
        return;
      }
      const isRemoteAudioEl =
        m.tagName === 'AUDIO' ||
        (m.srcObject && typeof m.srcObject.getAudioTracks === 'function' && m.srcObject.getAudioTracks().length > 0);
      if (isRemoteAudioEl && (m.srcObject || m.src)) {
        m.muted = false;
        try { m.volume = targetVolume; } catch (e) {}
        if (m.paused && m.readyState >= 2) {
          m.play().catch(() => {});
        }
      }
    });
  }

  function ensureMediaPlaying() {
    try {
      document.querySelectorAll('audio, video').forEach((el) => {
        if (el.tagName === 'VIDEO' && !el.hasAttribute('playsinline')) {
          el.playsInline = true;
          el.setAttribute('playsinline', '');
          el.setAttribute('webkit-playsinline', '');
        }
        if (el.srcObject && el.paused && el.readyState >= 2) {
          el.play().catch(() => {});
        }
      });
      if (speakerUserToggled) applySpeakerOutputState(false);
      if (keepAliveCtx && keepAliveCtx.state === 'suspended') {
        keepAliveCtx.resume().catch(() => {});
      }
    } catch (e) {}
  }

  function isValidProfileImgUrl(url) {
    if (!url || typeof url !== 'string') return false;
    if (!url.startsWith('http://') && !url.startsWith('https://') && !url.startsWith('data:image/')) return false;
    if (url.startsWith('data:image/svg+xml')) return false;
    if (
      url.includes('static.xx.fbcdn.net/rsrc.php') ||
      url.includes('emoji.php') ||
      url.includes('/images/emoji') ||
      url.includes('transparent')
    ) return false;
    return (
      url.includes('fbcdn.net') ||
      url.includes('scontent') ||
      url.includes('graph.facebook.com') ||
      url.includes('fbsbx.com') ||
      url.startsWith('data:image/')
    );
  }

  function buildHighResUrlInfo(url) {
    if (!url || !isValidProfileImgUrl(url)) return { primary: '', fallback: '' };
    let upgraded = url;
    try {
      if (url.includes('graph.facebook.com') && url.includes('/picture')) {
        const u = new URL(url);
        u.searchParams.set('width', '4096');
        u.searchParams.set('height', '4096');
        upgraded = u.toString();
      } else if (
        (url.includes('fbcdn.net') || url.includes('scontent')) &&
        !url.includes('oh=') &&
        !url.includes('_nc_ohc=')
      ) {
        upgraded = url
          .replace(/([/_])p\d+x\d+/gi, '$1p4096x4096')
          .replace(/([/_])s\d+x\d+/gi, '$1s4096x4096');
      }
    } catch (e) {}
    return { primary: upgraded, fallback: url };
  }

  function scoreImageQuality(url, naturalW, naturalH) {
    let score = 0;
    if (naturalW > 0 && naturalH > 0) score = Math.max(score, naturalW * naturalH);
    if (url) {
      const dimMatch = url.match(/(?:p|s)(\d+)x(\d+)/i);
      if (dimMatch) score = Math.max(score, parseInt(dimMatch[1], 10) * parseInt(dimMatch[2], 10));
      const wMatch = url.match(/[?&]width=(\d+)/i);
      if (wMatch) {
        const w = parseInt(wMatch[1], 10);
        score = Math.max(score, w * w);
      }
      if (!url.match(/(?:p|s)(?:24|32|40|48|50|60|64|80|100)x/i) && score === 0) score = 640000;
    }
    return score || 1000;
  }

  function getHighestResImgUrl(img) {
    if (!img) return '';
    let bestUrl = img.currentSrc || img.src || img.getAttribute('data-src') || '';
    let maxScore = scoreImageQuality(bestUrl, img.naturalWidth || 0, img.naturalHeight || 0);
    const srcset = img.getAttribute('srcset');
    if (srcset) {
      srcset.split(',').forEach((entry) => {
        const parts = entry.trim().split(/\s+/);
        const url = parts[0];
        if (!isValidProfileImgUrl(url)) return;
        const descriptor = parts[1] || '1x';
        let score = 1;
        if (descriptor.endsWith('w')) {
          const w = parseInt(descriptor, 10) || 1;
          score = w * w;
        } else if (descriptor.endsWith('x')) {
          const mul = parseFloat(descriptor) || 1;
          score = mul * mul * 40000;
        }
        score = Math.max(score, scoreImageQuality(url, 0, 0));
        if (score >= maxScore) {
          maxScore = score;
          bestUrl = url;
        }
      });
    }
    return isValidProfileImgUrl(bestUrl) ? bestUrl : '';
  }

  function getAvatarKey(url) {
    if (!url) return '';
    if (url.startsWith('data:image/')) return url.slice(0, 48) + ':' + url.length + ':' + url.slice(-64);
    try {
      const u = new URL(url);
      if (u.hostname.includes('fbcdn.net') || u.hostname.includes('fbsbx.com')) {
        const fileName = u.pathname.split('/').pop() || '';
        if (fileName.length > 12 && !fileName.includes('picture') && !fileName.includes('safe_image')) {
          return fileName;
        }
        return u.origin + u.pathname;
      }
      return u.origin + u.pathname + u.search;
    } catch (e) {
      return url.split('?')[0];
    }
  }

  function normalizeName(raw) {
    if (!raw) return '';
    return raw
      .replace(/\s+/g, ' ')
      .split(',')[0]
      .split('\n')[0]
      .replace(/\b(is speaking|is talking|is muted|muted|unmuted|video is off|camera off|pin|unpin|more options|actions for|screen sharing|is sharing screen)\b/gi, '')
      .replace(/'s\s*(video|camera|audio|screen)$/i, '')
      .trim();
  }

  function isGenericName(name) {
    if (!name) return true;
    const lower = name.toLowerCase().trim();
    const blockedExact = [
      'participant', 'video', 'call', 'group call', 'messenger',
      'connecting', 'connecting...', 'are you speaking?', 'are you speaking',
      'calling', 'calling...', 'ringing', 'ringing...', 'waiting', 'waiting...',
      'joining', 'joining...', 'reconnecting', 'reconnecting...', 'you', 'me',
      'toggle call grid', 'more options', 'end call', 'leave call'
    ];
    if (blockedExact.includes(lower)) return true;
    return (
      lower.includes('connecting') ||
      lower.includes('are you speaking') ||
      lower.includes('participants') ||
      lower.includes('waiting for') ||
      lower.includes('call controls') ||
      lower.length < 2
    );
  }

  // Capture the active Messenger Group/Conversation name & avatar BEFORE entering a call
  // so top-left shows the EXACT group name and the group's own DP is EXCLUDED from the member list.
  // Locked while in-call so a real member's avatar is never accidentally added to the exclusion set.
  function captureActiveThreadGroupMeta() {
    const currentlyInCall = isInCall();
    const headerSelectors = [
      '[role="dialog"] header h1',
      '[role="dialog"] header h2',
      '[role="dialog"] [role="heading"]',
      '[role="main"] header h1',
      '[role="main"] header h2',
      '[role="main"] [role="heading"]',
      'h1',
      'h2'
    ];

    for (const sel of headerSelectors) {
      const nodes = document.querySelectorAll(sel);
      for (const el of nodes) {
        if (el.closest('#hm-call-overlay') || el.closest('#hm-mini-bar') || el.closest('[role="navigation"]')) continue;
        const txt = (el.innerText || el.textContent || '').trim().split('\n')[0];
        if (!txt || txt.length < 2 || txt.length > 72) continue;
        const lower = txt.toLowerCase();
        if (
          lower === 'chats' ||
          lower === 'messenger' ||
          lower === 'people' ||
          lower === 'marketplace' ||
          lower === 'requests' ||
          lower === 'archive' ||
          lower === 'calls' ||
          lower.includes('search messenger') ||
          lower.includes('participants') ||
          lower.includes('are you speaking') ||
          lower.includes('connect with your')
        ) continue;
        if (!currentlyInCall || !detectedGroupName) {
          detectedGroupName = txt;
        }

        // Capture group thread DP BEFORE entering the call (never overwrite with a member photo!)
        if (!currentlyInCall) {
          const headerContainer = el.closest('header') || el.parentElement?.parentElement;
          if (headerContainer) {
            detectedGroupAvatarKeys.clear();
            detectedGroupAvatarKey = '';
            detectedGroupAvatarUrl = '';
            headerContainer.querySelectorAll('img').forEach((headerImg) => {
              const hSrc = getHighestResImgUrl(headerImg);
              if (hSrc) {
                const k = getAvatarKey(hSrc);
                if (k) {
                  detectedGroupAvatarKeys.add(k);
                  if (!detectedGroupAvatarKey) detectedGroupAvatarKey = k;
                }
                if (!detectedGroupAvatarUrl) detectedGroupAvatarUrl = hSrc;
              }
            });
            headerContainer.querySelectorAll('svg image').forEach((si) => {
              const href = si.getAttribute('xlink:href') || si.getAttribute('href') || '';
              if (isValidProfileImgUrl(href)) {
                const k = getAvatarKey(href);
                if (k) {
                  detectedGroupAvatarKeys.add(k);
                  if (!detectedGroupAvatarKey) detectedGroupAvatarKey = k;
                }
                if (!detectedGroupAvatarUrl) detectedGroupAvatarUrl = href;
              }
            });
          }
        } else if (!detectedGroupAvatarUrl) {
          // If user jumped directly into a call URL, check call dialog header img only (never gridcells!)
          const callHeader = document.querySelector('[role="dialog"] header, [role="main"] header');
          if (callHeader && !callHeader.closest('#hm-call-overlay')) {
            const hImg = callHeader.querySelector('img');
            const hSrc = hImg ? getHighestResImgUrl(hImg) : '';
            if (hSrc) {
              detectedGroupAvatarUrl = hSrc;
              const k = getAvatarKey(hSrc);
              if (k) {
                detectedGroupAvatarKeys.add(k);
                if (!detectedGroupAvatarKey) detectedGroupAvatarKey = k;
              }
            }
          }
        }
        return;
      }
    }

    // Fallback: read active conversation link in Messenger sidebar (a[aria-current="page"])
    // so the top-right badge always displays the exact Group DP and Group Name even during an active call.
    if (!detectedGroupName || !detectedGroupAvatarUrl) {
      const activeThread = document.querySelector('a[aria-current="page"], [role="row"][aria-selected="true"], [role="option"][aria-selected="true"]');
      if (activeThread && !activeThread.closest('#hm-call-overlay') && !activeThread.closest('#hm-mini-bar')) {
        if (!detectedGroupName) {
          const spanText = (activeThread.querySelector('span, strong, h3, h4')?.textContent || activeThread.getAttribute('aria-label') || activeThread.textContent || '').trim().split('\n')[0];
          const sLower = spanText.toLowerCase();
          if (spanText.length >= 2 && spanText.length <= 72 && sLower !== 'chats' && sLower !== 'messenger' && !sLower.includes('search messenger')) {
            detectedGroupName = spanText;
          }
        }
        if (!detectedGroupAvatarUrl) {
          const navImg = activeThread.querySelector('img');
          const navSrc = navImg ? getHighestResImgUrl(navImg) : '';
          if (navSrc) {
            detectedGroupAvatarUrl = navSrc;
            const k = getAvatarKey(navSrc);
            if (k) {
              detectedGroupAvatarKeys.add(k);
              if (!detectedGroupAvatarKey) detectedGroupAvatarKey = k;
            }
          } else {
            const navSvgImg = activeThread.querySelector('svg image');
            const href = navSvgImg ? (navSvgImg.getAttribute('xlink:href') || navSvgImg.getAttribute('href') || '') : '';
            if (isValidProfileImgUrl(href)) {
              detectedGroupAvatarUrl = href;
              const k = getAvatarKey(href);
              if (k) {
                detectedGroupAvatarKeys.add(k);
                if (!detectedGroupAvatarKey) detectedGroupAvatarKey = k;
              }
            }
          }
        }
      }
    }

    if (!detectedGroupName && document.title) {
      const cleanedTitle = document.title
        .replace(/^\(\d+\)\s*/, '')
        .replace(/\s*[|\-–]\s*(Messenger|Facebook).*$/i, '')
        .trim();
      if (cleanedTitle && !isGenericName(cleanedTitle)) {
        detectedGroupName = cleanedTitle;
      }
    }
  }

  function extractBgUrl(el) {
    if (!el) return '';
    const inlineBg = el.style && el.style.backgroundImage ? el.style.backgroundImage : '';
    const bg = inlineBg || getComputedStyle(el).backgroundImage;
    if (!bg || bg === 'none') return '';
    const match = bg.match(/url\(["']?(.*?)["']?\)/);
    return match ? match[1] : '';
  }

  function saveAvatarToCache(rawName, url, scoreHint) {
    const cleanName = normalizeName(rawName);
    if (!cleanName || isGenericName(cleanName) || cleanName.length >= 80) return;
    if (!isValidProfileImgUrl(url)) return;
    const quality = Math.max(scoreHint || 0, scoreImageQuality(url, 0, 0));
    const prev = avatarCache.get(cleanName);
    if (!prev || quality > prev.score) {
      avatarCache.set(cleanName, { url, score: quality });
    }
  }

  function lookupCachedAvatar(cleanName) {
    if (!cleanName || isGenericName(cleanName)) return '';
    if (avatarCache.has(cleanName)) return avatarCache.get(cleanName).url;
    const targetLower = cleanName.toLowerCase();
    for (const [k, v] of avatarCache.entries()) {
      if (k.toLowerCase() === targetLower) return v.url;
    }
    return '';
  }

  function findHigherResFromReactProps(el) {
    try {
      const key = Object.keys(el).find((k) => k.startsWith('__reactProps$') || k.startsWith('__reactFiber$'));
      if (!key) return '';
      let found = '';
      const visited = new Set();
      function scan(obj, depth) {
        if (!obj || typeof obj !== 'object' || depth > 3 || visited.has(obj)) return;
        visited.add(obj);
        for (const k of Object.keys(obj)) {
          const val = obj[k];
          if (typeof val === 'string' && isValidProfileImgUrl(val)) {
            if (!found || scoreImageQuality(val, 0, 0) > scoreImageQuality(found, 0, 0)) {
              found = val;
            }
          } else if (val && typeof val === 'object' && depth < 3) {
            scan(val, depth + 1);
          }
        }
      }
      scan(el[key], 0);
      return found;
    } catch (e) {
      return '';
    }
  }

  function harvestAvatars() {
    if (!document.body) return;
    document.querySelectorAll('img').forEach((img) => {
      if (img.closest('#hm-call-overlay') || img.closest('#hm-top-dots-btn') || img.closest('#hm-mini-bar')) return;
      let src = getHighestResImgUrl(img);
      if (!src) return;
      if (img.naturalWidth > 0 && img.naturalWidth < 28) return;
      const reactUrl = findHigherResFromReactProps(img);
      if (reactUrl && scoreImageQuality(reactUrl, 0, 0) > scoreImageQuality(src, img.naturalWidth, img.naturalHeight)) {
        src = reactUrl;
      }
      const label = (img.alt || '').trim() || (img.getAttribute('aria-label') || '').trim() || (img.closest('[aria-label]')?.getAttribute('aria-label') || '').trim();
      saveAvatarToCache(label, src, (img.naturalWidth || 60) * (img.naturalHeight || 60));
    });

    document.querySelectorAll('svg image').forEach((svgImg) => {
      if (svgImg.closest('#hm-call-overlay') || svgImg.closest('#hm-mini-bar')) return;
      const href = svgImg.getAttribute('xlink:href') || svgImg.getAttribute('href') || '';
      if (!isValidProfileImgUrl(href)) return;
      const aria = (svgImg.closest('[aria-label]')?.getAttribute('aria-label') || '').trim();
      saveAvatarToCache(aria, href, 6400);
    });

    document.querySelectorAll('[style*="background-image"]').forEach((el) => {
      if (el.closest('#hm-call-overlay') || el.closest('#hm-top-dots-btn') || el.closest('#hm-mini-bar')) return;
      const bgUrl = extractBgUrl(el);
      if (!isValidProfileImgUrl(bgUrl)) return;
      const aria = ((el.getAttribute('aria-label') || '') || (el.closest('[aria-label]')?.getAttribute('aria-label') || '')).trim();
      saveAvatarToCache(aria, bgUrl, 6400);
    });
  }

  function injectStyles() {
    if (!document.head || document.getElementById('hm-call-styles')) return;

    const style = document.createElement('style');
    style.id = 'hm-call-styles';
    style.textContent = `
      #hm-top-dots-btn {
        position: fixed;
        top: 10px;
        right: 10px;
        width: 42px;
        height: 42px;
        border-radius: 50%;
        background: rgba(24, 28, 36, 0.88);
        border: 1px solid rgba(255, 255, 255, 0.22);
        color: #ffffff;
        display: none;
        align-items: center;
        justify-content: center;
        z-index: 2147483647;
        cursor: pointer;
        box-shadow: 0 3px 12px rgba(0, 0, 0, 0.55);
        padding: 0;
      }
      #hm-top-dots-btn .hm-btn-green-dot {
        position: absolute;
        top: 3px;
        right: 3px;
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: #22c55e;
        border: 1.5px solid #0f172a;
        pointer-events: none;
      }
      #hm-top-dots-btn.hm-active {
        background: rgba(34, 40, 52, 0.96);
        border-color: rgba(255, 255, 255, 0.42);
        color: #ffffff;
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.68);
      }
      #hm-top-dots-btn.hm-active .hm-btn-green-dot {
        background: #4ade80;
        box-shadow: 0 0 6px rgba(74, 222, 128, 0.85);
      }
      #hm-mini-bar {
        position: fixed;
        top: 64px;
        right: 12px;
        display: none;
        align-items: center;
        gap: 7px;
        padding: 7px 9px 7px 12px;
        border-radius: 999px;
        background: rgba(14, 18, 26, 0.96);
        border: 1px solid rgba(40, 199, 111, 0.58);
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.65);
        color: #ffffff;
        z-index: 2147483646;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        touch-action: none;
        user-select: none;
      }
      .hm-mini-dot {
        width: 9px;
        height: 9px;
        border-radius: 50%;
        background: #28c76f;
        flex-shrink: 0;
      }
      #hm-mini-text { font-size: 12.5px; font-weight: 600; white-space: nowrap; cursor: pointer; }
      .hm-mini-icon-btn {
        width: 30px; height: 30px; border-radius: 50%; border: none;
        background: rgba(255,255,255,0.14); color: #fff;
        display: flex; align-items: center; justify-content: center; cursor: pointer; padding: 0;
      }
      .hm-mini-icon-btn.hm-mini-on { background: #ffffff; color: #111111; }
      .hm-mini-icon-btn.hm-mini-expand { background: #28c76f; color: #08120c; }

      #hm-call-overlay {
        position: fixed; inset: 0; width: 100vw; height: 100vh; height: 100dvh;
        background: #000000; z-index: 2147483640; display: none;
        flex-direction: column; overflow: hidden;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      #hm-call-single-bg {
        position: absolute; inset: 0; z-index: 0; pointer-events: none;
        background-size: cover; background-position: center; filter: brightness(0.76);
        display: none;
      }
      #hm-call-single-scrim {
        position: absolute; inset: 0; z-index: 1; pointer-events: none;
        background: linear-gradient(to bottom, rgba(0,0,0,0.42) 0%, rgba(0,0,0,0.12) 45%, rgba(0,0,0,0.82) 100%);
        display: none;
      }
      #hm-call-overlay.hm-single-mode #hm-call-single-bg,
      #hm-call-overlay.hm-single-mode #hm-call-single-scrim { display: block; }

      #hm-top-header {
        position: relative; flex: 0 0 auto; min-height: 58px; padding: 8px 60px 8px 10px;
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        background: rgba(0, 0, 0, 0.86);
        border-bottom: 1px solid rgba(255, 255, 255, 0.06);
        backdrop-filter: blur(8px); z-index: 5;
      }
      .hm-hdr-left {
        display: flex; align-items: center; gap: 8px; min-width: 0; flex: 0 1 auto;
      }
      .hm-hdr-btn {
        width: 34px; height: 34px; border-radius: 50%; border: none;
        background: rgba(255,255,255,0.12); color: #fff; font-size: 20px; line-height: 1;
        display: flex; align-items: center; justify-content: center; flex-shrink: 0; cursor: pointer; padding: 0;
      }
      #hm-header-text { display: flex; flex-direction: column; min-width: 0; }
      #hm-header-title {
        color: #ffffff; font-size: 14px; font-weight: 700; line-height: 1.15;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      #hm-header-sub {
        color: #9ca3af; font-size: 11px; font-weight: 600; margin-top: 2px; white-space: nowrap;
      }

      /* Top-Right Compact Group Badge (Group DP + Exact Group Name) */
      #hm-group-badge {
        display: flex; align-items: center; gap: 6px; max-width: 58%;
        background: rgba(255, 255, 255, 0.1); border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 999px; padding: 3px 9px 3px 4px; flex: 0 1 auto; min-width: 0;
      }
      #hm-call-overlay.hm-single-mode #hm-group-badge { display: none; }
      #hm-group-badge-avatar {
        width: 26px; height: 26px; border-radius: 50%; overflow: hidden; flex-shrink: 0;
        background: #27272a; border: 1px solid rgba(255,255,255,0.22);
        display: flex; align-items: center; justify-content: center;
      }
      #hm-group-badge-img {
        width: 100%; height: 100%; object-fit: cover; display: none;
      }
      #hm-group-badge-fallback {
        color: #e5e7eb; font-size: 11px; font-weight: 700; line-height: 1;
      }
      #hm-group-badge-name {
        color: #ffffff; font-size: 11.5px; font-weight: 600; line-height: 1.2;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0;
      }

      /* Clean 2-Column Serial Grid — matches screenshot style & supports 50+ vertical scroll! */
      #hm-grid {
        position: relative; z-index: 3; flex: 1 1 auto; min-height: 0; width: 100%;
        box-sizing: border-box; padding: 8px 8px 12px 8px; display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        grid-auto-rows: minmax(176px, auto); gap: 8px; align-content: start;
        overflow-y: auto; overflow-x: hidden;
        overscroll-behavior: contain; -webkit-overflow-scrolling: touch; touch-action: pan-y;
      }
      @media (min-width: 600px) { #hm-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
      @media (min-width: 900px) { #hm-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
      #hm-call-overlay.hm-single-mode #hm-grid {
        grid-template-columns: 1fr; align-content: end; padding-bottom: 18px;
      }

      #hm-empty-state {
        grid-column: 1 / -1; text-align: center; color: rgba(255,255,255,0.72);
        font-size: 14px; padding: 48px 16px;
      }

      .hm-tile {
        position: relative; width: 100%; min-width: 0;
        height: 100%; min-height: 176px; aspect-ratio: 1 / 1.04;
        border-radius: 14px; overflow: hidden; align-self: stretch;
        background: #14161a;
        border: 1.5px solid rgba(255, 255, 255, 0.14);
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.52); box-sizing: border-box;
      }
      #hm-call-overlay.hm-single-mode .hm-tile {
        max-width: 340px; width: 100%; margin: 0 auto; min-height: 200px;
        aspect-ratio: auto; background: transparent; border: none; box-shadow: none;
      }
      .hm-tile.hm-speaking {
        border: 2px solid #28c76f;
        box-shadow: 0 0 0 1px rgba(40,199,111,0.45), 0 6px 16px rgba(0,0,0,0.58);
      }
      .hm-tile-video {
        position: absolute; inset: 0; width: 100%; height: 100%;
        object-fit: cover; object-position: center; z-index: 2; display: none; background: #000;
      }
      .hm-tile.hm-has-video .hm-tile-video { display: block; }
      .hm-tile.hm-is-screen .hm-tile-video { object-fit: contain; background: #05070c; }
      .hm-tile.hm-has-video .hm-tile-inner,
      .hm-tile.hm-has-video .hm-tile-bg { display: none; }
      .hm-tile-video.hm-mirror { transform: scaleX(-1); }

      .hm-tile-bg {
        position: absolute; inset: 0; z-index: 0; overflow: hidden;
        background-size: cover; background-position: center;
      }
      #hm-call-overlay.hm-single-mode .hm-tile-bg { display: none; }
      .hm-tile-bg-img {
        width: 100%; height: 100%; object-fit: cover; display: block;
        filter: brightness(0.84) contrast(1.04);
      }
      .hm-tile-scrim {
        position: absolute; inset: 0; z-index: 3; pointer-events: none;
        background: linear-gradient(to bottom, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.12) 56%, rgba(0,0,0,0.72) 100%);
      }
      #hm-call-overlay.hm-single-mode .hm-tile-scrim { display: none; }
      .hm-tile-inner {
        position: absolute; inset: 0; z-index: 3; display: flex; flex-direction: column;
        align-items: center; justify-content: center; padding: 8px 8px 38px 8px;
      }
      .hm-avatar-box { width: 46%; max-width: 92px; min-width: 56px; margin: 0 auto; }
      #hm-call-overlay.hm-single-mode .hm-avatar-box { display: none; }
      .hm-avatar-wrap {
        position: relative; width: 100%; padding-top: 100%; border-radius: 50%;
        background: rgba(255, 255, 255, 0.85);
        box-shadow: 0 4px 16px rgba(0,0,0,0.68);
      }
      .hm-tile.hm-speaking .hm-avatar-wrap {
        background: #28c76f;
      }
      .hm-tile.hm-no-avatar {
        background: linear-gradient(180deg, #9ca3af 0%, #6b7280 58%, #20242a 100%);
      }
      .hm-tile.hm-no-avatar .hm-avatar-wrap {
        background: rgba(255, 255, 255, 0.85);
      }
      .hm-tile.hm-no-avatar.hm-speaking .hm-avatar-wrap {
        background: #28c76f;
      }
      .hm-tile.hm-no-avatar .hm-avatar-circle {
        background-color: #e5e7eb;
      }
      .hm-avatar-circle {
        position: absolute; inset: 3px; border-radius: 50%; background-color: #1c212e;
        display: flex; align-items: center; justify-content: center;
        color: #fff; font-size: 24px; font-weight: 700; overflow: hidden;
      }
      .hm-avatar-img { width: 100%; height: 100%; object-fit: cover; display: block; }
      .hm-avatar-silhouette { width: 100%; height: 100%; display: none; }
      .hm-avatar-initial { display: none; }

      .hm-tile-footer {
        position: absolute; left: 8px; right: 8px; bottom: 8px; height: 28px;
        display: flex; align-items: center; justify-content: space-between; gap: 6px; z-index: 4;
      }
      .hm-tile-name {
        flex: 1; min-width: 0; color: #fff; font-size: 12px; font-weight: 600;
        background: rgba(0,0,0,0.68); border: 1px solid rgba(255,255,255,0.14);
        padding: 4px 8px; border-radius: 10px; white-space: nowrap;
        overflow: hidden; text-overflow: ellipsis; text-align: center;
      }
      .hm-tile-dots-btn {
        width: 28px; height: 28px; border-radius: 10px;
        border: 1px solid rgba(255,255,255,0.2); background: rgba(0,0,0,0.68);
        color: #fff; display: flex; align-items: center; justify-content: center; cursor: pointer; padding: 0;
      }
      .hm-muted-badge {
        position: absolute; top: 8px; right: 8px; width: 26px; height: 26px;
        border-radius: 50%; background: rgba(234,38,38,0.92); color: #fff;
        display: none; align-items: center; justify-content: center; z-index: 4;
      }
      .hm-tile.hm-is-muted .hm-muted-badge { display: flex; }
      .hm-video-badge {
        position: absolute; top: 8px; left: 8px; padding: 2px 7px; border-radius: 8px;
        background: rgba(40,199,111,0.92); color: #06140c;
        font-size: 10px; font-weight: 700; z-index: 4; display: none;
      }
      .hm-tile.hm-has-video .hm-video-badge { display: inline-block; }

      /* Floating Emoji Reactions Layer */
      #hm-reactions-layer {
        position: absolute; inset: 0; pointer-events: none; overflow: hidden; z-index: 12;
      }
      @keyframes hmFloatUp {
        0% { transform: translateY(0) scale(0.75); opacity: 0; }
        15% { opacity: 1; transform: translateY(-20px) scale(1.15); }
        100% { transform: translateY(-340px) scale(1.35); opacity: 0; }
      }
      .hm-float-emoji {
        position: absolute; bottom: 88px; font-size: 34px; line-height: 1;
        animation: hmFloatUp 2.2s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        filter: drop-shadow(0 4px 10px rgba(0,0,0,0.65));
      }

      /* Full Emoji Reaction Drawer */
      #hm-emoji-panel {
        position: absolute; left: 10px; right: 10px; bottom: 162px; max-height: 220px;
        background: rgba(24, 26, 32, 0.98); border: 1px solid rgba(255,255,255,0.16);
        border-radius: 18px; padding: 10px; display: none; flex-wrap: wrap; gap: 6px;
        overflow-y: auto; z-index: 15; box-shadow: 0 12px 32px rgba(0,0,0,0.75);
      }
      #hm-emoji-panel.hm-open { display: flex; }
      .hm-emoji-btn {
        width: 40px; height: 40px; border-radius: 10px; border: none;
        background: rgba(255,255,255,0.06); font-size: 22px; cursor: pointer;
        display: flex; align-items: center; justify-content: center;
      }
      .hm-emoji-btn:active { transform: scale(1.2); background: rgba(40,199,111,0.28); }

      /* Rounded Bottom Sheet Controls — matching reference screenshot! */
      #hm-controls {
        position: relative; flex: 0 0 auto; padding: 10px 14px 18px 14px;
        background: #1f2024;
        border-top: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 24px 24px 0 0;
        display: flex; flex-direction: column; align-items: stretch; gap: 12px; z-index: 5;
        box-shadow: 0 -8px 28px rgba(0,0,0,0.55);
      }
      .hm-sheet-handle {
        width: 38px; height: 4px; border-radius: 999px;
        background: rgba(255,255,255,0.26); margin: 0 auto 2px auto; cursor: pointer;
      }
      .hm-ctrl-row-main {
        display: flex; align-items: center; justify-content: space-evenly; gap: 12px;
      }
      .hm-ctrl-btn {
        width: 54px; height: 54px; border-radius: 50%;
        border: none; background: #36383f; color: #ffffff;
        display: flex; align-items: center; justify-content: center; cursor: pointer; padding: 0;
      }
      .hm-ctrl-btn.hm-btn-on { background: #ffffff; color: #111111; }
      .hm-ctrl-btn.hm-end { width: 56px; height: 56px; background: #e63946; color: #ffffff; }
      .hm-ctrl-row-pills {
        display: flex; align-items: center; gap: 8px;
      }
      .hm-pill-btn {
        flex: 1 1 0; min-width: 0; height: 42px; border-radius: 12px; border: none;
        background: #33353c; color: #e5e7eb; font-size: 11px; font-weight: 700;
        letter-spacing: 0.03em; display: flex; align-items: center; justify-content: center;
        gap: 6px; cursor: pointer; white-space: nowrap; padding: 0 8px;
      }
      .hm-pill-btn.hm-btn-on { background: #ffffff; color: #111111; }
      .hm-pill-btn.hm-pill-emoji { flex: 0 0 44px; padding: 0; }

      #hm-action-backdrop {
        position: absolute; inset: 0; background: rgba(0,0,0,0.65); z-index: 20;
        display: none; align-items: flex-end; justify-content: center; padding: 14px;
      }
      #hm-action-backdrop.hm-open { display: flex; }
      #hm-action-sheet {
        width: 100%; max-width: 420px; background: #141923;
        border: 1px solid rgba(255,255,255,0.14); border-radius: 18px; padding: 14px;
      }
      #hm-action-title {
        color: #fff; font-size: 15px; font-weight: 700; text-align: center;
        padding: 4px 8px 12px 8px; border-bottom: 1px solid rgba(255,255,255,0.1); margin-bottom: 10px;
      }
      .hm-sheet-btn {
        width: 100%; padding: 13px 14px; border-radius: 12px; border: none;
        background: rgba(255,255,255,0.08); color: #fff; font-size: 14px; font-weight: 600;
        cursor: pointer; margin-bottom: 8px;
      }
      .hm-sheet-btn.hm-sheet-danger {
        background: rgba(234,38,38,0.2); color: #ff6b6b; border: 1px solid rgba(234,38,38,0.4);
      }
      .hm-sheet-btn.hm-sheet-cancel { background: rgba(255,255,255,0.04); color: rgba(255,255,255,0.72); margin-bottom: 0; }

      #hm-toast {
        position: fixed; top: 66px; left: 50%; transform: translateX(-50%) translateY(-10px);
        background: rgba(24,28,36,0.96); color: #fff; border: 1px solid rgba(255,255,255,0.18);
        padding: 8px 14px; border-radius: 20px; font-size: 12.5px; font-weight: 500;
        opacity: 0; pointer-events: none; transition: opacity 0.2s ease, transform 0.2s ease;
        z-index: 2147483647; white-space: nowrap; max-width: 88vw; overflow: hidden; text-overflow: ellipsis;
      }
      #hm-toast.hm-show { opacity: 1; transform: translateX(-50%) translateY(0); }

      /* Compact Floating PiP Mode when Home button is pressed during a call */
      body.hm-pip-mode #hm-top-dots-btn,
      body.hm-pip-mode #hm-mini-bar,
      body.hm-pip-mode #hm-toast,
      #hm-call-overlay.hm-pip-mode #hm-controls,
      #hm-call-overlay.hm-pip-mode #hm-emoji-panel,
      #hm-call-overlay.hm-pip-mode #hm-action-backdrop,
      #hm-call-overlay.hm-pip-mode #hm-add-backdrop,
      #hm-call-overlay.hm-pip-mode #hm-back-btn,
      #hm-call-overlay.hm-pip-mode .hm-tile-dots-btn,
      #hm-call-overlay.hm-pip-mode #hm-header-sub,
      #hm-call-overlay.hm-pip-mode #hm-group-badge-name {
        display: none !important;
      }
      #hm-call-overlay.hm-pip-mode #hm-top-header {
        padding: 4px 6px;
        min-height: 26px;
      }
      #hm-call-overlay.hm-pip-mode #hm-header-title {
        font-size: 11px;
      }
      #hm-call-overlay.hm-pip-mode #hm-group-badge {
        padding: 1px;
        gap: 0;
        border: none;
        background: transparent;
      }
      #hm-call-overlay.hm-pip-mode #hm-group-badge-avatar {
        width: 18px;
        height: 18px;
      }
      #hm-call-overlay.hm-pip-mode #hm-grid {
        padding: 4px;
        gap: 4px;
        grid-auto-rows: minmax(76px, auto);
      }
      #hm-call-overlay.hm-pip-mode .hm-tile {
        min-height: 76px;
        border-radius: 8px;
      }
      #hm-call-overlay.hm-pip-mode .hm-tile-inner {
        padding: 6px 3px 2px 3px;
      }
      #hm-call-overlay.hm-pip-mode .hm-avatar-box {
        width: 36px;
        min-width: 36px;
        max-width: 36px;
        height: 36px;
      }
      #hm-call-overlay.hm-pip-mode .hm-avatar-wrap {
        border-width: 2px;
      }
      #hm-call-overlay.hm-pip-mode .hm-muted-badge {
        width: 16px;
        height: 16px;
        font-size: 9px;
        top: 4px;
        right: 4px;
      }
      #hm-call-overlay.hm-pip-mode .hm-tile-footer {
        padding: 0 3px 3px 3px;
        gap: 0;
      }
      #hm-call-overlay.hm-pip-mode .hm-tile-name {
        font-size: 8.5px;
        padding: 2px 4px;
        line-height: 1.15;
      }
      #hm-call-overlay.hm-pip-mode.hm-single-mode .hm-tile {
        min-height: 100%;
      }

      /* In-Overlay Add People / Call Group Members Sheet */
      #hm-add-backdrop {
        position: absolute; inset: 0; background: rgba(0,0,0,0.72); z-index: 22;
        display: none; align-items: flex-end; justify-content: center; padding: 12px;
      }
      #hm-add-backdrop.hm-open { display: flex; }
      #hm-add-sheet {
        width: 100%; max-width: 440px; max-height: 76vh; background: #141821;
        border: 1px solid rgba(255,255,255,0.14); border-radius: 20px; padding: 14px;
        display: flex; flex-direction: column; gap: 10px;
      }
      #hm-add-title {
        color: #fff; font-size: 15px; font-weight: 800; text-align: center;
      }
      #hm-add-all-btn {
        width: 100%; padding: 12px 14px; border-radius: 12px; border: none;
        background: #15803d; color: #fff; font-size: 13.5px; font-weight: 800; cursor: pointer;
      }
      #hm-add-list {
        flex: 1 1 auto; overflow-y: auto; max-height: 44vh;
        display: flex; flex-direction: column; gap: 8px;
      }
      .hm-add-row {
        display: flex; align-items: center; gap: 10px;
        background: rgba(255,255,255,0.06); border-radius: 12px; padding: 8px 10px;
      }
      .hm-add-avatar {
        width: 36px; height: 36px; border-radius: 50%; object-fit: cover;
        background: #334155; flex: 0 0 36px; display: flex; align-items: center;
        justify-content: center; color: #fff; font-weight: 700; font-size: 14px;
      }
      .hm-add-name {
        flex: 1 1 auto; min-width: 0; color: #fff; font-size: 13px; font-weight: 600;
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      .hm-add-ring-btn {
        flex: 0 0 auto; padding: 7px 14px; border-radius: 999px; border: none;
        background: #0284c7; color: #fff; font-size: 12px; font-weight: 700; cursor: pointer;
      }
      .hm-add-ring-btn.hm-ring-sent { background: #15803d; }
      #hm-add-empty {
        color: #94a3b8; font-size: 12.5px; text-align: center; padding: 14px 8px; line-height: 1.5;
      }
      #hm-ctrl-btn-muted, #hm-btn-mic.hm-mic-muted {
        background: #dc2626 !important; color: #ffffff !important;
      }
    `;
    document.head.appendChild(style);
  }

  const ICONS = {
    camOn: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="23 7 16 12 23 17 23 7"></polygon><rect x="1" y="5" width="15" height="14" rx="2" ry="2"></rect></svg>',
    camOff: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 16v1a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2m5.66 0H14a2 2 0 0 1 2 2v3.34l1 1L23 7v10"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>',
    camFlip: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 7h-3l-2-2H9L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2z"></path><path d="M9.5 13a2.5 2.5 0 0 1 4.4-1.6l1.1 1.1"></path><polyline points="15 9.5 15 12.5 12 12.5"></polyline><path d="M14.5 14a2.5 2.5 0 0 1-4.4 1.6L9 14.5"></path><polyline points="9 17.5 9 14.5 12 14.5"></polyline></svg>',
    micOn: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path><path d="M19 10v2a7 7 0 0 1-14 0v-2"></path><line x1="12" y1="19" x2="12" y2="23"></line><line x1="8" y1="23" x2="16" y2="23"></line></svg>',
    micOff: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="1" y1="1" x2="23" y2="23"></line><path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6"></path><path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23"></path><line x1="12" y1="19" x2="12" y2="23"></line><line x1="8" y1="23" x2="16" y2="23"></line></svg>',
    speakerLoud: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>',
    speakerQuiet: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>',
    addPeople: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="8.5" cy="7" r="4"></circle><line x1="20" y1="8" x2="20" y2="14"></line><line x1="23" y1="11" x2="17" y2="11"></line></svg>',
    emoji: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><path d="M8 14s1.5 2 4 2 4-2 4-2"></path><line x1="9" y1="9" x2="9.01" y2="9"></line><line x1="15" y1="9" x2="15.01" y2="9"></line></svg>',
    endCall: '<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.996.996 0 0 1 0-1.41C2.98 8.99 7.26 7 12 7s9.02 1.99 11.71 4.67c.39.39.39 1.02 0 1.41l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.11-.7-.28-.79-.74-1.69-1.36-2.67-1.85-.33-.16-.56-.5-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z"/></svg>'
  };

  async function flipCamera() {
    ensureMediaPlaying();
    const nativeClicked = clickRealButton(
      ['switch camera', 'flip camera', 'front camera', 'back camera', 'rotate camera', 'change camera', 'rear camera'],
      ['participant', 'screen']
    );
    const nextFacing = cameraFacingMode === 'user' ? 'environment' : 'user';
    if (nativeClicked) {
      cameraFacingMode = nextFacing;
      showToast(cameraFacingMode === 'user' ? 'Camera: Front' : 'Camera: Back');
      return;
    }
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        showToast('Switch camera not supported on this device');
        return;
      }
      let newStream = null;
      try {
        newStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { exact: nextFacing } }, audio: false });
      } catch (exactErr) {
        newStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: nextFacing }, audio: false });
      }
      const newTrack = newStream && newStream.getVideoTracks ? newStream.getVideoTracks()[0] : null;
      if (!newTrack) {
        showToast('No alternate camera found');
        return;
      }
      let replaced = 0;
      for (const pc of hookedPeerConnections) {
        try {
          const senders = pc.getSenders ? pc.getSenders() : [];
          for (const sender of senders) {
            if (sender.track && sender.track.kind === 'video') {
              const oldTrack = sender.track;
              await sender.replaceTrack(newTrack);
              replaced++;
              try { if (oldTrack !== newTrack) oldTrack.stop(); } catch (e) {}
            }
          }
        } catch (e) {}
      }
      cameraFacingMode = nextFacing;
      const shouldMirror = cameraFacingMode === 'user';
      document.querySelectorAll('.hm-tile-video').forEach((v) => {
        if (v.closest('.hm-is-screen')) return;
        if (v.srcObject && v.dataset.hmLocal === '1') {
          v.classList.toggle('hm-mirror', shouldMirror);
        }
      });
      showToast(replaced > 0
        ? (cameraFacingMode === 'user' ? 'Camera: Front' : 'Camera: Back')
        : (cameraFacingMode === 'user' ? 'Front camera ready' : 'Back camera ready'));
    } catch (e) {
      showToast('Turn on video first to switch camera');
    }
  }

  function triggerFloatingEmoji(emoji) {
    const layer = document.getElementById('hm-reactions-layer');
    if (layer) {
      const span = document.createElement('span');
      span.className = 'hm-float-emoji';
      span.textContent = emoji;
      span.style.left = (15 + Math.random() * 68) + '%';
      layer.appendChild(span);
      setTimeout(() => span.remove(), 2300);
    }

    // Also try sending reaction inside Messenger native call controls if available
    try {
      const reactBtn = findRealButton(['react', 'emoji', 'send reaction'], ['participant']);
      if (reactBtn) {
        reactBtn.click();
        setTimeout(() => {
          const candidates = document.querySelectorAll('[role="dialog"] button, [role="menu"] button, [aria-label]');
          for (const c of candidates) {
            if (c.closest('#hm-call-overlay')) continue;
            if ((c.innerText || '').trim() === emoji || (c.getAttribute('aria-label') || '').includes(emoji)) {
              c.click();
              break;
            }
          }
        }, 120);
      }
    } catch (e) {}
  }

  function makeMiniBarDraggable(bar) {
    let startX = 0, startY = 0, origLeft = 0, origTop = 0, dragging = false;
    bar.addEventListener('touchstart', (e) => {
      if (e.target.closest('button')) return;
      const t = e.touches[0];
      const rect = bar.getBoundingClientRect();
      startX = t.clientX; startY = t.clientY; origLeft = rect.left; origTop = rect.top; dragging = true;
    }, { passive: true });
    bar.addEventListener('touchmove', (e) => {
      if (!dragging) return;
      const t = e.touches[0];
      bar.style.right = 'auto';
      bar.style.left = Math.max(8, Math.min(window.innerWidth - bar.offsetWidth - 8, origLeft + (t.clientX - startX))) + 'px';
      bar.style.top = Math.max(8, Math.min(window.innerHeight - bar.offsetHeight - 8, origTop + (t.clientY - startY))) + 'px';
    }, { passive: true });
    bar.addEventListener('touchend', () => { dragging = false; });
  }

  function createOverlayElements() {
    if (!document.body || document.getElementById('hm-top-dots-btn')) return;

    const btn = document.createElement('button');
    btn.id = 'hm-top-dots-btn';
    btn.setAttribute('aria-label', 'Toggle Call Grid');
    btn.innerHTML =
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2.1"></circle><circle cx="12" cy="12" r="2.1"></circle><circle cx="19" cy="12" r="2.1"></circle></svg>' +
      '<span class="hm-btn-green-dot"></span>';
    btn.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      userManuallyMinimized = false;
      if (minimizedMode) setMinimized(false);
      else toggleOverlay(!overlayActive);
    });
    document.body.appendChild(btn);

    const miniBar = document.createElement('div');
    miniBar.id = 'hm-mini-bar';
    miniBar.innerHTML = '<span class="hm-mini-dot"></span><span id="hm-mini-text">Call Active</span>' +
      '<button class="hm-mini-icon-btn" id="hm-mini-mic" title="Mic">' + ICONS.micOn.replace('21', '15').replace('21', '15') + '</button>' +
      '<button class="hm-mini-icon-btn" id="hm-mini-spk" title="Speaker">' + ICONS.speakerQuiet.replace('21', '15').replace('21', '15') + '</button>' +
      '<button class="hm-mini-icon-btn hm-mini-expand" id="hm-mini-expand" title="Expand">▲</button>';
    document.body.appendChild(miniBar);
    makeMiniBarDraggable(miniBar);

    document.getElementById('hm-mini-text').addEventListener('click', () => { userManuallyMinimized = false; setMinimized(false); });
    document.getElementById('hm-mini-expand').addEventListener('click', () => { userManuallyMinimized = false; setMinimized(false); });
    document.getElementById('hm-mini-mic').addEventListener('click', (e) => { e.stopPropagation(); document.getElementById('hm-btn-mic')?.click(); });
    document.getElementById('hm-mini-spk').addEventListener('click', (e) => { e.stopPropagation(); document.getElementById('hm-btn-speaker')?.click(); });

    const overlay = document.createElement('div');
    overlay.id = 'hm-call-overlay';
    overlay.innerHTML =
      '<div id="hm-call-single-bg"></div>' +
      '<div id="hm-call-single-scrim"></div>' +
      '<div id="hm-top-header">' +
        '<div class="hm-hdr-left">' +
          '<button class="hm-hdr-btn" id="hm-back-btn" aria-label="Minimize Call List">‹</button>' +
          '<div id="hm-header-text">' +
            '<div id="hm-header-title">Group Call</div>' +
            '<div id="hm-header-sub">0 people</div>' +
          '</div>' +
        '</div>' +
        '<div id="hm-group-badge" title="Active Group">' +
          '<div id="hm-group-badge-avatar">' +
            '<img id="hm-group-badge-img" alt="Group DP">' +
            '<span id="hm-group-badge-fallback">G</span>' +
          '</div>' +
          '<span id="hm-group-badge-name">Group Call</span>' +
        '</div>' +
      '</div>' +
      '<div id="hm-toast"></div>' +
      '<div id="hm-reactions-layer"></div>' +
      '<div id="hm-grid"></div>' +
      '<div id="hm-emoji-panel"></div>' +
      '<div id="hm-controls">' +
        '<div class="hm-sheet-handle" id="hm-min-handle" title="Minimize"></div>' +
        '<div class="hm-ctrl-row-main">' +
          '<button class="hm-ctrl-btn" id="hm-btn-cam" title="Camera">' + ICONS.camOff + '</button>' +
          '<button class="hm-ctrl-btn" id="hm-btn-flip" title="Switch Front / Back Camera">' + ICONS.camFlip + '</button>' +
          '<button class="hm-ctrl-btn" id="hm-btn-mic" title="Microphone">' + ICONS.micOn + '</button>' +
          '<button class="hm-ctrl-btn hm-end" id="hm-btn-end" title="End Call">' + ICONS.endCall + '</button>' +
        '</div>' +
        '<div class="hm-ctrl-row-pills">' +
          '<button class="hm-pill-btn" id="hm-btn-speaker" title="Speaker">' + ICONS.speakerQuiet + '<span>SPEAKER</span></button>' +
          '<button class="hm-pill-btn hm-pill-emoji" id="hm-btn-emoji" title="All Emoji Reactions">' + ICONS.emoji + '</button>' +
          '<button class="hm-pill-btn" id="hm-btn-add" title="Add People">' + ICONS.addPeople + '<span>ADD PEOPLE</span></button>' +
        '</div>' +
      '</div>' +
      '<div id="hm-action-backdrop">' +
        '<div id="hm-action-sheet">' +
          '<div id="hm-action-title">Member Options</div>' +
          '<button class="hm-sheet-btn" id="hm-sheet-mute-btn" type="button">Mute in Call</button>' +
          '<button class="hm-sheet-btn hm-sheet-danger" id="hm-sheet-remove-btn" type="button">Kick / Remove from Call</button>' +
          '<button class="hm-sheet-btn hm-sheet-cancel" id="hm-sheet-cancel-btn" type="button">Cancel</button>' +
        '</div>' +
      '</div>' +
      '<div id="hm-add-backdrop">' +
        '<div id="hm-add-sheet">' +
          '<div id="hm-add-title">Call Group Members</div>' +
          '<button id="hm-add-all-btn" type="button">Ring All Group Members</button>' +
          '<div id="hm-add-list"></div>' +
          '<button class="hm-sheet-btn" id="hm-add-native-btn" type="button">Open Messenger Add Panel</button>' +
          '<button class="hm-sheet-btn hm-sheet-cancel" id="hm-add-cancel-btn" type="button">Close</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(overlay);

    const emojiPanel = document.getElementById('hm-emoji-panel');
    ALL_EMOJIS.forEach((emoji) => {
      const eb = document.createElement('button');
      eb.type = 'button';
      eb.className = 'hm-emoji-btn';
      eb.textContent = emoji;
      eb.setAttribute('aria-label', 'React ' + emoji);
      eb.addEventListener('click', () => {
        triggerFloatingEmoji(emoji);
        showToast('Reacted ' + emoji);
      });
      emojiPanel.appendChild(eb);
    });

    document.getElementById('hm-back-btn').addEventListener('click', (e) => { e.preventDefault(); userManuallyMinimized = true; setMinimized(true); });
    document.getElementById('hm-min-handle').addEventListener('click', (e) => { e.preventDefault(); userManuallyMinimized = true; setMinimized(true); });

    document.getElementById('hm-btn-emoji').addEventListener('click', () => {
      emojiOpen = !emojiOpen;
      emojiPanel.classList.toggle('hm-open', emojiOpen);
      document.getElementById('hm-btn-emoji').classList.toggle('hm-btn-on', emojiOpen);
    });

    document.getElementById('hm-btn-cam').addEventListener('click', () => {
      ensureMediaPlaying();
      const clicked = clickRealButton(['turn on camera', 'turn off camera', 'camera', 'video'], ['screen', 'participant', 'switch', 'flip', 'rotate']);
      showToast(clicked ? 'Camera toggled' : 'Camera control not found');
      setTimeout(syncControlStates, 180);
    });

    document.getElementById('hm-btn-flip').addEventListener('click', () => {
      flipCamera();
    });

    document.getElementById('hm-btn-mic').addEventListener('click', () => {
      toggleLocalMic();
    });

    document.getElementById('hm-btn-speaker').addEventListener('click', () => {
      speakerUserToggled = true;
      speakerOn = !speakerOn;
      applySpeakerOutputState(true);
      syncControlStates();
      showToast(speakerOn ? 'Speaker: Loud' : 'Speaker: Quiet');
    });

    document.getElementById('hm-btn-add').addEventListener('click', () => {
      openAddPeopleSheet();
    });

    document.getElementById('hm-btn-end').addEventListener('click', () => {
      endCallAndReturnToChatList();
    });

    const addBackdrop = document.getElementById('hm-add-backdrop');
    addBackdrop.addEventListener('click', (e) => { if (e.target === addBackdrop) closeAddPeopleSheet(); });
    document.getElementById('hm-add-cancel-btn').addEventListener('click', closeAddPeopleSheet);
    document.getElementById('hm-add-all-btn').addEventListener('click', () => ringAllGroupMembers());
    document.getElementById('hm-add-native-btn').addEventListener('click', () => {
      closeAddPeopleSheet();
      clickRealButton(['add people', 'invite people', 'add participant', 'participants', 'invite'], ['remove', 'kick']);
      userManuallyMinimized = true;
      setMinimized(true);
      showToast('Select members to call in Messenger');
    });

    const backdrop = document.getElementById('hm-action-backdrop');
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeTileActionMenu(); });
    document.getElementById('hm-sheet-cancel-btn').addEventListener('click', closeTileActionMenu);
    document.getElementById('hm-sheet-mute-btn').addEventListener('click', () => {
      const p = currentActionParticipant;
      closeTileActionMenu();
      if (p) performTileAction(p, 'mute');
    });
    document.getElementById('hm-sheet-remove-btn').addEventListener('click', () => {
      const p = currentActionParticipant;
      closeTileActionMenu();
      if (p) performTileAction(p, 'remove');
    });
  }

  let localMicMuted = false;
  let lastAddCandidates = [];

  function applyLocalMicTrackState(muted) {
    try {
      for (const pc of hookedPeerConnections) {
        const senders = pc.getSenders ? pc.getSenders() : [];
        for (const s of senders) {
          if (s.track && s.track.kind === 'audio') {
            s.track.enabled = !muted;
          }
        }
      }
    } catch (e) {}
  }

  function updateMicButtonUi() {
    const micBtn = document.getElementById('hm-btn-mic');
    const miniMic = document.getElementById('hm-mini-mic');
    if (micBtn) {
      micBtn.innerHTML = localMicMuted ? ICONS.micOff : ICONS.micOn;
      micBtn.classList.toggle('hm-mic-muted', localMicMuted);
      micBtn.classList.toggle('hm-btn-on', !localMicMuted);
      micBtn.setAttribute('aria-pressed', localMicMuted ? 'true' : 'false');
      micBtn.title = localMicMuted ? 'Unmute Microphone' : 'Mute Microphone';
    }
    if (miniMic) {
      miniMic.innerHTML = (localMicMuted ? ICONS.micOff : ICONS.micOn).replace('22', '15').replace('22', '15');
      miniMic.style.background = localMicMuted ? '#dc2626' : '';
    }
  }

  function toggleLocalMic() {
    ensureMediaPlaying();
    localMicMuted = !localMicMuted;
    const realBtn = findRealButton(
      ['mute microphone', 'unmute microphone', 'turn off microphone', 'turn on microphone', 'disable mic', 'enable mic', 'mute', 'unmute', 'microphone'],
      ['speaker', 'notification', 'conversation', 'is muted', 'participant', 'chat']
    );
    if (realBtn) {
      try { realBtn.click(); } catch (e) {}
    }
    applyLocalMicTrackState(localMicMuted);
    updateMicButtonUi();
    showToast(localMicMuted ? 'Mic Muted' : 'Mic Unmuted');
    setTimeout(syncControlStates, 250);
  }

  function closeAddPeopleSheet() {
    document.getElementById('hm-add-backdrop')?.classList.remove('hm-open');
  }

  function scanGroupInviteCandidates() {
    const results = [];
    const seenBtns = new Set();
    const dialogs = document.querySelectorAll('[role="dialog"], [role="complementary"], [role="region"]');
    dialogs.forEach((dlg) => {
      if (dlg.closest('#hm-call-overlay') || dlg.closest('#hm-mini-bar')) return;
      const buttons = dlg.querySelectorAll('button, [role="button"]');
      buttons.forEach((btn) => {
        if (seenBtns.has(btn) || btn.disabled) return;
        const bTxt = ((btn.getAttribute('aria-label') || '') + ' ' + (btn.innerText || '')).toLowerCase().trim();
        if (!bTxt) return;
        if (bTxt.includes('remove') || bTxt.includes('kick') || bTxt.includes('mute') || bTxt.includes('leave') || bTxt.includes('close') || bTxt.includes('cancel') || bTxt.includes('ring all')) return;
        const isInviteBtn =
          bTxt === 'ring' || bTxt === 'call' || bTxt === 'invite' || bTxt === 'add' ||
          bTxt.includes('ring ') || bTxt.includes('call ') || bTxt.includes('invite ') || bTxt.startsWith('add ');
        if (!isInviteBtn) return;

        const row = btn.closest('[role="listitem"], [role="row"], [role="option"], li') || btn.parentElement?.parentElement;
        if (!row || row.closest('#hm-call-overlay')) return;
        const nameEl = row.querySelector('span[dir="auto"], strong, [role="heading"]') || row;
        let name = ((nameEl.innerText || nameEl.textContent || '').trim().split('\n')[0] || '').trim();
        if (!name || name.toLowerCase() === bTxt || name.length < 2) {
          const aria = (btn.getAttribute('aria-label') || '').trim();
          name = aria.replace(/^(ring|call|invite|add)\s+/i, '').trim() || 'Group Member';
        }
        const img = row.querySelector('img');
        const avatar = img ? (getHighestResImgUrl(img) || img.src || '') : '';
        seenBtns.add(btn);
        results.push({ name, avatar, btn });
      });
    });
    return results;
  }

  function renderAddPeopleList() {
    const listEl = document.getElementById('hm-add-list');
    const allBtn = document.getElementById('hm-add-all-btn');
    if (!listEl) return;
    lastAddCandidates = scanGroupInviteCandidates();
    listEl.innerHTML = '';

    if (lastAddCandidates.length === 0) {
      if (allBtn) allBtn.textContent = 'Ring All Group Members';
      const empty = document.createElement('div');
      empty.id = 'hm-add-empty';
      empty.textContent = 'গোপন প্যানেল থেকে গ্রুপের সদস্যদের খোঁজা হচ্ছে... অথবা নিচের "Open Messenger Add Panel" বাটনে চাপ দিয়ে যেকোনো সদস্যকে কল পাঠান।';
      listEl.appendChild(empty);
      return;
    }

    if (allBtn) {
      allBtn.textContent = 'Ring All Group Members (' + lastAddCandidates.length + ')';
    }

    lastAddCandidates.forEach((cand) => {
      const row = document.createElement('div');
      row.className = 'hm-add-row';

      if (cand.avatar) {
        const img = document.createElement('img');
        img.className = 'hm-add-avatar';
        img.src = cand.avatar;
        img.alt = cand.name;
        row.appendChild(img);
      } else {
        const av = document.createElement('div');
        av.className = 'hm-add-avatar';
        av.textContent = (cand.name || 'M').charAt(0).toUpperCase();
        row.appendChild(av);
      }

      const nameSpan = document.createElement('div');
      nameSpan.className = 'hm-add-name';
      nameSpan.textContent = cand.name;
      row.appendChild(nameSpan);

      const ringBtn = document.createElement('button');
      ringBtn.type = 'button';
      ringBtn.className = 'hm-add-ring-btn';
      ringBtn.textContent = 'Call';
      ringBtn.addEventListener('click', () => {
        try { cand.btn.click(); } catch (e) {}
        ringBtn.textContent = 'Calling...';
        ringBtn.classList.add('hm-ring-sent');
        showToast('Calling ' + cand.name + '...');
      });
      row.appendChild(ringBtn);

      listEl.appendChild(row);
    });
  }

  function openAddPeopleSheet() {
    const backdrop = document.getElementById('hm-add-backdrop');
    if (!backdrop) return;
    // Open Messenger's native Add People / Participants panel behind overlay to populate members
    clickRealButton(['add people', 'invite people', 'add participant', 'participants', 'invite', 'call people'], ['remove', 'kick']);
    backdrop.classList.add('hm-open');
    renderAddPeopleList();
    setTimeout(renderAddPeopleList, 450);
    setTimeout(renderAddPeopleList, 1000);
  }

  function ringAllGroupMembers() {
    const targets = lastAddCandidates.length > 0 ? lastAddCandidates : scanGroupInviteCandidates();
    if (targets.length === 0) {
      const opened = clickRealButton(['add people', 'invite people', 'add participant', 'participants', 'invite'], ['remove', 'kick']);
      if (opened) {
        setTimeout(() => {
          renderAddPeopleList();
          const retry = scanGroupInviteCandidates();
          if (retry.length > 0) {
            retry.forEach((c, idx) => {
              setTimeout(() => { try { c.btn.click(); } catch (e) {} }, idx * 180);
            });
            showToast('Ringing ' + retry.length + ' group members...');
          } else {
            showToast('Tap "Open Messenger Add Panel" to select members');
          }
        }, 650);
      } else {
        showToast('No inviteable members found in this call');
      }
      return;
    }
    const btns = document.querySelectorAll('#hm-add-list .hm-add-ring-btn');
    targets.forEach((cand, idx) => {
      setTimeout(() => {
        try { cand.btn.click(); } catch (e) {}
        if (btns[idx]) {
          btns[idx].textContent = 'Calling...';
          btns[idx].classList.add('hm-ring-sent');
        }
      }, idx * 180);
    });
    showToast('Ringing ' + targets.length + ' group members...');
  }

  function endCallAndReturnToChatList() {
    emojiOpen = false;
    document.getElementById('hm-emoji-panel')?.classList.remove('hm-open');
    closeAddPeopleSheet();
    closeTileActionMenu();
    autoOpenedForCurrentCall = false;
    userManuallyMinimized = false;
    localMicMuted = false;
    applyLocalMicTrackState(false);
    updateMicButtonUi();

    clickRealButton(['leave call', 'end call', 'hang up', 'leave', 'decline'], ['participant', 'chat', 'group']);
    if (window.__HASAN_SET_PIP_MODE__) window.__HASAN_SET_PIP_MODE__(false);
    setMinimized(false);
    toggleOverlay(false);
    reportCallActiveToAndroid(false);
    showToast('Call Ended · Returning to Chats...');

    // Dismiss Messenger's post-call dialog & navigate straight back to the Chat List!
    setTimeout(() => {
      try {
        clickRealButton(['close', 'done', 'not now', 'back to chats', 'return to messenger'], ['leave', 'end', 'rejoin']);
      } catch (e) {}
      try {
        const curPath = (location.pathname || '').toLowerCase();
        const curHref = (location.href || '').toLowerCase();
        if (/\/(groupcall|call)(\/|\?|$)/i.test(curPath) || curHref.includes('/groupcall/')) {
          location.href = 'https://www.messenger.com/';
        }
      } catch (e) {}
    }, 350);
  }

  function setMinimized(min) {
    closeTileActionMenu();
    minimizedMode = min;
    const overlay = document.getElementById('hm-call-overlay');
    const miniBar = document.getElementById('hm-mini-bar');
    if (min) {
      overlayActive = false;
      emojiOpen = false;
      document.getElementById('hm-emoji-panel')?.classList.remove('hm-open');
      if (overlay) overlay.style.display = 'none';
      if (miniBar && isInCall()) {
        miniBar.style.display = 'flex';
        clampMiniBarPosition();
      }
      ensureMediaPlaying(); startAudioKeepAlive(); activateMediaSession();
    } else {
      if (miniBar) miniBar.style.display = 'none';
      toggleOverlay(true);
    }
  }

  function openTileActionMenu(participant) {
    currentActionParticipant = participant;
    const backdrop = document.getElementById('hm-action-backdrop');
    const title = document.getElementById('hm-action-title');
    const muteBtn = document.getElementById('hm-sheet-mute-btn');
    if (!backdrop || !title || !muteBtn) return;
    title.textContent = participant.name || 'Member';
    muteBtn.textContent = participant.muted ? 'Unmute in Call' : 'Mute in Call';
    backdrop.classList.add('hm-open');
  }

  function closeTileActionMenu() {
    currentActionParticipant = null;
    document.getElementById('hm-action-backdrop')?.classList.remove('hm-open');
  }

  function findRealButton(keywords, excludeKeywords = []) {
    const btns = document.querySelectorAll('button, [role="button"]');
    for (const b of btns) {
      if (b.closest('#hm-call-overlay') || b.closest('#hm-mini-bar') || b.id === 'hm-top-dots-btn' ||
          b.closest('[role="gridcell"]') || b.closest('[role="listitem"]')) continue;
      const lbl = ((b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('title') || '') + ' ' + (b.innerText || '')).toLowerCase().trim();
      if (!lbl) continue;
      if (excludeKeywords.some((ex) => lbl.includes(ex))) continue;
      if (keywords.some((k) => lbl.includes(k))) return b;
    }
    return null;
  }

  function clickRealButton(keywords, excludeKeywords = []) {
    const btn = findRealButton(keywords, excludeKeywords);
    if (btn) { btn.click(); return true; }
    return false;
  }

  function syncControlStates() {
    const camBtn = document.getElementById('hm-btn-cam');
    const micBtn = document.getElementById('hm-btn-mic');
    const spkBtn = document.getElementById('hm-btn-speaker');

    const realCam = findRealButton(['turn on camera', 'turn off camera', 'camera', 'video'], ['screen', 'participant']);
    if (camBtn && realCam) {
      const lbl = ((realCam.getAttribute('aria-label') || '') + ' ' + (realCam.getAttribute('title') || '')).toLowerCase();
      const camOff = lbl.includes('turn on') || lbl.includes('enable') || realCam.getAttribute('aria-pressed') === 'false';
      camBtn.innerHTML = camOff ? ICONS.camOff : ICONS.camOn;
      camBtn.classList.toggle('hm-btn-on', !camOff);
    }
    const realMic = findRealButton(['mute microphone', 'unmute microphone', 'turn off microphone', 'turn on microphone', 'mute', 'unmute', 'microphone'], ['speaker', 'notification', 'conversation', 'is muted', 'participant', 'chat']);
    if (micBtn && realMic) {
      const lbl = ((realMic.getAttribute('aria-label') || '') + ' ' + (realMic.getAttribute('title') || '')).toLowerCase();
      if (lbl.includes('unmute') || lbl.includes('turn on') || realMic.getAttribute('aria-pressed') === 'true') {
        localMicMuted = true;
      } else if (lbl.includes('mute') || lbl.includes('turn off')) {
        localMicMuted = false;
      }
    }
    updateMicButtonUi();
    if (spkBtn) {
      spkBtn.innerHTML = (speakerOn ? ICONS.speakerLoud : ICONS.speakerQuiet) + '<span>' + (speakerOn ? 'SPEAKER ON' : 'SPEAKER') + '</span>';
      spkBtn.classList.toggle('hm-btn-on', speakerOn);
    }
  }

  // Strict call detection — NEVER falsely triggers on the Messenger Chat List
  // ("Mute notifications", "Unmute conversation", "Send a voice clip", or chat videos/audios)!
  function isInCall() {
    const path = (location.pathname || '').toLowerCase();
    const href = (location.href || '').toLowerCase();
    if (/\/(groupcall|call)(\/|\?|$)/i.test(path) || href.includes('/groupcall/')) {
      return true;
    }
    if (findRealButton(['leave call', 'end call', 'hang up'], ['participant', 'notification', 'chat', 'conversation'])) {
      return true;
    }
    // Only treat media + call controls as an active call when media has a live WebRTC srcObject
    // AND the control is explicitly an in-call button (not notification/chat mute).
    const liveWebRtcVideos = Array.from(document.querySelectorAll('video:not(.hm-tile-video)')).some((v) => Boolean(v.srcObject));
    const liveWebRtcAudio = Array.from(document.querySelectorAll('audio')).some((a) => Boolean(a.srcObject));
    if (liveWebRtcVideos || liveWebRtcAudio) {
      const hasInCallControl = findRealButton(
        [
          'mute microphone', 'unmute microphone',
          'turn off microphone', 'turn on microphone',
          'mute mic', 'unmute mic',
          'turn off camera', 'turn on camera',
          'turn off video', 'turn on video',
          'share screen', 'stop sharing',
          'raise hand', 'lower hand'
        ],
        ['notification', 'conversation', 'chat', 'voice clip', 'send a voice', 'participant', 'story', 'reel']
      );
      if (hasInCallControl) return true;
    }
    return false;
  }

  function getActiveVideoFromTile(tile) {
    if (!tile) return { stream: null, mirrored: false, isScreen: false };
    const videos = tile.querySelectorAll('video');
    for (const v of videos) {
      const stream = v.srcObject;
      if (!stream || typeof stream.getVideoTracks !== 'function') continue;
      const tracks = stream.getVideoTracks();
      const liveTrack = tracks.find((t) => t.readyState === 'live' && t.enabled && !t.muted);
      if (!liveTrack) continue;
      const style = getComputedStyle(v);
      if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) <= 0.05) continue;
      if (v.videoWidth > 0 && v.readyState >= 2) {
        const lbl = ((liveTrack.label || '') + ' ' + (tile.getAttribute('aria-label') || '') + ' ' + (tile.innerText || '')).toLowerCase();
        const isLandscapePresentation = v.videoHeight > 0 && (v.videoWidth / v.videoHeight) >= 1.55 && videos.length > 1;
        const isScreen = isLandscapePresentation || lbl.includes('screen') || lbl.includes('presenting') || lbl.includes('sharing') || lbl.includes('display') || lbl.includes('window') || lbl.includes('tab');
        const transform = style.transform || '';
        const mirrored = !isScreen && (transform.includes('matrix(-1') || transform.includes('scaleX(-1)'));
        return { stream, mirrored, isScreen };
      }
    }
    return { stream: null, mirrored: false, isScreen: false };
  }

  function getBestTileImage(tile) {
    let bestUrl = '';
    let maxScore = -1;
    tile.querySelectorAll('img').forEach((im) => {
      let src = getHighestResImgUrl(im);
      if (!src) return;
      if (im.naturalWidth > 0 && im.naturalWidth < 28) return;
      const reactUrl = findHigherResFromReactProps(im);
      if (reactUrl && scoreImageQuality(reactUrl, 0, 0) > scoreImageQuality(src, im.naturalWidth, im.naturalHeight)) {
        src = reactUrl;
      }
      const score = scoreImageQuality(src, im.naturalWidth || 100, im.naturalHeight || 100);
      if (score >= maxScore) { maxScore = score; bestUrl = src; }
    });
    if (!bestUrl) {
      tile.querySelectorAll('svg image').forEach((si) => {
        const href = si.getAttribute('xlink:href') || si.getAttribute('href') || '';
        if (isValidProfileImgUrl(href)) bestUrl = href;
      });
    }
    if (!bestUrl) {
      const selfBg = extractBgUrl(tile);
      if (isValidProfileImgUrl(selfBg)) bestUrl = selfBg;
    }
    if (!bestUrl) {
      const bgNodes = tile.querySelectorAll('[style*="background-image"]');
      for (const el of bgNodes) {
        const bg = extractBgUrl(el);
        if (isValidProfileImgUrl(bg)) { bestUrl = bg; break; }
      }
    }
    return bestUrl;
  }

  function isGroupAvatarExcluded(avatarKey, cleanName, hasLiveMedia) {
    if (hasLiveMedia) return false;
    const isGroupContext = location.href.toLowerCase().includes('/groupcall') || detectedGroupAvatarKeys.size > 0;
    if (!isGroupContext) return false;
    if (avatarKey && (avatarKey === detectedGroupAvatarKey || detectedGroupAvatarKeys.has(avatarKey))) {
      return true;
    }
    const normalizedGroupName = (detectedGroupName || '').trim().toLowerCase();
    if (normalizedGroupName && cleanName && cleanName.toLowerCase() === normalizedGroupName) {
      return true;
    }
    return false;
  }

  function collectCallParticipants() {
    const now = Date.now();
    const participants = [];
    const seenNames = new Set();
    const seenAvatarKeys = new Set();
    const processedTiles = [];

    function addParticipant(rawName, avatar, muted, speaking, sourceTile, videoStream, videoMirrored, isScreen) {
      const cleanName = normalizeName(rawName);
      const generic = isGenericName(cleanName);
      const rawAvatarKey = getAvatarKey(avatar);

      // EXCLUDE group's own thread DP/name from group call member list!
      if (isGroupAvatarExcluded(rawAvatarKey, cleanName, Boolean(videoStream))) {
        return;
      }

      let bestAvatar = isValidProfileImgUrl(avatar) ? avatar : '';
      const cachedAvatar = !generic ? lookupCachedAvatar(cleanName) : '';
      if (cachedAvatar && (!bestAvatar || scoreImageQuality(cachedAvatar, 0, 0) > scoreImageQuality(bestAvatar, 0, 0))) {
        bestAvatar = cachedAvatar;
      }

      const finalAvatarKey = getAvatarKey(bestAvatar);
      if (isGroupAvatarExcluded(finalAvatarKey, cleanName, Boolean(videoStream))) {
        return;
      }

      if (generic && !bestAvatar && !videoStream) return;

      const displayName = generic ? 'Member' : (isScreen && !cleanName.toLowerCase().includes('screen') ? (cleanName + ' · Screen') : cleanName);
      const nameKey = generic ? '' : (displayName.toLowerCase());
      const memberKey = (isScreen && videoStream ? 'scr-' + videoStream.id : '') || nameKey || finalAvatarKey || (videoStream ? 'vid-' + videoStream.id : '');
      if (!memberKey) return;

      if (removedUntilMap.has(memberKey)) {
        if (removedUntilMap.get(memberKey) > now) return;
        removedUntilMap.delete(memberKey);
      }

      if (!isScreen && nameKey && seenNames.has(nameKey)) {
        const existing = participants.find((p) => !p.isScreen && p.name.toLowerCase() === nameKey);
        if (existing) {
          if (videoStream) { existing.videoStream = videoStream; existing.videoMirrored = videoMirrored; }
          if (muted) existing.muted = true;
          if (speaking) existing.speaking = true;
        }
        return;
      }

      if (!isScreen && finalAvatarKey && seenAvatarKeys.has(finalAvatarKey)) {
        const existing = participants.find((p) => !p.isScreen && getAvatarKey(p.avatar) === finalAvatarKey);
        if (existing) {
          if (existing.name === 'Member' && !generic) existing.name = displayName;
          if (videoStream) { existing.videoStream = videoStream; existing.videoMirrored = videoMirrored; }
          if (muted) existing.muted = true;
          if (speaking) existing.speaking = true;
        }
        return;
      }

      if (!isScreen && nameKey) seenNames.add(nameKey);
      if (!isScreen && finalAvatarKey) seenAvatarKeys.add(finalAvatarKey);

      participants.push({
        key: memberKey,
        name: displayName,
        avatar: bestAvatar,
        muted: Boolean(muted),
        speaking: Boolean(speaking),
        sourceTile: sourceTile || null,
        videoStream: videoStream || null,
        videoMirrored: Boolean(videoMirrored),
        isScreen: Boolean(isScreen)
      });
    }

    const callDialog = document.querySelector('[role="dialog"]');
    const rootScope = callDialog && callDialog.querySelector('video, [aria-label*="call" i], [aria-label*="mute" i]')
      ? callDialog : document.querySelector('[role="main"]') || document.body;
    if (!rootScope) return participants;

    function extractTileName(tile) {
      const candidates = [];
      const rawAria = (tile.getAttribute('aria-label') || '').trim();
      if (rawAria) candidates.push(rawAria);

      const rawText = (tile.innerText || '').trim();
      if (rawText) {
        rawText.split('\n').forEach((line) => {
          const t = line.trim();
          if (t && t.length <= 72) candidates.push(t);
        });
      }

      tile.querySelectorAll('[aria-label]').forEach((el) => {
        if (el.closest('button, [role="button"]')) return;
        const a = (el.getAttribute('aria-label') || '').trim();
        const al = a.toLowerCase();
        if (!a || al.includes('more option') || al.includes('pin') || al.includes('remove') || al.includes('mic off') || al.includes('microphone off') || al === 'muted' || al === 'unmuted') return;
        candidates.push(a);
      });

      tile.querySelectorAll('img[alt]').forEach((im) => {
        const alt = (im.alt || '').trim();
        if (alt) candidates.push(alt);
      });

      const svgTitle = tile.querySelector('svg title');
      if (svgTitle && svgTitle.textContent) candidates.push(svgTitle.textContent.trim());

      for (const c of candidates) {
        const cleaned = normalizeName(c);
        if (cleaned && cleaned.length >= 2 && cleaned.length <= 64 && !isGenericName(cleaned)) {
          return cleaned;
        }
      }
      return '';
    }

    // Scan ALL tiles without any hidden limit (supports 50+ simultaneous participants scrolling vertically!)
    // Do NOT drop virtualized/off-screen [role="gridcell"] or [role="listitem"] tiles even if rect is 0px!
    const candidates = rootScope.querySelectorAll('[role="gridcell"], [role="listitem"], [aria-label], video');
    candidates.forEach((node) => {
      if (node.closest('#hm-call-overlay') || node.closest('#hm-top-dots-btn') || node.closest('#hm-mini-bar') || node.closest('[role="navigation"]')) return;
      if (node.closest('button, [role="button"]') && !node.matches('[role="gridcell"], [role="listitem"]')) return;

      const tile = node.tagName === 'VIDEO'
        ? (node.closest('[role="gridcell"], [role="listitem"]') || node.closest('div[aria-label]') || node.parentElement)
        : node;
      if (!tile) return;

      const isExplicitTile = tile.matches('[role="gridcell"], [role="listitem"]');
      if (!isExplicitTile) {
        const rect = tile.getBoundingClientRect();
        if (rect.width < 32 || rect.height < 32) return;
      }
      if (processedTiles.some((pt) => pt.contains(tile) || tile.contains(pt))) return;

      const rawMeta = ((tile.getAttribute('aria-label') || '') + ' ' + (tile.innerText || '')).toLowerCase();
      if (rawMeta.includes('leave') || rawMeta.includes('end call') || rawMeta.includes('settings') || rawMeta.includes('add people') || rawMeta.includes('mute notification')) return;

      const name = extractTileName(tile);
      const imgUrl = getBestTileImage(tile);
      const vidInfo = getActiveVideoFromTile(tile);
      const hasValidTileName = !isGenericName(name) && name.length >= 2;
      // Keep explicit call tiles even when a muted member uses Messenger's default grey SVG silhouette (no <img>)
      if (!imgUrl && !vidInfo.stream && !(isExplicitTile && hasValidTileName)) return;

      processedTiles.push(tile);
      const isMuted = rawMeta.includes('muted') || rawMeta.includes('mic off') || rawMeta.includes('microphone off') || Boolean(tile.querySelector('[aria-label*="muted" i], [aria-label*="mic off" i], [aria-label*="microphone off" i], [data-icon="mic-off"]'));
      const isSpeaking = rawMeta.includes('speaking') || rawMeta.includes('talking');
      addParticipant(name, imgUrl, isMuted, isSpeaking, tile, vidInfo.stream, vidInfo.mirrored, vidInfo.isScreen);
    });

    // Fallback: if Messenger uses non-standard markup for call tiles, scan imgs & svg images directly
    if (participants.length === 0) {
      rootScope.querySelectorAll('img').forEach((im) => {
        if (im.closest('#hm-call-overlay') || im.closest('#hm-top-dots-btn') || im.closest('#hm-mini-bar') || im.closest('[role="navigation"]')) return;
        const src = getHighestResImgUrl(im);
        if (!src) return;
        if (im.naturalWidth > 0 && im.naturalWidth < 36) return;
        const alt = (im.alt || im.getAttribute('aria-label') || '').trim();
        addParticipant(alt, src, false, false, im.closest('div'), null, false, false);
      });
    }

    return participants;
  }

  function performTileAction(participant, actionType) {
    const isRemove = actionType === 'remove';
    showToast(isRemove ? ('Removing ' + participant.name + '...') : ('Updating mic for ' + participant.name + '...'));
    let targetTile = participant.sourceTile;
    if (!targetTile || !document.body.contains(targetTile)) {
      const match = collectCallParticipants().find((p) => p.key === participant.key || p.name === participant.name);
      targetTile = match ? match.sourceTile : null;
    }
    if (!targetTile) { showToast('Member tile not found'); return; }

    ['pointerover', 'mouseover', 'mouseenter', 'pointermove'].forEach((evt) => {
      targetTile.dispatchEvent(new MouseEvent(evt, { bubbles: true, cancelable: true }));
    });

    setTimeout(() => {
      const tileBtns = targetTile.querySelectorAll('button, [role="button"]');
      let directBtn = null;
      let menuBtn = null;
      for (const b of tileBtns) {
        const lbl = ((b.getAttribute('aria-label') || '') + ' ' + (b.innerText || '')).toLowerCase();
        if (isRemove && (lbl.includes('remove') || lbl.includes('kick'))) { directBtn = b; break; }
        if (!isRemove && (lbl.includes('mute') || lbl.includes('unmute')) && !lbl.includes('remove')) { directBtn = b; break; }
        if (lbl.includes('more') || lbl.includes('options') || lbl.includes('menu')) menuBtn = b;
      }
      if (directBtn) {
        directBtn.click();
        if (isRemove) { removedUntilMap.set(participant.key, Date.now() + 12000); lastRenderSignature = ''; renderGrid(); }
        showToast(isRemove ? ('Kicked ' + participant.name) : ('Muted/Unmuted ' + participant.name));
        return;
      }
      if (menuBtn) {
        menuBtn.click();
        let tries = 0;
        const poll = setInterval(() => {
          tries++;
          const items = document.querySelectorAll('[role="menuitem"], [role="menu"] button, [role="dialog"] button');
          for (const it of items) {
            if (it.closest('#hm-call-overlay')) continue;
            const t = ((it.innerText || '') + ' ' + (it.getAttribute('aria-label') || '')).toLowerCase();
            if (isRemove && (t.includes('remove') || t.includes('kick'))) {
              clearInterval(poll); it.click();
              removedUntilMap.set(participant.key, Date.now() + 12000);
              lastRenderSignature = ''; renderGrid();
              showToast('Removed ' + participant.name);
              return;
            }
            if (!isRemove && (t.includes('mute') || t.includes('unmute')) && !t.includes('remove')) {
              clearInterval(poll); it.click();
              showToast('Updated mic for ' + participant.name);
              return;
            }
          }
          if (tries >= 8) clearInterval(poll);
        }, 100);
      } else {
        showToast(isRemove ? 'Host/Admin permission required to kick' : 'Host/Admin permission required to mute');
      }
    }, 100);
  }

  function createTileElement(p) {
    const tile = document.createElement('div');
    tile.className = 'hm-tile';
    tile.dataset.key = p.key;
    tile.innerHTML =
      '<video class="hm-tile-video" autoplay playsinline muted></video>' +
      '<div class="hm-tile-bg"><img class="hm-tile-bg-img" alt=""></div>' +
      '<div class="hm-tile-scrim"></div>' +
      '<div class="hm-video-badge">LIVE</div>' +
      '<div class="hm-muted-badge">🔇</div>' +
      '<div class="hm-tile-inner"><div class="hm-avatar-box"><div class="hm-avatar-wrap"><div class="hm-avatar-circle">' +
        '<img class="hm-avatar-img" alt="">' +
        '<svg class="hm-avatar-silhouette" viewBox="0 0 64 64" aria-hidden="true">' +
          '<circle cx="32" cy="24" r="12" fill="#6b7280"></circle>' +
          '<path d="M12 58c2.5-16 37.5-16 40 0" fill="#6b7280"></path>' +
        '</svg>' +
        '<span class="hm-avatar-initial"></span>' +
      '</div></div></div></div>' +
      '<div class="hm-tile-footer"><div class="hm-tile-name"></div>' +
        '<button class="hm-tile-dots-btn" type="button" aria-label="Admin options">⋮</button>' +
      '</div>';
    const bgImg = tile.querySelector('.hm-tile-bg-img');
    const avImg = tile.querySelector('.hm-avatar-img');
    const avSil = tile.querySelector('.hm-avatar-silhouette');
    if (bgImg) {
      bgImg.addEventListener('error', () => {
        const fb = bgImg.dataset.fallback || '';
        if (fb && bgImg.src !== fb) { bgImg.dataset.fallback = ''; bgImg.src = fb; }
        else { bgImg.style.display = 'none'; tile.classList.add('hm-no-avatar'); }
      });
    }
    if (avImg) {
      avImg.addEventListener('error', () => {
        const fb = avImg.dataset.fallback || '';
        if (fb && avImg.src !== fb) { avImg.dataset.fallback = ''; avImg.src = fb; }
        else {
          avImg.style.display = 'none';
          if (avSil) avSil.style.display = 'block';
          tile.classList.add('hm-no-avatar');
        }
      });
    }
    tile.querySelector('.hm-tile-dots-btn').addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (tile.__participant) openTileActionMenu(tile.__participant);
    });
    return tile;
  }

  function updateTileElement(tile, p) {
    tile.__participant = p;
    tile.classList.toggle('hm-speaking', Boolean(p.speaking));
    tile.classList.toggle('hm-is-muted', Boolean(p.muted));
    tile.classList.toggle('hm-has-video', Boolean(p.videoStream));
    tile.classList.toggle('hm-is-screen', Boolean(p.isScreen));

    const badge = tile.querySelector('.hm-video-badge');
    if (badge) badge.textContent = p.isScreen ? 'SCREEN' : 'LIVE';

    const nameEl = tile.querySelector('.hm-tile-name');
    if (nameEl && nameEl.textContent !== p.name) nameEl.textContent = p.name;

    const vidEl = tile.querySelector('.hm-tile-video');
    if (vidEl) {
      vidEl.muted = true;
      vidEl.classList.toggle('hm-mirror', Boolean(p.videoMirrored));
      if (p.videoStream) {
        if (vidEl.srcObject !== p.videoStream) vidEl.srcObject = p.videoStream;
        if (vidEl.paused) vidEl.play().catch(() => {});
      } else if (vidEl.srcObject) vidEl.srcObject = null;
    }

    const urlInfo = buildHighResUrlInfo(p.avatar);
    const bgWrap = tile.querySelector('.hm-tile-bg');
    const bgImg = tile.querySelector('.hm-tile-bg-img');
    const avImg = tile.querySelector('.hm-avatar-img');
    const avSil = tile.querySelector('.hm-avatar-silhouette');
    const avInit = tile.querySelector('.hm-avatar-initial');
    if (avInit) { avInit.textContent = (p.name || 'M').charAt(0).toUpperCase(); avInit.style.display = 'none'; }
    if (urlInfo.primary) {
      tile.classList.remove('hm-no-avatar');
      if (tile.dataset.avatarRaw !== urlInfo.fallback) {
        tile.dataset.avatarRaw = urlInfo.fallback;
        if (bgWrap) bgWrap.style.backgroundImage = 'url("' + urlInfo.primary.replace(/"/g, '%22') + '")';
        if (bgImg) { bgImg.dataset.fallback = urlInfo.fallback || ''; bgImg.style.display = 'block'; bgImg.src = urlInfo.primary; }
        if (avImg) { avImg.dataset.fallback = urlInfo.fallback || ''; avImg.style.display = 'block'; avImg.src = urlInfo.primary; }
        if (avSil) avSil.style.display = 'none';
      }
    } else {
      tile.dataset.avatarRaw = '';
      tile.classList.add('hm-no-avatar');
      if (bgWrap) bgWrap.style.backgroundImage = 'none';
      if (bgImg) bgImg.style.display = 'none';
      if (avImg) avImg.style.display = 'none';
      if (avSil) avSil.style.display = 'block';
    }
  }

  function renderGrid() {
    const list = collectCallParticipants();
    // Assign fixed serial number on join so profiles stay neatly ordered and never jump around
    list.forEach((p) => {
      if (!memberOrderMap.has(p.key)) {
        memberOrderMap.set(p.key, nextMemberSerial++);
      }
    });
    list.sort((a, b) => (memberOrderMap.get(a.key) || 0) - (memberOrderMap.get(b.key) || 0));
    const total = list.length;
    const isSingleMode = total === 1;

    const miniText = document.getElementById('hm-mini-text');
    if (miniText) miniText.textContent = total > 0 ? ('Call (' + total + ')') : 'Call Active';
    if (!overlayActive) return;

    const overlay = document.getElementById('hm-call-overlay');
    const singleBg = document.getElementById('hm-call-single-bg');
    if (overlay) overlay.classList.toggle('hm-single-mode', isSingleMode);
    if (isSingleMode && singleBg) {
      if (list[0] && list[0].avatar) {
        const info = buildHighResUrlInfo(list[0].avatar);
        singleBg.style.backgroundImage = 'url("' + info.primary.replace(/"/g, '%22') + '")';
      } else {
        singleBg.style.backgroundImage = 'linear-gradient(180deg, #9ca3af 0%, #6b7280 58%, #20242a 100%)';
      }
    }

    const grid = document.getElementById('hm-grid');
    if (!grid) return;

    const sig = JSON.stringify([detectedGroupName, detectedGroupAvatarUrl, isSingleMode, list.map((p) => [p.key, p.name, p.avatar, p.muted, p.speaking, p.videoStream ? p.videoStream.id : '', p.isScreen])]);
    if (sig === lastRenderSignature) return;
    lastRenderSignature = sig;

    const headerTitle = document.getElementById('hm-header-title');
    const headerSub = document.getElementById('hm-header-sub');
    if (headerTitle) {
      headerTitle.textContent = isSingleMode ? list[0].name : (total > 0 ? (total + ' people') : 'Group Call');
    }
    if (headerSub) {
      headerSub.textContent = isSingleMode
        ? 'Direct Call · Full Screen Profile'
        : (detectedGroupName ? 'In Call · Scroll for all' : 'Waiting for members...');
    }

    // Update top-right compact Group Badge (small group DP + exact Group Name)
    const groupBadgeName = document.getElementById('hm-group-badge-name');
    const groupBadgeImg = document.getElementById('hm-group-badge-img');
    const groupBadgeFallback = document.getElementById('hm-group-badge-fallback');
    if (groupBadgeName) {
      groupBadgeName.textContent = detectedGroupName || 'Group Call';
    }
    if (groupBadgeImg && groupBadgeFallback) {
      const grpInfo = buildHighResUrlInfo(detectedGroupAvatarUrl);
      if (grpInfo.primary) {
        if (groupBadgeImg.dataset.raw !== grpInfo.fallback) {
          groupBadgeImg.dataset.raw = grpInfo.fallback;
          groupBadgeImg.src = grpInfo.primary;
        }
        groupBadgeImg.style.display = 'block';
        groupBadgeFallback.style.display = 'none';
      } else {
        groupBadgeImg.style.display = 'none';
        groupBadgeFallback.style.display = 'block';
        groupBadgeFallback.textContent = (detectedGroupName || 'G').charAt(0).toUpperCase();
      }
    }

    const emptyEl = document.getElementById('hm-empty-state');
    if (total === 0) {
      grid.querySelectorAll('.hm-tile').forEach((t) => t.remove());
      if (!emptyEl) {
        const empty = document.createElement('div');
        empty.id = 'hm-empty-state';
        empty.textContent = 'Connecting to call members...';
        grid.appendChild(empty);
      }
      return;
    }
    if (emptyEl) emptyEl.remove();

    const existingMap = new Map();
    grid.querySelectorAll('.hm-tile').forEach((el) => existingMap.set(el.dataset.key, el));
    const activeKeys = new Set(list.map((p) => p.key));
    existingMap.forEach((el, key) => { if (!activeKeys.has(key)) el.remove(); });

    list.forEach((p, index) => {
      let tile = existingMap.get(p.key);
      if (!tile) tile = createTileElement(p);
      updateTileElement(tile, p);
      if (grid.children[index] !== tile) grid.insertBefore(tile, grid.children[index] || null);
    });
  }

  function scheduleRender() {
    if (renderTimer) return;
    renderTimer = setTimeout(() => {
      renderTimer = null;
      captureActiveThreadGroupMeta();
      harvestAvatars();
      if (overlayActive || minimizedMode) { renderGrid(); syncControlStates(); }
    }, 200);
  }

  function toggleOverlay(show) {
    // Hard guard: NEVER cover the Messenger Chat List when not actually in a call
    if (show && !isInCall()) {
      show = false;
    }
    if (!show) closeTileActionMenu();
    overlayActive = show;
    window.__hmOverlayActive = show;
    if (show) minimizedMode = false;
    const overlay = document.getElementById('hm-call-overlay');
    const miniBar = document.getElementById('hm-mini-bar');
    const btn = document.getElementById('hm-top-dots-btn');
    if (overlay) overlay.style.display = show ? 'flex' : 'none';
    if (miniBar && show) miniBar.style.display = 'none';
    if (btn) btn.classList.toggle('hm-active', show);
    if (show) {
      lastRenderSignature = '';
      captureActiveThreadGroupMeta();
      ensureMediaPlaying(); startAudioKeepAlive(); activateMediaSession(); harvestAvatars();
      renderGrid(); syncControlStates();
    }
  }

  window.__hmToggleOverlay = toggleOverlay;

  let observer = null;
  function ensureObserver() {
    if (observer || !document.body || typeof MutationObserver === 'undefined') return;
    observer = new MutationObserver((mutations) => {
      const hasExt = mutations.some((m) => !(m.target && m.target.closest && (m.target.closest('#hm-call-overlay') || m.target.closest('#hm-top-dots-btn') || m.target.closest('#hm-mini-bar'))));
      if (hasExt) scheduleRender();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  let lastReportedCallActive = null;
  let pipModeActive = false;

  function reportCallActiveToAndroid(active) {
    if (lastReportedCallActive === active) return;
    lastReportedCallActive = active;
    try {
      if (window.Android && typeof window.Android.setCallActive === 'function') {
        window.Android.setCallActive(!!active);
      }
    } catch (e) {}
  }

  window.__HASAN_SET_PIP_MODE__ = function (active) {
    pipModeActive = !!active;
    try {
      if (document.body) document.body.classList.toggle('hm-pip-mode', pipModeActive);
      const overlay = document.getElementById('hm-call-overlay');
      if (overlay) overlay.classList.toggle('hm-pip-mode', pipModeActive);
      if (pipModeActive) {
        const emojiPanel = document.getElementById('hm-emoji-panel');
        if (emojiPanel) emojiPanel.classList.remove('hm-open');
        closeTileActionMenu();
        if (isInCall() && !overlayActive) {
          userManuallyMinimized = false;
          toggleOverlay(true);
        }
      }
      lastRenderSignature = '';
      if (overlayActive) { renderGrid(); syncControlStates(); }
    } catch (e) {}
  };

  function tick() {
    try {
      ensureViewport();
      injectStyles();
      createOverlayElements();
      ensureObserver();
      installBackgroundCallGuard();
      captureActiveThreadGroupMeta();
      harvestAvatars();
    } catch (e) {}

    try {
      const inCall = isInCall();
      reportCallActiveToAndroid(inCall);
      const btn = document.getElementById('hm-top-dots-btn');
      const miniBar = document.getElementById('hm-mini-bar');
      if (btn) btn.style.display = (inCall && !pipModeActive) ? 'flex' : 'none';

      if (inCall) {
        ensureMediaPlaying();
        activateMediaSession();
        // AUTO-OPEN immediately on entering a call (NO extra button press needed!)
        if (!autoOpenedForCurrentCall && !userManuallyMinimized && !overlayActive) {
          autoOpenedForCurrentCall = true;
          toggleOverlay(true);
        }
        if (minimizedMode && miniBar && !pipModeActive) miniBar.style.display = 'flex';
      } else {
        autoOpenedForCurrentCall = false;
        userManuallyMinimized = false;
        if (memberOrderMap.size > 0) { memberOrderMap.clear(); nextMemberSerial = 1; }
        if (minimizedMode) { minimizedMode = false; if (miniBar) miniBar.style.display = 'none'; }
        if (overlayActive) toggleOverlay(false);
        if (pipModeActive && window.__HASAN_SET_PIP_MODE__) window.__HASAN_SET_PIP_MODE__(false);
      }

      if (overlayActive || minimizedMode) { renderGrid(); syncControlStates(); }
    } catch (e) {}
  }

  window.__HASAN_CALL_OVERLAY_INIT__ = true;
  if (!window.__HASAN_CALL_OVERLAY_INTERVAL__) {
    window.__HASAN_CALL_OVERLAY_INTERVAL__ = setInterval(tick, 700);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', tick, { once: true });
  }
  tick();
})();
