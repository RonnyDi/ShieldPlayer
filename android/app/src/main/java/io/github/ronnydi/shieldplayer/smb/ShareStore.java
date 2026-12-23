package io.github.ronnydi.shieldplayer.smb;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.File;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Bewaart de netwerkmappen (inclusief wachtwoord) in de privé-opslag van de
 * app. Andere apps kunnen daar niet bij; het wachtwoord gaat nooit terug naar
 * de webkant.
 *
 * Per map bewaart de scanner ook een index (files/shares/&lt;id&gt;.json) en
 * hoesjes (files/covers/&lt;id&gt;-*.jpg).
 */
public final class ShareStore {

    private static final String PREFS = "network_shares";
    private static final String KEY = "list";

    private ShareStore() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static synchronized List<ShareConfig> all(Context ctx) {
        List<ShareConfig> out = new ArrayList<>();
        try {
            JSONArray arr = new JSONArray(prefs(ctx).getString(KEY, "[]"));
            for (int i = 0; i < arr.length(); i++) out.add(fromJson(arr.getJSONObject(i)));
        } catch (JSONException e) {
            // kapotte opslag: behandelen als leeg
        }
        return out;
    }

    public static synchronized ShareConfig get(Context ctx, String id) {
        for (ShareConfig c : all(ctx)) if (c.id.equals(id)) return c;
        return null;
    }

    public static synchronized void save(Context ctx, ShareConfig cfg) {
        List<ShareConfig> list = all(ctx);
        boolean replaced = false;
        for (int i = 0; i < list.size(); i++) {
            if (list.get(i).id.equals(cfg.id)) {
                list.set(i, cfg);
                replaced = true;
            }
        }
        if (!replaced) list.add(cfg);
        write(ctx, list);
    }

    public static synchronized void remove(Context ctx, String id) {
        List<ShareConfig> list = all(ctx);
        list.removeIf((c) -> c.id.equals(id));
        write(ctx, list);
        //noinspection ResultOfMethodCallIgnored
        indexFile(ctx, id).delete();
        File[] covers = coverDir(ctx).listFiles((dir, name) -> name.startsWith(id + "-"));
        if (covers != null) for (File f : covers) //noinspection ResultOfMethodCallIgnored
            f.delete();
    }

    public static String newId() {
        String chars = "abcdefghijklmnopqrstuvwxyz0123456789";
        SecureRandom r = new SecureRandom();
        StringBuilder sb = new StringBuilder("s");
        for (int i = 0; i < 7; i++) sb.append(chars.charAt(r.nextInt(chars.length())));
        return sb.toString();
    }

    public static File indexFile(Context ctx, String id) {
        File dir = new File(ctx.getFilesDir(), "shares");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        return new File(dir, id + ".json");
    }

    public static File coverDir(Context ctx) {
        File dir = new File(ctx.getFilesDir(), "covers");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        return dir;
    }

    private static void write(Context ctx, List<ShareConfig> list) {
        JSONArray arr = new JSONArray();
        for (ShareConfig c : list) arr.put(toJson(c));
        prefs(ctx).edit().putString(KEY, arr.toString()).apply();
    }

    private static JSONObject toJson(ShareConfig c) {
        JSONObject o = new JSONObject();
        try {
            o.put("id", c.id).put("host", c.host).put("share", c.share).put("path", c.path)
                .put("username", c.username).put("password", c.password).put("domain", c.domain);
        } catch (JSONException ignored) {
            // kan niet met strings
        }
        return o;
    }

    private static ShareConfig fromJson(JSONObject o) {
        ShareConfig c = new ShareConfig();
        c.id = o.optString("id");
        c.host = o.optString("host");
        c.share = o.optString("share");
        c.path = o.optString("path");
        c.username = o.optString("username");
        c.password = o.optString("password");
        c.domain = o.optString("domain");
        return c;
    }
}
