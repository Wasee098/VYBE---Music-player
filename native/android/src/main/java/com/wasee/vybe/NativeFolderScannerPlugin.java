package com.wasee.vybe;

import android.Manifest;
import android.content.ContentUris;
import android.content.Intent;
import android.database.Cursor;
import android.os.Build;
import android.provider.MediaStore;
import android.content.SharedPreferences;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.util.Base64;
import android.webkit.MimeTypeMap;

import androidx.documentfile.provider.DocumentFile;

import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.getcapacitor.PluginMethod;

import java.io.InputStream;
import java.util.Locale;

@CapacitorPlugin(name = "NativeFolderScanner", permissions = {
    @Permission(alias = "audio", strings = { Manifest.permission.READ_MEDIA_AUDIO }),
    @Permission(alias = "video", strings = { Manifest.permission.READ_MEDIA_VIDEO }),
    @Permission(alias = "legacy", strings = { Manifest.permission.READ_EXTERNAL_STORAGE })
})
public class NativeFolderScannerPlugin extends Plugin {
    private static final int MAX_CHUNK_BYTES = 512 * 1024;
    private static final String PREFS = "vybe_native_folder";
    private static final String TREE_URI_KEY = "tree_uri";

    @PluginMethod
    public void scanFolder(PluginCall call) {
        String savedTree = getSavedTreeUri();
        if (savedTree == null) {
            requestFolderPicker(call);
            return;
        }

        try {
            JSObject result = scanTree(Uri.parse(savedTree));
            call.resolve(result);
        } catch (Exception error) {
            clearSavedTreeUri();
            requestFolderPicker(call);
        }
    }

    @PluginMethod
    public void chooseFolder(PluginCall call) {
        requestFolderPicker(call);
    }

    private void requestFolderPicker(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );
        startActivityForResult(call, intent, "handleFolderPickerResult");
    }

    @ActivityCallback
    private void handleFolderPickerResult(PluginCall call, ActivityResult result) {
        if (call == null) return;

        if (result.getResultCode() != android.app.Activity.RESULT_OK
            || result.getData() == null
            || result.getData().getData() == null) {
            JSObject cancelled = new JSObject();
            cancelled.put("cancelled", true);
            cancelled.put("files", new JSArray());
            call.resolve(cancelled);
            return;
        }

        Uri treeUri = result.getData().getData();
        int flags = result.getData().getFlags()
            & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);

        try {
            getContext().getContentResolver().takePersistableUriPermission(treeUri, flags);
            saveTreeUri(treeUri.toString());
            call.resolve(scanTree(treeUri));
        } catch (Exception error) {
            call.reject("Could not access the selected folder: " + error.getMessage(), error);
        }
    }

    private JSObject scanTree(Uri treeUri) throws Exception {
        DocumentFile root = DocumentFile.fromTreeUri(getContext(), treeUri);
        if (root == null || !root.canRead()) {
            throw new IllegalStateException("Folder permission is no longer available.");
        }

        JSArray files = new JSArray();
        String rootName = root.getName() == null ? "Local Folder" : root.getName();
        collectFiles(root, rootName, files);

        JSObject result = new JSObject();
        result.put("cancelled", false);
        result.put("folderName", rootName);
        result.put("files", files);
        return result;
    }

    private void collectFiles(DocumentFile directory, String relativePath, JSArray output) throws Exception {
        DocumentFile[] children = directory.listFiles();
        for (DocumentFile child : children) {
            String name = child.getName();
            if (name == null || name.isEmpty()) continue;

            if (child.isDirectory()) {
                collectFiles(child, relativePath + " / " + name, output);
            } else if (child.isFile() && isSupportedMedia(name, child.getType())) {
                JSObject item = new JSObject();
                item.put("uri", child.getUri().toString());
                item.put("name", name);
                item.put("mimeType", resolveMimeType(name, child.getType()));
                item.put("size", Math.max(0L, child.length()));
                item.put("folder", relativePath);
                output.put(item);
            }
        }
    }


    /** Scans Android's indexed shared internal media without asking the user to pick folders. */
    @PluginMethod
    public void scanMediaStore(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33) {
            requestPermissionForAliases(new String[] { "audio", "video" }, call, "handleMediaStorePermissions");
        } else {
            requestPermissionForAliases(new String[] { "legacy" }, call, "handleMediaStorePermissions");
        }
    }

    @PermissionCallback
    private void handleMediaStorePermissions(PluginCall call) {
        if (call == null) return;
        try {
            call.resolve(queryMediaStore());
        } catch (Exception error) {
            call.reject("Could not scan device media: " + error.getMessage(), error);
        }
    }

    private JSObject queryMediaStore() {
        JSArray files = new JSArray();
        android.content.ContentResolver resolver = getContext().getContentResolver();
        queryMediaCollection(resolver, MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
            new String[] { MediaStore.Audio.Media._ID, MediaStore.Audio.Media.DISPLAY_NAME,
                MediaStore.Audio.Media.MIME_TYPE, MediaStore.Audio.Media.SIZE,
                MediaStore.Audio.Media.DATE_MODIFIED, MediaStore.Audio.Media.DURATION,
                MediaStore.Audio.Media.ARTIST, MediaStore.Audio.Media.ALBUM,
                MediaStore.Audio.Media.RELATIVE_PATH }, files, true);
        queryMediaCollection(resolver, MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
            new String[] { MediaStore.Video.Media._ID, MediaStore.Video.Media.DISPLAY_NAME,
                MediaStore.Video.Media.MIME_TYPE, MediaStore.Video.Media.SIZE,
                MediaStore.Video.Media.DATE_MODIFIED, MediaStore.Video.Media.DURATION,
                MediaStore.Video.Media.RELATIVE_PATH }, files, false);
        JSObject result = new JSObject();
        result.put("cancelled", false);
        result.put("files", files);
        return result;
    }

    private void queryMediaCollection(android.content.ContentResolver resolver, Uri collection,
        String[] projection, JSArray output, boolean audio) {
        try (Cursor cursor = resolver.query(collection, projection, null, null,
            MediaStore.MediaColumns.DISPLAY_NAME + " COLLATE NOCASE ASC")) {
            if (cursor == null) return;
            int idCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns._ID);
            int nameCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.DISPLAY_NAME);
            int mimeCol = cursor.getColumnIndex(MediaStore.MediaColumns.MIME_TYPE);
            int sizeCol = cursor.getColumnIndex(MediaStore.MediaColumns.SIZE);
            int durationCol = cursor.getColumnIndex(MediaStore.MediaColumns.DURATION);
            int pathCol = cursor.getColumnIndex(MediaStore.MediaColumns.RELATIVE_PATH);
            int artistCol = audio ? cursor.getColumnIndex(MediaStore.Audio.Media.ARTIST) : -1;
            int albumCol = audio ? cursor.getColumnIndex(MediaStore.Audio.Media.ALBUM) : -1;
            while (cursor.moveToNext()) {
                long id = cursor.getLong(idCol);
                String name = cursor.getString(nameCol);
                if (name == null || name.isEmpty()) continue;
                Uri itemUri = ContentUris.withAppendedId(collection, id);
                JSObject item = new JSObject();
                item.put("uri", itemUri.toString());
                item.put("name", name);
                item.put("mimeType", mimeCol >= 0 ? cursor.getString(mimeCol) : (audio ? "audio/*" : "video/*"));
                item.put("size", sizeCol >= 0 ? cursor.getLong(sizeCol) : 0L);
                item.put("duration", durationCol >= 0 ? cursor.getLong(durationCol) : 0L);
                item.put("folder", pathCol >= 0 ? cursor.getString(pathCol) : "Internal Storage");
                item.put("artist", artistCol >= 0 ? cursor.getString(artistCol) : "");
                item.put("album", albumCol >= 0 ? cursor.getString(albumCol) : "");
                item.put("mediaType", audio ? "audio" : "video");
                output.put(item);
            }
        } catch (SecurityException ignored) {
            // Permission may have been denied or limited by the operating system.
        }
    }

    @PluginMethod
    public void readFileChunk(PluginCall call) {
        String uriValue = call.getString("uri");
        Long offsetValue = call.getLong("offset");
        Integer lengthValue = call.getInt("length");

        if (uriValue == null || offsetValue == null || lengthValue == null || offsetValue < 0) {
            call.reject("A valid file URI, offset, and length are required.");
            return;
        }

        int requestedLength = Math.max(1, Math.min(lengthValue, MAX_CHUNK_BYTES));
        try (InputStream input = getContext().getContentResolver()
            .openInputStream(Uri.parse(uriValue))) {
            if (input == null) {
                call.reject("Could not open the selected media file.");
                return;
            }

            long remaining = offsetValue;
            while (remaining > 0) {
                long skipped = input.skip(remaining);
                if (skipped <= 0) {
                    if (input.read() == -1) break;
                    skipped = 1;
                }
                remaining -= skipped;
            }

            byte[] buffer = new byte[requestedLength];
            int total = 0;
            while (total < requestedLength) {
                int count = input.read(buffer, total, requestedLength - total);
                if (count == -1) break;
                total += count;
            }

            byte[] actual = new byte[total];
            System.arraycopy(buffer, 0, actual, 0, total);
            JSObject result = new JSObject();
            result.put("data", Base64.encodeToString(actual, Base64.NO_WRAP));
            result.put("bytesRead", total);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Could not read media file: " + error.getMessage(), error);
        }
    }

    private boolean isSupportedMedia(String name, String mimeType) {
        String lower = name.toLowerCase(Locale.ROOT);
        String extension = lower.contains(".")
            ? lower.substring(lower.lastIndexOf('.') + 1)
            : "";

        return (mimeType != null && (mimeType.startsWith("audio/") || mimeType.startsWith("video/")))
            || extension.matches("mp3|wav|flac|aac|m4a|ogg|opus|webm|mp4|mkv|avi|mov|m4v");
    }

    private String resolveMimeType(String name, String suppliedType) {
        if (suppliedType != null && !suppliedType.isEmpty()) return suppliedType;
        String extension = MimeTypeMap.getFileExtensionFromUrl(name);
        String resolved = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension);
        return resolved == null ? "application/octet-stream" : resolved;
    }

    private String getSavedTreeUri() {
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS, 0);
        return prefs.getString(TREE_URI_KEY, null);
    }

    private void saveTreeUri(String uri) {
        getContext().getSharedPreferences(PREFS, 0)
            .edit()
            .putString(TREE_URI_KEY, uri)
            .apply();
    }

    private void clearSavedTreeUri() {
        getContext().getSharedPreferences(PREFS, 0)
            .edit()
            .remove(TREE_URI_KEY)
            .apply();
    }
}
