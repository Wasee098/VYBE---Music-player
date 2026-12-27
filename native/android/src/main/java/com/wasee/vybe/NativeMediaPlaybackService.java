package com.wasee.vybe;

import android.app.PendingIntent;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.session.DefaultMediaNotificationProvider;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;
import androidx.media3.session.SessionCommand;
import androidx.media3.session.SessionResult;

import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;

import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

public class NativeMediaPlaybackService extends MediaSessionService {
    public static final String COMMAND_APPLY_PENDING_QUEUE = "com.wasee.vybe.APPLY_PENDING_QUEUE";
    public static final String COMMAND_STOP_RESET = "com.wasee.vybe.STOP_RESET";
    public static final String NOTIFICATION_CHANNEL_ID = "vybe_media_playback";
    public static final int NOTIFICATION_ID = 1001;

    /**
     * Thread-safe in-process handoff so large queues never exceed Android's Binder
     * Intent extra size limit (TransactionTooLargeException).
     */
    public static final class PendingQueue {
        public final List<MediaItem> items;
        public final int startIndex;
        public final long startPositionMs;
        public final boolean autoplay;
        public final int repeatMode;
        public final boolean shuffleEnabled;

        public PendingQueue(
            List<MediaItem> items,
            int startIndex,
            long startPositionMs,
            boolean autoplay,
            int repeatMode,
            boolean shuffleEnabled
        ) {
            this.items = items;
            this.startIndex = startIndex;
            this.startPositionMs = Math.max(0L, startPositionMs);
            this.autoplay = autoplay;
            this.repeatMode = repeatMode;
            this.shuffleEnabled = shuffleEnabled;
        }
    }

    private static final AtomicReference<PendingQueue> pendingQueueRef = new AtomicReference<>(null);
    public static volatile ExoPlayer activePlayer;

    private ExoPlayer player;
    private MediaSession mediaSession;

    public static void stagePendingQueue(@NonNull PendingQueue queue) {
        pendingQueueRef.set(queue);
    }

    @Nullable
    public static PendingQueue peekPendingQueue() {
        return pendingQueueRef.get();
    }

    public static MediaItem buildMediaItem(
        @NonNull String id,
        @NonNull String uri,
        @NonNull String title,
        @NonNull String artist,
        @NonNull String album,
        @Nullable String artworkUri,
        @Nullable String artworkDataBase64
    ) {
        MediaMetadata.Builder metadata = new MediaMetadata.Builder()
            .setTitle(title.isEmpty() ? "Unknown track" : title)
            .setArtist(artist.isEmpty() ? "Unknown artist" : artist)
            .setAlbumTitle(album.isEmpty() ? "Unknown album" : album);

        boolean attachedArtwork = false;
        if (artworkUri != null && !artworkUri.isEmpty()) {
            try {
                metadata.setArtworkUri(Uri.parse(artworkUri));
                attachedArtwork = true;
            } catch (Exception ignored) {
                // Artwork is optional; audio playback must still work.
            }
        }

        if (!attachedArtwork && artworkDataBase64 != null && !artworkDataBase64.isEmpty()) {
            try {
                byte[] bytes = Base64.decode(artworkDataBase64, Base64.DEFAULT);
                if (bytes != null && bytes.length > 0 && bytes.length <= 262_144) {
                    metadata.setArtworkData(bytes, MediaMetadata.PICTURE_TYPE_FRONT_COVER);
                }
            } catch (Exception ignored) {
                // Ignore invalid embedded image data.
            }
        }

        return new MediaItem.Builder()
            .setUri(Uri.parse(uri))
            .setMediaId(id)
            .setMediaMetadata(metadata.build())
            .build();
    }

    @Override
    public void onCreate() {
        super.onCreate();

        AudioAttributes audioAttributes = new AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .build();

        player = new ExoPlayer.Builder(this)
            .setAudioAttributes(audioAttributes, true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_LOCAL)
            .build();
        activePlayer = player;

        DefaultMediaNotificationProvider notificationProvider =
            new DefaultMediaNotificationProvider.Builder(this)
                .setChannelId(NOTIFICATION_CHANNEL_ID)
                .setNotificationId(NOTIFICATION_ID)
                .build();
        notificationProvider.setSmallIcon(android.R.drawable.ic_media_play);
        setMediaNotificationProvider(notificationProvider);

        MediaSession.Callback callback = new MediaSession.Callback() {
            @NonNull
            @Override
            public MediaSession.ConnectionResult onConnect(
                @NonNull MediaSession session,
                @NonNull MediaSession.ControllerInfo controller
            ) {
                MediaSession.ConnectionResult defaults =
                    MediaSession.Callback.super.onConnect(session, controller);
                return new MediaSession.ConnectionResult.AcceptedResultBuilder(session)
                    .setAvailablePlayerCommands(defaults.availablePlayerCommands)
                    .setAvailableSessionCommands(
                        defaults.availableSessionCommands.buildUpon()
                            .add(new SessionCommand(COMMAND_APPLY_PENDING_QUEUE, Bundle.EMPTY))
                            .add(new SessionCommand(COMMAND_STOP_RESET, Bundle.EMPTY))
                            .build()
                    )
                    .build();
            }

            @NonNull
            @Override
            public ListenableFuture<SessionResult> onCustomCommand(
                @NonNull MediaSession session,
                @NonNull MediaSession.ControllerInfo controller,
                @NonNull SessionCommand customCommand,
                @NonNull Bundle args
            ) {
                if (COMMAND_APPLY_PENDING_QUEUE.equals(customCommand.customAction)) {
                    applyPendingQueue();
                    return Futures.immediateFuture(new SessionResult(SessionResult.RESULT_SUCCESS));
                }
                if (COMMAND_STOP_RESET.equals(customCommand.customAction)) {
                    stopAndClearQueue();
                    return Futures.immediateFuture(new SessionResult(SessionResult.RESULT_SUCCESS));
                }
                return MediaSession.Callback.super.onCustomCommand(session, controller, customCommand, args);
            }
        };

        mediaSession = new MediaSession.Builder(this, player)
            .setCallback(callback)
            .setSessionActivity(createSessionActivityPendingIntent())
            .build();

        // If a queue was staged just before service creation finished, apply it immediately.
        applyPendingQueue();
    }

    private PendingIntent createSessionActivityPendingIntent() {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getActivity(this, 0, launchIntent, flags);
    }

    private void applyPendingQueue() {
        PendingQueue pending = pendingQueueRef.getAndSet(null);
        if (player == null || pending == null || pending.items == null || pending.items.isEmpty()) {
            return;
        }
        int safeIndex = Math.max(0, Math.min(pending.startIndex, pending.items.size() - 1));
        player.setRepeatMode(pending.repeatMode);
        player.setShuffleModeEnabled(pending.shuffleEnabled);
        player.setMediaItems(pending.items, safeIndex, pending.startPositionMs);
        player.prepare();
        if (pending.autoplay) {
            player.play();
        } else {
            player.pause();
        }
    }

    private void stopAndClearQueue() {
        pendingQueueRef.set(null);
        if (player == null) return;
        player.pause();
        player.stop();
        player.clearMediaItems();
    }

    @Nullable
    @Override
    public MediaSession onGetSession(@NonNull MediaSession.ControllerInfo controllerInfo) {
        return mediaSession;
    }

    @Override
    public void onTaskRemoved(@Nullable Intent rootIntent) {
        if (player == null || !player.getPlayWhenReady() || player.getMediaItemCount() == 0) {
            stopSelf();
        }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        pendingQueueRef.set(null);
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
