# -*- coding: utf-8 -*-
p = 'site/public/Style/css/lg-map.css'
b = open(p, 'rb').read()

anchor = (
    "    transition: all 0.3s ease;\r\n"
    "    box-sizing: border-box;\r\n"
    "}\r\n"
).encode('utf-8')

addition = (
    "    transition: all 0.3s ease;\r\n"
    "    box-sizing: border-box;\r\n"
    "}\r\n"
    "\r\n"
    "/* \u5bf9\u65b9\u8fd8\u6ca1\u4e0a\u4f20\u5934\u50cf\u65f6\u7684\u5360\u4f4d\u5e95\u8272\uff0c\u907f\u514d\u51fa\u73b0\u7834\u56fe */\r\n"
    ".lg-map .avatar-img.avatar-empty {\r\n"
    "    background: linear-gradient(135deg, #efe3dc, #e2e8f0);\r\n"
    "    border-color: rgba(255, 255, 255, 0.16);\r\n"
    "}\r\n"
).encode('utf-8')

assert b.count(anchor) >= 1, b.count(anchor)
b = b.replace(anchor, addition, 1)
open(p, 'wb').write(b)
print('css patched', len(b))
