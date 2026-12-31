package com.jiawei.qinben3d;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.os.ParcelFileDescriptor;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;

/**
 * Read-only provider for the single downloaded update APK. It is not exported
 * and only grants the system installer temporary read access to that file.
 */
public final class UpdateFileProvider extends ContentProvider {
    static final String AUTHORITY = "com.jiawei.qinben3d.updates";
    static final String APK_MIME_TYPE = "application/vnd.android.package-archive";
    private static final String UPDATE_DIRECTORY = "updates";

    static File updatesDirectory(Context context) throws IOException {
        File base = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (base == null) throw new IOException("无法访问应用更新目录");
        File directory = new File(base, UPDATE_DIRECTORY);
        if (!directory.exists() && !directory.mkdirs()) {
            throw new IOException("无法创建应用更新目录");
        }
        if (!directory.isDirectory()) throw new IOException("应用更新目录不可用");
        return directory;
    }

    static File updateFile(Context context, String fileName) throws IOException {
        if (fileName == null || !fileName.matches("[A-Za-z0-9._-]+\\.apk")) {
            throw new IOException("更新文件名无效");
        }
        File directory = updatesDirectory(context).getCanonicalFile();
        File file = new File(directory, fileName).getCanonicalFile();
        if (!directory.equals(file.getParentFile())) {
            throw new IOException("更新文件路径无效");
        }
        return file;
    }

    static Uri contentUri(String fileName) {
        return new Uri.Builder().scheme("content").authority(AUTHORITY).appendPath(fileName).build();
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public String getType(Uri uri) {
        return APK_MIME_TYPE;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (mode == null || (!mode.equals("r") && !mode.equals("rt"))) {
            throw new FileNotFoundException("仅允许读取更新文件");
        }
        Context context = getContext();
        if (context == null || uri == null) throw new FileNotFoundException("更新文件不可用");
        String fileName = uri.getLastPathSegment();
        try {
            File file = updateFile(context, fileName);
            if (!file.isFile()) throw new FileNotFoundException("更新文件不存在");
            return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
        } catch (IOException error) {
            throw new FileNotFoundException(error.getMessage());
        }
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection,
                        String[] selectionArgs, String sortOrder) {
        return null;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        throw new UnsupportedOperationException("更新文件只读");
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        return 0;
    }
}
