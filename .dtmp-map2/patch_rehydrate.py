# -*- coding: utf-8 -*-
p = 'site/public/assets/js/lg-map.js'
b = open(p, 'rb').read()

old = (
    "        // \u66b4\u9732 modeData \u4f9b\u5168\u5c40 API \u4f7f\u7528\uff08\u6807\u8bb0\u5b9a\u4f4d + \u5361\u7247\u5f39\u51fa\uff09\r\n"
    "        window._lgMapModeData = modeData;\r\n"
).encode('utf-8')
new = (
    "        // \u66b4\u9732 modeData \u4f9b\u5168\u5c40 API \u4f7f\u7528\uff08\u6807\u8bb0\u5b9a\u4f4d + \u5361\u7247\u5f39\u51fa\uff09\r\n"
    "        window._lgMapModeData = modeData;\r\n"
    "\r\n"
    "        // \u5730\u56fe\u521d\u59cb\u5316\u5b8c\u6210\u540e\u518d\u5237\u65b0\u4e00\u6b21\u60c5\u4fa3\u9762\u677f\uff0c\r\n"
    "        // \u8986\u76d6\u6784\u5efa\u5feb\u7167\u91cc\u7684\u65e7\u59d3\u540d/\u5934\u50cf\uff08\u540e\u53f0\u672a\u4fee\u6539\u65f6\u7528\u9ed8\u8ba4\u503c\uff09\u3002\r\n"
    "        hydrateLoversWeather();\r\n"
).encode('utf-8')
assert b.count(old) == 1, ('init end', b.count(old))
b = b.replace(old, new, 1)
open(p, 'wb').write(b)
print('patched', len(b))
