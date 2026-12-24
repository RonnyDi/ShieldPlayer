package io.github.ronnydi.shieldplayer;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import io.github.ronnydi.shieldplayer.smb.ShareConfig;
import io.github.ronnydi.shieldplayer.smb.ShareScanner;
import io.github.ronnydi.shieldplayer.smb.ServerFinder;
import io.github.ronnydi.shieldplayer.smb.ShareStore;
import io.github.ronnydi.shieldplayer.smb.SmbConnections;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;

/**
 * NetworkShares – netwerkmappen (SMB) beheren en scannen.
 *
 * JS: Capacitor.Plugins.NetworkShares (zie www/js/network.js)
 *   list()                      → { shares: [{ id, host, share, path, username, hasPassword, label, trackCount, lastScan, scanning }] }
 *   test({ host, share, path, username, password, id? })   → { ok, code?, message?, folders, files }
 *   save({ ...zelfde, id? })    → { ok, id } of { ok: false, code, message }  (test eerst)
 *   remove({ id })
 *   scan({ id })                → start op de achtergrond; event "scan"
 *   getTracks()                 → { tracks: [...] } uit de opgeslagen indexen
 *   discover()                  → { servers: [{ host, name? }] } servers met gedeelde mappen in het netwerk
 * Event "scan": { id, phase: walk|read|done|error, done, total, count?, code? }
 *
 * Een leeg wachtwoord bij een bestaande map betekent "ongewijzigd".
 */
@CapacitorPlugin(name = "NetworkShares")
public class NetworkSharesPlugin extends Plugin {

    private static final String TAG = "NetworkShares";

    private final ExecutorService network = Executors.newCachedThreadPool();
    private final ExecutorService scanner = Executors.newSingleThreadExecutor();
    private final Set<String> scanning = ConcurrentHashMap.newKeySet();
    private final Set<String> cancelled = ConcurrentHashMap.newKeySet();

    @PluginMethod
    public void list(PluginCall call) {
        network.execute(() -> {
            JSArray arr = new JSArray();
            for (ShareConfig c : ShareStore.all(getContext())) {
                JSObject o = new JSObject();
                o.put("id", c.id);
                o.put("host", c.host);
                o.put("share", c.share);
                o.put("path", c.path);
                o.put("username", c.username);
                o.put("hasPassword", c.password != null && !c.password.isEmpty());
                o.put("label", c.label());
                o.put("trackCount", ShareScanner.cachedTracks(getContext(), c.id).length());
                o.put("lastScan", ShareScanner.lastScan(getContext(), c.id));
                o.put("scanning", scanning.contains(c.id));
                arr.put(o);
            }
            JSObject ret = new JSObject();
            ret.put("shares", arr);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void test(PluginCall call) {
        ShareConfig cfg = fromCall(call, "test-" + System.nanoTime());
        if (cfg == null) return;
        network.execute(() -> {
            call.resolve(probe(cfg));
            SmbConnections.get().forget(cfg.id);
        });
    }

    @PluginMethod
    public void save(PluginCall call) {
        String existing = call.getString("id");
        ShareConfig cfg = fromCall(call, existing != null && !existing.isEmpty() ? existing : ShareStore.newId());
        if (cfg == null) return;
        network.execute(() -> {
            SmbConnections.get().forget(cfg.id);
            JSObject r = probe(cfg);
            if (r.getBool("ok")) {
                ShareStore.save(getContext(), cfg);
                r.put("id", cfg.id);
            } else {
                SmbConnections.get().forget(cfg.id);
            }
            call.resolve(r);
        });
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String id = call.getString("id", "");
        cancelled.add(id);
        network.execute(() -> {
            SmbConnections.get().forget(id);
            ShareStore.remove(getContext(), id);
            call.resolve();
        });
    }

    @PluginMethod
    public void scan(PluginCall call) {
        String id = call.getString("id", "");
        ShareConfig cfg = ShareStore.get(getContext(), id);
        if (cfg == null) {
            call.reject("Unknown network share", "NOT_FOUND");
            return;
        }
        if (!scanning.add(id)) { // loopt al
            call.resolve();
            return;
        }
        cancelled.remove(id);
        call.resolve();
        scanner.execute(() -> {
            try {
                JSONArray tracks = ShareScanner.scan(getContext(), cfg, new ShareScanner.Listener() {
                    private long last;

                    @Override
                    public void progress(String phase, int done, int total) {
                        long now = System.currentTimeMillis();
                        if (now - last < 400 && done != total) return; // niet te vaak
                        last = now;
                        emit(id, phase, done, total, null);
                    }

                    @Override
                    public boolean cancelled() {
                        return cancelled.contains(id);
                    }
                });
                JSObject done = event(id, "done", tracks.length(), tracks.length());
                done.put("count", tracks.length());
                notifyListeners("scan", done, true);
            } catch (Exception e) {
                if (!cancelled.contains(id)) {
                    Logger.error(TAG, "Scannen mislukt", e);
                    emit(id, "error", 0, 0, SmbConnections.errorCode(e, cfg.isGuest()));
                }
            } finally {
                scanning.remove(id);
            }
        });
    }

    @PluginMethod
    public void getTracks(PluginCall call) {
        network.execute(() -> {
            JSArray all = new JSArray();
            for (ShareConfig c : ShareStore.all(getContext())) {
                JSONArray arr = ShareScanner.cachedTracks(getContext(), c.id);
                for (int i = 0; i < arr.length(); i++) all.put(arr.opt(i));
            }
            JSObject ret = new JSObject();
            ret.put("tracks", all);
            call.resolve(ret);
        });
    }

    /** Servers met gedeelde mappen zoeken (duurt een paar seconden). */
    @PluginMethod
    public void discover(PluginCall call) {
        network.execute(() -> {
            JSArray arr = new JSArray();
            for (ServerFinder.Server sv : ServerFinder.find(getContext())) {
                JSObject o = new JSObject();
                o.put("host", sv.host);
                if (sv.name != null) o.put("name", sv.name);
                arr.put(o);
            }
            JSObject ret = new JSObject();
            ret.put("servers", arr);
            call.resolve(ret);
        });
    }

    /* ------------------------------------------------------------------ hulp */

    private ShareConfig fromCall(PluginCall call, String id) {
        ShareConfig c = new ShareConfig();
        c.id = id;
        c.host = call.getString("host", "").trim();
        c.share = call.getString("share", "").trim();
        c.path = call.getString("path", "").trim();
        c.username = call.getString("username", "").trim();
        c.domain = call.getString("domain", "").trim();
        c.password = call.getString("password", "");
        if (c.password.isEmpty() && call.getString("id") != null) {
            ShareConfig old = ShareStore.get(getContext(), call.getString("id"));
            if (old != null && c.username.equals(old.username)) c.password = old.password; // ongewijzigd
        }
        if (c.host.isEmpty() || c.share.isEmpty()) {
            JSObject r = new JSObject();
            r.put("ok", false);
            r.put("code", "missing");
            call.resolve(r);
            return null;
        }
        return c;
    }

    /** Verbinden en de (sub)map lijsten. */
    private JSObject probe(ShareConfig cfg) {
        JSObject r = new JSObject();
        try {
            int folders = 0;
            int files = 0;
            for (SmbConnections.Entry e : SmbConnections.get().list(cfg, cfg.rootPath())) {
                if (e.directory) folders++;
                else files++;
            }
            r.put("ok", true);
            r.put("folders", folders);
            r.put("files", files);
        } catch (Exception e) {
            r.put("ok", false);
            r.put("code", SmbConnections.errorCode(e, cfg.isGuest()));
            r.put("message", String.valueOf(e.getMessage()));
        }
        return r;
    }

    private JSObject event(String id, String phase, int done, int total) {
        JSObject o = new JSObject();
        o.put("id", id);
        o.put("phase", phase);
        o.put("done", done);
        o.put("total", total);
        return o;
    }

    private void emit(String id, String phase, int done, int total, String code) {
        JSObject o = event(id, phase, done, total);
        if (code != null) o.put("code", code);
        notifyListeners("scan", o, true);
    }
}
