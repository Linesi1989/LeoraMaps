package org.leoraos.maps;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicReference;

/** Auto-discovers LeoraOS Desktop on Wi-Fi LAN (:8766) and polls pushed navigation routes. */
public class LanRouteClient {
    public interface Listener {
        void onDesktopRoute(String routeJson);
        void onPcConnected(String pcIp);
    }

    private final Context ctx;
    private final SharedPreferences prefs;
    private final Listener listener;
    private final ExecutorService exec = Executors.newSingleThreadExecutor();
    private volatile boolean running = false;
    private volatile String pcIp = "";
    private volatile long lastRouteTs = 0L;

    public LanRouteClient(Context ctx, Listener listener) {
        this.ctx = ctx.getApplicationContext();
        this.prefs = this.ctx.getSharedPreferences("leoramaps_handoff", Context.MODE_PRIVATE);
        this.listener = listener;
        this.pcIp = prefs.getString("pc_ip", "");
    }

    public String getPcIp() {
        return pcIp == null ? "" : pcIp;
    }

    public void setPcIp(String ip) {
        String clean = ip == null ? "" : ip.trim();
        this.pcIp = clean;
        prefs.edit().putString("pc_ip", clean).apply();
        if (!clean.isEmpty()) {
            exec.execute(this::pollOnce);
        }
    }

    public void start() {
        if (running) return;
        running = true;
        exec.execute(() -> {
            if (pcIp == null || pcIp.isEmpty() || !pingHost(pcIp)) {
                String found = discoverLanPc();
                if (found != null) {
                    pcIp = found;
                    prefs.edit().putString("pc_ip", found).apply();
                    listener.onPcConnected(found);
                }
            } else {
                listener.onPcConnected(pcIp);
            }
            while (running) {
                if (pcIp != null && !pcIp.isEmpty()) {
                    pollOnce();
                }
                try {
                    Thread.sleep(3200L);
                } catch (InterruptedException ignored) {
                    break;
                }
            }
        });
    }

    public void stop() {
        running = false;
        exec.shutdownNow();
    }

    public void pollNow() {
        exec.execute(() -> {
            if (pcIp == null || pcIp.isEmpty() || !pingHost(pcIp)) {
                String found = discoverLanPc();
                if (found != null) {
                    pcIp = found;
                    prefs.edit().putString("pc_ip", found).apply();
                    listener.onPcConnected(found);
                }
            }
            if (pcIp != null && !pcIp.isEmpty()) pollOnce();
        });
    }

    private void pollOnce() {
        String body = httpGet("http://" + pcIp + ":8766/api/maps/route", 1200);
        if (body == null || body.isEmpty()) return;
        try {
            JSONObject obj = new JSONObject(body);
            if (!obj.optBoolean("ok", false)) return;
            long ts = obj.optLong("ts", 0L);
            if (ts > lastRouteTs) {
                lastRouteTs = ts;
                listener.onDesktopRoute(body);
            }
        } catch (Exception ignored) {}
    }

    private boolean pingHost(String ip) {
        String body = httpGet("http://" + ip + ":8766/ping", 450);
        return body != null && body.contains("LeoraDeck");
    }

    private String discoverLanPc() {
        if (pingHost("127.0.0.1")) return "127.0.0.1";
        String subnet = detectSubnetPrefix();
        if (subnet == null) return null;
        ExecutorService pool = Executors.newFixedThreadPool(24);
        AtomicReference<String> hit = new AtomicReference<>(null);
        for (int i = 1; i <= 254; i++) {
            final String candidate = subnet + i;
            pool.execute(() -> {
                if (hit.get() != null) return;
                if (pingHost(candidate)) hit.compareAndSet(null, candidate);
            });
        }
        pool.shutdown();
        long deadline = System.currentTimeMillis() + 3500L;
        while (!pool.isTerminated() && hit.get() == null && System.currentTimeMillis() < deadline) {
            try { Thread.sleep(80L); } catch (InterruptedException ignored) { break; }
        }
        pool.shutdownNow();
        return hit.get();
    }

    private String detectSubnetPrefix() {
        try {
            WifiManager wm = (WifiManager) ctx.getSystemService(Context.WIFI_SERVICE);
            if (wm == null) return null;
            WifiInfo info = wm.getConnectionInfo();
            int ip = info != null ? info.getIpAddress() : 0;
            if (ip == 0) return null;
            return (ip & 0xff) + "." + ((ip >> 8) & 0xff) + "." + ((ip >> 16) & 0xff) + ".";
        } catch (Exception e) {
            return null;
        }
    }

    private static String httpGet(String urlStr, int timeoutMs) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(urlStr).openConnection();
            conn.setConnectTimeout(timeoutMs);
            conn.setReadTimeout(timeoutMs);
            conn.setRequestMethod("GET");
            if (conn.getResponseCode() != 200) return null;
            BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream()));
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = br.readLine()) != null) sb.append(line);
            br.close();
            return sb.toString();
        } catch (Exception e) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }
}
