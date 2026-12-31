package ua.church.kiosk;

import android.app.Activity;
import android.hardware.display.DisplayManager;
import android.view.Display;
import android.app.UiModeManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.KeyEvent;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.SecureRandom;
import java.util.Iterator;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.os.Process;
import org.json.JSONTokener;

/**
 * Church UA Екран: one full-screen WebView with the bundled offline UI (assets/www), plus the few things a web page
 * cannot do by itself on a hall TV: stay awake, start after a power cut, be the device's home screen, survive a
 * frozen renderer, and reach the Church UA API without CORS.
 */
public class MainActivity extends Activity {
    /** For the updater: a new app version is installed only when nobody touched the remote for 10 minutes and the
     *  page is not showing a song, a live service or slides (installing restarts the app for a few seconds). */
    static volatile long lastKeyAt = System.currentTimeMillis();
    static final String EXTRA_AUTO = "ua.church.kiosk.AUTO";
    /** started by the screen itself (power-on autostart, relaunch after an update or a crash), not by a person */
    volatile boolean autoStarted = false;

    void noteLauncher() {
        Intent it = getIntent();
        autoStarted = it != null && it.getBooleanExtra(EXTRA_AUTO, false);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        noteLauncher();
        if (!autoStarted) js("window.__kioskWake&&window.__kioskWake()");
    }
    static volatile boolean busy = false;
    /** on screen now: in the background an update would close, then reopen the kiosk over someone's film (KIOSK-SILENT-UPDATE-01) */
    static volatile boolean visible = false;
    static boolean quietNow() { return visible && !busy && System.currentTimeMillis() - lastKeyAt > 10 * 60 * 1000L; }
    static final String PREFS = "kiosk";
    private static final String BUILT_IN_URL = "file:///android_asset/www/index.html";
    private String START_URL = BUILT_IN_URL;
    private RemoteServer remote;
    private int versionCode = 1;
    private int watchdogReloads = 0;
    private int badBoots = 0;
    private SecondScreen second;
    private DisplayManager displays;
    private final DisplayManager.DisplayListener displayWatch = new DisplayManager.DisplayListener() {
        @Override public void onDisplayAdded(int id) { updateSecond(); }
        @Override public void onDisplayRemoved(int id) { updateSecond(); }
        @Override public void onDisplayChanged(int id) { }
    };
    private static final long WATCHDOG_MS = 30000;

    private WebView web;
    private final Handler main = new Handler(Looper.getMainLooper());
    private int missedPings = 0;
    private boolean pingPending = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        installCrashRecovery();
        noteLauncher();
        try { versionCode = getPackageManager().getPackageInfo(getPackageName(), 0).versionCode; } catch (Exception ignored) { }
        START_URL = Updater.startUrl(this, versionCode);
        Window w = getWindow();
        w.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_FULLSCREEN
                | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 21) {
            w.setStatusBarColor(Color.BLACK);
            w.setNavigationBarColor(Color.BLACK);
        }

        // Layout checks on a real TV: `adb shell setprop debug.churchua.inspect 1` (only adb, which already has full
        // control of the box, can set a debug.* property) opens the page to Chrome DevTools over adb. Off otherwise.
        if (Build.VERSION.SDK_INT >= 19 && "1".equals(sysProp("debug.churchua.inspect"))) WebView.setWebContentsDebuggingEnabled(true);
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#05070D"));
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setTextZoom(100);
        s.setSupportZoom(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return !url.startsWith("file:///android_asset/");
            }

            // API 24+ variant: same rule (no @Override: compiled against API 23)
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                return shouldOverrideUrlLoading(view, req.getUrl().toString());
            }

            // YouTube refuses to play inside a page with no web address (file://), so the video player page is served
            // from an https address that never leaves the box: https://appassets.androidplatform.net/player.html
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                android.net.Uri u = req.getUrl();
                if (u != null && "appassets.androidplatform.net".equals(u.getHost()) && "/player.html".equals(u.getPath())) {
                    try {
                        return new WebResourceResponse("text/html", "utf-8", getAssets().open("www/player.html"));
                    } catch (Exception e) {
                        return null;
                    }
                }
                return null;
            }

            // API 26+: the renderer died (out of memory on a cheap box). Start afresh instead of a dead screen.
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                restartApp(1500);
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "KioskNative");
        setContentView(web);
        hideSystemUi();
        web.loadUrl(START_URL);
        main.postDelayed(watchdog, WATCHDOG_MS);
        startRemote();
        displays = (DisplayManager) getSystemService(Context.DISPLAY_SERVICE);
        displays.registerDisplayListener(displayWatch, main);
        main.postDelayed(updateCheck, 2 * 60 * 1000);
    }

    // ------------------------------------------------------------------ self-recovery
    /** An uncaught crash brings the screen back in 3 s (at most 4 times in 10 minutes, so a broken build cannot loop). */
    private void installCrashRecovery() {
        final Thread.UncaughtExceptionHandler prev = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler(new Thread.UncaughtExceptionHandler() {
            @Override
            public void uncaughtException(Thread t, Throwable e) {
                try {
                    SharedPreferences p = prefs();
                    long now = System.currentTimeMillis(), first = p.getLong("crash_first", 0);
                    int n = now - first < 600000 ? p.getInt("crash_n", 0) + 1 : 1;
                    p.edit().putLong("crash_first", n == 1 ? now : first).putInt("crash_n", n).commit();
                    if (n <= 4) scheduleStart(3000);
                } catch (Exception ignored) {
                }
                if (prev != null) prev.uncaughtException(t, e);
                Process.killProcess(Process.myPid());
                System.exit(10);
            }
        });
    }

    void scheduleStart(long delayMs) {
        Intent i = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK).putExtra(EXTRA_AUTO, autoStarted);
        PendingIntent pi = PendingIntent.getActivity(this, 7, i, PendingIntent.FLAG_CANCEL_CURRENT | 0x04000000 /* FLAG_IMMUTABLE */);
        AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.set(AlarmManager.RTC, System.currentTimeMillis() + delayMs, pi);
    }

    /** A clean start of the whole app process: frees a leaking WebView on boxes that run for months. */
    void restartApp(final long delayMs) {
        main.post(new Runnable() {
            @Override
            public void run() {
                scheduleStart(delayMs);
                if (remote != null) remote.stop();
                finish();
                Process.killProcess(Process.myPid());
            }
        });
    }

    // ------------------------------------------------------------------ updates
    private final Runnable updateCheck = new Runnable() {
        @Override
        public void run() {
            new Thread(new Runnable() {
                @Override
                public void run() {
                    if (Updater.check(MainActivity.this, versionCode)) {
                        // the page decides the quiet moment: it reloads when nothing is live
                        js("window.__kioskUpdated&&window.__kioskUpdated()");
                    }
                }
            }).start();
            // hourly (the manifest is a few hundred bytes): a kiosk left open got a new version up to 6 hours late
            main.postDelayed(this, Updater.apkWaiting ? 15 * 60 * 1000L : 3600 * 1000L);
        }
    };

    // ------------------------------------------------------------------ second display
    /** A second display gets the song leader's view (pref "second", on by default); off mirrors the hall. */
    void updateSecond() {
        if (displays == null) return;
        Display[] list = displays.getDisplays(DisplayManager.DISPLAY_CATEGORY_PRESENTATION);
        Display d = list.length > 0 && prefs().getBoolean("second", true) ? list[0] : null;
        if (second != null && (d == null || second.getDisplay().getDisplayId() != d.getDisplayId())) {
            second.close();
            second = null;
        }
        if (d != null && second == null) {
            try {
                second = new SecondScreen(this, d);
                second.show();
            } catch (Exception e) {
                second = null;
            }
        }
    }

    // ------------------------------------------------------------------ phone remote
    private void startRemote() {
        if (!prefs().getBoolean("remote", true)) return;
        if (remote == null) remote = new RemoteServer(getAssets(), new RemoteServer.Page() {
            @Override
            public String eval(String code) { return evalSync(code); }

            @Override
            public byte[] shot() { return windowShot(); }
        }, pin());
        remote.start();
    }

    String pin() {
        String p = prefs().getString("remote_pin", null);
        if (p == null) {
            p = String.valueOf(100000 + new SecureRandom().nextInt(900000));
            prefs().edit().putString("remote_pin", p).apply();
        }
        return p;
    }

    private byte[] lastShot;
    private long lastShotAt;

    /**
     * KIOSK-PREVIEW-01: the live picture for the phone remote. The GPU copies this window, already scaled down, into a small
     * bitmap (PixelCopy, Android 8+), so the page is not drawn again. One picture serves all phones for 0.9 s, and none
     * is made when no phone asks. Only this app's own window is ever read.
     */
    synchronized byte[] windowShot() {
        if (Build.VERSION.SDK_INT < 26 || !visible) return null;
        long now = System.currentTimeMillis();
        if (lastShot != null && now - lastShotAt < 900) return lastShot;
        try {
            final View d = getWindow().getDecorView();
            int w = d.getWidth(), h = d.getHeight();
            if (w < 16 || h < 16) return null;
            int tw = w >= h ? 640 : 360, th = Math.max(16, Math.round(tw * (float) h / w));
            final Bitmap b = Bitmap.createBitmap(tw, th, Bitmap.Config.ARGB_8888);
            final CountDownLatch done = new CountDownLatch(1);
            final int[] res = {-1};
            android.view.PixelCopy.request(getWindow(), b, new android.view.PixelCopy.OnPixelCopyFinishedListener() {
                @Override
                public void onPixelCopyFinished(int r) { res[0] = r; done.countDown(); }
            }, main);
            if (!done.await(2, TimeUnit.SECONDS) || res[0] != 0) return null;
            ByteArrayOutputStream o = new ByteArrayOutputStream(48 * 1024);
            b.compress(Bitmap.CompressFormat.JPEG, 72, o);
            b.recycle();
            lastShot = o.toByteArray();
            lastShotAt = System.currentTimeMillis();
            return lastShot;
        } catch (Throwable e) {
            return null; // no surface yet, or a box without this call: the phone shows its text card
        }
    }

    /** Runs JavaScript in the page from a non-UI thread and waits up to 3 s for its string result. */
    String evalSync(final String code) {
        final CountDownLatch done = new CountDownLatch(1);
        final String[] out = {null};
        main.post(new Runnable() {
            @Override
            public void run() {
                if (web == null) { done.countDown(); return; }
                web.evaluateJavascript(code, new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String v) {
                        out[0] = v;
                        done.countDown();
                    }
                });
            }
        });
        try {
            if (!done.await(3, TimeUnit.SECONDS) || out[0] == null) return null;
            Object o = new JSONTokener(out[0]).nextValue();
            return o instanceof String ? (String) o : null;
        } catch (Exception e) {
            return null;
        }
    }

    /** Reloads the page when the UI stops answering (a frozen renderer on a cheap TV box after days of uptime). */
    private final Runnable watchdog = new Runnable() {
        @Override
        public void run() {
            if (pingPending) missedPings++;
            if (missedPings >= 3) {
                missedPings = 0;
                pingPending = false;
                // a downloaded UI that keeps freezing is dropped for the one built into the app
                if (++watchdogReloads >= 2 && !START_URL.equals(BUILT_IN_URL)) {
                    prefs().edit().putBoolean("www_broken", true).apply();
                    START_URL = BUILT_IN_URL;
                }
                web.loadUrl(START_URL);
            } else {
                pingPending = true;
                web.evaluateJavascript("(window.__kioskPing&&window.__kioskPing())||'none'", new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String v) {
                        pingPending = false;
                        // safe rollback: a downloaded UI that answers but never booted (a script error) is dropped too
                        if ("\"none\"".equals(v) && !START_URL.equals(BUILT_IN_URL) && ++badBoots >= 3) {
                            prefs().edit().putBoolean("www_broken", true).apply();
                            START_URL = BUILT_IN_URL;
                            web.loadUrl(START_URL);
                            return;
                        }
                        if (!"\"none\"".equals(v)) badBoots = 0;
                        missedPings = 0;
                        watchdogReloads = 0;
                    }
                });
            }
            main.postDelayed(this, WATCHDOG_MS);
        }
    };

    private void hideSystemUi() {
        View d = getWindow().getDecorView();
        d.setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemUi();
    }

    @Override
    protected void onStart() {
        super.onStart();
        visible = true;
    }

    @Override
    protected void onStop() {
        visible = false;
        super.onStop();
    }

    @Override
    protected void onResume() {
        super.onResume();
        hideSystemUi();
        web.onResume();
        updateSecond();
        js("window.__kioskResume&&window.__kioskResume()");
    }

    @Override
    protected void onPause() {
        // A kiosk keeps drawing behind a short system dialog; the page decides what to pause.
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        main.removeCallbacksAndMessages(null);
        if (remote != null) remote.stop();
        if (displays != null) displays.unregisterDisplayListener(displayWatch);
        if (second != null) second.close();
        web.destroy();
        super.onDestroy();
    }

    /** Back and Menu go to the page: the page owns navigation, and a kiosk never quits on a stray Back. */
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        lastKeyAt = System.currentTimeMillis();
        int k = e.getKeyCode();
        if (k == KeyEvent.KEYCODE_BACK || k == KeyEvent.KEYCODE_MENU || k == KeyEvent.KEYCODE_ESCAPE
                || k == KeyEvent.KEYCODE_BUTTON_B) {
            if (e.getAction() == KeyEvent.ACTION_UP) {
                js(k == KeyEvent.KEYCODE_MENU ? "window.__kioskMenu&&window.__kioskMenu()" : "window.__kioskBack&&window.__kioskBack()");
            }
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    @Override
    public void onBackPressed() {
        js("window.__kioskBack&&window.__kioskBack()");
    }

    void js(final String code) {
        main.post(new Runnable() {
            @Override
            public void run() {
                if (web != null) web.evaluateJavascript(code, null);
            }
        });
    }

    SharedPreferences prefs() {
        return getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    boolean isTv() {
        UiModeManager m = (UiModeManager) getSystemService(Context.UI_MODE_SERVICE);
        return m != null && m.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION;
    }

    boolean homeEnabled() {
        int st = getPackageManager().getComponentEnabledSetting(new ComponentName(this, getPackageName() + ".HomeAlias"));
        return st == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
    }

    /** What the page may ask of the device. Every method runs on a binder thread: UI work goes through main. */
    final class Bridge {
        /** The page says when the room is watching (a song, a live service, a sermon slide): no app update then. */
        @JavascriptInterface
        public void setBusy(boolean b) { busy = b; }

        @JavascriptInterface
        public String info() {
            JSONObject o = new JSONObject();
            try {
                String ver = "1.0.0";
                int code = 1;
                try {
                    PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
                    ver = pi.versionName;
                    code = pi.versionCode;
                } catch (Exception ignored) {
                }
                o.put("version", ver);
                o.put("build", code);
                o.put("model", Build.MANUFACTURER + " " + Build.MODEL);
                o.put("android", Build.VERSION.RELEASE);
                o.put("sdk", Build.VERSION.SDK_INT);
                o.put("tv", isTv());
                o.put("autostart", prefs().getBoolean("autostart", true));
                o.put("home", homeEnabled());
                o.put("online", online());
                o.put("overlay", Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(MainActivity.this));
            } catch (Exception ignored) {
            }
            return o.toString();
        }

        @JavascriptInterface
        public boolean online() {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return true;
            NetworkInfo n = cm.getActiveNetworkInfo();
            return n != null && n.isConnected();
        }

        /** A request to Church UA, answered later by window.__nativeHttp(id, status, text). */
        @JavascriptInterface
        public void http(final String id, final String method, final String url, final String headersJson, final String body) {
            new Thread(new Runnable() {
                @Override
                public void run() {
                    int status = 0;
                    String text = "";
                    HttpURLConnection c = null;
                    try {
                        if (!url.startsWith("https://")) throw new IllegalArgumentException("https only");
                        c = (HttpURLConnection) new URL(url).openConnection();
                        c.setConnectTimeout(12000);
                        c.setReadTimeout(20000);
                        c.setUseCaches(false);
                        c.setRequestMethod(method);
                        if (headersJson != null && headersJson.length() > 0) {
                            JSONObject h = new JSONObject(headersJson);
                            Iterator<String> it = h.keys();
                            while (it.hasNext()) {
                                String k = it.next();
                                c.setRequestProperty(k, h.getString(k));
                            }
                        }
                        if (body != null && body.length() > 0 && !"GET".equals(method)) {
                            c.setDoOutput(true);
                            OutputStream os = c.getOutputStream();
                            os.write(body.getBytes("UTF-8"));
                            os.close();
                        }
                        status = c.getResponseCode();
                        InputStream is = status >= 400 ? c.getErrorStream() : c.getInputStream();
                        if (is != null) {
                            ByteArrayOutputStream bo = new ByteArrayOutputStream();
                            byte[] buf = new byte[16384];
                            int n;
                            int total = 0;
                            while ((n = is.read(buf)) > 0) {
                                bo.write(buf, 0, n);
                                total += n;
                                if (total > 8 * 1024 * 1024) break;
                            }
                            is.close();
                            text = bo.toString("UTF-8");
                        }
                    } catch (Exception e) {
                        status = 0;
                        text = "";
                    } finally {
                        if (c != null) c.disconnect();
                    }
                    js("window.__nativeHttp&&window.__nativeHttp(" + JSONObject.quote(id) + "," + status + "," + JSONObject.quote(text).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029") + ")");
                }
            }).start();
        }

        /** Offline store in the app's own files (no 5 MB localStorage cap): the feed, the songbook, the last live slide. */
        @JavascriptInterface
        public String load(String name) {
            if (!safeName(name)) return null;
            java.io.File f = new java.io.File(new java.io.File(getFilesDir(), "store"), name);
            if (!f.exists()) return null;
            try {
                java.io.FileInputStream in = new java.io.FileInputStream(f);
                ByteArrayOutputStream bo = new ByteArrayOutputStream();
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
                in.close();
                return bo.toString("UTF-8");
            } catch (Exception e) {
                return null;
            }
        }

        @JavascriptInterface
        public boolean save(String name, String value) {
            if (!safeName(name)) return false;
            java.io.File dir = new java.io.File(getFilesDir(), "store");
            if (!dir.exists() && !dir.mkdirs()) return false;
            java.io.File tmp = new java.io.File(dir, name + ".tmp");
            java.io.File f = new java.io.File(dir, name);
            try {
                if (value == null) return f.delete() || !f.exists();
                java.io.FileOutputStream out = new java.io.FileOutputStream(tmp);
                out.write(value.getBytes("UTF-8"));
                out.getFD().sync();
                out.close();
                return tmp.renameTo(f);
            } catch (Exception e) {
                return false;
            }
        }

        private boolean safeName(String n) {
            return n != null && n.matches("[a-z0-9._-]{1,64}");
        }

        @JavascriptInterface
        public void setAutostart(boolean on) {
            prefs().edit().putBoolean("autostart", on).apply();
            // Android 10+ lets an app open itself after boot only with «показ поверх інших застосунків».
            if (on && Build.VERSION.SDK_INT >= 29 && !Settings.canDrawOverlays(MainActivity.this)) {
                main.post(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            startActivity(new Intent("android.settings.action.MANAGE_OVERLAY_PERMISSION",
                                    android.net.Uri.parse("package:" + getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                        } catch (Exception ignored) {
                        }
                    }
                });
            }
        }

        @JavascriptInterface
        public boolean setHome(boolean on) {
            getPackageManager().setComponentEnabledSetting(
                    new ComponentName(MainActivity.this, getPackageName() + ".HomeAlias"),
                    on ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED : PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                    PackageManager.DONT_KILL_APP);
            if (on) {
                main.post(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            startActivity(new Intent(Settings.ACTION_HOME_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                        } catch (Exception e) {
                            try {
                                startActivity(new Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                            } catch (Exception ignored) {
                            }
                        }
                    }
                });
            }
            return homeEnabled();
        }

        /** Opens a Church UA page (online view, a quiz, a presentation) full screen; Back returns to the kiosk. */
        @JavascriptInterface
        public void openWeb(final String url) {
            if (url == null || !url.startsWith("https://")) return;
            main.post(new Runnable() {
                @Override
                public void run() {
                    Intent i = new Intent(MainActivity.this, WebActivity.class);
                    i.putExtra("url", url);
                    startActivity(i);
                }
            });
        }

        /** The phone remote: address, PIN and the QR link, or on=false when there is no Wi-Fi/Ethernet address. */
        @JavascriptInterface
        public String remoteInfo() {
            JSONObject o = new JSONObject();
            try {
                String ip = RemoteServer.localIp();
                int port = remote != null ? remote.port() : 0;
                boolean on = ip != null && port > 0;
                o.put("on", on);
                o.put("pin", pin());
                if (on) {
                    o.put("host", ip + ":" + port);
                    o.put("url", "http://" + ip + ":" + port + "/?k=" + pin());
                }
            } catch (Exception ignored) {
            }
            return o.toString();
        }

        @JavascriptInterface
        public void remoteRotate() {
            String p = String.valueOf(100000 + new SecureRandom().nextInt(900000));
            prefs().edit().putString("remote_pin", p).apply();
            if (remote != null) remote.setPin(p);
        }

        /** Night mode: the panel's own backlight goes almost dark (a TV box usually ignores this; a tablet obeys). */
        @JavascriptInterface
        public void setDim(final boolean on) {
            main.post(new Runnable() {
                @Override
                public void run() {
                    WindowManager.LayoutParams lp = getWindow().getAttributes();
                    lp.screenBrightness = on ? 0.02f : WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;
                    getWindow().setAttributes(lp);
                }
            });
        }

        /** {on, present}: whether the song leader's view goes to a second display, and whether one is plugged in. */
        @JavascriptInterface
        public String secondInfo() {
            boolean present = displays != null && displays.getDisplays(DisplayManager.DISPLAY_CATEGORY_PRESENTATION).length > 0;
            return "{\"on\":" + prefs().getBoolean("second", true) + ",\"present\":" + present + "}";
        }

        @JavascriptInterface
        public void setSecond(final boolean on) {
            prefs().edit().putBoolean("second", on).apply();
            main.post(new Runnable() {
                @Override
                public void run() { updateSecond(); }
            });
        }

        /** A clean restart of the app (nightly, or asked for from Church UA). */
        @JavascriptInterface
        public void restart() {
            restartApp(2000);
        }

        @JavascriptInterface
        public String updateStatus() {
            return Updater.status(MainActivity.this);
        }

        @JavascriptInterface
        public void checkUpdate() {
            main.removeCallbacks(updateCheck);
            main.post(updateCheck);
        }

        /** «Оновити застосунок» in the TV's settings: somebody is at the TV and asked for it now. */
        @JavascriptInterface
        public void updateNow() {
            new Thread(new Runnable() {
                @Override
                public void run() {
                    if (Updater.check(MainActivity.this, versionCode, true)) js("window.__kioskUpdated&&window.__kioskUpdated()");
                }
            }).start();
        }

        /** Reload the page from the newest UI folder (after a silent update). */
        @JavascriptInterface
        public void reloadUpdated() {
            main.post(new Runnable() {
                @Override
                public void run() {
                    START_URL = Updater.startUrl(MainActivity.this, versionCode);
                    web.loadUrl(START_URL);
                }
            });
        }

        @JavascriptInterface
        public void openSettings() {
            main.post(new Runnable() {
                @Override
                public void run() {
                    try {
                        startActivity(new Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    } catch (Exception ignored) {
                    }
                }
            });
        }

        @JavascriptInterface
        public void reload() {
            main.post(new Runnable() {
                @Override
                public void run() {
                    web.loadUrl(START_URL);
                }
            });
        }

        /** Back may leave the app when a person opened it (Luma's «Церква», the TV's app row), not for a hall kiosk. */
        @JavascriptInterface
        public boolean canLeave() {
            return !homeEnabled() && !autoStarted;
        }

        @JavascriptInterface
        public void exit() {
            main.post(new Runnable() {
                @Override
                public void run() {
                    if (homeEnabled()) {
                        // a home screen cannot close: hand over to the system settings instead
                        try {
                            startActivity(new Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                        } catch (Exception ignored) {
                        }
                    } else {
                        finishAndRemoveTask();
                    }
                }
            });
        }
    }

    private static String sysProp(String key) {
        try {
            Class<?> c = Class.forName("android.os.SystemProperties");
            return (String) c.getMethod("get", String.class).invoke(null, key);
        } catch (Throwable t) { return ""; }
    }
}
