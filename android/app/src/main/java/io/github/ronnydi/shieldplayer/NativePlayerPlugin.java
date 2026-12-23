package io.github.ronnydi.shieldplayer;

import android.content.ComponentName;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.view.KeyEvent;
import androidx.core.content.ContextCompat;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.common.util.concurrent.ListenableFuture;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * NativePlayer – de brug tussen www/js/player.js en {@link PlaybackService}.
 *
 * JavaScript blijft de baas over de wachtrij (shuffle, "Hierna", enz.) en
 * geeft de native speler steeds de afspeelvolgorde door. De native speler
 * speelt die af, ook op de achtergrond, en meldt elke verandering terug met
 * het event "state" ({ playing, index, mediaId, position, duration, ended }).
 *
 * Alle MediaController-aanroepen gebeuren op de hoofdthread (dat eist Media3);
 * Capacitor roept plugin-methodes aan op een eigen thread, dus we posten.
 */
@CapacitorPlugin(name = "NativePlayer")
public class NativePlayerPlugin extends Plugin {

    private static final String TAG = "NativePlayer";
    private static NativePlayerPlugin instance;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final List<Consumer<MediaController>> pending = new ArrayList<>();
    private MediaController controller;
    private ListenableFuture<MediaController> connecting;

    @Override
    public void load() {
        instance = this;
        main.post(this::connect); // meteen verbinden: misschien speelt er al iets
    }

    @Override
    protected void handleOnDestroy() {
        if (instance == this) instance = null;
        main.post(() -> {
            if (controller != null) controller.release(); // de service speelt gewoon door
            controller = null;
        });
    }

    /* ---------------------------------------------------------------- verbinding */

    private void connect() {
        if (controller != null || connecting != null) return;
        SessionToken token = new SessionToken(getContext(), new ComponentName(getContext(), PlaybackService.class));
        connecting = new MediaController.Builder(getContext(), token)
            .setListener(
                new MediaController.Listener() {
                    @Override
                    public void onDisconnected(MediaController c) {
                        // De service is gestopt ("Stoppen" op de kaart). De
                        // volgende aanroep verbindt opnieuw; JS stuurt dan de
                        // wachtrij weer mee.
                        if (controller == c) controller = null;
                        c.release();
                        JSObject s = new JSObject();
                        s.put("playing", false);
                        s.put("playWhenReady", false);
                        s.put("index", -1);
                        s.put("count", 0);
                        s.put("position", 0);
                        s.put("duration", 0);
                        s.put("stopped", true);
                        notifyListeners("state", s, true);
                    }
                }
            )
            .buildAsync();
        connecting.addListener(
            () -> {
                try {
                    MediaController c = connecting.get();
                    controller = c;
                    c.addListener(
                        new Player.Listener() {
                            @Override
                            public void onEvents(Player player, Player.Events events) {
                                notifyListeners("state", state(), true);
                            }
                        }
                    );
                    for (Consumer<MediaController> fn : pending) fn.accept(controller);
                } catch (Exception e) {
                    Logger.error(TAG, "Kan niet verbinden met de afspeelservice", e);
                } finally {
                    pending.clear();
                    connecting = null;
                }
            },
            ContextCompat.getMainExecutor(getContext())
        );
    }

    /** Voert fn uit op de hoofdthread zodra de controller er is. */
    private void run(PluginCall call, Consumer<MediaController> fn) {
        main.post(() -> {
            Consumer<MediaController> safe = (c) -> {
                try {
                    fn.accept(c);
                } catch (Exception e) {
                    Logger.error(TAG, call.getMethodName() + " mislukt", e);
                    call.reject(e.getMessage(), e);
                }
            };
            if (controller != null) {
                safe.accept(controller);
            } else {
                pending.add(safe);
                connect();
            }
        });
    }

    /* ---------------------------------------------------------------- toestand */

    private JSObject state() {
        JSObject s = new JSObject();
        MediaController c = controller;
        if (c == null) return s;
        MediaItem item = c.getCurrentMediaItem();
        long duration = c.getDuration();
        s.put("playing", c.isPlaying());
        s.put("playWhenReady", c.getPlayWhenReady());
        s.put("index", item != null ? c.getCurrentMediaItemIndex() : -1);
        s.put("mediaId", item != null ? item.mediaId : null);
        s.put("position", c.getCurrentPosition() / 1000.0);
        s.put("duration", duration == C.TIME_UNSET ? 0 : duration / 1000.0);
        s.put("ended", c.getPlaybackState() == Player.STATE_ENDED);
        s.put("count", c.getMediaItemCount());
        // Internetradio: het nummer dat de zender nu speelt (zie PlaybackService.showStreamTitle)
        if (item != null && item.mediaId.startsWith("radio:")) {
            MediaMetadata md = c.getMediaMetadata();
            s.put("metaTitle", md.title != null ? md.title.toString() : "");
            s.put("metaArtist", md.artist != null ? md.artist.toString() : "");
        }
        PlaybackException err = c.getPlayerError();
        s.put("error", err != null ? err.getErrorCodeName() : null);
        return s;
    }

    /** { ...state, ids?: [...] } – met withQueue: true ook de mediaId's van de hele wachtrij. */
    @PluginMethod
    public void getState(PluginCall call) {
        boolean withQueue = call.getBoolean("withQueue", false);
        run(call, (c) -> {
            JSObject s = state();
            if (withQueue) {
                JSArray ids = new JSArray();
                for (int i = 0; i < c.getMediaItemCount(); i++) ids.put(c.getMediaItemAt(i).mediaId);
                s.put("ids", ids);
            }
            call.resolve(s);
        });
    }

    /* ---------------------------------------------------------------- wachtrij */

    /**
     * { tracks: [{ id, uri, title, artist, album, albumArtist, artUri }], index, position (s), play }
     * Speelt het huidige nummer al, dan wordt alleen de rest eromheen vervangen
     * (zonder hapering), bijvoorbeeld bij shuffle aan/uit.
     */
    @PluginMethod
    public void setQueue(PluginCall call) {
        List<MediaItem> items;
        try {
            items = toItems(call.getArray("tracks", new JSArray()));
        } catch (JSONException e) {
            call.reject("Invalid tracks", e);
            return;
        }
        int index = Math.max(0, Math.min(call.getInt("index", 0), Math.max(0, items.size() - 1)));
        long position = (long) (call.getDouble("position", 0.0) * 1000);
        boolean play = call.getBoolean("play", true);

        run(call, (c) -> {
            if (items.isEmpty()) {
                c.clearMediaItems();
                call.resolve();
                return;
            }
            MediaItem current = c.getCurrentMediaItem();
            if (current != null && current.mediaId.equals(items.get(index).mediaId)) {
                int cur = c.getCurrentMediaItemIndex();
                c.removeMediaItems(cur + 1, c.getMediaItemCount());
                c.removeMediaItems(0, cur);
                c.addMediaItems(0, items.subList(0, index));
                c.addMediaItems(items.subList(index + 1, items.size()));
            } else {
                c.setMediaItems(items, index, position);
                c.prepare();
                if (play) c.play();
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void insert(PluginCall call) {
        MediaItem item;
        try {
            item = toItem(call.getObject("track"));
        } catch (JSONException e) {
            call.reject("Invalid track", e);
            return;
        }
        int index = call.getInt("index", -1);
        run(call, (c) -> {
            if (index < 0 || index >= c.getMediaItemCount()) c.addMediaItem(item);
            else c.addMediaItem(index, item);
            call.resolve();
        });
    }

    @PluginMethod
    public void remove(PluginCall call) {
        int index = call.getInt("index", -1);
        run(call, (c) -> {
            if (index >= 0 && index < c.getMediaItemCount()) c.removeMediaItem(index);
            call.resolve();
        });
    }

    /* ---------------------------------------------------------------- bediening */

    @PluginMethod
    public void skipTo(PluginCall call) {
        int index = call.getInt("index", 0);
        run(call, (c) -> {
            if (index >= 0 && index < c.getMediaItemCount()) {
                c.seekToDefaultPosition(index);
                if (c.getPlaybackState() == Player.STATE_IDLE) c.prepare();
                c.play();
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void toggle(PluginCall call) {
        run(call, (c) -> {
            togglePlayback(c);
            call.resolve();
        });
    }

    @PluginMethod
    public void pause(PluginCall call) {
        run(call, (c) -> {
            c.pause();
            call.resolve();
        });
    }

    @PluginMethod
    public void seekTo(PluginCall call) {
        long ms = (long) (call.getDouble("position", 0.0) * 1000);
        run(call, (c) -> {
            c.seekTo(Math.max(0, ms));
            call.resolve();
        });
    }

    @PluginMethod
    public void setRepeat(PluginCall call) {
        String mode = call.getString("mode", "off");
        run(call, (c) -> {
            c.setRepeatMode(
                "one".equals(mode) ? Player.REPEAT_MODE_ONE : "all".equals(mode) ? Player.REPEAT_MODE_ALL : Player.REPEAT_MODE_OFF
            );
            call.resolve();
        });
    }

    private static void togglePlayback(MediaController c) {
        if (c.isPlaying()) {
            c.pause();
            return;
        }
        if (c.getPlaybackState() == Player.STATE_ENDED) c.seekToDefaultPosition(0);
        if (c.getPlaybackState() == Player.STATE_IDLE) c.prepare();
        c.play();
    }

    /* ---------------------------------------------------------------- remote */

    /**
     * Media-toetsen van de remote terwijl de app op de voorgrond staat (zie
     * MainActivity). Zo gaat elke druk precies één weg: naar de native speler.
     * Op de achtergrond stuurt Android ze zelf naar de MediaSession.
     *
     * @return true als de toets is afgehandeld
     */
    static boolean handleMediaKey(KeyEvent event) {
        NativePlayerPlugin p = instance;
        MediaController c = p != null ? p.controller : null;
        if (c == null || c.getMediaItemCount() == 0) return false; // nog niets geladen: laat JS het doen
        int code = event.getKeyCode();
        boolean media =
            code == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE ||
            code == KeyEvent.KEYCODE_MEDIA_PLAY ||
            code == KeyEvent.KEYCODE_MEDIA_PAUSE ||
            code == KeyEvent.KEYCODE_MEDIA_NEXT ||
            code == KeyEvent.KEYCODE_MEDIA_PREVIOUS ||
            code == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD ||
            code == KeyEvent.KEYCODE_MEDIA_REWIND;
        if (!media) return false;
        if (event.getAction() != KeyEvent.ACTION_DOWN) return true;
        boolean first = event.getRepeatCount() == 0;
        switch (code) {
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
                if (first) togglePlayback(c);
                break;
            case KeyEvent.KEYCODE_MEDIA_PLAY:
                if (first && !c.isPlaying()) togglePlayback(c);
                break;
            case KeyEvent.KEYCODE_MEDIA_PAUSE:
                if (first) c.pause();
                break;
            case KeyEvent.KEYCODE_MEDIA_NEXT:
                if (first) c.seekToNextMediaItem();
                break;
            case KeyEvent.KEYCODE_MEDIA_PREVIOUS:
                if (first) c.seekToPrevious();
                break;
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
                c.seekForward(); // vasthouden = blijven spoelen
                break;
            case KeyEvent.KEYCODE_MEDIA_REWIND:
                c.seekBack();
                break;
            default:
                break;
        }
        return true;
    }

    /* ---------------------------------------------------------------- internet */

    /**
     * { url } → { status, contentType, text } – een webadres ophalen vanuit
     * Android zelf (geen CORS), voor .pls/.m3u-afspeellijsten van radiozenders
     * en als reserve voor de zendergids. Hooguit 1 MB.
     */
    @PluginMethod
    public void httpGet(PluginCall call) {
        String url = call.getString("url", "");
        new Thread(() -> {
            try {
                WebFetch.Result r = WebFetch.get(url, 1024 * 1024);
                JSObject o = new JSObject();
                o.put("status", r.status);
                o.put("contentType", r.contentType);
                o.put("text", new String(r.body, java.nio.charset.StandardCharsets.UTF_8));
                call.resolve(o);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : e.toString());
            }
        }, "ShieldPlayer-httpGet").start();
    }

    /* ---------------------------------------------------------------- hulp */

    private static List<MediaItem> toItems(JSONArray arr) throws JSONException {
        List<MediaItem> items = new ArrayList<>(arr.length());
        for (int i = 0; i < arr.length(); i++) items.add(toItem(arr.getJSONObject(i)));
        return items;
    }

    private static MediaItem toItem(JSONObject t) throws JSONException {
        if (t == null) throw new JSONException("track ontbreekt");
        MediaMetadata.Builder md = new MediaMetadata.Builder()
            .setTitle(t.optString("title", ""))
            .setArtist(t.optString("artist", ""))
            .setAlbumTitle(t.optString("album", ""))
            .setAlbumArtist(t.optString("albumArtist", ""))
            .setIsPlayable(true)
            .setIsBrowsable(false);
        if (t.optBoolean("live", false)) {
            // Internetradio: de zendernaam blijft bewaard als "station"
            md.setStation(t.optString("title", "")).setMediaType(MediaMetadata.MEDIA_TYPE_RADIO_STATION);
        }
        String art = t.optString("artUri", "");
        if (!art.isEmpty()) md.setArtworkUri(Uri.parse(art));
        return new MediaItem.Builder()
            .setMediaId(t.getString("id"))
            .setUri(Uri.parse(t.getString("uri")))
            .setMediaMetadata(md.build())
            .build();
    }
}
