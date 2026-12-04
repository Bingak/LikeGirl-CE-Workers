# -*- coding: utf-8 -*-
import io

p = 'site/public/assets/js/lg-map.js'
b = open(p, 'rb').read()

old = (
    "                if (nameEl && person.name) nameEl.textContent = person.name;\r\n"
    "                if (avatarEl && person.avatar) avatarEl.src = person.avatar;\r\n"
    "                if (person.coords || person.city || person.label) applyLoverWeather(person, side);\r\n"
).encode('utf-8')

new = (
    "                // \u65e0\u8bba\u5bf9\u65b9\u662f\u5426\u586b\u5199\u4e86\u8d44\u6599\u90fd\u8981\u5237\u65b0\u59d3\u540d/\u5934\u50cf\uff0c\r\n"
    "                // \u5426\u5219\u4f1a\u4e00\u76f4\u6cbf\u7528\u6784\u5efa\u5feb\u7167\u91cc\u7684\u540d\u5b57\uff08\u4f8b\u5982\u4e24\u4fa7\u90fd\u663e\u793a Bing\uff09\u3002\r\n"
    "                if (nameEl) nameEl.textContent = person.name || (side === 'left' ? '\u6211' : 'TA');\r\n"
    "                if (avatarEl) {\r\n"
    "                    if (person.avatar) avatarEl.src = person.avatar;\r\n"
    "                    else { avatarEl.removeAttribute('src'); avatarEl.classList.add('avatar-empty'); }\r\n"
    "                }\r\n"
    "                if (person.coords || person.city || person.label) {\r\n"
    "                    applyLoverWeather(person, side);\r\n"
    "                } else {\r\n"
    "                    const locEl = document.getElementById('lover-' + side + '-location');\r\n"
    "                    const iconEl = document.getElementById('lover-' + side + '-weather-icon');\r\n"
    "                    if (iconEl) iconEl.className = '';\r\n"
    "                    if (locEl) locEl.textContent = '\u8fd8\u6ca1\u586b\u5199\u4f4d\u7f6e';\r\n"
    "                }\r\n"
).encode('utf-8')

assert b.count(old) == 1, ('name block', b.count(old))
b = b.replace(old, new, 1)

old_fb = "            if (labelEl) labelEl.textContent = lover.label || lover.city || '';\r\n".encode('utf-8')
new_fb = "            if (labelEl) labelEl.textContent = lover.label || lover.city || '\u4f4d\u7f6e\u5f85\u8865\u5145';\r\n".encode('utf-8')
assert b.count(old_fb) == 1, ('fallback', b.count(old_fb))
b = b.replace(old_fb, new_fb, 1)

open(p, 'wb').write(b)
print('lg-map.js patched', len(b))
