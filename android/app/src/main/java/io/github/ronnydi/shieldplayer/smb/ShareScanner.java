package io.github.ronnydi.shieldplayer.smb;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaDataSource;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import com.getcapacitor.Logger;
import com.hierynomus.msfscc.fileinformation.FileStandardInformation;
import com.hierynomus.smbj.share.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Scant een netwerkmap: zoekt muziekbestanden, leest per bestand de tags
 * (titel, artiest, album, …) en zoekt een hoes.
 *
 *  - Tags komen uit Android's MediaMetadataRetriever, die het bestand via
 *    {@link SmbMediaDataSource} rechtstreeks van de NAS leest (alleen de
 *    stukjes die hij nodig heeft).
 *  - Zonder tags gebruiken we de mappenstructuur: Artiest\Album\01 Titel.mp3.
 *  - Hoes: cover.jpg / folder.jpg / front.jpg in de map, anders de hoes in
 *    het bestand zelf. Verkleind opgeslagen in files/covers.
 *  - De index (files/shares/&lt;id&gt;.json) onthoudt grootte en wijzigingsdatum;
 *    bij een volgende scan worden alleen nieuwe of gewijzigde bestanden gelezen.
 */
public final class ShareScanner {

    public interface Listener {
        /** phase: "walk" (bestanden zoeken; total = -1) of "read" (tags lezen) */
        void progress(String phase, int done, int total);

        boolean cancelled();
    }

    private static final String TAG = "ShareScanner";
    private static final Set<String> AUDIO = Set.of("mp3", "flac", "m4a", "aac", "ogg", "oga", "opus", "wav", "wma", "alac", "aif", "aiff");
    private static final String[] COVER_NAMES = { "cover", "folder", "front", "album", "albumart", "albumartlarge" };
    private static final Pattern LEADING_NUMBER = Pattern.compile("^(\\d{1,3})(?:[\\s._-]+)(.+)$");
    private static final int COVER_SIZE = 600;

    private ShareScanner() {}

    /** @return alle nummers van deze map (ook opgeslagen in de index) */
    public static JSONArray scan(Context ctx, ShareConfig cfg, Listener listener) throws IOException, JSONException {
        SmbConnections conns = SmbConnections.get();
        conns.forget(cfg.id); // verse verbinding

        // 1. Bestanden zoeken (en per map de mogelijke hoesjes)
        List<SmbConnections.Entry> files = new ArrayList<>();
        Map<String, String> dirCover = new HashMap<>(); // map → pad van hoesbestand
        Deque<String> todo = new ArrayDeque<>();
        todo.add(cfg.rootPath());
        while (!todo.isEmpty()) {
            if (listener.cancelled()) throw new IOException("geannuleerd");
            String dir = todo.poll();
            String bestCover = null;
            int bestRank = Integer.MAX_VALUE;
            for (SmbConnections.Entry e : conns.list(cfg, dir)) {
                String lower = e.name.toLowerCase(Locale.ROOT);
                if (lower.startsWith(".") || lower.startsWith("@") || lower.startsWith("#") || lower.equals("$recycle.bin")) continue;
                if (e.directory) {
                    todo.add(e.path);
                    continue;
                }
                String ext = extension(lower);
                if (AUDIO.contains(ext)) {
                    files.add(e);
                } else if (ext.equals("jpg") || ext.equals("jpeg") || ext.equals("png")) {
                    String base = lower.substring(0, lower.lastIndexOf('.'));
                    for (int r = 0; r < COVER_NAMES.length; r++) {
                        if (base.equals(COVER_NAMES[r]) && r < bestRank) {
                            bestRank = r;
                            bestCover = e.path;
                        }
                    }
                }
            }
            if (bestCover != null) dirCover.put(dir, bestCover);
            listener.progress("walk", files.size(), -1);
        }

        // 2. Tags lezen (alleen nieuwe of gewijzigde bestanden)
        Map<String, JSONObject> old = loadIndex(ctx, cfg.id);
        JSONArray tracks = new JSONArray();
        Map<String, String> albumDir = new LinkedHashMap<>(); // albumsleutel → map (voor de hoes)
        Map<String, byte[]> embedded = new HashMap<>(); // albumsleutel → ingesloten hoes
        long now = System.currentTimeMillis();
        int done = 0;
        for (SmbConnections.Entry f : files) {
            if (listener.cancelled()) throw new IOException("geannuleerd");
            JSONObject prev = old.get(f.path);
            JSONObject t;
            if (prev != null && prev.optLong("size") == f.size && prev.optLong("mtime") == f.modified) {
                t = prev;
            } else {
                String key = albumKeyGuess(f.path);
                boolean wantArt = !embedded.containsKey(key) && !dirCover.containsKey(parent(f.path));
                t = readTrack(conns, cfg, f, wantArt, embedded);
                t.put("addedAt", prev != null ? prev.optLong("addedAt", now) : now);
            }
            String key = albumKey(t);
            if (!albumDir.containsKey(key)) albumDir.put(key, parent(f.path));
            tracks.put(t);
            if (++done % 5 == 0 || done == files.size()) listener.progress("read", done, files.size());
        }

        // 3. Hoesjes
        for (Map.Entry<String, String> a : albumDir.entrySet()) {
            if (listener.cancelled()) throw new IOException("geannuleerd");
            java.io.File out = coverFile(ctx, cfg.id, a.getKey());
            if (out.exists()) continue;
            byte[] img = null;
            String coverPath = dirCover.get(a.getValue());
            if (coverPath != null) img = readAll(conns, cfg, coverPath, 15 * 1024 * 1024);
            if (img == null) img = embedded.get("dir\u0000" + a.getValue()); // zie albumKeyGuess
            if (img != null) saveCover(img, out);
        }
        for (int i = 0; i < tracks.length(); i++) {
            JSONObject t = tracks.getJSONObject(i);
            java.io.File cover = coverFile(ctx, cfg.id, albumKey(t));
            if (cover.exists()) {
                t.put("cover", "/_shieldplayer_/cover/" + cover.getName());
                t.put("artUri", Uri.fromFile(cover).toString());
            } else {
                t.put("cover", JSONObject.NULL);
                t.put("artUri", "");
            }
        }

        JSONObject index = new JSONObject().put("scannedAt", now).put("tracks", tracks);
        try (OutputStream os = new FileOutputStream(ShareStore.indexFile(ctx, cfg.id))) {
            os.write(index.toString().getBytes(StandardCharsets.UTF_8));
        }
        return tracks;
    }

    /** Nummers uit de opgeslagen index (zonder netwerk). */
    public static JSONArray cachedTracks(Context ctx, String id) {
        JSONObject idx = readIndex(ctx, id);
        return idx == null ? new JSONArray() : idx.optJSONArray("tracks");
    }

    public static long lastScan(Context ctx, String id) {
        JSONObject idx = readIndex(ctx, id);
        return idx == null ? 0 : idx.optLong("scannedAt");
    }

    /* ------------------------------------------------------------------ tags */

    private static JSONObject readTrack(SmbConnections conns, ShareConfig cfg, SmbConnections.Entry f, boolean wantArt, Map<String, byte[]> embedded)
        throws JSONException {
        String title = null, artist = null, albumArtist = null, album = null, genre = null;
        int year = 0, trackNo = 0, discNo = 0;
        double duration = 0;
        MediaMetadataRetriever mmr = new MediaMetadataRetriever();
        try (SmbMediaDataSource src = new SmbMediaDataSource(conns.open(cfg, f.path))) {
            mmr.setDataSource(src);
            title = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE);
            artist = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST);
            albumArtist = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST);
            album = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM);
            genre = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_GENRE);
            year = leadingInt(mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_YEAR));
            if (year == 0) year = leadingInt(mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DATE));
            trackNo = leadingInt(mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_CD_TRACK_NUMBER));
            discNo = leadingInt(mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DISC_NUMBER));
            duration = leadingInt(mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)) / 1000.0;
            if (wantArt) {
                byte[] pic = mmr.getEmbeddedPicture();
                if (pic != null) embedded.put(albumKeyGuess(f.path), pic);
            }
        } catch (Exception e) {
            Logger.warn(TAG, "Tags lezen mislukt voor " + f.path + ": " + e.getMessage());
        } finally {
            try {
                mmr.release();
            } catch (Exception ignored) {
                // niets aan te doen
            }
        }

        // Aanvullen vanuit de mappenstructuur: …\Artiest\Album\01 Titel.ext
        String[] parts = f.path.split("\\\\");
        String fileName = parts[parts.length - 1];
        String base = fileName.contains(".") ? fileName.substring(0, fileName.lastIndexOf('.')) : fileName;
        Matcher m = LEADING_NUMBER.matcher(base);
        if (m.matches()) {
            if (trackNo == 0) trackNo = Integer.parseInt(m.group(1));
            base = m.group(2);
        }
        if (isEmpty(title)) title = base;
        if (isEmpty(album) && parts.length >= 2) album = parts[parts.length - 2];
        if (isEmpty(artist) && parts.length >= 3) artist = parts[parts.length - 3];

        JSONObject t = new JSONObject();
        t.put("id", "smb-" + cfg.id + "-" + sha1(f.path).substring(0, 16));
        t.put("title", nz(title));
        t.put("artist", nz(artist));
        t.put("albumArtist", nz(albumArtist));
        t.put("album", nz(album));
        t.put("genre", nz(genre));
        t.put("year", year);
        t.put("trackNo", trackNo % 1000);
        t.put("discNo", discNo > 0 ? discNo : 1);
        t.put("duration", duration);
        t.put("contentUri", SmbDataSource.uriFor(cfg.id, f.path).toString());
        t.put("src", JSONObject.NULL);
        t.put("source", "smb");
        t.put("shareId", cfg.id);
        t.put("path", f.path);
        t.put("size", f.size);
        t.put("mtime", f.modified);
        return t;
    }

    /** Leest via SMB, met een kleine blokcache: de retriever doet veel kleine leesacties. */
    static final class SmbMediaDataSource extends MediaDataSource {

        private static final int BLOCK = 64 * 1024;
        private final File file;
        private final long size;
        private final Map<Long, byte[]> cache = new LinkedHashMap<Long, byte[]>(16, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<Long, byte[]> eldest) {
                return size() > 24;
            }
        };

        SmbMediaDataSource(File file) {
            this.file = file;
            this.size = file.getFileInformation(FileStandardInformation.class).getEndOfFile();
        }

        @Override
        public int readAt(long position, byte[] buffer, int offset, int length) throws IOException {
            if (position >= size) return -1;
            int total = 0;
            while (length > 0 && position < size) {
                long bi = position / BLOCK;
                byte[] b = block(bi);
                int inBlock = (int) (position - bi * BLOCK);
                int n = Math.min(length, b.length - inBlock);
                if (n <= 0) break;
                System.arraycopy(b, inBlock, buffer, offset, n);
                total += n;
                offset += n;
                length -= n;
                position += n;
            }
            return total == 0 ? -1 : total;
        }

        private byte[] block(long bi) throws IOException {
            byte[] b = cache.get(bi);
            if (b != null) return b;
            int len = (int) Math.min(BLOCK, size - bi * BLOCK);
            b = new byte[len];
            int got = 0;
            while (got < len) {
                int n = file.read(b, bi * BLOCK + got, got, len - got);
                if (n <= 0) break;
                got += n;
            }
            cache.put(bi, b);
            return b;
        }

        @Override
        public long getSize() {
            return size;
        }

        @Override
        public void close() {
            try {
                file.close();
            } catch (Exception ignored) {
                // al dicht
            }
        }
    }

    /* ------------------------------------------------------------------ hoesjes */

    private static byte[] readAll(SmbConnections conns, ShareConfig cfg, String path, int max) {
        try (File f = conns.open(cfg, path)) {
            long size = f.getFileInformation(FileStandardInformation.class).getEndOfFile();
            if (size <= 0 || size > max) return null;
            byte[] b = new byte[(int) size];
            int got = 0;
            while (got < b.length) {
                int n = f.read(b, got, got, b.length - got);
                if (n <= 0) break;
                got += n;
            }
            return got == b.length ? b : null;
        } catch (Exception e) {
            Logger.warn(TAG, "Hoes lezen mislukt: " + path);
            return null;
        }
    }

    /** Hoes verkleind (hooguit 600 px) als JPEG opslaan; ook voor zelf gekozen hoezen (CoverArtPlugin). */
    public static void saveCover(byte[] img, java.io.File out) {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(img, 0, img.length, o);
        if (o.outWidth <= 0) return;
        int sample = 1;
        while (o.outWidth / (sample * 2) >= COVER_SIZE && o.outHeight / (sample * 2) >= COVER_SIZE) sample *= 2;
        o = new BitmapFactory.Options();
        o.inSampleSize = sample;
        Bitmap bmp = BitmapFactory.decodeByteArray(img, 0, img.length, o);
        if (bmp == null) return;
        float scale = Math.min(1f, (float) COVER_SIZE / Math.max(bmp.getWidth(), bmp.getHeight()));
        Bitmap scaled = scale < 1f
            ? Bitmap.createScaledBitmap(bmp, Math.round(bmp.getWidth() * scale), Math.round(bmp.getHeight() * scale), true)
            : bmp;
        try (OutputStream os = new FileOutputStream(out)) {
            scaled.compress(Bitmap.CompressFormat.JPEG, 88, os);
        } catch (IOException e) {
            Logger.warn(TAG, "Hoes opslaan mislukt: " + e.getMessage());
        }
        if (scaled != bmp) scaled.recycle();
        bmp.recycle();
    }

    private static java.io.File coverFile(Context ctx, String shareId, String albumKey) {
        return new java.io.File(ShareStore.coverDir(ctx), shareId + "-" + sha1(albumKey).substring(0, 20) + ".jpg");
    }

    /* ------------------------------------------------------------------ index */

    private static Map<String, JSONObject> loadIndex(Context ctx, String id) {
        Map<String, JSONObject> map = new HashMap<>();
        JSONObject idx = readIndex(ctx, id);
        JSONArray arr = idx == null ? null : idx.optJSONArray("tracks");
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                JSONObject t = arr.optJSONObject(i);
                if (t != null) map.put(t.optString("path"), t);
            }
        }
        return map;
    }

    private static JSONObject readIndex(Context ctx, String id) {
        java.io.File f = ShareStore.indexFile(ctx, id);
        if (!f.exists()) return null;
        try {
            byte[] b = java.nio.file.Files.readAllBytes(f.toPath());
            return new JSONObject(new String(b, StandardCharsets.UTF_8));
        } catch (Exception e) {
            return null;
        }
    }

    /* ------------------------------------------------------------------ hulp */

    private static String albumKey(JSONObject t) {
        String artist = t.optString("albumArtist");
        if (artist.isEmpty()) artist = t.optString("artist");
        return artist.toLowerCase(Locale.ROOT) + "\u0000" + t.optString("album").toLowerCase(Locale.ROOT);
    }

    /** Voorlopige albumsleutel voordat de tags gelezen zijn: de map. */
    private static String albumKeyGuess(String path) {
        return "dir\u0000" + parent(path);
    }

    private static String parent(String path) {
        int i = path.lastIndexOf('\\');
        return i < 0 ? "" : path.substring(0, i);
    }

    private static String extension(String name) {
        int i = name.lastIndexOf('.');
        return i < 0 ? "" : name.substring(i + 1);
    }

    private static boolean isEmpty(String s) {
        return s == null || s.trim().isEmpty();
    }

    private static String nz(String s) {
        return s == null ? "" : s.trim();
    }

    private static int leadingInt(String s) {
        if (s == null) return 0;
        s = s.trim();
        int n = 0;
        int i = 0;
        while (i < s.length() && Character.isDigit(s.charAt(i)) && i < 9) {
            n = n * 10 + (s.charAt(i) - '0');
            i++;
        }
        return n;
    }

    public static String sha1(String s) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            byte[] d = md.digest(s.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : d) sb.append(String.format(Locale.ROOT, "%02x", b));
            return sb.toString();
        } catch (Exception e) {
            return Integer.toHexString(s.hashCode());
        }
    }
}
