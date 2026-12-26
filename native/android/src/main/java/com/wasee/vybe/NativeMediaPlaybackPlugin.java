package com.wasee.vybe;

import android.content.Intent;
import android.os.Build;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.PluginMethod;

@CapacitorPlugin(name = "NativeMediaPlayback")
public class NativeMediaPlaybackPlugin extends Plugin {
    private void sendCommand(String action) {
        Intent intent = new Intent(getContext(), NativeMediaPlaybackService.class);
        intent.setAction(action);
        getContext().startService(intent);
    }

    @PluginMethod
    public void setQueue(PluginCall call) {
        JSArray queue = call.getArray("queue");
        Integer index = call.getInt("index", 0);
        Boolean autoplay = call.getBoolean("autoplay", true);
        if (queue == null || queue.length() == 0) {
            call.reject("A non-empty playback queue is required.");
            return;
        }

        Intent intent = new Intent(getContext(), NativeMediaPlaybackService.class);
        intent.setAction(NativeMediaPlaybackService.ACTION_SET_QUEUE);
        intent.putExtra(NativeMediaPlaybackService.EXTRA_QUEUE, queue.toString());
        intent.putExtra(NativeMediaPlaybackService.EXTRA_INDEX, index == null ? 0 : index);
        intent.putExtra(NativeMediaPlaybackService.EXTRA_AUTOPLAY, autoplay == null || autoplay);

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                getContext().startForegroundService(intent);
            } else {
                getContext().startService(intent);
            }
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not start native playback: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void play(PluginCall call) {
        sendCommand(NativeMediaPlaybackService.ACTION_PLAY);
        call.resolve();
    }

    @PluginMethod
    public void pause(PluginCall call) {
        sendCommand(NativeMediaPlaybackService.ACTION_PAUSE);
        call.resolve();
    }

    @PluginMethod
    public void next(PluginCall call) {
        sendCommand(NativeMediaPlaybackService.ACTION_NEXT);
        call.resolve();
    }

    @PluginMethod
    public void previous(PluginCall call) {
        sendCommand(NativeMediaPlaybackService.ACTION_PREVIOUS);
        call.resolve();
    }

    @PluginMethod
    public void seekTo(PluginCall call) {
        Long position = call.getLong("positionMs");
        if (position == null || position < 0) {
            call.reject("A valid seek position is required.");
            return;
        }
        Intent intent = new Intent(getContext(), NativeMediaPlaybackService.class);
        intent.setAction(NativeMediaPlaybackService.ACTION_SEEK);
        intent.putExtra(NativeMediaPlaybackService.EXTRA_POSITION, position);
        getContext().startService(intent);
        call.resolve();
    }

    @PluginMethod
    public void getState(PluginCall call) {
        androidx.media3.exoplayer.ExoPlayer player = NativeMediaPlaybackService.activePlayer;
        JSObject state = new JSObject();
        if (player == null) {
            state.put("available", false);
        } else {
            state.put("available", true);
            state.put("positionMs", Math.max(0L, player.getCurrentPosition()));
            state.put("durationMs", Math.max(0L, player.getDuration()));
            state.put("isPlaying", player.isPlaying());
            state.put("mediaId", player.getCurrentMediaItem() == null ? "" : player.getCurrentMediaItem().mediaId);
            state.put("index", player.getCurrentMediaItemIndex());
        }
        call.resolve(state);
    }
}
