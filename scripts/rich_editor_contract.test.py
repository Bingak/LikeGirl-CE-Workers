from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[1]
CLIENT = (ROOT / 'deploy/admin-ui/rich-editor.js').read_text(encoding='utf-8')
SERVER = (ROOT / 'deploy/worker/article-pages.js').read_text(encoding='utf-8')
HTML = (ROOT / 'deploy/admin-ui/index.html').read_text(encoding='utf-8')
APP = (ROOT / 'deploy/admin-ui/app.js').read_text(encoding='utf-8')
UPLOAD = (ROOT / 'deploy/admin-ui/media-upload.js').read_text(encoding='utf-8')


def set_values(source, declaration):
    match = re.search(declaration + r"\\s*=\\s*new Set\\(\\[([^]]*)\\]\\)", source)
    if not match:
        return set()
    return set(re.findall(r"['\"]([^'\"]+)['\"]", match.group(1)))


class RichEditorContractTests(unittest.TestCase):
    def test_editor_is_loaded_and_keeps_form_schema_textarea(self):
        self.assertIn('/admin/rich-editor.js', HTML)
        self.assertIn('/admin/rich-editor.css', HTML)
        self.assertIn("textarea.rich-editor", CLIENT)
        self.assertIn("textarea.value = serialize(canvas)", CLIENT)
        self.assertIn("textarea.dispatchEvent(new Event('input', { bubbles: true }))", CLIENT)
        self.assertIn("setAttribute('contenteditable', 'true')", CLIENT)

    def test_client_does_not_trust_persisted_html_as_markup(self):
        self.assertIn("new DOMParser().parseFromString(String(html || ''), 'text/html')", CLIENT)
        self.assertIn("document.createElement(tag.toLowerCase())", CLIENT)
        self.assertNotRegex(CLIENT, r"canvas\\.innerHTML\\s*=")
        self.assertIn("sanitize(textarea.value)", CLIENT)
        self.assertIn("sanitize(canvas.innerHTML)", CLIENT)

    def test_client_html_allowlist_is_no_broader_than_worker(self):
        client_tags = set(re.findall(r"'([A-Z]+)'", CLIENT.split('var TAGS = new Set([', 1)[1].split(']);', 1)[0]))
        server_tags = set(re.findall(r"\"([a-z]+)\"", SERVER.split('const TAGS = new Set([', 1)[1].split(']);', 1)[0]))
        self.assertLessEqual(client_tags, {tag.upper() for tag in server_tags})
        self.assertIn('sanitizeArticleHtml(article.bodyHtml)', SERVER)

    def test_link_uses_custom_modal_with_display_text(self):
        self.assertIn("window.LGModal.prompt({", CLIENT)
        self.assertIn("name: 'text', label: '显示文字（说明）'", CLIENT)
        self.assertIn("name: 'href', label: '链接地址'", CLIENT)
        self.assertIn('href = safeUrl(values.href, false)', CLIENT)
        self.assertIn("anchor.setAttribute('href', href)", CLIENT)
        self.assertIn("anchor.setAttribute('target', '_blank')", CLIENT)
        self.assertIn("anchor.setAttribute('rel', 'noopener noreferrer')", CLIENT)
        self.assertIn("anchor.setAttribute('class', 'lg-content-link')", CLIENT)
        self.assertNotIn("window.prompt('请输入链接地址", CLIENT)
        self.assertIn("window.LGModal.prompt({", APP)
        self.assertNotIn("window.prompt('请输入链接地址')", APP)
        self.assertIn('/admin/lg-modal.js', HTML)

    def test_image_toolbar_preserves_textarea_range_and_picker_is_always_available(self):
        self.assertIn("toolbar.addEventListener('mousedown'", APP)
        self.assertIn('row._savedRange = { start: input.selectionStart, end: input.selectionEnd }', APP)
        self.assertIn('bodyPicker.click()', APP)
        self.assertNotIn('pickerShell.hidden = false', APP)
        self.assertIn('row._savedRange', UPLOAD)
        self.assertIn('replaceTarget.setRangeText(markup, start, end, \'end\')', UPLOAD)

    def test_visual_editor_receives_uploaded_media_at_saved_selection(self):
        self.assertIn("textarea.addEventListener('admin:insert-media'", CLIENT)
        self.assertIn('insertFragment(fragment, focusRange())', CLIENT)
        self.assertIn('range.insertNode(fragment)', CLIENT)
        self.assertIn("new CustomEvent('admin:insert-media', { cancelable: true, detail: result })", UPLOAD)

    def test_snapshot_undo_redo_and_confirmed_clear(self):
        self.assertIn('var history = [serialize(canvas)], historyIndex = 0, historyLimit = 100', CLIENT)
        self.assertIn('function undo() { return restoreSnapshot(historyIndex - 1); }', CLIENT)
        self.assertIn('function redo() { return restoreSnapshot(historyIndex + 1); }', CLIENT)
        self.assertIn("if (command === 'undo') return undo();", CLIENT)
        self.assertIn("if (command === 'redo') return redo();", CLIENT)
        self.assertIn("window.LGModal.confirm('确认清空正文？此操作可通过撤销恢复。')", CLIENT)
        self.assertIn("['清空', 'clear']", (ROOT / 'deploy/admin-ui/app.js').read_text(encoding='utf-8'))
        self.assertIn("if (key === 'y' || (key === 'z' && event.shiftKey)) redo();", CLIENT)
        self.assertIn('textarea.value = serialize(canvas);', CLIENT)


if __name__ == '__main__':
    unittest.main()
