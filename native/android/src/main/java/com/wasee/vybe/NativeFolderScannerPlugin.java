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
import com.getcapacitor.PermissionState;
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
    private static final Uri ALBUM_ART_URI = Uri.parse("content://media/external/audio/albumart");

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

    /**
     * Scans Android's indexed shared internal media returning lightweight metadata only
     * (no file contents or Base64 chunks are transferred to JavaScript).
     */
    @PluginMethod
    public void scanMediaStore(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33) {
            if (getPermissionState("audio") == PermissionState.GRANTED
                && getPermissionState("video") == PermissionState.GRANTED) {
                runMediaStoreQueryAsync(call, true, true);
                return;
            }
            requestPermissionForAliases(new String[] { "audio", "video" }, call, "handleMediaStorePermissions");
        } else {
            if (getPermissionState("legacy") == PermissionState.GRANTED) {
                runMediaStoreQueryAsync(call, true, true);
                return;
            }
            requestPermissionForAliases(new String[] { "legacy" }, call, "handleMediaStorePermissions");
        }
    }

    @PermissionCallback
    private void handleMediaStorePermissions(PluginCall call) {
        if (call == null) return;

        boolean audioGranted;
        boolean videoGranted;
        if (Build.VERSION.SDK_INT >= 33) {
            audioGranted = getPermissionState("audio") == PermissionState.GRANTED;
            videoGranted = getPermissionState("video") == PermissionState.GRANTED;
        } else {
            boolean legacyGranted = getPermissionState("legacy") == PermissionState.GRANTED;
            audioGranted = legacyGranted;
            videoGranted = legacyGranted;
        }

        if (!audioGranted && !videoGranted) {
            JSObject denied = new JSObject();
            denied.put("cancelled", false);
            denied.put("permissionDenied", true);
            denied.put("audioGranted", false);
            denied.put("videoGranted", false);
            denied.put("files", new JSArray());
            call.resolve(denied);
            return;
        }

        runMediaStoreQueryAsync(call, audioGranted, videoGranted);
    }

    private void runMediaStoreQueryAsync(PluginCall call, boolean audioGranted, boolean videoGranted) {
        if (getContext() == null) {
            call.reject("Android context is unavailable for media scanning.");
            return;
        }
        final android.content.ContentResolver resolver = getContext().getContentResolver();
        new Thread(() -> {
            try {
                call.resolve(queryMediaStore(resolver, audioGranted, videoGranted));
            } catch (Exception error) {
                call.reject("Could not scan device media: " + error.getMessage(), error);
            }
        }, "vybe-mediastore-scan").start();
    }

    private JSObject queryMediaStore(android.content.ContentResolver resolver, boolean audioGranted, boolean videoGranted) {
        JSArray files = new JSArray();

        if (audioGranted) {
            String[] audioProjection = new String[] {
                MediaStore.Audio.Media._ID,
                MediaStore.Audio.Media.DISPLAY_NAME,
                MediaStore.Audio.Media.TITLE,
                MediaStore.Audio.Media.MIME_TYPE,
                MediaStore.Audio.Media.SIZE,
                MediaStore.Audio.Media.DATE_MODIFIED,
                MediaStore.Audio.Media.DURATION,
                MediaStore.Audio.Media.ARTIST,
                MediaStore.Audio.Media.ALBUM,
                MediaStore.Audio.Media.ALBUM_ID,
                MediaStore.Audio.Media.RELATIVE_PATH,
                MediaStore.Audio.Media.BUCKET_DISPLAY_NAME
            };
            queryMediaCollection(resolver, MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                audioProjection, files, true);
        }

        if (videoGranted) {
            String[] videoProjection = new String[] {
                MediaStore.Video.Media._ID,
                MediaStore.Video.Media.DISPLAY_NAME,
                MediaStore.Video.Media.TITLE,
                MediaStore.Video.Media.MIME_TYPE,
                MediaStore.Video.Media.SIZE,
                MediaStore.Video.Media.DATE_MODIFIED,
                MediaStore.Video.Media.DURATION,
                MediaStore.Video.Media.WIDTH,
                MediaStore.Video.Media.HEIGHT,
                MediaStore.Video.Media.RELATIVE_PATH,
                MediaStore.Video.Media.BUCKET_DISPLAY_NAME
            };
            queryMediaCollection(resolver, MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
                videoProjection, files, false);
        }

        JSObject result = new JSObject();
        result.put("cancelled", false);
        result.put("permissionDenied", false);
        result.put("audioGranted", audioGranted);
        result.put("videoGranted", videoGranted);
        result.put("files", files);
        return result;
    }

    private void queryMediaCollection(android.content.ContentResolver resolver, Uri collection,
        String[] projection, JSArray output, boolean audio) {
        try (Cursor cursor = resolver.query(collection, projection, null, null,
            MediaStore.MediaColumns.DISPLAY_NAME + " COLLATE NOCASE ASC")) {
            if (cursor == null) return;

            int idCol = cursor.getColumnIndex(MediaStore.MediaColumns._ID);
            int nameCol = cursor.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME);
            int titleCol = cursor.getColumnIndex(MediaStore.MediaColumns.TITLE);
            int mimeCol = cursor.getColumnIndex(MediaStore.MediaColumns.MIME_TYPE);
            int sizeCol = cursor.getColumnIndex(MediaStore.MediaColumns.SIZE);
            int dateCol = cursor.getColumnIndex(MediaStore.MediaColumns.DATE_MODIFIED);
            int durationCol = cursor.getColumnIndex(MediaStore.MediaColumns.DURATION);
            int pathCol = cursor.getColumnIndex(MediaStore.MediaColumns.RELATIVE_PATH);
            int bucketCol = cursor.getColumnIndex(MediaStore.MediaColumns.BUCKET_DISPLAY_NAME);
            int artistCol = audio ? cursor.getColumnIndex(MediaStore.Audio.Media.ARTIST) : -1;
            int albumCol = audio ? cursor.getColumnIndex(MediaStore.Audio.Media.ALBUM) : -1;
            int albumIdCol = audio ? cursor.getColumnIndex(MediaStore.Audio.Media.ALBUM_ID) : -1;
            int widthCol = audio ? -1 : cursor.getColumnIndex(MediaStore.Video.Media.WIDTH);
            int heightCol = audio ? -1 : cursor.getColumnIndex(MediaStore.Video.Media.HEIGHT);

            if (idCol < 0 || nameCol < 0) return;

            while (cursor.moveToNext()) {
                long id = cursor.getLong(idCol);
                String name = cursor.getString(nameCol);
                if (name == null || name.isEmpty()) continue;

                String mime = mimeCol >= 0 ? cursor.getString(mimeCol) : null;
                if (!isSupportedMedia(name, mime)) continue;

                Uri itemUri = ContentUris.withAppendedId(collection, id);
                long size = sizeCol >= 0 ? Math.max(0L, cursor.getLong(sizeCol)) : 0L;
                long dateModifiedSec = dateCol >= 0 ? Math.max(0L, cursor.getLong(dateCol)) : 0L;
                long durationMs = durationCol >= 0 ? Math.max(0L, cursor.getLong(durationCol)) : 0L;

                String rawTitle = titleCol >= 0 ? cursor.getString(titleCol) : "";
                String title = rawTitle == null ? "" : rawTitle.trim();

                String folder = resolveFolderName(
                    pathCol >= 0 ? cursor.getString(pathCol) : null,
                    bucketCol >= 0 ? cursor.getString(bucketCol) : null
                );

                String artist = cleanUnknownTag(artistCol >= 0 ? cursor.getString(artistCol) : "");
                String album = cleanUnknownTag(albumCol >= 0 ? cursor.getString(albumCol) : "");

                JSObject item = new JSObject();
                item.put("id", String.valueOf(id));
                item.put("uri", itemUri.toString());
                item.put("name", name);
                item.put("title", title);
                item.put("mimeType", resolveMimeType(name, mime));
                item.put("size", size);
                item.put("duration", durationMs);
                item.put("dateModified", dateModifiedSec * 1000L);
                item.put("folder", folder);
                item.put("artist", artist);
                item.put("album", album);
                item.put("mediaType", audio ? "audio" : "video");

                if (audio && albumIdCol >= 0) {
                    long albumId = cursor.getLong(albumIdCol);
                    if (albumId > 0L) {
                        item.put("albumId", String.valueOf(albumId));
                        item.put("artworkUri", ContentUris.withAppendedId(ALBUM_ART_URI, albumId).toString());
                    }
                }

                if (!audio) {
                    int width = widthCol >= 0 ? cursor.getInt(widthCol) : 0;
                    int height = heightCol >= 0 ? cursor.getInt(heightCol) : 0;
                    if (width > 0) item.put("width", width);
                    if (height > 0) item.put("height", height);
                }

                output.put(item);
            }
        } catch (SecurityException | IllegalArgumentException ignored) {
            // Permission may have been revoked or OEM column layout may differ.
        }
    }

    private String resolveFolderName(String relativePath, String bucketName) {
        if (relativePath != null) {
            String trimmed = relativePath.trim();
            while (trimmed.endsWith("/")) {
                trimmed = trimmed.substring(0, trimmed.length() - 1).trim();
            }
            if (!trimmed.isEmpty()) return trimmed;
        }
        if (bucketName != null && !bucketName.trim().isEmpty()) {
            return bucketName.trim();
        }
        return "Internal Storage";
    }

    private String cleanUnknownTag(String value) {
        if (value == null) return "";
        String trimmed = value.trim();
        if (trimmed.equalsIgnoreCase("<unknown>")) return "";
        return trimmed;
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
