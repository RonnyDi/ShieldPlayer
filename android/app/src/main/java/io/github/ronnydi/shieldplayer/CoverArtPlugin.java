package io.github.ronnydi.shieldplayer;

import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import io.github.ronnydi.shieldplayer.smb.ShareScanner;
import io.github.ronnydi.shieldplayer.smb.ShareStore;
import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * CoverArt – zelf gekozen albumhoezen (bijvoorbeeld van de Cover Art Archive).
 *
 * JS: Capacitor.Plugins.CoverArt (zie www/js/covers.js)
 *   save({ key, url })  → { cover, artUri }  hoes downloaden, verkleinen en bewaren
 *   remove({ key })     → {}                 hoes weer weghalen
 * key is de albumsleutel (albumartiest + album). De hoes komt in files/covers
 * als custom-<hash>.jpg en is in de WebView te zien via /_shieldplayer_/cover/;
 * artUri (file://) gebruikt de Nu aan het spelen-kaart.
 */
@CapacitorPlugin(name = "CoverArt")
public class CoverArtPlugin extends Plugin {

    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void save(PluginCall call) {
        String key = call.getString("key", "");
        String url = call.getString("url", "");
        if (key.isEmpty() || !url.startsWith("https://")) {
            call.reject("key en een https-adres zijn nodig");
            return;
        }
        worker.execute(() -> {
            try {
                WebFetch.Result r = WebFetch.get(url, 15 * 1024 * 1024);
                if (r.status >= 400) throw new Exception("HTTP " + r.status);
                File out = fileFor(key);
                File tmp = new File(out.getPath() + ".tmp");
                ShareScanner.saveCover(r.body, tmp);
                if (!tmp.exists() || tmp.length() == 0 || !tmp.renameTo(out)) {
                    tmp.delete();
                    throw new Exception("geen bruikbare afbeelding");
                }
                JSObject o = new JSObject();
                o.put("cover", MediaRequestHandler.COVER_PREFIX + out.getName() + "?v=" + out.lastModified());
                o.put("artUri", Uri.fromFile(out).toString());
                call.resolve(o);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : e.toString());
            }
        });
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String key = call.getString("key", "");
        worker.execute(() -> {
            if (!key.isEmpty()) fileFor(key).delete();
            call.resolve();
        });
    }

    private File fileFor(String key) {
        File dir = ShareStore.coverDir(getContext());
        dir.mkdirs();
        return new File(dir, "custom-" + ShareScanner.sha1(key).substring(0, 20) + ".jpg");
    }
}
