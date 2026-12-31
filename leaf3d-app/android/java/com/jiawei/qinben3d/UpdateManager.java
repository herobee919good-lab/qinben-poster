package com.jiawei.qinben3d;

import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;
import android.webkit.WebView;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.net.ssl.HttpsURLConnection;

/**
 * Mandatory Android updater. The app only checks and downloads; installation
 * always requires the system installer confirmation.
 */
final class UpdateManager {
    private static final String TAG = "Qinben3D";
    private static final String APP_ID = "com.jiawei.qinben3d";
    private static final String PREFS_NAME = "qinben_updates";
    private static final String KEY_FORCED_MANIFEST = "forced_manifest";
    private static final String KEY_DOWNLOAD_ID = "download_id";
    private static final String KEY_DOWNLOAD_VERSION = "download_version";
    private static final String KEY_DOWNLOAD_FILE = "download_file";
    private static final long CHECK_DEBOUNCE_MS = 30_000L;
    private static final long MAX_MANIFEST_BYTES = 64 * 1024;
    private static final long MAX_APK_BYTES = 100L * 1024 * 1024;
    private static final int CONNECT_TIMEOUT_MS = 10_000;
    private static final int READ_TIMEOUT_MS = 15_000;

    interface PosterContentCallback {
        void onResult(boolean hasContent);
    }

    private static final class UpdateManifest {
        final String rawJson;
        final String versionName;
        final long versionCode;
        final String notes;
        final String apkUrl;
        final String apkSha256;
        final long apkSize;

        UpdateManifest(String rawJson, String versionName, long versionCode, String notes,
                       String apkUrl, String apkSha256, long apkSize) {
            this.rawJson = rawJson;
            this.versionName = versionName;
            this.versionCode = versionCode;
            this.notes = notes;
            this.apkUrl = apkUrl;
            this.apkSha256 = apkSha256;
            this.apkSize = apkSize;
        }
    }

    private static final class DownloadSnapshot {
        final int status;
        final long downloaded;
        final long total;
        final int reason;

        DownloadSnapshot(int status, long downloaded, long total, int reason) {
            this.status = status;
            this.downloaded = downloaded;
            this.total = total;
            this.reason = reason;
        }
    }

    private final MainActivity activity;
    private final WebView webView;
    private final SharedPreferences prefs;
    private final DownloadManager downloadManager;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private volatile boolean destroyed;
    private boolean checkInFlight;
    private boolean resumed;
    private boolean gateDialogShowing;
    private AlertDialog gateDialog;
    private AlertDialog progressDialog;
    private long lastAttemptAt;
    private Runnable pollRunnable;

    UpdateManager(MainActivity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
        this.prefs = activity.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        this.downloadManager = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
    }

    void onResume() {
        if (destroyed) return;
        resumed = true;
        try {
            long installed = installedVersionCode();
            UpdateManifest forced = readForcedManifest();
            if (forced != null && forced.versionCode <= installed) {
                clearForcedState();
                unlockPoster();
                forced = null;
            }
            if (forced != null) {
                evaluateForcedState(forced);
                return;
            }
            long now = System.currentTimeMillis();
            if (checkInFlight || now - lastAttemptAt < CHECK_DEBOUNCE_MS) return;
            lastAttemptAt = now;
            startManifestCheck();
        } catch (RuntimeException error) {
            Log.w(TAG, "Could not start update check", error);
        }
    }

    void onPause() {
        resumed = false;
        removePollCallback();
        dismissGateDialogs();
    }

    void destroy() {
        destroyed = true;
        resumed = false;
        removePollCallback();
        dismissGateDialogs();
        executor.shutdownNow();
    }

    private void startManifestCheck() {
        if (destroyed || checkInFlight) return;
        checkInFlight = true;
        executor.execute(new Runnable() {
            @Override
            public void run() {
                UpdateManifest fetched = null;
                Throwable error = null;
                try {
                    fetched = fetchManifest();
                } catch (Throwable failure) {
                    error = failure;
                }
                final UpdateManifest manifest = fetched;
                final Throwable failure = error;
                mainHandler.post(new Runnable() {
                    @Override
                    public void run() {
                        checkInFlight = false;
                        if (destroyed) return;
                        if (failure != null || manifest == null) {
                            Log.w(TAG, "Update check unavailable", failure);
                            return;
                        }
                        try {
                            handleFetchedManifest(manifest);
                        } catch (RuntimeException unexpected) {
                            Log.w(TAG, "Could not handle update manifest", unexpected);
                        }
                    }
                });
            }
        });
    }

    private void handleFetchedManifest(UpdateManifest fetched) {
        long installed = installedVersionCode();
        UpdateManifest forced = readForcedManifest();
        if (fetched.versionCode > installed) {
            UpdateManifest effective = fetched;
            if (forced != null && forced.versionCode > fetched.versionCode) {
                effective = forced;
            } else if (forced == null || forced.versionCode != fetched.versionCode) {
                saveForcedManifest(effective);
                resetDownloadForDifferentVersion(effective.versionCode);
            }
            evaluateForcedState(effective);
        } else if (forced != null && forced.versionCode <= installed) {
            clearForcedState();
            unlockPoster();
        }
    }

    private void evaluateForcedState(final UpdateManifest manifest) {
        if (destroyed || !resumed) return;
        if (gateDialogShowing) return;
        posterHasContent(new PosterContentCallback() {
            @Override
            public void onResult(boolean hasContent) {
                if (destroyed || !resumed) return;
                long installed;
                try {
                    installed = installedVersionCode();
                } catch (RuntimeException error) {
                    return;
                }
                if (manifest.versionCode <= installed) {
                    clearForcedState();
                    unlockPoster();
                    return;
                }
                // Never interrupt an editing session with data that has not
                // been exported yet. The mandatory gate applies on next launch.
                if (hasContent) return;
                showGateFor(manifest);
            }
        });
    }

    private void showGateFor(UpdateManifest manifest) {
        if (destroyed || !resumed || gateDialogShowing || !canShowDialogs()) return;
        lockPoster();
        long downloadId = prefs.getLong(KEY_DOWNLOAD_ID, -1L);
        int downloadVersion = prefs.getInt(KEY_DOWNLOAD_VERSION, 0);
        if (downloadId > 0 && downloadVersion == (int) manifest.versionCode) {
            DownloadSnapshot snapshot = queryDownload(downloadId);
            if (snapshot != null) {
                if (snapshot.status == DownloadManager.STATUS_SUCCESSFUL) {
                    handleDownloaded(manifest, downloadId);
                    return;
                }
                if (snapshot.status != DownloadManager.STATUS_FAILED) {
                    showDownloadProgress(manifest, downloadId);
                    return;
                }
                clearDownloadState(true);
            } else {
                clearDownloadState(true);
            }
        } else if (downloadId > 0) {
            clearDownloadState(true);
        }

        File expected = expectedApkFile(manifest);
        if (expected != null && expected.isFile()) {
            if (verifyDownloadedApk(expected, manifest)) {
                showInstallReady(manifest, expected);
                return;
            }
            //noinspection ResultOfMethodCallIgnored
            expected.delete();
        }
        showUpdatePrompt(manifest);
    }

    private void showUpdatePrompt(final UpdateManifest manifest) {
        if (!canShowDialogs()) return;
        gateDialogShowing = true;
        StringBuilder message = new StringBuilder();
        message.append("当前版本必须更新到 v").append(manifest.versionName).append(" 后才能继续使用。\n\n");
        if (manifest.notes != null && !manifest.notes.trim().isEmpty()) {
            message.append(manifest.notes.trim()).append("\n\n");
        }
        message.append("更新不会删除本机保存的 LOGO 和母本拓印。安装时应用会重启，请确保正在编辑的海报已经导出。");
        gateDialog = new AlertDialog.Builder(activity)
                .setTitle("需要更新到 v" + manifest.versionName)
                .setMessage(message.toString())
                .setCancelable(false)
                .setPositiveButton("立即更新", (dialog, which) -> {
                    gateDialog = null;
                    gateDialogShowing = false;
                    startDownload(manifest);
                })
                .create();
        gateDialog.setCanceledOnTouchOutside(false);
        gateDialog.show();
    }

    private void startDownload(final UpdateManifest manifest) {
        if (destroyed) return;
        removePollCallback();
        dismissGateDialogsOnly();
        try {
            if (downloadManager == null) throw new IOException("系统下载服务不可用");
            File target = UpdateFileProvider.updateFile(activity, downloadFileName(manifest));
            UpdateFileProvider.updatesDirectory(activity);
            if (target.exists() && !target.delete()) {
                throw new IOException("无法清理旧的更新包");
            }
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(manifest.apkUrl));
            request.setTitle("植物亲本画报更新 v" + manifest.versionName);
            request.setDescription("正在下载新版本安装包");
            request.setMimeType(UpdateFileProvider.APK_MIME_TYPE);
            // Keep the completion notice out of the system tray: the APK must
            // only reach the installer after this app verifies it.
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE);
            request.setVisibleInDownloadsUi(false);
            request.setAllowedOverMetered(true);
            request.setAllowedOverRoaming(false);
            request.setDestinationInExternalFilesDir(
                    activity, Environment.DIRECTORY_DOWNLOADS, "updates/" + target.getName());
            long id = downloadManager.enqueue(request);
            prefs.edit()
                    .putLong(KEY_DOWNLOAD_ID, id)
                    .putInt(KEY_DOWNLOAD_VERSION, (int) manifest.versionCode)
                    .putString(KEY_DOWNLOAD_FILE, target.getName())
                    .apply();
            showDownloadProgress(manifest, id);
        } catch (Exception error) {
            clearDownloadState(true);
            showDownloadError(manifest, "无法开始下载更新：" + safeMessage(error));
        }
    }

    private void showDownloadProgress(final UpdateManifest manifest, final long downloadId) {
        if (!canShowDialogs()) return;
        gateDialogShowing = true;
        progressDialog = new AlertDialog.Builder(activity)
                .setTitle("正在下载更新 v" + manifest.versionName)
                .setMessage("正在准备下载更新包…")
                .setCancelable(false)
                .create();
        progressDialog.setCanceledOnTouchOutside(false);
        progressDialog.show();
        scheduleDownloadPoll(manifest, downloadId);
    }

    private void scheduleDownloadPoll(final UpdateManifest manifest, final long downloadId) {
        removePollCallback();
        pollRunnable = new Runnable() {
            @Override
            public void run() {
                if (destroyed || !resumed || downloadId <= 0) return;
                DownloadSnapshot snapshot = queryDownload(downloadId);
                if (snapshot == null) {
                    dismissGateDialogs();
                    clearDownloadState(true);
                    showDownloadError(manifest, "下载任务已不存在，请重试。");
                    return;
                }
                if (snapshot.status == DownloadManager.STATUS_SUCCESSFUL) {
                    handleDownloaded(manifest, downloadId);
                    return;
                }
                if (snapshot.status == DownloadManager.STATUS_FAILED) {
                    String reason = describeFailure(snapshot.reason);
                    dismissGateDialogs();
                    clearDownloadState(true);
                    showDownloadError(manifest, "更新下载失败：" + reason);
                    return;
                }
                if (progressDialog != null && progressDialog.isShowing()) {
                    String text;
                    if (snapshot.total > 0) {
                        int percent = (int) Math.max(0, Math.min(100,
                                snapshot.downloaded * 100 / snapshot.total));
                        text = "已下载 " + percent + "%（" + formatBytes(snapshot.downloaded)
                                + " / " + formatBytes(snapshot.total) + "）";
                    } else {
                        text = "正在下载 " + formatBytes(snapshot.downloaded);
                    }
                    progressDialog.setMessage(text);
                }
                mainHandler.postDelayed(this, 500L);
            }
        };
        mainHandler.postDelayed(pollRunnable, 400L);
    }

    private void handleDownloaded(UpdateManifest manifest, long downloadId) {
        dismissGateDialogs();
        File expected = expectedApkFile(manifest);
        if (expected == null || !expected.isFile() || !verifyDownloadedApk(expected, manifest)) {
            if (expected != null) {
                //noinspection ResultOfMethodCallIgnored
                expected.delete();
            }
            clearDownloadState(true);
            showDownloadError(manifest, "下载的更新包未通过完整性、版本或签名校验，已删除且未进行安装。");
            return;
        }
        clearDownloadState(false);
        showInstallReady(manifest, expected);
    }

    private void showInstallReady(final UpdateManifest manifest, final File apkFile) {
        if (!canShowDialogs()) return;
        gateDialogShowing = true;
        String message = "新版本 v" + manifest.versionName + " 已下载并通过校验。点击「安装更新」后，请在系统安装界面确认。\n\n"
                + "更新不会删除本机保存的 LOGO 和母本拓印。安装时应用会重启，当前未导出的画布不会自动保存。";
        gateDialog = new AlertDialog.Builder(activity)
                .setTitle("更新已下载")
                .setMessage(message)
                .setCancelable(false)
                .setPositiveButton("安装更新", (dialog, which) -> {
                    gateDialog = null;
                    gateDialogShowing = false;
                    promptInstallPermissionAndLaunch(manifest, apkFile);
                })
                .create();
        gateDialog.setCanceledOnTouchOutside(false);
        gateDialog.show();
    }

    private void promptInstallPermissionAndLaunch(final UpdateManifest manifest, final File apkFile) {
        PackageManager packageManager = activity.getPackageManager();
        if (!packageManager.canRequestPackageInstalls()) {
            gateDialogShowing = true;
            gateDialog = new AlertDialog.Builder(activity)
                    .setTitle("需要安装权限")
                    .setMessage("请允许「植物亲本画报」安装应用，授权后返回本应用即可继续更新。")
                    .setCancelable(false)
                    .setPositiveButton("前往设置", (dialog, which) -> {
                        gateDialog = null;
                        gateDialogShowing = false;
                        try {
                            Intent settings = new Intent(
                                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                    Uri.parse("package:" + activity.getPackageName()));
                            activity.startActivity(settings);
                        } catch (ActivityNotFoundException error) {
                            showInstallError(manifest, apkFile, "无法打开安装权限设置");
                        }
                    })
                    .create();
            gateDialog.setCanceledOnTouchOutside(false);
            gateDialog.show();
            return;
        }
        launchSystemInstaller(manifest, apkFile);
    }

    private void launchSystemInstaller(final UpdateManifest manifest, final File apkFile) {
        if (!canShowDialogs()) return;
        gateDialogShowing = false;
        Uri apkUri = UpdateFileProvider.contentUri(apkFile.getName());
        Intent installer = new Intent(Intent.ACTION_VIEW);
        installer.setDataAndType(apkUri, UpdateFileProvider.APK_MIME_TYPE);
        installer.setClipData(ClipData.newRawUri("植物亲本画报更新包", apkUri));
        installer.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            activity.startActivity(installer);
        } catch (ActivityNotFoundException | SecurityException error) {
            showInstallError(manifest, apkFile, "无法打开系统安装器");
        }
    }

    private void showInstallError(final UpdateManifest manifest, final File apkFile, String reason) {
        if (!canShowDialogs()) return;
        dismissGateDialogsOnly();
        gateDialogShowing = true;
        gateDialog = new AlertDialog.Builder(activity)
                .setTitle("无法安装更新")
                .setMessage(reason + "。旧版本已停止使用，请重试。")
                .setCancelable(false)
                .setPositiveButton("重试", (dialog, which) -> {
                    gateDialog = null;
                    gateDialogShowing = false;
                    promptInstallPermissionAndLaunch(manifest, apkFile);
                })
                .create();
        gateDialog.setCanceledOnTouchOutside(false);
        gateDialog.show();
    }

    private void showDownloadError(final UpdateManifest manifest, String reason) {
        if (!canShowDialogs()) return;
        gateDialogShowing = true;
        gateDialog = new AlertDialog.Builder(activity)
                .setTitle("更新未完成")
                .setMessage(reason + "\n\n旧版本已停止使用，请检查网络后重试。")
                .setCancelable(false)
                .setPositiveButton("重试", (dialog, which) -> {
                    gateDialog = null;
                    gateDialogShowing = false;
                    startDownload(manifest);
                })
                .create();
        gateDialog.setCanceledOnTouchOutside(false);
        gateDialog.show();
    }

    private File expectedApkFile(UpdateManifest manifest) {
        try {
            return UpdateFileProvider.updateFile(activity, downloadFileName(manifest));
        } catch (IOException error) {
            return null;
        }
    }

    private String downloadFileName(UpdateManifest manifest) {
        return "qinben-update-" + manifest.versionCode + ".apk";
    }

    private boolean verifyDownloadedApk(File file, UpdateManifest manifest) {
        try {
            if (!file.isFile() || file.length() != manifest.apkSize) return false;
            if (!sha256(file).equals(manifest.apkSha256)) return false;
            PackageManager packageManager = activity.getPackageManager();
            PackageInfo archive = packageManager.getPackageArchiveInfo(
                    file.getAbsolutePath(), PackageManager.GET_SIGNING_CERTIFICATES);
            if (archive == null || archive.packageName == null
                    || !APP_ID.equals(archive.packageName)
                    || archive.getLongVersionCode() != manifest.versionCode) {
                return false;
            }
            PackageInfo installed = packageManager.getPackageInfo(
                    APP_ID, PackageManager.GET_SIGNING_CERTIFICATES);
            if (archive.signingInfo == null || installed.signingInfo == null) return false;
            List<String> currentSigners = signerDigests(
                    installed.signingInfo.getApkContentsSigners());
            List<String> updateSigners = signerDigests(
                    archive.signingInfo.getApkContentsSigners());
            return !currentSigners.isEmpty() && currentSigners.equals(updateSigners);
        } catch (Exception error) {
            Log.w(TAG, "Update package verification failed", error);
            return false;
        }
    }

    private static List<String> signerDigests(Signature[] signatures) throws Exception {
        List<String> result = new ArrayList<>();
        if (signatures == null) return result;
        for (Signature signature : signatures) {
            result.add(hex(MessageDigest.getInstance("SHA-256").digest(signature.toByteArray())));
        }
        List<String> sorted = new ArrayList<>(result);
        java.util.Collections.sort(sorted);
        return sorted;
    }

    private static String sha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream input = new FileInputStream(file)) {
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = input.read(buffer)) > 0) {
                digest.update(buffer, 0, read);
            }
        }
        return hex(digest.digest());
    }

    private static String hex(byte[] bytes) {
        StringBuilder builder = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) {
            builder.append(String.format(Locale.ROOT, "%02x", value & 0xff));
        }
        return builder.toString();
    }

    private UpdateManifest fetchManifest() throws Exception {
        String manifestUrl = UpdateConfig.MANIFEST_URL;
        if (manifestUrl == null || !manifestUrl.startsWith("https://")) {
            throw new IOException("更新源地址未配置");
        }
        URL url = new URL(manifestUrl + (manifestUrl.contains("?") ? "&" : "?")
                + "t=" + System.currentTimeMillis());
        HttpsURLConnection connection = (HttpsURLConnection) url.openConnection();
        connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
        connection.setReadTimeout(READ_TIMEOUT_MS);
        connection.setInstanceFollowRedirects(true);
        connection.setUseCaches(false);
        connection.setRequestProperty("Accept", "application/json");
        connection.setRequestProperty("Cache-Control", "no-cache");
        connection.setRequestProperty("User-Agent", "QinbenPosterUpdater/1");
        try {
            int status = connection.getResponseCode();
            if (status != 200) throw new IOException("更新检查返回 HTTP " + status);
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            try (InputStream input = connection.getInputStream()) {
                byte[] buffer = new byte[4096];
                int read;
                while ((read = input.read(buffer)) > 0) {
                    if (output.size() + read > MAX_MANIFEST_BYTES) {
                        throw new IOException("更新清单过大");
                    }
                    output.write(buffer, 0, read);
                }
            }
            return parseManifest(new String(output.toByteArray(), "UTF-8"));
        } finally {
            connection.disconnect();
        }
    }

    private UpdateManifest parseManifest(String rawJson) throws Exception {
        JSONObject root = new JSONObject(rawJson);
        if (root.optInt("schema", -1) != 1) throw new IOException("不支持的更新清单版本");
        if (!APP_ID.equals(root.optString("appId", ""))) throw new IOException("更新清单包名不匹配");
        String versionName = root.optString("versionName", "").trim();
        long versionCode = root.optLong("versionCode", -1L);
        String notes = root.optString("notes", "");
        JSONObject apk = root.optJSONObject("apk");
        if (!versionName.matches("\\d+\\.\\d+\\.\\d+") || versionCode <= 0
                || notes.length() > 2000 || apk == null) {
            throw new IOException("更新清单字段无效");
        }
        String apkUrl = apk.optString("url", "").trim();
        String apkSha256 = apk.optString("sha256", "").trim().toLowerCase(Locale.ROOT);
        long apkSize = apk.optLong("size", -1L);
        if (!isAllowedReleaseUrl(apkUrl)) throw new IOException("更新包地址不在允许的 GitHub Releases 内");
        if (!apkSha256.matches("[a-f0-9]{64}")) throw new IOException("更新包哈希无效");
        if (apkSize <= 0 || apkSize > MAX_APK_BYTES) throw new IOException("更新包大小无效");
        return new UpdateManifest(rawJson, versionName, versionCode, notes, apkUrl, apkSha256, apkSize);
    }

    private static boolean isAllowedReleaseUrl(String value) {
        try {
            URL url = new URL(value);
            if (!"https".equalsIgnoreCase(url.getProtocol())) return false;
            if (!"github.com".equalsIgnoreCase(url.getHost())) return false;
            if (url.getPort() != -1) return false;
            String repository = UpdateConfig.RELEASE_REPOSITORY;
            String path = url.getPath();
            return repository != null && repository.matches("[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+")
                    && path != null && path.startsWith("/" + repository + "/releases/download/");
        } catch (Exception error) {
            return false;
        }
    }

    private UpdateManifest readForcedManifest() {
        String raw = prefs.getString(KEY_FORCED_MANIFEST, null);
        if (raw == null) return null;
        try {
            return parseManifest(raw);
        } catch (Exception error) {
            prefs.edit().remove(KEY_FORCED_MANIFEST).apply();
            return null;
        }
    }

    private void saveForcedManifest(UpdateManifest manifest) {
        prefs.edit().putString(KEY_FORCED_MANIFEST, manifest.rawJson).apply();
    }

    private void resetDownloadForDifferentVersion(long versionCode) {
        long downloadId = prefs.getLong(KEY_DOWNLOAD_ID, -1L);
        int storedVersion = prefs.getInt(KEY_DOWNLOAD_VERSION, 0);
        if (downloadId > 0 && storedVersion != (int) versionCode) {
            clearDownloadState(true);
        }
    }

    private void clearForcedState() {
        clearDownloadState(true);
        prefs.edit().remove(KEY_FORCED_MANIFEST).apply();
    }

    private void clearDownloadState(boolean removeFile) {
        long id = prefs.getLong(KEY_DOWNLOAD_ID, -1L);
        String fileName = prefs.getString(KEY_DOWNLOAD_FILE, null);
        if (removeFile && id > 0 && downloadManager != null) {
            try {
                downloadManager.remove(id);
            } catch (RuntimeException ignored) {
                // The download may already have finished.
            }
        }
        if (removeFile && fileName != null) {
            try {
                File file = UpdateFileProvider.updateFile(activity, fileName);
                if (file.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    file.delete();
                }
            } catch (IOException ignored) {
                // Best effort cleanup.
            }
        }
        if (removeFile) {
            try {
                File[] files = UpdateFileProvider.updatesDirectory(activity).listFiles();
                if (files != null) {
                    for (File file : files) {
                        if (file.getName().startsWith("qinben-update-") && file.getName().endsWith(".apk")) {
                            //noinspection ResultOfMethodCallIgnored
                            file.delete();
                        }
                    }
                }
            } catch (IOException ignored) {
                // Best effort cleanup.
            }
        }
        prefs.edit()
                .remove(KEY_DOWNLOAD_ID)
                .remove(KEY_DOWNLOAD_VERSION)
                .remove(KEY_DOWNLOAD_FILE)
                .apply();
    }

    private DownloadSnapshot queryDownload(long downloadId) {
        if (downloadManager == null) return null;
        Cursor cursor = null;
        try {
            cursor = downloadManager.query(
                    new DownloadManager.Query().setFilterById(downloadId));
            if (cursor == null || !cursor.moveToFirst()) return null;
            int status = cursor.getInt(cursor.getColumnIndexOrThrow(
                    DownloadManager.COLUMN_STATUS));
            long downloaded = cursor.getLong(cursor.getColumnIndexOrThrow(
                    DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
            long total = cursor.getLong(cursor.getColumnIndexOrThrow(
                    DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
            int reason = cursor.getInt(cursor.getColumnIndexOrThrow(
                    DownloadManager.COLUMN_REASON));
            return new DownloadSnapshot(status, downloaded, total, reason);
        } catch (RuntimeException error) {
            return null;
        } finally {
            if (cursor != null) cursor.close();
        }
    }

    private void posterHasContent(final PosterContentCallback callback) {
        if (destroyed) {
            callback.onResult(false);
            return;
        }
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                if (destroyed || webView == null) {
                    callback.onResult(false);
                    return;
                }
                webView.evaluateJavascript(
                        "(function(){try{return !!(window.QinbenPosterHasContent&&window.QinbenPosterHasContent());}catch(e){return false;}})()",
                        value -> callback.onResult("true".equals(value)));
            }
        });
    }

    private long installedVersionCode() {
        try {
            return activity.getPackageManager()
                    .getPackageInfo(activity.getPackageName(), 0).getLongVersionCode();
        } catch (PackageManager.NameNotFoundException error) {
            return 0;
        }
    }

    private boolean canShowDialogs() {
        return !destroyed && !activity.isFinishing() && !activity.isDestroyed();
    }

    private void lockPoster() {
        if (webView != null) webView.setEnabled(false);
    }

    private void unlockPoster() {
        if (webView != null) webView.setEnabled(true);
    }

    private void removePollCallback() {
        if (pollRunnable != null) {
            mainHandler.removeCallbacks(pollRunnable);
            pollRunnable = null;
        }
    }

    private void dismissGateDialogsOnly() {
        removePollCallback();
        if (progressDialog != null) {
            try {
                progressDialog.dismiss();
            } catch (RuntimeException ignored) {
                // Already dismissed with the activity.
            }
            progressDialog = null;
        }
        if (gateDialog != null) {
            try {
                gateDialog.dismiss();
            } catch (RuntimeException ignored) {
                // Already dismissed with the activity.
            }
            gateDialog = null;
        }
        gateDialogShowing = false;
    }

    private void dismissGateDialogs() {
        dismissGateDialogsOnly();
    }

    private static String safeMessage(Throwable error) {
        String message = error == null ? null : error.getMessage();
        return message == null || message.trim().isEmpty() ? "未知错误" : message.trim();
    }

    private static String describeFailure(int reason) {
        switch (reason) {
            case DownloadManager.ERROR_INSUFFICIENT_SPACE:
                return "设备存储空间不足";
            case DownloadManager.ERROR_FILE_ERROR:
                return "无法写入更新文件";
            case DownloadManager.ERROR_HTTP_DATA_ERROR:
                return "网络传输中断";
            case DownloadManager.ERROR_CANNOT_RESUME:
                return "下载中断";
            case DownloadManager.ERROR_TOO_MANY_REDIRECTS:
                return "更新地址重定向异常";
            case DownloadManager.ERROR_UNHANDLED_HTTP_CODE:
                return "下载服务器返回异常状态";
            case DownloadManager.ERROR_DEVICE_NOT_FOUND:
                return "存储设备不可用";
            default:
                return "网络不可用或下载中断";
        }
    }

    private static String formatBytes(long bytes) {
        if (bytes >= 1024L * 1024L) {
            return String.format(Locale.ROOT, "%.2f MB", bytes / (1024.0 * 1024.0));
        }
        if (bytes >= 1024L) return String.format(Locale.ROOT, "%.0f KB", bytes / 1024.0);
        return bytes + " B";
    }
}
