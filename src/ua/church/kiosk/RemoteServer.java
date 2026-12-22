package ua.church.kiosk;

import android.content.res.AssetManager;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URLDecoder;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The phone remote: a tiny HTTP server on the church Wi-Fi. It serves remote.html (the remote and the song
 * leader's screen) and two calls, /api/state and /api/cmd, that the page answers through __kioskState and
 * __kioskRemote. Every call needs the screen's 6-digit PIN (it is in the QR code); ten wrong PINs from one
 * address lock that address out for five minutes. Nothing leaves the local network.
 */
final class RemoteServer {
    interface Page {
        /** Runs JavaScript in the kiosk page and returns its string result, or null on timeout. */
        String eval(String code);

        /** A small JPEG of this app's own window (never another app's), or null when the box cannot make one. */
        byte[] shot();
    }

    static final int PORT = 8765;
    private final AssetManager assets;
    private final Page page;
    private volatile String pin;
    private ServerSocket server;
    private ExecutorService pool;
    private int port = 0;
    private final Map<String, int[]> fails = Collections.synchronizedMap(new HashMap<String, int[]>());

    RemoteServer(AssetManager assets, Page page, String pin) {
        this.assets = assets;
        this.page = page;
        this.pin = pin;
    }

    void setPin(String p) { pin = p; fails.clear(); }

    int port() { return port; }

    synchronized void start() {
        if (server != null) return;
        pool = Executors.newFixedThreadPool(4);
        for (int p = PORT; p < PORT + 6 && server == null; p++) {
            try {
                ServerSocket s = new ServerSocket(p);
                s.setReuseAddress(true);
                server = s;
                port = p;
            } catch (Exception e) {
                server = null;
            }
        }
        if (server == null) return;
        final ServerSocket s = server;
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                while (!s.isClosed()) {
                    try {
                        final Socket c = s.accept();
                        pool.execute(new Runnable() {
                            @Override
                            public void run() { handle(c); }
                        });
                    } catch (Exception e) {
                        if (s.isClosed()) return;
                    }
                }
            }
        }, "kiosk-remote");
        t.setDaemon(true);
        t.start();
    }

    synchronized void stop() {
        try { if (server != null) server.close(); } catch (Exception e) { /* closing */ }
        server = null;
        port = 0;
        if (pool != null) pool.shutdownNow();
        pool = null;
    }

    /** The first private IPv4 address of this box (Wi-Fi or Ethernet), or null when it has none. */
    static String localIp() {
        try {
            String best = null;
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback() || ni.isVirtual()) continue;
                String n = ni.getName();
                for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (!(a instanceof Inet4Address) || !a.isSiteLocalAddress()) continue;
                    if (n.startsWith("wlan") || n.startsWith("eth")) return a.getHostAddress();
                    if (best == null) best = a.getHostAddress();
                }
            }
            return best;
        } catch (Exception e) {
            return null;
        }
    }

    private void handle(Socket c) {
        try {
            c.setSoTimeout(8000);
            InputStream in = new BufferedInputStream(c.getInputStream());
            String line = readLine(in);
            if (line == null) { c.close(); return; }
            String[] rl = line.split(" ");
            if (rl.length < 2) { c.close(); return; }
            String method = rl[0], target = rl[1];
            int len = 0;
            String h;
            while ((h = readLine(in)) != null && h.length() > 0) {
                int i = h.indexOf(':');
                if (i > 0 && h.substring(0, i).trim().equalsIgnoreCase("content-length")) {
                    try { len = Integer.parseInt(h.substring(i + 1).trim()); } catch (Exception e) { len = 0; }
                }
            }
            byte[] body = new byte[Math.max(0, Math.min(len, 4096))];
            int got = 0;
            while (got < body.length) { int r = in.read(body, got, body.length - got); if (r < 0) break; got += r; }
            String path = target, query = "";
            int q = target.indexOf('?');
            if (q >= 0) { path = target.substring(0, q); query = target.substring(q + 1); }
            route(c.getOutputStream(), c.getInetAddress().getHostAddress(), method, path, param(query, "k"), new String(body, 0, got, "UTF-8"));
        } catch (SocketTimeoutException e) {
            // a phone that went to sleep mid-request
        } catch (Exception e) {
            // a broken request never takes the kiosk down
        } finally {
            try { c.close(); } catch (Exception e) { /* closed */ }
        }
    }

    private void route(OutputStream out, String ip, String method, String path, String k, String body) throws Exception {
        if (path.equals("/") || path.equals("/leader") || path.equals("/remote.html")) {
            send(out, 200, "text/html; charset=utf-8", asset("www/remote.html"));
            return;
        }
        if (path.startsWith("/fonts/") && path.endsWith(".woff2") && !path.contains("..")) {
            byte[] f = asset("www" + path);
            if (f != null) { send(out, 200, "font/woff2", f); return; }
            send(out, 404, "text/plain", "no".getBytes("UTF-8"));
            return;
        }
        if (!path.startsWith("/api/")) { send(out, 404, "text/plain", "no".getBytes("UTF-8")); return; }
        int[] f = fails.get(ip);
        long now = System.currentTimeMillis() / 1000;
        if (f != null && f[0] >= 10 && now - f[1] < 300) { send(out, 429, "application/json", "{\"error\":\"locked\"}".getBytes("UTF-8")); return; }
        if (pin == null || k == null || !pin.equals(k)) {
            if (f == null || now - f[1] >= 300) f = new int[] {0, (int) now};
            f[0]++;
            f[1] = (int) now;
            fails.put(ip, f);
            send(out, 403, "application/json", "{\"error\":\"pin\"}".getBytes("UTF-8"));
            return;
        }
        fails.remove(ip);
        if (path.equals("/api/shot")) { send(out, 200, "image/jpeg", page.shot()); return; }
        String res;
        if (path.equals("/api/state")) res = page.eval("window.__kioskState?window.__kioskState(1):'{}'");
        else if (path.equals("/api/cmd") && method.equals("POST")) res = page.eval("window.__kioskRemote?window.__kioskRemote(" + org.json.JSONObject.quote(body) + "):'{}'");
        else { send(out, 404, "application/json", "{}".getBytes("UTF-8")); return; }
        send(out, res == null ? 503 : 200, "application/json; charset=utf-8", (res == null ? "{\"error\":\"busy\"}" : res).getBytes("UTF-8"));
    }

    private byte[] asset(String name) {
        try {
            InputStream is = assets.open(name);
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int r;
            while ((r = is.read(buf)) > 0) b.write(buf, 0, r);
            is.close();
            return b.toByteArray();
        } catch (Exception e) {
            return null;
        }
    }

    private static void send(OutputStream out, int code, String type, byte[] data) throws Exception {
        if (data == null) { code = 404; data = new byte[0]; }
        String status = code == 200 ? "OK" : code == 403 ? "Forbidden" : code == 404 ? "Not Found" : code == 429 ? "Too Many Requests" : "Service Unavailable";
        String head = "HTTP/1.1 " + code + " " + status + "\r\nContent-Type: " + type + "\r\nContent-Length: " + data.length
                + "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n";
        out.write(head.getBytes("UTF-8"));
        out.write(data);
        out.flush();
    }

    private static String readLine(InputStream in) throws Exception {
        StringBuilder sb = new StringBuilder();
        int ch, n = 0;
        while ((ch = in.read()) >= 0) {
            if (ch == '\n') break;
            if (ch != '\r') sb.append((char) ch);
            if (++n > 8192) return null;
        }
        return ch < 0 && sb.length() == 0 ? null : sb.toString();
    }

    private static String param(String query, String name) {
        for (String kv : query.split("&")) {
            int i = kv.indexOf('=');
            if (i > 0 && kv.substring(0, i).equals(name)) {
                try { return URLDecoder.decode(kv.substring(i + 1), "UTF-8"); } catch (Exception e) { return null; }
            }
        }
        return null;
    }
}
