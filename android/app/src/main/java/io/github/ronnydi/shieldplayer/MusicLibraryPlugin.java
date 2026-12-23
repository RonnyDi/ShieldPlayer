package io.github.ronnydi.shieldplayer;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.HashSet;
import java.util.Set;

/**
 * MusicLibrary – leest de muziek op de Shield uit Android's MediaStore.
 *
 * Android houdt zelf een index bij van alle muziek op de interne opslag én
 * op aangesloten USB-schijven en SD-kaarten (de "media scanner"). Deze
 * plugin vraagt die index op en geeft per nummer de metadata terug, plus
 * twee adressen die {@link MediaRequestHandler} serveert:
 *   src   = /_shieldplayer_/audio/&lt;id&gt;     (het geluid, met spoelen)
 *   cover = /_shieldplayer_/art/&lt;albumId&gt;  (de albumhoes)
 *
 * JavaScript: Capacitor.Plugins.MusicLibrary (zie www/js/sources/android.js).
 */
@CapacitorPlugin(
    name = "MusicLibrary",
    permissions = {
        // Vanaf Android 13
        @Permission(alias = "audio", strings = { Manifest.permission.READ_MEDIA_AUDIO }),
        // Android 12 en ouder (de Shield draait Android 11)
        @Permission(alias = "storage", strings = { Manifest.permission.READ_EXTERNAL_STORAGE })
    }
)
public class MusicLibraryPlugin extends Plugin {

    private static final String TAG = "MusicLibrary";

    private String accessAlias() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU ? "audio" : "storage";
    }

    private boolean hasAccess() {
        return getPermissionState(accessAlias()) == PermissionState.GRANTED;
    }

    /** { state: "granted" | "denied" | "prompt" | "prompt-with-rationale" } */
    @PluginMethod
    public void checkAccess(PluginCall call) {
        call.resolve(accessResult());
    }

    /** Toont de Android-toestemmingsvraag (als dat nog kan). */
    @PluginMethod
    public void requestAccess(PluginCall call) {
        if (hasAccess()) {
            call.resolve(accessResult());
        } else {
            requestPermissionForAlias(accessAlias(), call, "accessCallback");
        }
    }

    @PermissionCallback
    private void accessCallback(PluginCall call) {
        call.resolve(accessResult());
    }

    private JSObject accessResult() {
        JSObject ret = new JSObject();
        ret.put("state", getPermissionState(accessAlias()).toString());
        return ret;
    }

    /** Opent de app-instellingen, voor als de gebruiker eerder "Weigeren" koos. */
    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        intent.setData(Uri.fromParts("package", getContext().getPackageName(), null));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Cannot open settings", e);
        }
    }

    /** { tracks: [...], playlists: [{ id, name, trackIds: [...] }] } */
    @PluginMethod
    public void getLibrary(PluginCall call) {
        if (!hasAccess()) {
            call.reject("No access to music", "NO_ACCESS");
            return;
        }
        // Niet op de hoofdthread: bij grote bibliotheken duurt dit even.
        getBridge().execute(() -> {
            try {
                JSObject ret = new JSObject();
                Set<Long> ids = new HashSet<>();
                ret.put("tracks", queryTracks(ids));
                ret.put("playlists", queryPlaylists(ids));
                call.resolve(ret);
            } catch (Exception e) {
                Logger.error(TAG, "Bibliotheek lezen mislukt", e);
                call.reject("Reading the library failed: " + e.getMessage(), e);
            }
        });
    }

    private JSArray queryTracks(Set<Long> ids) {
        boolean modern = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R; // Android 11+
        String[] projection = modern
            ? new String[] {
                MediaStore.Audio.Media._ID, MediaStore.Audio.Media.TITLE, MediaStore.Audio.Media.ARTIST,
                MediaStore.Audio.Media.ALBUM, MediaStore.Audio.Media.ALBUM_ID, MediaStore.Audio.Media.YEAR,
                MediaStore.Audio.Media.TRACK, MediaStore.Audio.Media.DURATION, MediaStore.Audio.Media.DATE_ADDED,
                MediaStore.Audio.Media.ALBUM_ARTIST, MediaStore.Audio.Media.GENRE, MediaStore.Audio.Media.DISC_NUMBER
            }
            : new String[] {
                MediaStore.Audio.Media._ID, MediaStore.Audio.Media.TITLE, MediaStore.Audio.Media.ARTIST,
                MediaStore.Audio.Media.ALBUM, MediaStore.Audio.Media.ALBUM_ID, MediaStore.Audio.Media.YEAR,
                MediaStore.Audio.Media.TRACK, MediaStore.Audio.Media.DURATION, MediaStore.Audio.Media.DATE_ADDED
            };

        JSArray tracks = new JSArray();
        ContentResolver cr = getContext().getContentResolver();
        try (
            Cursor c = cr.query(
                MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                projection,
                MediaStore.Audio.Media.IS_MUSIC + " != 0",
                null,
                null
            )
        ) {
            if (c == null) return tracks;
            while (c.moveToNext()) {
                long id = c.getLong(0);
                long albumId = c.getLong(4);
                int track = c.getInt(6); // Android codeert dit als schijf × 1000 + nummer
                int disc = track >= 1000 ? track / 1000 : 1;
                if (modern) {
                    int d = leadingInt(c.getString(11));
                    if (d > 0) disc = d;
                }

                JSObject t = new JSObject();
                t.put("id", "ms-" + id);
                t.put("title", clean(c.getString(1)));
                t.put("artist", clean(c.getString(2)));
                t.put("album", clean(c.getString(3)));
                t.put("albumArtist", modern ? clean(c.getString(9)) : "");
                t.put("genre", modern ? clean(c.getString(10)) : "");
                t.put("year", c.getInt(5));
                t.put("trackNo", track % 1000);
                t.put("discNo", disc);
                t.put("duration", c.getLong(7) / 1000.0);
                t.put("addedAt", c.getLong(8) * 1000L);
                t.put("src", MediaRequestHandler.AUDIO_PREFIX + id);
                t.put("cover", MediaRequestHandler.ART_PREFIX + albumId);
                // Voor de native speler (PlaybackService): rechtstreekse adressen.
                t.put("contentUri", audioUri(id).toString());
                t.put("artUri", "content://media/external/audio/albumart/" + albumId);
                tracks.put(t);
                ids.add(id);
            }
        }
        return tracks;
    }

    /**
     * Afspeellijsten die Android kent (bijv. gescande .m3u-bestanden). Deze API
     * is officieel verouderd maar werkt nog; mislukt hij, dan gewoon geen lijsten.
     */
    @SuppressWarnings("deprecation")
    private JSArray queryPlaylists(Set<Long> knownIds) {
        JSArray result = new JSArray();
        ContentResolver cr = getContext().getContentResolver();
        try (
            Cursor c = cr.query(
                MediaStore.Audio.Playlists.EXTERNAL_CONTENT_URI,
                new String[] { MediaStore.Audio.Playlists._ID, MediaStore.Audio.Playlists.NAME },
                null,
                null,
                MediaStore.Audio.Playlists.NAME
            )
        ) {
            if (c == null) return result;
            while (c.moveToNext()) {
                long plId = c.getLong(0);
                JSArray trackIds = new JSArray();
                Uri members = MediaStore.Audio.Playlists.Members.getContentUri("external", plId);
                try (
                    Cursor m = cr.query(
                        members,
                        new String[] { MediaStore.Audio.Playlists.Members.AUDIO_ID },
                        null,
                        null,
                        MediaStore.Audio.Playlists.Members.PLAY_ORDER
                    )
                ) {
                    if (m != null) {
                        while (m.moveToNext()) {
                            long audioId = m.getLong(0);
                            if (knownIds.contains(audioId)) trackIds.put("ms-" + audioId);
                        }
                    }
                }
                if (trackIds.length() == 0) continue;
                JSObject pl = new JSObject();
                pl.put("id", "ms-pl-" + plId);
                pl.put("name", clean(c.getString(1)));
                pl.put("trackIds", trackIds);
                result.put(pl);
            }
        } catch (Exception e) {
            Logger.warn(TAG, "Afspeellijsten lezen mislukt: " + e.getMessage());
        }
        return result;
    }

    /** MediaStore gebruikt "<unknown>" voor ontbrekende tags. */
    private static String clean(String s) {
        if (s == null) return "";
        s = s.trim();
        return MediaStore.UNKNOWN_STRING.equals(s) ? "" : s;
    }

    /** "2/3" → 2 */
    private static int leadingInt(String s) {
        if (s == null) return 0;
        int n = 0;
        int i = 0;
        while (i < s.length() && Character.isDigit(s.charAt(i))) {
            n = n * 10 + (s.charAt(i) - '0');
            i++;
        }
        return n;
    }

    static Uri audioUri(long id) {
        return ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id);
    }
}
