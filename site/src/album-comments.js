/* Album detail comments: the same message-board card language used by the article
   view, mounted into every album-detail page. Load after lg-engagement.js. */
(function (window, document) {
    'use strict';
    if (window.LGAlbumComments) return;

    var OWO_BASE = '/OwO';
    var SHORTCODE_RE = /:{1,2}\[?@?\(([^)]{1,40})\)\]?/g;
    var owoMap = null;
    var owoLoading = null;
    var GROUPS = ['三小只', '抖音', '酷安', 'QQ', '泡泡', '阿鲁'];

    function text(value) { return value == null ? '' : String(value); }

    function escapeHtml(value) {
        return text(value).replace(/[&<>"']/g, function (ch) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
        });
    }

    function safeUrl(value) {
        var url = text(value).trim();
        if (!url) return '';
        if (/^(?:https?:)?\/\//i.test(url) || url.charAt(0) === '/' || url.indexOf('data:image/') === 0) return url;
        return '';
    }

    function qqAvatar(qq) {
        var digits = text(qq).replace(/\D/g, '');
        return /^\d{5,12}$/.test(digits) ? 'https://q1.qlogo.cn/g?b=qq&nk=' + digits + '&s=100' : '';
    }

    function defaultAvatar() {
        var cfg = window.LG_CONFIG || {};
        return safeUrl(cfg.maleAvatar || cfg.femaleAvatar) || '/uploads/me_bing.jpg';
    }

    function loadOwo() {
        if (owoMap) return Promise.resolve(owoMap);
        if (owoLoading) return owoLoading;
        owoLoading = fetch(OWO_BASE + '/emoji.json', { credentials: 'same-origin' })
            .then(function (response) { return response.ok ? response.json() : null; })
            .then(function (data) {
                if (!data) return null;
                var map = {};
                Object.keys(data).forEach(function (group) {
                    var container = data[group] && data[group].container;
                    if (!Array.isArray(container)) return;
                    container.forEach(function (item) {
                        var code = text(item.data || item.text).trim();
                        if (code && item.icon) map[code] = OWO_BASE + '/images/' + item.icon;
                    });
                });
                owoMap = map;
                return map;
            })
            .catch(function () { return null; });
        return owoLoading;
    }

    function renderRichText(plain) {
        var html = escapeHtml(plain);
        if (!owoMap) return html;
        return html.replace(SHORTCODE_RE, function (match, name) {
            var code = text(match).trim();
            var src = owoMap[code] || owoMap[':@(' + name + ')'] || owoMap['::(' + name + ')'];
            return src ? '<img class="lg-album-comment__emoji" src="' + escapeHtml(src) + '" alt="' + escapeHtml(name) + '" loading="lazy">' : match;
        });
    }

    function relativeTime(value) {
        var raw = value;
        if (raw == null || raw === '') return '';
        var ms = null;
        if (typeof raw === 'number') ms = raw < 1e11 ? raw * 1000 : raw;
        else {
            var str = text(raw).trim();
            if (/^\d{9,13}$/.test(str)) { ms = Number(str); if (ms < 1e11) ms *= 1000; }
            else {
                var parsed = Date.parse(str.replace(' ', 'T'));
                if (!isNaN(parsed)) ms = parsed;
            }
        }
        if (!ms) return text(raw);
        var diff = Date.now() - ms;
        if (diff < 0) return '刚刚';
        var minute = 60000, hour = 3600000, day = 86400000;
        if (diff < minute) return '刚刚';
        if (diff < hour) return Math.floor(diff / minute) + ' 分钟前';
        if (diff < day) return Math.floor(diff / hour) + ' 小时前';
        if (diff < day * 30) return Math.floor(diff / day) + ' 天前';
        var date = new Date(ms);
        var pad = function (n) { return n < 10 ? '0' + n : '' + n; };
        return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
    }

    function el(tag, className, content) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (content != null) node.textContent = content;
        return node;
    }

    function albumId() {
        var meta = document.querySelector('#lg-view-meta[data-view-target="album"]');
        if (meta && meta.getAttribute('data-view-id')) return meta.getAttribute('data-view-id');
        var grid = document.querySelector('#imglist-grid[data-code]');
        if (grid) return grid.getAttribute('data-code');
        var page = document.querySelector('[data-view-target="album"]');
        return page ? (page.getAttribute('data-view-id') || '') : '';
    }

    function commentCard(row) {
        var card = el('article', 'lg-album-comment');
        var avatar = document.createElement('img');
        avatar.className = 'lg-album-comment__avatar';
        avatar.alt = text(row && (row.name || '访客')) || '访客';
        avatar.loading = 'lazy';
        avatar.src = safeUrl(row && row.avatar) || qqAvatar(row && row.qq) || defaultAvatar();
        avatar.addEventListener('error', function () { avatar.src = defaultAvatar(); }, { once: true });
        card.appendChild(avatar);

        var main = el('div', 'lg-album-comment__main');
        var head = el('div', 'lg-album-comment__head');
        head.appendChild(el('span', 'lg-album-comment__name', text(row && (row.name || '匿名')) || '匿名'));
        head.appendChild(el('span', 'lg-album-comment__time', relativeTime(row && (row.created_at || row.time || row.timestamp))));
        main.appendChild(head);

        var body = el('div', 'lg-album-comment__text');
        body.innerHTML = renderRichText(row && (row.text || row.content));
        main.appendChild(body);
        card.appendChild(main);
        return card;
    }

    function mountEmojiPanel(panel, textarea) {
        if (!panel || panel.dataset.ready === '1') return;
        panel.dataset.ready = '1';
        loadOwo().then(function (data) {
            if (!data) return;
            panel.innerHTML = '';
            var tabs = el('div', 'lg-album-comments__emoji-tabs');
            var grid = el('div', 'lg-album-comments__emoji-grid');
            var selected = GROUPS.filter(function (key) { return data[key]; });
            Object.keys(data).forEach(function (key) { if (selected.indexOf(key) < 0) selected.push(key); });

            function insert(code) {
                var start = textarea.selectionStart || 0;
                var end = textarea.selectionEnd || 0;
                var value = textarea.value;
                textarea.value = value.slice(0, start) + code + value.slice(end);
                textarea.selectionStart = textarea.selectionEnd = start + code.length;
                textarea.dispatchEvent(new Event('input', { bubbles: true }));
                textarea.focus();
            }

            function paint(name) {
                tabs.querySelectorAll('button').forEach(function (button) {
                    button.classList.toggle('is-active', button.dataset.group === name);
                });
                grid.innerHTML = '';
                var container = (data[name] && data[name].container) || [];
                container.forEach(function (item) {
                    var code = text(item.data || item.text).trim();
                    if (!code || !item.icon) return;
                    var button = document.createElement('button');
                    button.type = 'button';
                    button.className = 'lg-album-comments__emoji-item';
                    button.title = code;
                    var image = document.createElement('img');
                    image.src = OWO_BASE + '/images/' + item.icon;
                    image.alt = code;
                    image.loading = 'lazy';
                    button.appendChild(image);
                    button.addEventListener('click', function () { insert(code); });
                    grid.appendChild(button);
                });
            }

            selected.forEach(function (name, index) {
                var button = document.createElement('button');
                button.type = 'button';
                button.dataset.group = name;
                button.textContent = name;
                button.addEventListener('click', function () { paint(name); });
                if (index === 0) button.classList.add('is-active');
                tabs.appendChild(button);
            });
            panel.appendChild(tabs);
            panel.appendChild(grid);
            if (selected.length) paint(selected[0]);
        });
    }

    function build() {
        var grid = document.querySelector('#imglist-grid[data-code]');
        if (!grid || document.querySelector('.lg-album-comments')) return null;
        var id = albumId();
        if (!id) return null;

        var section = el('section', 'lg-album-comments');
        section.dataset.targetId = id;
        var head = el('div', 'lg-album-comments__head');
        head.appendChild(el('h2', 'lg-album-comments__title', '相册留言'));
        var count = el('span', 'lg-album-comments__count', '0 条');
        head.appendChild(count);
        section.appendChild(head);

        var list = el('div', 'lg-album-comments__list');
        section.appendChild(list);

        var composer = el('div', 'lg-album-comments__composer');
        var tools = el('div', 'lg-album-comments__tools');
        var emojiToggle = document.createElement('button');
        emojiToggle.type = 'button';
        emojiToggle.className = 'lg-album-comments__emoji-toggle';
        emojiToggle.setAttribute('aria-expanded', 'false');
        emojiToggle.title = '插入表情';
        emojiToggle.textContent = '😊 表情';
        tools.appendChild(emojiToggle);
        composer.appendChild(tools);

        var panel = el('div', 'lg-album-comments__emoji-panel');
        panel.hidden = true;
        composer.appendChild(panel);

        var input = document.createElement('textarea');
        input.className = 'lg-album-comments__input';
        input.rows = 3;
        input.maxLength = 500;
        input.placeholder = '写下想说的话，支持表情…';
        composer.appendChild(input);

        var bottom = el('div', 'lg-album-comments__bottom');
        var nameInput = document.createElement('input');
        nameInput.className = 'lg-album-comments__name';
        nameInput.maxLength = 40;
        nameInput.placeholder = '昵称（可选）';
        bottom.appendChild(nameInput);
        var submit = el('button', 'lg-album-comments__submit', '发表留言');
        submit.type = 'button';
        bottom.appendChild(submit);
        composer.appendChild(bottom);

        var status = el('p', 'lg-album-comments__status', '');
        status.setAttribute('aria-live', 'polite');
        composer.appendChild(status);
        section.appendChild(composer);

        var anchor = document.querySelector('.lgnewui-new-photo') || grid.parentNode;
        if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(section, anchor.nextSibling);
        else document.body.appendChild(section);

        emojiToggle.addEventListener('click', function () {
            panel.hidden = !panel.hidden;
            emojiToggle.setAttribute('aria-expanded', panel.hidden ? 'false' : 'true');
            if (!panel.hidden) mountEmojiPanel(panel, input);
        });

        submit.addEventListener('click', function () {
            var value = text(input.value).trim();
            if (!value) { status.textContent = '说点什么再发表吧。'; return; }
            var client = window.LGEngagement;
            if (!client || !client.comment) { status.textContent = '留言功能暂不可用。'; return; }
            submit.disabled = true;
            status.textContent = '正在发表…';
            client.comment('album', id, value, text(nameInput.value).trim())
                .then(function () {
                    input.value = '';
                    status.textContent = '留言成功，审核后展示。';
                    load();
                })
                .catch(function () { status.textContent = '留言失败，请稍后重试。'; })
                .finally(function () { submit.disabled = false; });
        });

        loadOwo().then(function () { if (!panel.hidden) mountEmojiPanel(panel, input); });
        return { list: list, count: count, status: status };
    }

    var parts = null;

    function load() {
        var client = window.LGEngagement;
        var id = albumId();
        if (!client || !client.comments || !parts || !id) return;
        var list = parts.list;
        list.innerHTML = '';
        for (var i = 0; i < 2; i++) list.appendChild(el('div', 'lg-album-comment lg-album-comment--skeleton'));
        client.comments('album', id, 50).then(function (result) {
            var rows = (result && (result.comments || result.data)) || [];
            list.innerHTML = '';
            if (!rows.length) {
                list.appendChild(el('p', 'lg-album-comments__empty', '还没有留言，来坐第一张沙发吧。'));
            } else {
                rows.forEach(function (row) { list.appendChild(commentCard(row)); });
            }
            return loadOwo().then(function () {
                list.querySelectorAll('.lg-album-comment__text').forEach(function (node, index) {
                    var row = rows[index];
                    if (row) node.innerHTML = renderRichText(row.text || row.content);
                });
            });
        }).catch(function () {
            list.innerHTML = '';
            list.appendChild(el('p', 'lg-album-comments__empty', '留言加载失败，请稍后重试。'));
        });
    }

    function start() {
        if (!document.querySelector('#imglist-grid[data-code]')) return;
        parts = build();
        load();
    }

    window.LGAlbumComments = { start: start, refresh: load };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
    document.addEventListener('pjax:end', function () { setTimeout(start, 0); });
})(window, document);
