package com.jiawei.qinben3d;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Locale;

/**
 * Offline Android host for the standalone 植物亲本画报 page.
 *
 * <p>The parent-canvas composer, the leaf relief preview and the Live Photo
 * exporter (a Motion Photo JPEG containing H.264 video) all run in the local
 * WebView. This activity adds only the native pieces: the system image picker,
 * an interruptible export stream, MediaStore image insertion, a share-sheet
 * handoff, edge-to-edge insets and a back-button guard for unsaved work.</p>
 */
public final class MainActivity extends Activity {
    private static final String TAG = "Qinben3D";
    private static final String HOME_URL = "file:///android_asset/www/index.html";
    private static final String HOME_ASSET_PATH = "/android_asset/www/index.html";
    private static final String ASSET_PREFIX = "/android_asset/www/";
    private static final int REQUEST_PICK_IMAGES = 7201;
    private static final int PAPER_COLOR = 0xFFF2EEE8;
    private static final String ALBUM_DIR = "亲本画报3D";
    private static final String POSTER_ALBUM_DIR = "亲本画报";

    private WebView webView;
    private FrameLayout root;
    private ValueCallback<Uri[]> pendingFileCallback;
    private NativeBridge nativeBridge;
    private UpdateManager updateManager;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        boolean debuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(debuggable);

        root = new FrameLayout(this);
        root.setBackgroundColor(PAPER_COLOR);

        webView = new WebView(this);
        webView.setBackgroundColor(PAPER_COLOR);
        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);

        configureWindow();
        configureWebView();
        updateManager = new UpdateManager(this, webView);
        webView.clearCache(true);
        webView.loadUrl(HOME_URL);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (updateManager != null) updateManager.onResume();
    }

    @Override
    protected void onPause() {
        if (updateManager != null) updateManager.onPause();
        super.onPause();
    }

    private String currentAppVersionLabel() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            return String.valueOf(info.versionName) + "|" + info.getLongVersionCode();
        } catch (Exception error) {
            Log.e(TAG, "Could not read installed app version", error);
            return "";
        }
    }

    private void configureWindow() {
        Window window = getWindow();
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            // Target 35+ is edge-to-edge by default. Pad the host view for the
            // status bar, cutout, gesture bar and IME instead of hiding content.
            window.setDecorFitsSystemWindows(false);
            window.setStatusBarColor(Color.TRANSPARENT);
            window.setNavigationBarColor(Color.TRANSPARENT);

            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                int lightBars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(lightBars, lightBars);
            }

            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets bars = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets ime = insets.getInsets(WindowInsets.Type.ime());
                view.setPadding(
                        bars.left,
                        bars.top,
                        bars.right,
                        Math.max(bars.bottom, ime.bottom));
                return WindowInsets.CONSUMED;
            });
            root.requestApplyInsets();
        } else {
            window.setStatusBarColor(PAPER_COLOR);
            window.setNavigationBarColor(PAPER_COLOR);
            int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
            window.getDecorView().setSystemUiVisibility(flags);
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setTextZoom(100);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setUserAgentString(settings.getUserAgentString() + " Qinben3D/0.2");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            settings.setAlgorithmicDarkeningAllowed(false);
        }

        webView.setWebViewClient(new StudioWebViewClient());
        webView.setWebChromeClient(new StudioChromeClient());
        nativeBridge = new NativeBridge();
        webView.addJavascriptInterface(nativeBridge, "Qinben3DAndroid");
        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) ->
                showToast(getString(R.string.use_export_button), Toast.LENGTH_SHORT));
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode != REQUEST_PICK_IMAGES) {
            super.onActivityResult(requestCode, resultCode, data);
            return;
        }
        ValueCallback<Uri[]> callback = pendingFileCallback;
        pendingFileCallback = null;
        if (callback == null) return;
        if (resultCode != RESULT_OK || data == null) {
            deliverChosenFiles(callback, null);
            return;
        }

        Uri[] results = null;
        if (data.getClipData() != null && data.getClipData().getItemCount() > 0) {
            int count = data.getClipData().getItemCount();
            results = new Uri[count];
            for (int i = 0; i < count; i += 1) {
                results[i] = data.getClipData().getItemAt(i).getUri();
            }
        } else if (data.getData() != null) {
            results = new Uri[]{data.getData()};
        }
        deliverChosenFiles(callback, results);
    }

    /**
     * The system picker can return before its temporary content grant has
     * propagated to the WebView renderer. A short post-resume delay avoids a
     * transient "cannot decode image" race on the first upload.
     */
    private void deliverChosenFiles(ValueCallback<Uri[]> callback, Uri[] results) {
        if (webView == null) {
            callback.onReceiveValue(results);
            return;
        }
        webView.postDelayed(() -> {
            if (!isFinishing() && !isDestroyed()) {
                callback.onReceiveValue(results);
            } else {
                callback.onReceiveValue(null);
            }
        }, 320);
    }

    @Override
    public void onBackPressed() {
        if (webView == null) {
            finish();
            return;
        }
        webView.evaluateJavascript(
                "(function(){try{"
                        + "if(typeof window.QinbenHandleBack==='function'&&window.QinbenHandleBack())return 1;"
                        + "return (window.QinbenPosterHasContent&&window.QinbenPosterHasContent())?2:0;"
                        + "}catch(e){return 0;}})()",
                value -> {
                    if ("1".equals(value)) {
                        return;
                    }
                    if ("2".equals(value)) {
                        showExitDialog();
                    } else {
                        finish();
                    }
                });
    }

    private void showExitDialog() {
        if (isFinishing() || isDestroyed()) return;
        new AlertDialog.Builder(this)
                .setTitle(R.string.exit_title)
                .setMessage(R.string.exit_message)
                .setPositiveButton(R.string.keep_editing, null)
                .setNegativeButton(R.string.exit_without_export, (dialog, which) -> finish())
                .show();
    }

    @Override
    protected void onDestroy() {
        if (updateManager != null) {
            updateManager.destroy();
            updateManager = null;
        }
        if (pendingFileCallback != null) {
            pendingFileCallback.onReceiveValue(null);
            pendingFileCallback = null;
        }
        if (nativeBridge != null) {
            nativeBridge.abortLivePhotoExport();
        }
        if (webView != null) {
            webView.removeJavascriptInterface("Qinben3DAndroid");
            webView.stopLoading();
            webView.setWebChromeClient(null);
            webView.setWebViewClient(null);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private boolean isAllowedLocalUri(Uri uri) {
        if (uri == null) return false;
        String scheme = uri.getScheme();
        if ("file".equals(scheme)) {
            String path = uri.getPath();
            return path != null && path.startsWith(ASSET_PREFIX);
        }
        return "about".equals(scheme);
    }

    private boolean blockExternalNavigation(Uri uri) {
        if (isAllowedLocalUri(uri)) return false;
        Log.w(TAG, "Blocked navigation outside the packaged studio: " + uri);
        showToast(getString(R.string.offline_link_blocked), Toast.LENGTH_SHORT);
        return true;
    }

    private void showToast(String message, int duration) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            Toast.makeText(this, message, duration).show();
        } else {
            runOnUiThread(() -> Toast.makeText(this, message, duration).show());
        }
    }

    private final class StudioWebViewClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request == null ? null : request.getUrl();
            if (uri != null && "file".equals(uri.getScheme()) && HOME_ASSET_PATH.equals(uri.getPath())) {
                try {
                    return new WebResourceResponse(
                            "text/html",
                            "utf-8",
                            getAssets().open("www/index.html"));
                } catch (IOException error) {
                    Log.e(TAG, "Could not read packaged index.html; falling back to WebView loader", error);
                }
            }
            return super.shouldInterceptRequest(view, request);
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            super.onPageFinished(view, url);
            if (!HOME_URL.equals(url)) return;
            String script = "(function(){"
                    + "var v=document.querySelector('meta[name=\"qinben-app-version\"]');"
                    + "var c=document.querySelector('meta[name=\"qinben-app-version-code\"]');"
                    + "return (v?v.content:'')+'|'+(c?c.content:'');"
                    + "})()";
            view.evaluateJavascript(script, value -> {
                String loaded = value == null ? "" : value;
                if (loaded.length() >= 2 && loaded.startsWith("\"") && loaded.endsWith("\"")) {
                    loaded = loaded.substring(1, loaded.length() - 1);
                }
                String expected = currentAppVersionLabel();
                Log.i(TAG, "Loaded HTML build=" + loaded + " installed=" + expected);
                if (!expected.equals(loaded)) {
                    Log.e(TAG, "HTML build mismatch: loaded=" + loaded + " expected=" + expected);
                    Toast.makeText(
                            MainActivity.this,
                            "页面版本与安装包不一致，请重新安装最新 APK",
                            Toast.LENGTH_LONG).show();
                }
            });
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return blockExternalNavigation(request.getUrl());
        }

        @Override
        @SuppressWarnings("deprecation")
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return blockExternalNavigation(Uri.parse(url));
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            Log.e(TAG, "WebView renderer ended unexpectedly; reopening studio. didCrash="
                    + detail.didCrash());
            showToast(getString(R.string.renderer_restarted), Toast.LENGTH_LONG);
            recreate();
            return true;
        }
    }

    private final class StudioChromeClient extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(
                WebView view,
                ValueCallback<Uri[]> filePathCallback,
                FileChooserParams fileChooserParams) {
            if (pendingFileCallback != null) {
                pendingFileCallback.onReceiveValue(null);
            }
            pendingFileCallback = filePathCallback;

            Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
            pick.addCategory(Intent.CATEGORY_OPENABLE);
            pick.setType("image/*");
            pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            Intent chooser = Intent.createChooser(pick, getString(R.string.pick_image));
            try {
                startActivityForResult(chooser, REQUEST_PICK_IMAGES);
            } catch (ActivityNotFoundException error) {
                pendingFileCallback = null;
                filePathCallback.onReceiveValue(null);
                showToast(getString(R.string.no_gallery_app), Toast.LENGTH_LONG);
            }
            return true;
        }

        @Override
        public boolean onConsoleMessage(ConsoleMessage message) {
            Log.d(TAG, "WebConsole[" + message.messageLevel() + "] "
                    + message.message() + " @ " + message.sourceId() + ":" + message.lineNumber());
            return true;
        }
    }

    /**
     * Chunked Live Photo export bridge. The page sends Base64 chunks of a
     * Motion Photo JPEG (still + embedded H.264 movie + XMP). The final file is
     * inserted into MediaStore.Images, and that content URI is reused for the
     * Android share sheet.
     */
    private final class NativeBridge {
        private OutputStream exportStream;
        private File exportTemp;
        private String exportName;
        private String exportMime;
        private boolean exportIsLive;
        private long exportBytes;
        private volatile Uri lastLivePhotoUri;
        private volatile String lastLivePhotoLocation;

        @JavascriptInterface
        public String getStorageHint() {
            return Environment.DIRECTORY_PICTURES + "/" + ALBUM_DIR;
        }

        @JavascriptInterface
        public synchronized void beginLivePhotoExport(String fileName) throws IOException {
            beginImageExport(fileName, "image/jpeg");
        }

        @JavascriptInterface
        public synchronized void beginImageExport(String fileName, String mimeType) throws IOException {
            abortLivePhotoExport();
            final String normalizedMime = normalizeImageMime(mimeType);
            final boolean isLive = normalizedMime.equals("image/jpeg");
            final String suffix = isLive ? ".jpg" : ".png";
            File temp = File.createTempFile("qinben-export-", suffix, getCacheDir());
            try {
                exportStream = new BufferedOutputStream(new FileOutputStream(temp), 128 * 1024);
                exportTemp = temp;
                exportName = sanitizeFileName(fileName, normalizedMime);
                exportMime = normalizedMime;
                exportIsLive = isLive;
                exportBytes = 0;
            } catch (IOException error) {
                temp.delete();
                exportMime = null;
                exportIsLive = false;
                throw new IOException("无法创建图片缓存：" + error.getMessage(), error);
            }
        }

        @JavascriptInterface
        public synchronized void appendLivePhotoExport(String base64Chunk) throws IOException {
            appendImageExport(base64Chunk);
        }

        @JavascriptInterface
        public synchronized void appendImageExport(String base64Chunk) throws IOException {
            if (exportStream == null) {
                throw new IOException("图片导出尚未开始");
            }
            if (base64Chunk == null || base64Chunk.isEmpty()) return;
            final byte[] bytes;
            try {
                bytes = Base64.decode(base64Chunk, Base64.DEFAULT);
            } catch (IllegalArgumentException error) {
                throw new IOException("图片数据块无效", error);
            }
            if (bytes.length == 0) return;
            exportStream.write(bytes);
            exportBytes += bytes.length;
        }

        @JavascriptInterface
        public synchronized String finishLivePhotoExport() throws IOException {
            return finishImageExportInternal();
        }

        @JavascriptInterface
        public synchronized String finishImageExport() throws IOException {
            return finishImageExportInternal();
        }

        private String finishImageExportInternal() throws IOException {
            if (exportStream == null) {
                throw new IOException("图片导出尚未开始");
            }
            if (exportBytes <= 0) {
                abortLivePhotoExport();
                throw new IOException("图片数据为空");
            }
            final File temp = exportTemp;
            final String name = exportName;
            final String mimeType = exportMime;
            final boolean isLive = exportIsLive;
            try {
                exportStream.flush();
                exportStream.close();
            } catch (IOException error) {
                abortLivePhotoExport();
                throw new IOException("写入图片缓存失败：" + error.getMessage(), error);
            }
            exportStream = null;
            exportTemp = null;
            exportName = null;
            exportMime = null;
            exportIsLive = false;
            exportBytes = 0;
            try {
                return publishImage(temp, name, mimeType, isLive);
            } finally {
                if (temp != null) {
                    //noinspection ResultOfMethodCallIgnored
                    temp.delete();
                }
            }
        }

        @JavascriptInterface
        public synchronized void abortImageExport() {
            abortLivePhotoExport();
        }

        @JavascriptInterface
        public synchronized void abortLivePhotoExport() {
            if (exportStream != null) {
                try {
                    exportStream.close();
                } catch (IOException ignored) {
                    // Best-effort cleanup for an export that was already failing.
                }
                exportStream = null;
            }
            if (exportTemp != null) {
                //noinspection ResultOfMethodCallIgnored
                exportTemp.delete();
                exportTemp = null;
            }
            exportName = null;
            exportMime = null;
            exportIsLive = false;
            exportBytes = 0;
        }

        @JavascriptInterface
        public void shareLastLivePhoto() {
            final Uri uri = lastLivePhotoUri;
            final String location = lastLivePhotoLocation;
            runOnUiThread(() -> {
                if (uri == null) {
                    showToast("还没有保存的 Live 图，请先导出。", Toast.LENGTH_SHORT);
                    return;
                }
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType("image/jpeg");
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.setClipData(ClipData.newRawUri("植物亲本画报 Live 图", uri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(send, getString(R.string.share_title));
                chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try {
                    startActivity(chooser);
                } catch (ActivityNotFoundException error) {
                    showToast(
                            getString(R.string.no_share_app) + (location == null ? "" : "：" + location),
                            Toast.LENGTH_LONG);
                }
            });
        }

        private String normalizeImageMime(String mimeType) throws IOException {
            String mime = mimeType == null ? "" : mimeType.trim().toLowerCase(Locale.ROOT);
            if (mime.equals("image/png") || mime.equals("image/jpeg")) return mime;
            throw new IOException("Android 端目前只支持保存 PNG 和 JPG 图片");
        }

        private String sanitizeFileName(String fileName, String mimeType) {
            String raw = fileName == null ? "" : fileName.trim();
            String lower = raw.toLowerCase(Locale.ROOT);
            if (lower.endsWith(".jpeg")) raw = raw.substring(0, raw.length() - 5);
            else if (lower.endsWith(".jpg")) raw = raw.substring(0, raw.length() - 4);
            else if (lower.endsWith(".png")) raw = raw.substring(0, raw.length() - 4);
            raw = raw.replaceAll("[\\\\/:*?\"<>|\\u0000-\\u001F\\u007F]", "-")
                    .replaceAll("\\s+", " ")
                    .trim();
            while (raw.startsWith(".")) raw = raw.substring(1);
            final boolean isPng = "image/png".equals(mimeType);
            if (raw.isEmpty()) raw = isPng ? "hzhb" : "hzhb3d";
            if (raw.length() > 80) raw = raw.substring(0, 80).trim();
            return raw + (isPng ? ".png" : ".jpg");
        }

        private String publishImage(File temp, String name, String mimeType, boolean isLive) throws IOException {
            ContentResolver resolver = getContentResolver();
            String relativePath = Environment.DIRECTORY_PICTURES + "/"
                    + (isLive ? ALBUM_DIR : POSTER_ALBUM_DIR);
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath);
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);

            Uri item = null;
            try {
                item = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                if (item == null) throw new IOException("系统相册目录无法创建文件");
                try (OutputStream out = resolver.openOutputStream(item, "w")) {
                    if (out == null) throw new IOException("系统相册目录无法打开输出流");
                    copyFile(temp, out);
                }
                ContentValues ready = new ContentValues();
                ready.put(MediaStore.MediaColumns.IS_PENDING, 0);
                resolver.update(item, ready, null, null);
                String location = relativePath + "/" + name;
                if (isLive) {
                    lastLivePhotoUri = item;
                    lastLivePhotoLocation = location;
                }
                return location;
            } catch (IOException error) {
                deleteQuietly(resolver, item);
                throw error;
            } catch (RuntimeException error) {
                deleteQuietly(resolver, item);
                throw new IOException("保存到系统相册失败：" + error.getMessage(), error);
            }
        }

        private void copyFile(File source, OutputStream out) throws IOException {
            byte[] buffer = new byte[128 * 1024];
            try (InputStream in = new BufferedInputStream(new FileInputStream(source))) {
                int read;
                while ((read = in.read(buffer)) > 0) {
                    out.write(buffer, 0, read);
                }
                out.flush();
            }
        }

        private void deleteQuietly(ContentResolver resolver, Uri item) {
            if (item == null) return;
            try {
                resolver.delete(item, null, null);
            } catch (RuntimeException ignored) {
                // The pending MediaStore row will be cleaned up by the system.
            }
        }
    }
}
