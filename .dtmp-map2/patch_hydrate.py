# -*- coding: utf-8 -*-
p = 'site/public/assets/js/lg-map.js'
b = open(p, 'rb').read()

# 1) 在 applyLoverWeather 之后追加 hydrateLoversWeather
anchor = "const addLoversMarkers = (map, lovers) => {".encode('utf-8')
assert b.count(anchor) == 1

hydrate = (
    "// \u70b9\u5f00\u5730\u56fe\u540e\u76f4\u63a5\u6309\u5b9e\u65f6\u5185\u5bb9\u5237\u65b0\u60c5\u4fa3\u9762\u677f\uff1a\u59d3\u540d\u3001\u5934\u50cf\u4e0e\u5929\u6c14\u3002\r\n"
    "// \u4e0d\u4f9d\u8d56\u201c\u4e24\u4e2a\u4eba\u90fd\u914d\u4e86\u5750\u6807\u201d\u624d\u6e32\u67d3\u6807\u8bb0\u7684\u524d\u63d0\uff0c\u907f\u514d\u53ea\u6709\u4e00\u4eba\u65f6\u9762\u677f\u53ea\u5269\u5730\u70b9\u6ca1\u6709\u5929\u6c14\u3002\r\n"
    "const hydrateLoversWeather = () => {\r\n"
    "    const base = (window.LG_CONFIG && window.LG_CONFIG.siteBase) || '';\r\n"
    "    fetch(new URL(base + 'api/site-content', window.location.origin).toString(), { headers: { Accept: 'application/json' } })\r\n"
    "        .then(r => r.ok ? r.json() : null)\r\n"
    "        .then(payload => {\r\n"
    "            const location = payload && (payload.location || (payload.data && payload.data.location));\r\n"
    "            if (!location) return;\r\n"
    "            [['boy', 'left'], ['girl', 'right']].forEach(([personKey, side]) => {\r\n"
    "                const person = location[personKey] || {};\r\n"
    "                const nameEl = document.getElementById('lover-' + side + '-name');\r\n"
    "                const avatarEl = document.getElementById('lover-' + side + '-avatar');\r\n"
    "                if (nameEl && person.name) nameEl.textContent = person.name;\r\n"
    "                if (avatarEl && person.avatar) avatarEl.src = person.avatar;\r\n"
    "                if (person.coords || person.city || person.label) applyLoverWeather(person, side);\r\n"
    "            });\r\n"
    "        })\r\n"
    "        .catch(() => {});\r\n"
    "};\r\n"
    "\r\n"
).encode('utf-8')
b = b.replace(anchor, hydrate + anchor, 1)

# 2) initializeApp 数据就绪后调用一次
ready = "                mapDebugWarn('\u5730\u56fe\u6570\u636e\u9884\u52a0\u8f7d\u5931\u8d25\uff0c\u4f7f\u7528\u9ed8\u8ba4\u7a7a\u6570\u636e:', e);\r\n            }\r\n        }\r\n".encode('utf-8')
assert b.count(ready) == 1
b = b.replace(ready, ready + "        hydrateLoversWeather();\r\n".encode('utf-8'), 1)

# 3) 去掉 addLoversMarkers 内重复的两次天气请求
dup = (
    "        // \u9876\u90e8\u5929\u6c14\uff1a\u8d70\u7ad9\u70b9\u5929\u6c14\u63a5\u53e3\uff08\u4e0e\u9996\u9875\u5929\u6c14\u5361\u7247\u540c\u6e90\uff09\uff0c\u5931\u8d25\u65f6\u53ea\u663e\u793a\u5b9a\u4f4d\u6587\u6848\u3002\r\n"
    "        applyLoverWeather(lover1, 'left');\r\n"
    "        applyLoverWeather(lover2, 'right');\r\n"
    "\r\n"
).encode('utf-8')
assert b.count(dup) == 1, b.count(dup)
b = b.replace(dup, b"", 1)

open(p, 'wb').write(b)
print('patched hydrate')
