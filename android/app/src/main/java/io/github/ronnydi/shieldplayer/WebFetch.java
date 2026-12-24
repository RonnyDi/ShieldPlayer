package io.github.ronnydi.shieldplayer;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Een eenvoudige HTTP GET vanuit Android zelf, voor de internetradio en de
 * albumhoezen (MusicBrainz, Cover Art Archive):
 * zenderlogo's (die vaak via http:// komen, wat de WebView niet toestaat) en
 * .pls/.m3u-afspeellijsten (zonder CORS-beperkingen). Volgt ook omleidingen
 * van http naar https en terug, wat HttpURLConnection zelf niet doet.
 */
final class WebFetch {

    static final class Result {
        final int status;
        final String contentType;
        final byte[] body;

        Result(int status, String contentType, byte[] body) {
            this.status = status;
            this.contentType = contentType;
            this.body = body;
        }
    }

    private WebFetch() {}

    static Result get(String address, int maxBytes) throws IOException {
        String url = address;
        for (int hop = 0; hop < 5; hop++) {
            URL u = new URL(url);
            String proto = u.getProtocol();
            if (!"http".equals(proto) && !"https".equals(proto)) throw new IOException("alleen http(s)");
            HttpURLConnection c = (HttpURLConnection) u.openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(8000);
            c.setReadTimeout(10000);
            // MusicBrainz vraagt een herkenbare naam met versie en contactadres.
            c.setRequestProperty("User-Agent", "ShieldPlayer/" + BuildConfig.VERSION_NAME + " (https://github.com/RonnyDi/ShieldPlayer)");
            try {
                int code = c.getResponseCode();
                if (code >= 300 && code < 400 && c.getHeaderField("Location") != null) {
                    url = new URL(u, c.getHeaderField("Location")).toString();
                    continue;
                }
                InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                if (in != null) {
                    try (InputStream s = in) {
                        byte[] buf = new byte[8192];
                        int n;
                        while ((n = s.read(buf)) > 0) {
                            out.write(buf, 0, n);
                            if (out.size() > maxBytes) throw new IOException("te groot");
                        }
                    }
                }
                return new Result(code, c.getContentType(), out.toByteArray());
            } finally {
                c.disconnect();
            }
        }
        throw new IOException("te veel omleidingen");
    }
}
