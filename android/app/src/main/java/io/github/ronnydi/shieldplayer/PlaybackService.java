package io.github.ronnydi.shieldplayer;

import android.app.ActivityOptions;
import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import androidx.annotation.Nullable;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.ForwardingPlayer;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.Metadata;
import androidx.media3.common.Player;
import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;
import androidx.annotation.OptIn;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.extractor.metadata.icy.IcyInfo;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import io.github.ronnydi.shieldplayer.smb.ShareUnavailableException;
import io.github.ronnydi.shieldplayer.smb.ShieldDataSourceFactory;
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;

/**
 * Afspelen op de achtergrond.
 *
 * Een Android "foreground service" met daarin ExoPlayer en een MediaSession
 * (Media3). Daardoor:
 *  - speelt de muziek door als je naar het startscherm of een andere app gaat,
 *    en ook als Android de app zelf (de WebView) opruimt;
 *  - werken play/pauze/volgende op de remote overal, ook buiten de app;
 *  - toont Android TV een "Nu aan het spelen"-kaart met titel en artiest;
 *  - pauzeert de muziek netjes als een andere app geluid gaat maken (audio focus).
 *
 * De app praat ermee via {@link NativePlayerPlugin} (een MediaController).
 * Media3 regelt zelf de melding en het voorgrond-zijn van de service.
 */
public class PlaybackService extends MediaSessionService {

    private static final long SEEK_MS = 10_000;

    @Nullable
    private MediaSession session;

    private final Handler main = new Handler(Looper.getMainLooper());

    @Override
    public void onCreate() {
        super.onCreate();
        session = buildSession();
    }

    @OptIn(markerClass = UnstableApi.class)
    private MediaSession buildSession() {
        ExoPlayer exo = new ExoPlayer.Builder(this)
            .setAudioAttributes(
                new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(),
                /* handleAudioFocus= */ true
            )
            .setHandleAudioBecomingNoisy(true) // koptelefoon eruit = pauze
            .setWakeMode(C.WAKE_MODE_LOCAL) // CPU wakker houden tijdens afspelen
            .setSeekForwardIncrementMs(SEEK_MS)
            .setSeekBackIncrementMs(SEEK_MS)
            // Ook smb://-adressen (netwerkmappen) kunnen afspelen
            .setMediaSourceFactory(
                new DefaultMediaSourceFactory(new ShieldDataSourceFactory(this)).setLoadErrorHandlingPolicy(new NoRetryWhenShareOffline())
            )
            .build();
        exo.addListener(
            new Player.Listener() {
                /** Internetradio: het nummer dat de zender nu speelt (ICY "StreamTitle"). */
                @Override
                public void onMetadata(Metadata metadata) {
                    for (int i = 0; i < metadata.length(); i++) {
                        if (metadata.get(i) instanceof IcyInfo) showStreamTitle(exo, ((IcyInfo) metadata.get(i)).title);
                    }
                }
            }
        );

        // "Stoppen" (knop op de Nu aan het spelen-kaart, of de stoptoets) zet
        // een Media3-speler alleen stil; de sessie en de kaart blijven dan staan.
        // De app zelf roept stop() nooit aan, dus hier echt alles afsluiten.
        Player player = new ForwardingPlayer(exo) {
            @Override
            public void stop() {
                super.stop();
                main.post(PlaybackService.this::endSession);
            }
        };

        return new MediaSession.Builder(this, player)
            .setSessionActivity(openAppIntent())
            .setCallback(new SessionCallback())
            .build();
    }

    /**
     * Media3 laat de titel uit het item (de zendernaam) voorgaan op de titel
     * uit de stream. Daarom zetten we het nummer zelf in het item: de kaart,
     * de melding en de app tonen dan "Nummer · Artiest · Zender". Alleen de
     * gegevens veranderen; het afspelen loopt gewoon door.
     */
    private static void showStreamTitle(ExoPlayer exo, @Nullable String raw) {
        MediaItem item = exo.getCurrentMediaItem();
        if (item == null || !item.mediaId.startsWith("radio:")) return;
        MediaMetadata md = item.mediaMetadata;
        CharSequence station = md.station != null ? md.station : md.title;
        String text = raw == null ? "" : raw.trim();
        String title;
        String artist;
        int dash = text.indexOf(" - ");
        if (text.isEmpty()) {
            title = String.valueOf(station);
            artist = "";
        } else if (dash > 0) {
            artist = text.substring(0, dash).trim();
            title = text.substring(dash + 3).trim();
        } else {
            title = text;
            artist = "";
        }
        if (title.contentEquals(md.title == null ? "" : md.title) && artist.contentEquals(md.artist == null ? "" : md.artist)) return;
        MediaMetadata updated = md.buildUpon().setTitle(title).setArtist(artist).setAlbumTitle(station).build();
        exo.replaceMediaItem(exo.getCurrentMediaItemIndex(), item.buildUpon().setMediaMetadata(updated).build());
    }

    /**
     * "Openen" op de kaart / tik op de melding: start de app zoals het
     * startscherm dat doet. Zonder FLAG_ACTIVITY_NEW_TASK weigert Android het
     * starten van buiten de app.
     */
    private PendingIntent openAppIntent() {
        Intent open = new Intent(this, MainActivity.class)
            .setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LEANBACK_LAUNCHER)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        Bundle options = null;
        if (Build.VERSION.SDK_INT >= 34) {
            // Android 14+: de app mag zichzelf via deze PendingIntent naar voren halen.
            int mode = Build.VERSION.SDK_INT >= 36
                ? ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOW_ALWAYS
                : 1; // MODE_BACKGROUND_ACTIVITY_START_ALLOWED (Android 14-15)
            options = ActivityOptions.makeBasic().setPendingIntentCreatorBackgroundActivityStartMode(mode).toBundle();
        }
        return PendingIntent.getActivity(this, 0, open, flags, options);
    }

    @Nullable
    @Override
    public MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) {
        if (session == null) session = buildSession(); // na een stop: opnieuw beginnen
        return session;
    }

    /**
     * Gestopt: sessie weg (en daarmee de kaart en de melding), service stoppen,
     * en de app sluiten als die niet in beeld is.
     */
    private void endSession() {
        MediaSession s = session;
        if (s == null) return;
        session = null;
        removeSession(s);
        s.getPlayer().release();
        s.release(); // verbonden controllers (de app) krijgen onDisconnected
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
        MainActivity.finishIfInBackground();
    }

    /** App weggeveegd uit "recent": doorspelen als er muziek speelt, anders stoppen. */
    @Override
    public void onTaskRemoved(@Nullable Intent rootIntent) {
        Player player = session != null ? session.getPlayer() : null;
        if (player == null || !player.getPlayWhenReady() || player.getMediaItemCount() == 0
            || player.getPlaybackState() == Player.STATE_ENDED) {
            stopSelf();
        }
    }

    @Override
    public void onDestroy() {
        main.removeCallbacksAndMessages(null);
        if (session != null) {
            session.getPlayer().release();
            session.release();
            session = null;
        }
        super.onDestroy();
    }

    @OptIn(markerClass = UnstableApi.class)
    private static final class SessionCallback implements MediaSession.Callback {

        /**
         * Iedereen mag de speler bedienen. Media3 geeft "niet vertrouwde"
         * bedieners standaard alleen leesrechten; op de Shield valt daar ook
         * de Nu aan het spelen-kaart (com.google.android.tvrecommendations)
         * onder, waardoor "Stoppen" stilletjes werd genegeerd.
         */
        @Override
        public ListenableFuture<MediaSession.ConnectionResult> onConnectAsync(MediaSession s, MediaSession.ControllerInfo c) {
            return Futures.immediateFuture(
                new MediaSession.ConnectionResult.AcceptedResultBuilder(s)
                    .setAvailableSessionCommands(MediaSession.ConnectionResult.DEFAULT_SESSION_COMMANDS)
                    .setAvailablePlayerCommands(MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS)
                    .build()
            );
        }
    }

    /**
     * Is een netwerkmap niet bereikbaar, dan niet nog drie keer opnieuw
     * proberen (dat duurde minuten zonder dat er iets gebeurde), maar meteen
     * een fout geven: de app meldt dan dat de netwerkmap offline is.
     */
    @OptIn(markerClass = UnstableApi.class)
    private static final class NoRetryWhenShareOffline extends DefaultLoadErrorHandlingPolicy {

        @Override
        public long getRetryDelayMsFor(LoadErrorInfo info) {
            if (ShareUnavailableException.isIn(info.exception)) return C.TIME_UNSET;
            return super.getRetryDelayMsFor(info);
        }
    }
}
