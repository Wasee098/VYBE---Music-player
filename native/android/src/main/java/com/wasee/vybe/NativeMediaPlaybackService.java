package com.wasee.vybe;

import android.content.Intent;
import android.net.Uri;
import android.os.IBinder;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

public class NativeMediaPlaybackService extends MediaSessionService {
    public static final String ACTION_SET_QUEUE = "com.wasee.vybe.SET_QUEUE";
    public static final String ACTION_PLAY = "com.wasee.vybe.PLAY";
    public static final String ACTION_PAUSE = "com.wasee.vybe.PAUSE";
    public static final String ACTION_NEXT = "com.wasee.vybe.NEXT";
    public static final String ACTION_PREVIOUS = "com.wasee.vybe.PREVIOUS";
    public static final String ACTION_SEEK = "com.wasee.vybe.SEEK";
    public static final String EXTRA_QUEUE = "queue";
    public static final String EXTRA_INDEX = "index";
    public static final String EXTRA_AUTOPLAY = "autoplay";
    public static final String EXTRA_POSITION = "position";

    public static volatile ExoPlayer activePlayer;
    private ExoPlayer player;
    private MediaSession mediaSession;

    @Override
    public void onCreate() {
        super.onCreate();
        player = new ExoPlayer.Builder(this).build();
        activePlayer = player;
        player.setAudioAttributes(
            androidx.media3.common.AudioAttributes.DEFAULT,
            true
        );
        mediaSession = new MediaSession.Builder(this, player).build();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        int serviceResult = super.onStartCommand(intent, flags, startId);
        if (intent != null) {
            String action = intent.getAction();
            if (ACTION_SET_QUEUE.equals(action)) {
                setQueue(intent.getStringExtra(EXTRA_QUEUE),
                    intent.getIntExtra(EXTRA_INDEX, 0),
                    intent.getBooleanExtra(EXTRA_AUTOPLAY, true));
            } else if (ACTION_PLAY.equals(action)) {
                if (player != null) player.play();
            } else if (ACTION_PAUSE.equals(action)) {
                if (player != null) player.pause();
            } else if (ACTION_NEXT.equals(action)) {
                if (player != null && player.hasNextMediaItem()) player.seekToNextMediaItem();
            } else if (ACTION_PREVIOUS.equals(action)) {
                if (player != null && player.hasPreviousMediaItem()) player.seekToPreviousMediaItem();
                else if (player != null) player.seekTo(0);
            } else if (ACTION_SEEK.equals(action)) {
                if (player != null) player.seekTo(Math.max(0L, intent.getLongExtra(EXTRA_POSITION, 0L)));
            }
        }
        return serviceResult;
    }

    private void setQueue(String rawQueue, int startIndex, boolean autoplay) {
        if (player == null || rawQueue == null) return;
        try {
            JSONArray source = new JSONArray(rawQueue);
            List<MediaItem> items = new ArrayList<>();
            for (int i = 0; i < source.length(); i++) {
                JSONObject track = source.getJSONObject(i);
                String uri = track.optString("uri", "");
                if (uri.isEmpty()) continue;

                MediaMetadata.Builder metadata = new MediaMetadata.Builder()
                    .setTitle(track.optString("title", "Unknown track"))
                    .setArtist(track.optString("artist", "Unknown artist"))
                    .setAlbumTitle(track.optString("album", "Unknown album"));

                String artwork = track.optString("artworkUri", "");
                if (!artwork.isEmpty()) {
                    try {
                        metadata.setArtworkUri(Uri.parse(artwork));
                    } catch (Exception ignored) {
                        // Artwork is optional; audio playback must still work.
                    }
                }

                items.add(new MediaItem.Builder()
                    .setUri(Uri.parse(uri))
                    .setMediaId(track.optString("id", "track-" + i))
                    .setMediaMetadata(metadata.build())
                    .build());
            }

            if (items.isEmpty()) return;
            int safeIndex = Math.max(0, Math.min(startIndex, items.size() - 1));
            player.setMediaItems(items, safeIndex, 0L);
            player.prepare();
            if (autoplay) player.play();
            else player.pause();
        } catch (Exception ignored) {
            // Invalid queue data must not crash the playback service.
        }
    }

    @Nullable
    @Override
    public MediaSession onGetSession(@NonNull MediaSession.ControllerInfo controllerInfo) {
        return mediaSession;
    }

    @Override
    public void onTaskRemoved(@Nullable Intent rootIntent) {
        if (player != null && !player.getPlayWhenReady()) {
            stopSelf();
        }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        if (mediaSession != null) {
            mediaSession.release();
            mediaSession = null;
        }
        if (player != null) {
            if (activePlayer == player) activePlayer = null;
            player.release();
            player = null;
        }
        super.onDestroy();
    }
}
