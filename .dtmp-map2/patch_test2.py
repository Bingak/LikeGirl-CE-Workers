# -*- coding: utf-8 -*-
p = 'scripts/public_browser_smoke.test.js'
b = open(p, 'rb').read()

old = "  assert.match(source, /if \\(nameEl && person\\.name\\) nameEl\\.textContent = person\\.name;/);".encode('utf-8')
new = (
    "  assert.match(source, /if \\(nameEl\\) nameEl\\.textContent = person\\.name \\|\\| \\(side === 'left' \\? '\u6211' : 'TA'\\);/);\r\n"
    "  assert.match(source, /avatarEl\\.classList\\.add\\('avatar-empty'\\)/);\r\n"
    "  assert.match(source, /locEl\\.textContent = '\u8fd8\u6ca1\u586b\u5199\u4f4d\u7f6e';/);"
).encode('utf-8')

assert b.count(old) == 1, b.count(old)
b = b.replace(old, new, 1)
open(p, 'wb').write(b)
print('test patched')
