package ua.church.kiosk;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.os.Build;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Iterator;

/**
 * Updates without a ladder. The manifest at churches.tools/kiosk/manifest.json names the newest screen UI and app:
 *  - the UI (assets/www) is replaced silently: every changed file is downloaded, checked against its SHA-256, and
 *    swapped in as a whole folder; the page reloads at a quiet moment. A broken UI falls back to the built-in one.
 *  - a newer APK is downloaded, checked, and handed to Android's installer, which asks once for «Встановити».
 * Nothing is applied unless every hash matches.
 */
final class Updater {
    static final String MANIFEST = "https://churches.tools/kiosk/manifest.json";
    /** a newer APK is known but waits for a quiet moment (see MainActivity.quietNow) */
    static volatile boolean apkWaiting = false;
    private static final long MAX_FILE = 8L * 1024 * 1024;

    static File wwwDir(Context c) { return new File(c.getFilesDir(), "www"); }

    /** The UI to load: the downloaded one when it belongs to this app build and is complete, else the built-in one. */
    static String startUrl(Context c, int versionCode) {
        SharedPreferences p = c.getSharedPreferences(MainActivity.PREFS, Context.MODE_PRIVATE);
        File idx = new File(wwwDir(c), "index.html");
        if (p.getInt("www_for_code", -1) == versionCode && idx.exists() && !p.getBoolean("www_broken", false)) {
            return "file://" + idx.getAbsolutePath();
        }
        return "file:///android_asset/www/index.html";
    }

    static String status(Context c) {
        SharedPreferences p = c.getSharedPreferences(MainActivity.PREFS, Context.MODE_PRIVATE);
        JSONObject o = new JSONObject();
        try {
            o.put("www", p.getString("www_version", ""));
            o.put("checked", p.getLong("update_checked", 0));
            o.put("state", p.getString("update_state", ""));
            o.put("apk", p.getInt("apk_offered", 0));
            o.put("latest", p.getString("apk_latest", ""));
        } catch (Exception ignored) {
        }
        return o.toString();
    }

    /** Runs on a background thread. Returns true when a new UI was installed and the page should reload. */
    static boolean check(Context c, int versionCode) { return check(c, versionCode, false); }

    /** asked = somebody pressed «Оновити застосунок» on this TV: no waiting for a quiet moment, no once-a-day limit. */
    static synchronized boolean check(Context c, int versionCode, boolean asked) {
        SharedPreferences p = c.getSharedPreferences(MainActivity.PREFS, Context.MODE_PRIVATE);
        p.edit().putLong("update_checked", System.currentTimeMillis()).apply();
        boolean reload = false;
        try {
            JSONObject m = new JSONObject(new String(get(MANIFEST), "UTF-8"));
            JSONObject apk = m.optJSONObject("apk");
            apkWaiting = false;
            if (apk != null && apk.optInt("code", 0) > versionCode) {
                p.edit().putString("apk_latest", apk.optString("version", "")).apply();
                if (asked) p.edit().putString("update_state", "load").apply();
                if (asked || MainActivity.quietNow()) offerApk(c, apk, asked);
                else apkWaiting = true;
            } else if (apk != null) {
                p.edit().putString("apk_latest", apk.optString("version", "")).putString("update_state", "latest").apply();
            }
            JSONObject www = m.optJSONObject("www");
            if (www != null && www.optInt("min_code", 0) <= versionCode && www.optInt("max_code", Integer.MAX_VALUE) >= versionCode) {
                String ver = www.optString("version", "");
                boolean have = ver.equals(p.getString("www_version", "")) && p.getInt("www_for_code", -1) == versionCode;
                if (ver.length() > 0 && !have) {
                    installWww(c, www);
                    p.edit().putString("www_version", ver).putInt("www_for_code", versionCode).putBoolean("www_broken", false)
                            .putString("update_state", "www " + ver).apply();
                    reload = true;
                }
            }
        } catch (Exception e) {
            p.edit().putString("update_state", "error").apply();
        }
        return reload;
    }

    private static void installWww(Context c, JSONObject www) throws Exception {
        String base = www.getString("base");
        if (!base.startsWith("https://churches.tools/")) throw new SecurityException("base");
        JSONObject files = www.getJSONObject("files");
        File next = new File(c.getFilesDir(), "www-next");
        deleteTree(next);
        copyAssets(c.getAssets(), "www", next);
        Iterator<String> it = files.keys();
        while (it.hasNext()) {
            String path = it.next();
            if (!path.matches("[A-Za-z0-9._/-]{1,120}") || path.contains("..")) throw new SecurityException("path");
            byte[] data = get(base + path);
            if (!sha256(data).equalsIgnoreCase(files.getString(path))) throw new SecurityException("hash " + path);
            File f = new File(next, path);
            f.getParentFile().mkdirs();
            FileOutputStream out = new FileOutputStream(f);
            out.write(data);
            out.close();
        }
        if (!new File(next, "index.html").exists()) throw new IllegalStateException("index");
        File cur = wwwDir(c), old = new File(c.getFilesDir(), "www-old");
        deleteTree(old);
        if (cur.exists() && !cur.renameTo(old)) throw new IllegalStateException("swap");
        if (!next.renameTo(cur)) { old.renameTo(cur); throw new IllegalStateException("swap"); }
        deleteTree(old);
    }

    private static void offerApk(Context c, JSONObject apk, boolean asked) throws Exception {
        SharedPreferences p = c.getSharedPreferences(MainActivity.PREFS, Context.MODE_PRIVATE);
        int code = apk.getInt("code");
        String url = apk.getString("url");
        if (!url.startsWith("https://churches.tools/")) throw new SecurityException("apk url");
        // ask at most once a day for the same build
        if (!asked && p.getInt("apk_offered", 0) == code && System.currentTimeMillis() - p.getLong("apk_offered_at", 0) < 86400000L) return;
        byte[] data = get(url);
        if (!sha256(data).equalsIgnoreCase(apk.getString("sha256"))) throw new SecurityException("apk hash");
        PackageInstaller pi = c.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        sp.setAppPackageName(c.getPackageName());
        // Android 12+: once this app installed itself (the first update asks «Встановити» once and makes it the
        // installer of record), later updates go in silently. USER_ACTION_NOT_REQUIRED = 2; API 31, so by reflection.
        if (Build.VERSION.SDK_INT >= 31) {
            try {
                sp.getClass().getMethod("setRequireUserAction", int.class).invoke(sp, 2);
            } catch (Throwable ignored) {
            }
        }
        int id = pi.createSession(sp);
        PackageInstaller.Session s = pi.openSession(id);
        OutputStream os = s.openWrite("church-ua-ekran.apk", 0, data.length);
        os.write(data);
        s.fsync(os);
        os.close();
        Intent i = new Intent(c, UpdateReceiver.class);
        PendingIntent pend = PendingIntent.getBroadcast(c, id, i, PendingIntent.FLAG_UPDATE_CURRENT | 0x02000000 /* FLAG_MUTABLE, API 31 */);
        // the download took a while: someone may have pressed a key, left the kiosk, or an alert may have started
        if (!asked && !MainActivity.quietNow()) {
            s.abandon();
            apkWaiting = true;
            return;
        }
        // come back by itself after the update replaces the app (BootReceiver on MY_PACKAGE_REPLACED)
        p.edit().putBoolean("relaunch_after_update", true).commit();
        p.edit().putInt("apk_offered", code).putLong("apk_offered_at", System.currentTimeMillis()).putString("update_state", "apk " + code).commit();
        s.commit(pend.getIntentSender());
        s.close();
    }

    static byte[] get(String url) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setConnectTimeout(15000);
        h.setReadTimeout(30000);
        h.setUseCaches(false);
        try {
            if (h.getResponseCode() != 200) throw new IllegalStateException("http " + h.getResponseCode());
            InputStream is = h.getInputStream();
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            long total = 0;
            while ((n = is.read(buf)) > 0) {
                total += n;
                if (total > MAX_FILE * 8) throw new IllegalStateException("too big");
                b.write(buf, 0, n);
            }
            is.close();
            return b.toByteArray();
        } finally {
            h.disconnect();
        }
    }

    static String sha256(byte[] d) throws Exception {
        byte[] h = MessageDigest.getInstance("SHA-256").digest(d);
        StringBuilder sb = new StringBuilder();
        for (byte x : h) sb.append(String.format("%02x", x));
        return sb.toString();
    }

    private static void copyAssets(AssetManager am, String from, File to) throws Exception {
        String[] list = am.list(from);
        if (list == null || list.length == 0) {
            InputStream is = am.open(from);
            to.getParentFile().mkdirs();
            FileOutputStream out = new FileOutputStream(to);
            byte[] buf = new byte[16384];
            int n;
            while ((n = is.read(buf)) > 0) out.write(buf, 0, n);
            out.close();
            is.close();
            return;
        }
        to.mkdirs();
        for (String n : list) copyAssets(am, from + "/" + n, new File(to, n));
    }

    static void deleteTree(File f) {
        if (f == null || !f.exists()) return;
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteTree(k);
        f.delete();
    }
}
