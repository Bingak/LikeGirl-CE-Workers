from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parent.parent
FOLDERS = ("Love/XiangCe", "Love/QingDan", "Love/DianDi")


class MediaUploadContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.script = (ROOT / "deploy/admin-ui/media-upload.js").read_text(encoding="utf-8")
        cls.html = (ROOT / "deploy/admin-ui/index.html").read_text(encoding="utf-8")

    def test_admin_loads_isolated_media_upload_module(self):
        self.assertIn('<script src="/admin/media-upload.js" defer></script>', self.html)

    def test_exact_folders_are_routed_automatically_by_section(self):
        self.assertIn("albums: 'Love/XiangCe', photos: 'Love/XiangCe'", self.script)
        self.assertIn("articles: 'Love/QingDan'", self.script)
        self.assertIn("moments: 'Love/DianDi'", self.script)
        self.assertNotIn("media-folder-select", self.script)
        for folder in FOLDERS:
            self.assertIn(folder, self.script)

    def test_upload_uses_section_path_without_manual_folder_choice(self):
        self.assertIn("try { path = JSON.parse((row && row.dataset.path) || input.dataset.path || input.dataset.mediaPath || '[]'); }", self.script)
        self.assertIn("return folders[path[0]] || 'Love/XiangCe';", self.script)
        self.assertIn("form.append('folder', folderFor(input, replaceTarget))", self.script)
        self.assertNotIn("将自动上传至 ", self.script)

    def test_image_webp_compression_and_quality_control(self):
        self.assertIn("canvas.toBlob", self.script)
        self.assertIn("'image/webp'", self.script)
        self.assertIn("range.type = 'range'", self.script)
        self.assertIn("imageAsWebp(file, quality)", self.script)

    def test_video_is_compressed_in_the_browser_with_media_recorder(self):
        self.assertIn("new mediaRecorder(stream", self.script)
        self.assertIn("chooseVideoMimeType(mediaRecorder)", self.script)
        self.assertIn("videoBitsPerSecond: videoBitrate(quality)", self.script)
        self.assertIn("captureStream()", self.script)
        self.assertIn("compressVideo(file, quality", self.script)
        # The original file is still the fallback, but never the silent default.
        self.assertIn("已改为上传原视频", self.script)
        self.assertNotIn("视频不会在浏览器中转码", self.script)

    def test_compressed_video_keeps_its_audio_track(self):
        # A muted/zero-volume element also silences the WebAudio graph, which used
        # to produce compressed videos without sound.
        self.assertIn("video.volume = 1;", self.script)
        self.assertNotIn("video.volume = 0;", self.script)
        self.assertIn("var nativeAudio = capture.getAudioTracks();", self.script)
        self.assertIn("if (!capturedAudio)", self.script)
        self.assertIn("nativeAudio.forEach(function (track) { tracks.push(track); });", self.script)
        self.assertIn("audioContext.resume()", self.script)

    def test_autoplay_block_retries_muted_instead_of_skipping_compression(self):
        self.assertIn("video.muted = true;", self.script)
        self.assertIn("var retry = video.play();", self.script)

    def test_quality_control_is_styled_for_mobile_and_desktop(self):
        self.assertIn(".media-upload-card", self.script)
        self.assertIn(".media-upload-quality", self.script)
        self.assertIn("@media(max-width:600px)", self.script)
        self.assertIn("var(--accent", self.script)

    def test_batch_upload_uses_mime_or_extension_and_album_manager_owns_upload_ui(self):
        batch = (ROOT / "deploy/admin-ui/batch-upload.js").read_text(encoding="utf-8")
        manager = (ROOT / "deploy/admin-ui/album-manager.js").read_text(encoding="utf-8")
        app = (ROOT / "deploy/admin-ui/app.js").read_text(encoding="utf-8")
        self.assertIn("function mediaKind(file)", batch)
        self.assertIn("return file.size >= 1 && file.size <= MAX_BYTES && !!mediaKind(file);", batch)
        self.assertIn("if (mediaKind(file) === 'video'", batch)
        self.assertIn("defaultAlbum: albumCode(album)", manager)
        self.assertIn("row.id = id++; all.push(row)", manager)
        self.assertNotIn("['photos', '照片',", app)
        self.assertIn("if (key === 'photos') return;", app)
        self.assertIn("rootDefaults", app)  # photos array contract remains in canonical content schema
        self.assertIn("photos:[]", app)

    def test_batch_upload_keeps_two_workers_and_reports_success_and_failures(self):
        batch = (ROOT / "deploy/admin-ui/batch-upload.js").read_text(encoding="utf-8")
        self.assertIn("Promise.all(Array.from({ length: workerCount }, worker))", batch)
        self.assertIn("var workerCount = Math.min(Number(concurrencyValue) || 2, files.length)", batch)
        self.assertIn("retryButton.addEventListener('click', function () { startUpload(true); })", batch)
        self.assertIn("session.failedFiles.push(file)", batch)
        self.assertIn("uploadSessions[sessionId]", batch)
        self.assertNotIn("addedKeys", batch)  # distinct uploads may legitimately return the same URL
        self.assertIn("options.onAdded(added)", batch)
        self.assertIn("options.setDirty(true)", batch)
        self.assertIn("panel.addEventListener('change'", batch)
        self.assertIn("panel.addEventListener('input'", batch)
        self.assertIn("el('div', 'batch-upload__field batch-upload__field--files')", batch)
        self.assertIn("session.files = Array.prototype.slice.call(picker.files || [])", batch)
        self.assertIn("别忘了点右上角「保存更改」", batch)
        self.assertIn("failures.push(file.name + '：' + message)", batch)

    def test_album_batch_upload_panel_survives_photo_filter_renders(self):
        manager = (ROOT / "deploy/admin-ui/album-manager.js").read_text(encoding="utf-8")
        self.assertIn("var uploadHosts = Object.create(null)", manager)
        self.assertIn("uploadHosts[code] = uploadHost", manager)
        self.assertIn("sessionId: 'album:' + albumCode(album)", manager)
        self.assertIn("onChange: function () { renderAllPhotos(albums(), photos()); }", manager)
        self.assertIn("if (!filterDropdown) nativeFilter.addEventListener('change', function () { renderAllPhotos(albums(), photos()); })", manager)
        self.assertIn("window.setTimeout(function () { renderAllPhotos(albums(), photos()); }, 200)", manager)
        self.assertIn("onChange: function () { renderAllPhotos", manager)
        self.assertIn("onAdded: function (rows)", manager)

    def test_upload_progress_and_thumbnail_previews(self):
        self.assertIn("xhr.upload.onprogress", self.script)
        self.assertIn("media-upload-thumbnail", self.script)
        self.assertIn("setRangeText(markup", self.script)
        self.assertIn("data-phase", self.script)


    def test_every_upload_converts_images_to_webp_with_jpg_fallback(self):
        # 全站上传入口共用 imageAsWebp：能编码 WebP 就转 WebP，否则回退 JPG。
        self.assertIn("var CONVERTIBLE_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/bmp', 'image/avif', 'image/tiff', 'image/x-icon', 'image/vnd.microsoft.icon'];", self.script)
        self.assertIn("var TARGET_IMAGE_TYPES = ['image/webp', 'image/jpeg', 'image/png'];", self.script)
        self.assertIn("var ANIMATED_IMAGE_TYPES = ['image/gif'];", self.script)
        self.assertIn("detectWebpSupport()", self.script)
        self.assertIn("var target = canWebp ? 'image/webp' : 'image/jpeg';", self.script)
        self.assertIn("var extension = canWebp ? '.webp' : '.jpg';", self.script)
        self.assertIn("context.fillStyle = '#ffffff';", self.script)
        # 动图与 SVG 保留原文件，避免把动画压成静态图。
        self.assertIn("if (type === 'image/svg+xml' || ANIMATED_IMAGE_TYPES.indexOf(type) >= 0) return resolve(file);", self.script)
        # 统一导出给相册/批量上传复用。
        self.assertIn("convertImage: convertImage", self.script)


if __name__ == "__main__":
    unittest.main()
