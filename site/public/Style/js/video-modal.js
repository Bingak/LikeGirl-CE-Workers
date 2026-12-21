/**
 * 全局视频弹窗播放器
 * 使用方式：给元素添加 data-video-url 和 data-video-cover 属性
 * 例如：<div data-video-url="xxx.mp4" data-video-cover="xxx.jpg"></div>
 *
 * 两步动画：
 *   1) 点击 → 遮罩淡入 + 居中 loading（内容面板不可见）
 *   2) loadedmetadata → 确定横/竖屏 → 内容面板以正确尺寸弹入 → loading 淡出
 *   保底：3 秒超时后按横屏 16:9 强制显示
 */
(function() {
    var dp = null;
    var modal = null;
    var modalContent = null;
    var loadingEl = null;
    var _isOpen = false;
    var _isClosing = false;
    var _shown = false;      // 内容面板是否已弹入
    var _fallbackTimer = null;
    var _loadingStartTime = 0;
    var _minLoadingMs = 700;  // loading 最少显示时长

    function createModal() {
        if (document.getElementById('videoModal')) return;

        var html =
            '<div id="videoModal" class="video-modal">' +
                // loading 挂在遮罩层，内容面板出现前可见
                '<div class="video-modal-loading" id="videoModalLoading">' +
                    '<i class="ph ph-spinner-gap video-modal-spinner"></i>' +
                    '<span>视频加载中…</span>' +
                '</div>' +
                '<div class="video-modal-content">' +
                    '<button class="video-modal-close">' +
                        '<svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" stroke-width="2" fill="none">' +
                            '<path d="M18 6L6 18M6 6l12 12"/>' +
                        '</svg>' +
                    '</button>' +
                    '<div class="video-modal-player">' +
                        '<div id="dplayer"></div>' +
                    '</div>' +
                '</div>' +
            '</div>';
        document.body.insertAdjacentHTML('beforeend', html);
    }

    // 内容面板弹入（方向已确定，不会跳）
    function showContent(isPortrait) {
        if (_shown || !modal || !_isOpen) return;
        _shown = true;

        if (_fallbackTimer) { clearTimeout(_fallbackTimer); _fallbackTimer = null; }

        // 先设方向（此时面板还不可见，不会跳）
        if (isPortrait && modalContent) {
            modalContent.classList.add('vm-portrait');
        }

        // 计算 loading 已显示多久，不足最少时长则延迟
        var elapsed = Date.now() - _loadingStartTime;
        var delay = Math.max(0, _minLoadingMs - elapsed);

        setTimeout(function() {
            if (!_isOpen) return;
            // 先淡出 loading
            if (loadingEl) loadingEl.classList.add('hidden');
            // 等 loading 淡出动画完成（200ms）后再弹入内容面板
            setTimeout(function() {
                if (!_isOpen) return;
                if (modalContent) modalContent.classList.add('vm-show');
            }, 220);
        }, delay);
    }

var _dplayerPromise = null;
function ensureDPlayer() {
    if (window.DPlayer) return Promise.resolve(window.DPlayer);
    if (!_dplayerPromise) {
        _dplayerPromise = new Promise(function(resolve, reject) {
            var s = document.createElement('script');
            s.src = '/Style/dplayer/DPlayer.min.js?wm=dd89348a&v=1.0.21';
            s.onload = function() { resolve(window.DPlayer); };
            s.onerror = function() { reject(new Error('播放器组件加载失败')); };
            document.head.appendChild(s);
        });
    }
    return _dplayerPromise;
}

    /* ------------------------------------------------------------------
     * 进度条接管
     * DPlayer 1.27.1 原生拖动有两个坑：
     *   1) 拖动预览用 getBoundingClientRectViewLeft()（内部把 offset 缓存在
     *      静态属性上，只算一次），松手提交又用同一套公式重算，坐标系一旦
     *      偏移（弹窗 transform / 滚动锁 / 缩放）就会算错比例 → 进度条跳回。
     *   2) 提交后立刻 seek，timeupdate 可能先带旧时间回来，把 bar 又刷回旧值。
     * 这里在播放器容器的捕获阶段掐断原生 mousedown/touchstart，自己用
     * 实时 getBoundingClientRect() 算比例，并在 seeked 之前锁住 bar 更新。
     * ------------------------------------------------------------------ */
    function fmtTime(sec) {
        if (!isFinite(sec) || sec < 0) sec = 0;
        var h = Math.floor(sec / 3600);
        var m = Math.floor((sec - h * 3600) / 60);
        var s = Math.floor(sec - h * 3600 - m * 60);
        var pad = function(n) { return n < 10 ? '0' + n : '' + n; };
        return (h > 0 ? [h, pad(m), pad(s)] : [m, pad(s)]).join(':');
    }

    function installSeekFix(player) {
        if (!player || !player.template) return;
        var wrap = player.template.playedBarWrap;
        if (!wrap || wrap.dataset.seekFix === '1') return;
        wrap.dataset.seekFix = '1';

        // 捕获阶段挂在祖先上：目标元素自身的 capture 标记不改变监听顺序，
        // 只有祖先捕获才能稳定抢在原生（绑在 wrap 冒泡阶段）之前。
        var host = wrap.closest('.video-modal-player') || wrap.parentNode;
        if (!host) return;

        var dragging = false;
        var unlockTimer = null;

        function dur() {
            var d = player.video && player.video.duration;
            return (typeof d === 'number' && isFinite(d) && d > 0) ? d : 0;
        }

        function ratioAt(clientX) {
            var rect = wrap.getBoundingClientRect();
            if (!rect.width) return 0;
            var r = (clientX - rect.left) / rect.width;
            return r < 0 ? 0 : (r > 1 ? 1 : r);
        }

        function paint(r) {
            var total = dur();
            var t = total * r;
            try { player.bar.set('played', r, 'width'); } catch (e) {}
            if (player.template.ptime) player.template.ptime.innerHTML = fmtTime(t);
            var tip = player.template.playedBarTime;
            if (tip) {
                tip.style.left = Math.round(r * wrap.clientWidth - (t >= 3600 ? 25 : 20)) + 'px';
                tip.innerText = fmtTime(t);
                tip.classList.remove('hidden');
            }
        }

        function lockBar() {
            player.moveBar = true;
            if (unlockTimer) clearTimeout(unlockTimer);
            unlockTimer = setTimeout(unlockBar, 2000);
            player.video.addEventListener('seeked', unlockBar);
        }

        function unlockBar() {
            player.video.removeEventListener('seeked', unlockBar);
            if (unlockTimer) { clearTimeout(unlockTimer); unlockTimer = null; }
            player.moveBar = false;
        }

        function commit(r) {
            var total = dur();
            if (!total) return;
            var target = total * r;
            // 贴着片尾留 50ms，避免 seek 到 duration 触发 ended 又回到 0
            if (target > total - 0.05) target = Math.max(0, total - 0.05);
            lockBar();
            try { player.video.currentTime = target; } catch (e) {}
            try { player.bar.set('played', r, 'width'); } catch (e) {}
            if (player.template.ptime) player.template.ptime.innerHTML = fmtTime(target);
        }

        function pointX(e) {
            if (e.touches && e.touches.length) return e.touches[0].clientX;
            if (e.changedTouches && e.changedTouches.length) return e.changedTouches[0].clientX;
            return e.clientX;
        }

        function onDown(e) {
            var t = e.target;
            if (!t || (t !== wrap && !wrap.contains(t))) return;
            if (!dur()) return;
            e.stopPropagation();
            if (e.cancelable) e.preventDefault();
            dragging = true;
            paint(ratioAt(pointX(e)));
            document.addEventListener('mousemove', onMove, true);
            document.addEventListener('mouseup', onUp, true);
            document.addEventListener('touchmove', onMove, { capture: true, passive: false });
            document.addEventListener('touchend', onUp, true);
            document.addEventListener('touchcancel', onUp, true);
        }

        function onMove(e) {
            if (!dragging) return;
            e.stopPropagation();
            if (e.cancelable) e.preventDefault();
            paint(ratioAt(pointX(e)));
        }

        function onUp(e) {
            if (!dragging) return;
            dragging = false;
            document.removeEventListener('mousemove', onMove, true);
            document.removeEventListener('mouseup', onUp, true);
            document.removeEventListener('touchmove', onMove, { capture: true, passive: false });
            document.removeEventListener('touchend', onUp, true);
            document.removeEventListener('touchcancel', onUp, true);
            var r = ratioAt(pointX(e));
            paint(r);
            commit(r);
            var tip = player.template.playedBarTime;
            if (tip) setTimeout(function() { tip.classList.add('hidden'); }, 600);
        }

        host.addEventListener('mousedown', onDown, true);
        host.addEventListener('touchstart', onDown, { capture: true, passive: false });
    }

    async function openVideo(url, cover) {
        if (_isOpen || _isClosing) return;

        createModal();

        modal = document.getElementById('videoModal');
        modalContent = modal.querySelector('.video-modal-content');
        loadingEl = document.getElementById('videoModalLoading');
        _shown = false;

        // 重置状态
        modal.classList.remove('active', 'closing');
        modalContent.classList.remove('vm-portrait', 'vm-show');
        modalContent.style.removeProperty('--vm-aspect');
        if (loadingEl) loadingEl.classList.remove('hidden');
        if (_fallbackTimer) { clearTimeout(_fallbackTimer); _fallbackTimer = null; }

        // 销毁旧播放器
        if (dp) {
            try { dp.destroy(); } catch(e) {}
            dp = null;
        }

        // 步骤 1：遮罩淡入 + loading 显示
        modal.style.display = 'block';
        _isOpen = true;
        _loadingStartTime = Date.now();
        if (window.lgScrollLock) lgScrollLock();

        requestAnimationFrame(function() {
            modal.classList.add('active');
        });

        // 播放器已同步预加载时直接在手势调用栈内创建，移动端才能自动播放。
        if (!window.DPlayer) {
            try {
                await ensureDPlayer();
            } catch (e) {
                closeVideo();
                alert('播放器加载失败，请检查网络后重试');
                return;
            }
            if (!_isOpen) return;
        }
        dp = new DPlayer({
            autoplay: true,
            theme: "#6e8bff",
            container: document.getElementById('dplayer'),
            video: { url: url, pic: cover }
        });

        installSeekFix(dp);

        // 步骤 2：元数据就绪 → 确定方向 → 动态比例 → 面板弹入
        dp.on('loadedmetadata', function() {
            var vw = dp.video.videoWidth;
            var vh = dp.video.videoHeight;
            // 动态设置容器宽高比，精确匹配视频，消除黑块
            if (vw > 0 && vh > 0 && modalContent) {
                modalContent.style.setProperty('--vm-aspect', (vh / vw * 100).toFixed(4) + '%');
            }
            showContent(vh > vw);
        });

        // 保底 3 秒超时：按横屏强制显示
        _fallbackTimer = setTimeout(function() {
            _fallbackTimer = null;
            showContent(false);
        }, 3000);
    }

    function closeVideo() {
        if (!modal || !_isOpen || _isClosing) return;
        _isClosing = true;

        if (_fallbackTimer) { clearTimeout(_fallbackTimer); _fallbackTimer = null; }

        modal.classList.remove('active');
        modalContent.classList.remove('vm-show');
        modal.classList.add('closing');
        if (dp) dp.pause();

        setTimeout(function() {
            modal.style.display = 'none';
            modal.classList.remove('closing');
            if (window.lgScrollUnlock) lgScrollUnlock();
            if (dp) {
                try { dp.destroy(); } catch(e) {}
                dp = null;
            }
            _isOpen = false;
            _isClosing = false;
            _shown = false;
        }, 250);
    }

    function init() {
        createModal();

        document.addEventListener('click', function(e) {
            var trigger = e.target.closest('[data-video-url]');
            if (trigger) {
                e.preventDefault();
                e.stopPropagation();
                openVideo(
                    trigger.getAttribute('data-video-url'),
                    trigger.getAttribute('data-video-cover') || ''
                );
            }
            if (e.target.closest('.video-modal-close')) closeVideo();
            if (e.target.classList.contains('video-modal')) closeVideo();
        });

        document.addEventListener('keydown', function(e) {
            if (e.key === 'Escape' && _isOpen) closeVideo();
        });
    }

    window.VideoModal = { open: openVideo, close: closeVideo, init: init };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
