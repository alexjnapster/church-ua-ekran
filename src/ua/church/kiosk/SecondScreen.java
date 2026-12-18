package ua.church.kiosk;

import android.app.Presentation;
import android.graphics.Color;
import android.os.Bundle;
import android.view.Display;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;

import org.json.JSONObject;

/**
 * A second display on the same box (a second HDMI output, or a monitor facing the song leader) shows the
 * song leader's view: the verse now, the next one and the starting note. It reads the hall page directly,
 * so it needs no network, no PIN and no extra data.
 */
final class SecondScreen extends Presentation {
    private final MainActivity host;
    private WebView web;

    SecondScreen(MainActivity host, Display display) {
        super(host, display);
        this.host = host;
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(getContext());
        web.setBackgroundColor(Color.BLACK);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        web.addJavascriptInterface(new Local(), "KioskLocal");
        setContentView(web);
        web.loadUrl("file:///android_asset/www/remote.html?view=leader");
    }

    void close() {
        try {
            if (web != null) web.destroy();
            dismiss();
        } catch (Exception ignored) {
        }
    }

    final class Local {
        @JavascriptInterface
        public String state() {
            return host.evalSync("window.__kioskState?window.__kioskState():'{}'");
        }

        @JavascriptInterface
        public String cmd(String body) {
            return host.evalSync("window.__kioskRemote?window.__kioskRemote(" + JSONObject.quote(body) + "):'{}'");
        }
    }
}
