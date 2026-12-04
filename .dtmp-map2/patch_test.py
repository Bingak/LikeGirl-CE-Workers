# -*- coding: utf-8 -*-
p = 'scripts/public_browser_smoke.test.js'
b = open(p, 'rb').read()

old = "  assert.match(source, /applyLoverWeather\\(lover1, 'left'\\);/);\r\n  assert.match(source, /applyLoverWeather\\(lover2, 'right'\\);/);".encode('utf-8')
new = (
    "  // \u53ea\u914d\u4e86\u4e00\u4e2a\u4eba\u7684\u5750\u6807\u65f6\u4e5f\u8981\u6709\u5929\u6c14\uff1a\u9762\u677f\u6570\u636e\u6765\u81ea\u5b9e\u65f6 site-content\uff0c\u4e0d\u4f9d\u8d56\u201c\u4e24\u4e2a\u4eba\u90fd\u6709\u5750\u6807\u201d\u3002\r\n"
    "  assert.match(source, /const hydrateLoversWeather = \\(\\) => \\{/);\r\n"
    "  assert.match(source, /fetch\\(new URL\\(base \\+ 'api\\/site-content'/);\r\n"
    "  assert.match(source, /hydrateLoversWeather\\(\\);/);\r\n"
    "  assert.match(source, /if \\(nameEl && person\\.name\\) nameEl\\.textContent = person\\.name;/);"
).encode('utf-8')

assert b.count(old) == 1, b.count(old)
b = b.replace(old, new, 1)
open(p, 'wb').write(b)
print('patched map test for hydration')
