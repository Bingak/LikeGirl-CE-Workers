# -*- coding: utf-8 -*-
p = 'site/public/assets/js/lg-map.js'
b = open(p, 'rb').read()

# 1. hydrate: 读取 site 默认名字，用默认头像兜底
old = (
    "        .then(payload => {\r\n"
    "            const location = payload && (payload.location || (payload.data && payload.data.location));\r\n"
    "            if (!location) return;\r\n"
).encode('utf-8')
new = (
    "        .then(payload => {\r\n"
    "            const location = payload && (payload.location || (payload.data && payload.data.location));\r\n"
    "            if (!location) return;\r\n"
    "            const site = (payload && payload.site) || (payload && payload.data && payload.data.site) || {};\r\n"
    "            const defaultName = (side) => side === 'left'\r\n"
    "                ? String(site.boy || 'Bing')\r\n"
    "                : String(site.girl || 'Yoren');\r\n"
    "            const defaultAvatar = (side) => side === 'left' ? '/uploads/me_bing.jpg' : '/uploads/me_yoren.jpg';\r\n"
).encode('utf-8')
assert b.count(old) == 1, ('hydrate head', b.count(old))
b = b.replace(old, new, 1)

# 2. name/avatar 兜底
old2 = (
    "                if (nameEl) nameEl.textContent = person.name || (side === 'left' ? '\u6211' : 'TA');\r\n"
    "                if (avatarEl) {\r\n"
    "                    if (person.avatar) avatarEl.src = person.avatar;\r\n"
    "                    else { avatarEl.removeAttribute('src'); avatarEl.classList.add('avatar-empty'); }\r\n"
    "                }\r\n"
).encode('utf-8')
new2 = (
    "                if (nameEl) nameEl.textContent = person.name || defaultName(side);\r\n"
    "                if (avatarEl) {\r\n"
    "                    avatarEl.src = person.avatar || defaultAvatar(side);\r\n"
    "                    avatarEl.classList.remove('avatar-empty');\r\n"
    "                }\r\n"
).encode('utf-8')
assert b.count(old2) == 1, ('name block', b.count(old2))
b = b.replace(old2, new2, 1)

open(p, 'wb').write(b)
print('patched', len(b))

# 3. 测试断言同步
t = 'scripts/public_browser_smoke.test.js'
tb = open(t, 'rb').read()
old3 = "  assert.match(source, /if \\(nameEl\\) nameEl\\.textContent = person\\.name \\|\\| \\(side === 'left' \\? '\u6211' : 'TA'\\);/);\r\n  assert.match(source, /avatarEl\\.classList\\.add\\('avatar-empty'\\)/);".encode('utf-8')
new3 = (
    "  assert.match(source, /if \\(nameEl\\) nameEl\\.textContent = person\\.name \\|\\| defaultName\\(side\\);/);\r\n"
    "  assert.match(source, /avatarEl\\.src = person\\.avatar \\|\\| defaultAvatar\\(side\\);/);"
).encode('utf-8')
assert tb.count(old3) == 1, ('test', tb.count(old3))
tb = tb.replace(old3, new3, 1)
open(t, 'wb').write(tb)
print('test patched')
