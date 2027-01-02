package org.leoraos.maps;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.view.View;
import android.view.WindowManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONObject;

import java.util.Locale;

public class MainActivity extends Activity implements LocationListener {
    private WebView webView;
    private LocationManager locMgr;
    private TextToSpeech tts;
    private LanRouteClient lanClient;
    private boolean ttsReady = false;
    private double lastLat = 39.4699;
    private double lastLon = -0.3763;
    private float lastSpeedKmh = 0f;
    private float lastBearing = 0f;
    private float lastAcc = 20f;
    private boolean hasFix = false;
    private boolean navActive = false;
    private String pendingRouteJson = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= 21) {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            getWindow().setStatusBarColor(Color.TRANSPARENT);
            getWindow().setNavigationBarColor(Color.parseColor("#0D1320"));
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
        }

        locMgr = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        tts = new TextToSpeech(this, st -> {
            if (st == TextToSpeech.SUCCESS) {
                tts.setLanguage(new Locale("es", "ES"));
                ttsReady = true;
            }
        });

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0D1320"));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#0D1320"));
        webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        webView.clearCache(true);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setGeolocationEnabled(true);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(false);
        s.setTextZoom(100);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setUserAgentString("LeoraMaps-Android/2.1 (LeoraOS; https://leoraos.org)");
        if (Build.VERSION.SDK_INT >= 21) s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

        webView.addJavascriptInterface(new MapsBridge(), "LeoraMapsNative");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                pushLocationToJs();
                if (pendingRouteJson != null) {
                    String payload = pendingRouteJson;
                    pendingRouteJson = null;
                    deliverDesktopRoute(payload);
                }
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
                cb.invoke(origin, true, false);
            }
        });

        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        handleIntentRoute(getIntent());
        requestGpsStart();

        lanClient = new LanRouteClient(this, new LanRouteClient.Listener() {
            @Override
            public void onDesktopRoute(String routeJson) {
                deliverDesktopRoute(routeJson);
            }

            @Override
            public void onPcConnected(String pcIp) {
                String js = "window.__onPcSyncStatus && window.__onPcSyncStatus(" + JSONObject.quote(pcIp) + ")";
                runOnUiThread(() -> { if (webView != null) webView.evaluateJavascript(js, null); });
            }
        });
        lanClient.start();
        webView.loadUrl("file:///android_asset/web/index.html?v=210");
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleIntentRoute(intent);
    }

    private void handleIntentRoute(Intent intent) {
        if (intent == null) return;
        Uri data = intent.getData();
        if (data == null || !"leoramaps".equals(data.getScheme())) return;
        try {
            JSONObject obj = new JSONObject();
            obj.put("ok", true);
            obj.put("ts", System.currentTimeMillis());
            obj.put("mode", data.getQueryParameter("mode") != null ? data.getQueryParameter("mode") : "driving");
            JSONObject orig = new JSONObject();
            orig.put("lat", Double.parseDouble(data.getQueryParameter("olat")));
            orig.put("lon", Double.parseDouble(data.getQueryParameter("olon")));
            orig.put("label", "Origen");
            JSONObject dest = new JSONObject();
            dest.put("lat", Double.parseDouble(data.getQueryParameter("dlat")));
            dest.put("lon", Double.parseDouble(data.getQueryParameter("dlon")));
            dest.put("label", data.getQueryParameter("dest") != null ? data.getQueryParameter("dest") : "Destino");
            obj.put("origin", orig);
            obj.put("destination", dest);
            String json = obj.toString();
            if (webView != null) deliverDesktopRoute(json);
            else pendingRouteJson = json;
        } catch (Exception ignored) {}
    }

    private void deliverDesktopRoute(String routeJson) {
        String js = "window.__onDesktopRoute && window.__onDesktopRoute(" + routeJson + ")";
        runOnUiThread(() -> {
            if (webView != null) webView.evaluateJavascript(js, null);
        });
    }

    private boolean hasLocationPerm() {
        if (Build.VERSION.SDK_INT < 23) return true;
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private void requestGpsStart() {
        if (!hasLocationPerm()) {
            if (Build.VERSION.SDK_INT >= 23) {
                requestPermissions(new String[]{
                        Manifest.permission.ACCESS_FINE_LOCATION,
                        Manifest.permission.ACCESS_COARSE_LOCATION
                }, 401);
            }
            return;
        }
        startLocationUpdates();
    }

    private void startLocationUpdates() {
        if (locMgr == null || !hasLocationPerm()) return;
        long minTime = navActive ? 1200L : 3500L;
        float minDist = navActive ? 2f : 5f;
        try {
            locMgr.removeUpdates(this);
            for (String prov : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
                if (!locMgr.isProviderEnabled(prov)) continue;
                Location last = locMgr.getLastKnownLocation(prov);
                if (last != null) {
                    lastLat = last.getLatitude();
                    lastLon = last.getLongitude();
                    lastSpeedKmh = last.hasSpeed() ? (last.getSpeed() * 3.6f) : 0f;
                    lastBearing = last.hasBearing() ? last.getBearing() : lastBearing;
                    lastAcc = last.hasAccuracy() ? last.getAccuracy() : 20f;
                    hasFix = true;
                }
                locMgr.requestLocationUpdates(prov, minTime, minDist, this);
            }
            pushLocationToJs();
        } catch (SecurityException ignored) {}
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] grants) {
        super.onRequestPermissionsResult(req, perms, grants);
        if (req == 401 && hasLocationPerm()) startLocationUpdates();
    }

    @Override
    public void onLocationChanged(Location loc) {
        if (loc == null) return;
        lastLat = loc.getLatitude();
        lastLon = loc.getLongitude();
        lastSpeedKmh = loc.hasSpeed() ? (loc.getSpeed() * 3.6f) : 0f;
        if (loc.hasBearing()) lastBearing = loc.getBearing();
        lastAcc = loc.hasAccuracy() ? loc.getAccuracy() : 20f;
        hasFix = true;
        pushLocationToJs();
    }

    @Override public void onStatusChanged(String p, int s, Bundle e) {}
    @Override public void onProviderEnabled(String p) {}
    @Override public void onProviderDisabled(String p) {}

    private void pushLocationToJs() {
        if (!hasFix || webView == null) return;
        String js = String.format(
                Locale.US,
                "window.__onGpsFix && window.__onGpsFix(%.6f, %.6f, %.1f, %.1f, %.1f)",
                lastLat, lastLon, lastSpeedKmh, lastBearing, lastAcc
        );
        runOnUiThread(() -> { if (webView != null) webView.evaluateJavascript(js, null); });
    }

    public class MapsBridge {
        @JavascriptInterface
        public String getGps() {
            return String.format(
                    Locale.US,
                    "{\"ok\":%s,\"lat\":%.6f,\"lon\":%.6f,\"speed\":%.1f,\"bearing\":%.1f}",
                    hasFix ? "true" : "false", lastLat, lastLon, lastSpeedKmh, lastBearing
            );
        }

        @JavascriptInterface
        public void requestGps() {
            runOnUiThread(MainActivity.this::requestGpsStart);
        }

        @JavascriptInterface
        public void setNavigationMode(boolean active) {
            navActive = active;
            runOnUiThread(() -> {
                if (active) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                startLocationUpdates();
            });
        }

        @JavascriptInterface
        public String getPcIp() {
            return lanClient != null ? lanClient.getPcIp() : "";
        }

        @JavascriptInterface
        public void setPcIp(String ip) {
            if (lanClient != null) lanClient.setPcIp(ip);
        }

        @JavascriptInterface
        public void syncDesktopNow() {
            if (lanClient != null) lanClient.pollNow();
        }

        @JavascriptInterface
        public void speak(String text) {
            if (!ttsReady || text == null || text.trim().isEmpty()) return;
            if (Build.VERSION.SDK_INT >= 21) tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "maps_voice");
            else tts.speak(text, TextToSpeech.QUEUE_FLUSH, null);
        }

        @JavascriptInterface
        public void stopSpeak() { if (tts != null) tts.stop(); }
    }

    @Override
    protected void onPause() {
        if (!navActive && tts != null) tts.stop();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (lanClient != null) lanClient.stop();
        if (locMgr != null) try { locMgr.removeUpdates(this); } catch (Exception ignored) {}
        if (tts != null) { tts.stop(); tts.shutdown(); }
        if (webView != null) { webView.loadUrl("about:blank"); webView.destroy(); }
        super.onDestroy();
    }
}
