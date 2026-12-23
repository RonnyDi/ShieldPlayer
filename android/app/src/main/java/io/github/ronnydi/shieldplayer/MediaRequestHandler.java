package io.github.ronnydi.shieldplayer;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Size;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import com.getcapacitor.Logger;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Serveert muziek en albumhoezen aan de WebView, op de eigen origin van de app:
 *
 *   /_shieldplayer_/audio/&lt;MediaStore-id&gt;   → het audiobestand
 *   /_shieldplayer_/art/&lt;album-id&gt;          → de hoes als JPEG
 *
 * Waarom niet Capacitor.convertFileSrc()? De ingebouwde server van Capacitor
 * stuurt bij een Range-verzoek ("geef bytes vanaf X") toch het bestand vanaf
 * het begin. Het &lt;audio&gt;-element gebruikt Range om te spoelen en om de
 * index achterin M4A-bestanden te lezen; dat gaat dan mis. Hier springen we
 * echt naar de gevraagde positie.
 *
 * Alleen numerieke id's uit MediaStore worden geaccepteerd: via deze route
 * is geen willekeurig bestand te openen.
 */
public class MediaRequestHandler {

    static final String PREFIX = "/_shieldplayer_/";
    static final String AUDIO_PREFIX = PREFIX + "audio/";
    static final String ART_PREFIX = PREFIX + "art/";
    static final String COVER_PREFIX = PREFIX + "cover/"; // hoesjes van netwerkmappen (files/covers)
    static final String LOGO_PREFIX = PREFIX + "logo"; // zenderlogo's van internetradio: logo?u=<adres>
    private static final int LOGO_MAX = 512 * 1024;
    private static final Pattern COVER_NAME = Pattern.compile("[a-z0-9-]+\\.jpg");

    private static final String TAG = "MediaRequestHandler";
    private static final Pattern RANGE = Pattern.compile("bytes=(\\d*)-(\\d*)");
    private static final int ART_SIZE = 600;

    private final Context context;

    public MediaRequestHandler(Context context) {
        this.context = context.getApplicationContext();
    }

    /** @return een antwoord, of null als dit verzoek niet voor ons is */
    public WebResourceResponse handle(WebResourceRequest request) {
        String path = request.getUrl().getPath();
        if (path == null || !path.startsWith(PREFIX)) return null;
        try {
            if (path.startsWith(AUDIO_PREFIX)) {
                return serveAudio(Long.parseLong(path.substring(AUDIO_PREFIX.length())), request);
            }
            if (path.equals(LOGO_PREFIX)) {
                return serveLogo(request.getUrl().getQueryParameter("u"));
            }
            if (path.startsWith(COVER_PREFIX)) {
                return serveCover(path.substring(COVER_PREFIX.length()));
            }
            if (path.startsWith(ART_PREFIX)) {
                return serveArt(Long.parseLong(path.substring(ART_PREFIX.length())));
            }
        } catch (NumberFormatException e) {
            return error(400, "Bad Request");
        } catch (Exception e) {
            Logger.error(TAG, "Kan " + path + " niet serveren", e);
        }
        return error(404, "Not Found");
    }

    /* ------------------------------------------------------------------ audio */

    private WebResourceResponse serveAudio(long id, WebResourceRequest request) throws IOException {
        ContentResolver cr = context.getContentResolver();
        Uri uri = MusicLibraryPlugin.audioUri(id);
        AssetFileDescriptor afd = cr.openAssetFileDescriptor(uri, "r");
        if (afd == null) return error(404, "Not Found");

        long total = afd.getLength();
        if (total == AssetFileDescriptor.UNKNOWN_LENGTH) total = afd.getParcelFileDescriptor().getStatSize();

        String mime = cr.getType(uri);
        if (mime == null) mime = "audio/mpeg";

        long start = 0;
        long end = total - 1;
        boolean partial = false;
        String range = header(request, "Range");
        if (range != null && total > 0) {
            Matcher m = RANGE.matcher(range.trim());
            if (m.matches()) {
                String a = m.group(1);
                String b = m.group(2);
                if (a.isEmpty() && !b.isEmpty()) { // "bytes=-500": de laatste 500 bytes
                    start = Math.max(0, total - Long.parseLong(b));
                } else if (!a.isEmpty()) {
                    start = Long.parseLong(a);
                    if (!b.isEmpty()) end = Math.min(Long.parseLong(b), total - 1);
                }
                if (start > end || start >= total) {
                    afd.close();
                    Map<String, String> h = new HashMap<>();
                    h.put("Content-Range", "bytes */" + total);
                    return new WebResourceResponse(mime, null, 416, "Range Not Satisfiable", h, new ByteArrayInputStream(new byte[0]));
                }
                partial = true;
            }
        }

        // createInputStream() staat al op het begin van het bestand; skip() is
        // bij een FileInputStream een goedkope seek.
        InputStream in = afd.createInputStream();
        long toSkip = start;
        while (toSkip > 0) {
            long s = in.skip(toSkip);
            if (s <= 0) break;
            toSkip -= s;
        }
        long length = end - start + 1;

        Map<String, String> headers = new HashMap<>();
        headers.put("Accept-Ranges", "bytes");
        headers.put("Content-Length", String.valueOf(length));
        headers.put("Cache-Control", "no-store");
        if (partial) headers.put("Content-Range", "bytes " + start + "-" + end + "/" + total);

        return new WebResourceResponse(
            mime,
            null,
            partial ? 206 : 200,
            partial ? "Partial Content" : "OK",
            headers,
            new LimitedInputStream(in, length, afd)
        );
    }

    /* ------------------------------------------------------------------ hoezen */

    private WebResourceResponse serveArt(long albumId) throws IOException {
        ContentResolver cr = context.getContentResolver();
        byte[] jpeg;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            // Android 10+: MediaStore maakt (en cachet) een miniatuur uit de ingesloten hoes.
            Uri album = ContentUris.withAppendedId(MediaStore.Audio.Albums.EXTERNAL_CONTENT_URI, albumId);
            Bitmap bmp = cr.loadThumbnail(album, new Size(ART_SIZE, ART_SIZE), null);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            bmp.compress(Bitmap.CompressFormat.JPEG, 88, out);
            bmp.recycle();
            jpeg = out.toByteArray();
        } else {
            try (InputStream in = cr.openInputStream(Uri.parse("content://media/external/audio/albumart/" + albumId))) {
                if (in == null) return error(404, "Not Found");
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                jpeg = out.toByteArray();
            }
        }
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "max-age=86400");
        return new WebResourceResponse("image/jpeg", null, 200, "OK", headers, new ByteArrayInputStream(jpeg));
    }

    private WebResourceResponse serveCover(String name) throws IOException {
        if (!COVER_NAME.matcher(name).matches()) return error(400, "Bad Request"); // geen ../ e.d.
        java.io.File f = new java.io.File(io.github.ronnydi.shieldplayer.smb.ShareStore.coverDir(context), name);
        if (!f.isFile()) return error(404, "Not Found");
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "max-age=86400");
        return new WebResourceResponse("image/jpeg", null, 200, "OK", headers, new java.io.FileInputStream(f));
    }

    /* ------------------------------------------------------------------ zenderlogo's */

    /**
     * Haalt het logo van een radiozender op (eenmalig, daarna uit de cache).
     * De WebView mag zelf geen http:// laden vanaf de https-pagina van de app.
     * Alleen afbeeldingen, en hooguit 512 kB.
     */
    private WebResourceResponse serveLogo(String address) throws IOException {
        if (address == null || !(address.startsWith("http://") || address.startsWith("https://"))) return error(400, "Bad Request");
        java.io.File dir = new java.io.File(context.getCacheDir(), "logos");
        if (!dir.isDirectory() && !dir.mkdirs()) return error(500, "No cache");
        String key = Integer.toHexString(address.hashCode()) + "-" + address.length();
        java.io.File img = new java.io.File(dir, key + ".img");
        java.io.File type = new java.io.File(dir, key + ".type");
        java.io.File bad = new java.io.File(dir, key + ".bad");
        if (bad.isFile() && System.currentTimeMillis() - bad.lastModified() < 86_400_000L) return error(404, "Not Found");
        if (!img.isFile()) {
            try {
                WebFetch.Result r = WebFetch.get(address, LOGO_MAX);
                String ct = r.contentType == null ? "" : r.contentType.toLowerCase(java.util.Locale.ROOT);
                if (r.status != 200 || r.body.length == 0 || !(ct.startsWith("image/") || looksLikeImage(r.body))) {
                    bad.createNewFile();
                    bad.setLastModified(System.currentTimeMillis());
                    return error(404, "Not Found");
                }
                java.nio.file.Files.write(img.toPath(), r.body);
                java.nio.file.Files.write(type.toPath(), (ct.startsWith("image/") ? ct.split(";")[0] : "image/png").getBytes());
            } catch (IOException e) {
                bad.createNewFile();
                bad.setLastModified(System.currentTimeMillis());
                return error(404, "Not Found");
            }
        }
        String mime = type.isFile() ? new String(java.nio.file.Files.readAllBytes(type.toPath())) : "image/png";
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "max-age=604800");
        return new WebResourceResponse(mime, null, 200, "OK", headers, new java.io.FileInputStream(img));
    }

    /** PNG, JPEG, GIF, ICO, WebP of SVG, ook als de server een vaag Content-Type stuurt. */
    private static boolean looksLikeImage(byte[] b) {
        if (b.length < 4) return false;
        int a0 = b[0] & 0xff, a1 = b[1] & 0xff, a2 = b[2] & 0xff, a3 = b[3] & 0xff;
        if (a0 == 0x89 && a1 == 'P') return true; // PNG
        if (a0 == 0xff && a1 == 0xd8) return true; // JPEG
        if (a0 == 'G' && a1 == 'I' && a2 == 'F') return true;
        if (a0 == 0 && a1 == 0 && a2 == 1 && a3 == 0) return true; // ICO
        if (a0 == 'R' && a1 == 'I' && a2 == 'F' && a3 == 'F') return true; // WebP
        String head = new String(b, 0, Math.min(b.length, 256)).trim().toLowerCase(java.util.Locale.ROOT);
        return head.startsWith("<svg") || (head.startsWith("<?xml") && head.contains("<svg"));
    }

    /* ------------------------------------------------------------------ hulp */

    private static String header(WebResourceRequest request, String name) {
        for (Map.Entry<String, String> e : request.getRequestHeaders().entrySet()) {
            if (e.getKey().equalsIgnoreCase(name)) return e.getValue();
        }
        return null;
    }

    private static WebResourceResponse error(int code, String reason) {
        return new WebResourceResponse("text/plain", "UTF-8", code, reason, new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }

    /** Leest hooguit `remaining` bytes en sluit daarna ook de file descriptor. */
    private static class LimitedInputStream extends FilterInputStream {

        private long remaining;
        private final AssetFileDescriptor afd;

        LimitedInputStream(InputStream in, long limit, AssetFileDescriptor afd) {
            super(in);
            this.remaining = limit;
            this.afd = afd;
        }

        @Override
        public int read() throws IOException {
            if (remaining <= 0) return -1;
            int b = super.read();
            if (b >= 0) remaining--;
            return b;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            if (remaining <= 0) return -1;
            int n = super.read(b, off, (int) Math.min(len, remaining));
            if (n > 0) remaining -= n;
            return n;
        }

        @Override
        public int available() throws IOException {
            return (int) Math.min(super.available(), remaining);
        }

        @Override
        public void close() throws IOException {
            try {
                super.close();
            } finally {
                afd.close();
            }
        }
    }
}
