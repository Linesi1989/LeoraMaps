package org.leoraos.maps;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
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

import java.util.Locale;

public class MainActivity extends Activity implements LocationListener {
    private WebView webView;
    private LocationManager locMgr;
    private TextToSpeech tts;
    private boolean ttsReady = false;
    private double lastLat = 39.4699;
    private double lastLon = -0.3763;
    private boolean hasFix = false;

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
        s.setUserAgentString("LeoraMaps-Android/2.0 (LeoraOS; https://leoraos.org)");
        if (Build.VERSION.SDK_INT >= 21) s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

        webView.addJavascriptInterface(new MapsBridge(), "LeoraMapsNative");
        webView.setWebViewClient(new WebViewClient());
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
                cb.invoke(origin, true, false);
            }
        });

        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        requestGpsStart();
        webView.loadUrl("file:///android_asset/web/index.html?v=201");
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
        try {
            for (String prov : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
                if (!locMgr.isProviderEnabled(prov)) continue;
                Location last = locMgr.getLastKnownLocation(prov);
                if (last != null) {
                    lastLat = last.getLatitude();
                    lastLon = last.getLongitude();
                    hasFix = true;
                }
                locMgr.requestLocationUpdates(prov, 3500L, 5f, this);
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
        hasFix = true;
        pushLocationToJs();
    }

    @Override public void onStatusChanged(String p, int s, Bundle e) {}
    @Override public void onProviderEnabled(String p) {}
    @Override public void onProviderDisabled(String p) {}

    private void pushLocationToJs() {
        if (!hasFix || webView == null) return;
        String js = String.format(Locale.US, "window.__onGpsFix && window.__onGpsFix(%.6f, %.6f)", lastLat, lastLon);
        runOnUiThread(() -> { if (webView != null) webView.evaluateJavascript(js, null); });
    }

    public class MapsBridge {
        @JavascriptInterface
        public String getGps() {
            return String.format(Locale.US, "{\"ok\":%s,\"lat\":%.6f,\"lon\":%.6f}", hasFix ? "true" : "false", lastLat, lastLon);
        }

        @JavascriptInterface
        public void requestGps() {
            runOnUiThread(MainActivity.this::requestGpsStart);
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
        if (tts != null) tts.stop();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (locMgr != null) try { locMgr.removeUpdates(this); } catch (Exception ignored) {}
        if (tts != null) { tts.stop(); tts.shutdown(); }
        if (webView != null) { webView.loadUrl("about:blank"); webView.destroy(); }
        super.onDestroy();
    }
}
