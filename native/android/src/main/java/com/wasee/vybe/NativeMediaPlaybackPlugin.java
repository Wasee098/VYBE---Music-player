package com.wasee.vybe;

import android.Manifest;
import android.content.ComponentName;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;

import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.media3.common.MediaItem;
import androidx.media3.common.Player;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionCommand;
import androidx.media3.session.SessionToken;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.common.util.concurrent.ListenableFuture;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(
    name = "NativeMediaPlayback",
    permissions = {
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class NativeMediaPlaybackPlugin extends Plugin {
    private static final int MAX_NATIVE_QUEUE_ITEMS = 500;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private ListenableFuture<MediaController> controllerFuture;
    private MediaController mediaController;

    private interface ControllerAction {
        void run(@NonNull MediaController controller);
    }

    private void withController(@NonNull PluginCall call, @NonNull ControllerAction action) {
        mainHandler.post(() -> {
            if (mediaController != null && mediaController.isConnected()) {
                try {
                    action.run(mediaController);
                } catch (Exception error) {
                    call.reject("Native playback error: " + error.getMessage(), error);
                }
                return;
            }
            if (mediaController != null && !mediaController.isConnected()) {
                mediaController = null;
                if (controllerFuture != null) {
                    MediaController.releaseFuture(controllerFuture);
                    controllerFuture = null;
                }
            }

            if (getContext() == null) {
                call.reject("Android context is unavailable.");
                return;
            }

            try {
                if (controllerFuture == null) {
                    SessionToken token = new SessionToken(
                        getContext(),
                        new ComponentName(getContext(), NativeMediaPlaybackService.class)
                    );
                    controllerFuture = new MediaController.Builder(getContext(), token).buildAsync();
                }

                final ListenableFuture<MediaController> activeFuture = controllerFuture;
                activeFuture.addListener(() -> {
                    try {
                        MediaController controller = activeFuture.get();
                        mediaController = controller;
                        action.run(controller);
                    } catch (Exception error) {
                        controllerFuture = null;
                        mediaController = null;
                        call.reject("Could not connect to playback service: " + error.getMessage(), error);
                    }
                }, ContextCompat.getMainExecutor(getContext()));
            } catch (Exception error) {
                controllerFuture = null;
                call.reject("Could not initialize playback controller: " + error.getMessage(), error);
            }
        });
    }

    private static int parseRepeatMode(String mode) {
        if ("one".equals(mode)) return Player.REPEAT_MODE_ONE;
        if ("all".equals(mode)) return Player.REPEAT_MODE_ALL;
        return Player.REPEAT_MODE_OFF;
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33) {
            JSObject result = new JSObject();
            result.put("granted", true);
            result.put("notRequired", true);
            call.resolve(result);
            return;
        }
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject result = new JSObject();
            result.put("granted", true);
            result.put("notRequired", false);
            call.resolve(result);
            return;
        }
        requestPermissionForAlias("notifications", call, "handleNotificationPermissionResult");
    }

    @PermissionCallback
    private void handleNotificationPermissionResult(PluginCall call) {
        if (call == null) return;
        boolean granted = getPermissionState("notifications") == PermissionState.GRANTED;
        JSObject result = new JSObject();
        result.put("granted", granted);
        result.put("notRequired", false);
        call.resolve(result);
    }

    @PluginMethod
    public void setQueue(PluginCall call) {
        JSArray queue = call.getArray("queue");
        Integer index = call.getInt("index", 0);
        Boolean autoplay = call.getBoolean("autoplay", true);
        Long positionMs = call.getLong("positionMs", 0L);
        String repeatMode = call.getString("repeatMode", "off");
        Boolean shuffle = call.getBoolean("shuffle", false);

        if (queue == null || queue.length() == 0) {
            call.reject("A non-empty playback queue is required.");
            return;
        }

        try {
            List<MediaItem> items = new ArrayList<>();
            int limit = Math.min(queue.length(), MAX_NATIVE_QUEUE_ITEMS);
            for (int i = 0; i < limit; i++) {
                JSONObject track = queue.getJSONObject(i);
                String uri = track.optString("uri", "");
                if (uri.isEmpty()) continue;

                items.add(NativeMediaPlaybackService.buildMediaItem(
                    track.optString("id", "track-" + i),
                    uri,
                    track.optString("title", "Unknown track"),
                    track.optString("artist", "Unknown artist"),
                    track.optString("album", "Unknown album"),
                    track.optString("artworkUri", ""),
                    track.optString("artworkDataBase64", "")
                ));
            }

            if (items.isEmpty()) {
                call.reject("No playable URIs were provided in the playback queue.");
                return;
            }

            int safeIndex = Math.max(0, Math.min(index == null ? 0 : index, items.size() - 1));
            NativeMediaPlaybackService.stagePendingQueue(
                new NativeMediaPlaybackService.PendingQueue(
                    items,
                    safeIndex,
                    positionMs == null ? 0L : Math.max(0L, positionMs),
                    autoplay == null || autoplay,
                    parseRepeatMode(repeatMode),
                    Boolean.TRUE.equals(shuffle)
                )
            );

            withController(call, controller -> {
                controller.sendCustomCommand(
                    new SessionCommand(NativeMediaPlaybackService.COMMAND_APPLY_PENDING_QUEUE, Bundle.EMPTY),
                    Bundle.EMPTY
                );
                call.resolve();
            });
        } catch (Exception error) {
            call.reject("Could not stage native playback queue: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void play(PluginCall call) {
        withController(call, controller -> {
            controller.play();
            call.resolve();
        });
    }

    @PluginMethod
    public void pause(PluginCall call) {
        withController(call, controller -> {
            controller.pause();
            call.resolve();
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        withController(call, controller -> {
            controller.sendCustomCommand(
                new SessionCommand(NativeMediaPlaybackService.COMMAND_STOP_RESET, Bundle.EMPTY),
                Bundle.EMPTY
            );
            call.resolve();
        });
    }

    @PluginMethod
    public void next(PluginCall call) {
        withController(call, controller -> {
            if (controller.hasNextMediaItem()) {
                controller.seekToNextMediaItem();
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void previous(PluginCall call) {
        withController(call, controller -> {
            if (controller.getCurrentPosition() > 3000L) {
                controller.seekTo(0L);
            } else if (controller.hasPreviousMediaItem()) {
                controller.seekToPreviousMediaItem();
            } else {
                controller.seekTo(0L);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void seekTo(PluginCall call) {
        Long position = call.getLong("positionMs");
        if (position == null || position < 0) {
            call.reject("A valid seek position is required.");
            return;
        }
        final long safePos = Math.max(0L, position);
        withController(call, controller -> {
            controller.seekTo(safePos);
            call.resolve();
        });
    }

    @PluginMethod
    public void setRepeatMode(PluginCall call) {
        final int mode = parseRepeatMode(call.getString("mode", "off"));
        withController(call, controller -> {
            controller.setRepeatMode(mode);
            call.resolve();
        });
    }

    @PluginMethod
    public void setShuffleMode(PluginCall call) {
        final boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        withController(call, controller -> {
            controller.setShuffleModeEnabled(enabled);
            call.resolve();
        });
    }

    @PluginMethod
    public void getState(PluginCall call) {
        mainHandler.post(() -> {
            JSObject state = new JSObject();
            Player player = (mediaController != null && mediaController.isConnected())
                ? mediaController
                : NativeMediaPlaybackService.activePlayer;

            if (player == null) {
                state.put("available", false);
            } else {
                long durationMs = player.getDuration();
                state.put("available", true);
                state.put("positionMs", Math.max(0L, player.getCurrentPosition()));
                state.put("durationMs", durationMs > 0 ? durationMs : 0L);
                state.put("isPlaying", player.isPlaying());
                state.put("mediaId", player.getCurrentMediaItem() == null ? "" : player.getCurrentMediaItem().mediaId);
                state.put("index", Math.max(0, player.getCurrentMediaItemIndex()));
                state.put("repeatMode",
                    player.getRepeatMode() == Player.REPEAT_MODE_ONE ? "one"
                        : player.getRepeatMode() == Player.REPEAT_MODE_ALL ? "all" : "off");
                state.put("shuffleEnabled", player.getShuffleModeEnabled());
            }
            call.resolve(state);
        });
    }

    @Override
    protected void handleOnDestroy() {
        mainHandler.post(() -> {
            if (controllerFuture != null) {
                MediaController.releaseFuture(controllerFuture);
                controllerFuture = null;
            }
            mediaController = null;
        });
        super.handleOnDestroy();
    }
}
