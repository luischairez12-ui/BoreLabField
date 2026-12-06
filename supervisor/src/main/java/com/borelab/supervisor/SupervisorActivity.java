package com.borelab.supervisor;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * BoreLabs Supervisor: a WebView around the web app in assets/web (copied from supervisor/web at build time).
 * Native extras: picking plan photos and PDFs, the camera, saving or sharing a finished redline,
 * Google Drive backup, and the Back button. No location permission: the app never asks where anyone is.
 */
public class SupervisorActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/assets/index.html";
    private static final int REQ_FILE = 42;
    private static final int REQ_SAVE = 43;

    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;
    private Uri capturedPhotoUri;
    private byte[] exportBytes;
    private DriveBackupBridge driveBackup;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().setStatusBarColor(Color.rgb(20, 40, 58));
        getWindow().setNavigationBarColor(Color.rgb(20, 40, 58));
        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(13, 20, 27));
        setContentView(webView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setUserAgentString(s.getUserAgentString() + " BoreLabsSupervisor/1.0.1");
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setGeolocationEnabled(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        webView.addJavascriptInterface(new NativeBridge(), "BoreLabNative");
        driveBackup = new DriveBackupBridge(this, webView);
        webView.addJavascriptInterface(driveBackup, "BoreLabDrive");

        webView.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!HOST.equalsIgnoreCase(uri.getHost())) return null;
                String p = uri.getPath();
                if (p == null || !p.startsWith("/assets/")) return notFound();
                String file = p.substring("/assets/".length());
                if (file.length() == 0) file = "index.html";
                if (file.contains("..") || file.startsWith("/")) return notFound();
                try {
                    InputStream input = getAssets().open("web/" + file);
                    Map<String, String> headers = new HashMap<>();
                    headers.put("Access-Control-Allow-Origin", "https://" + HOST);
                    headers.put("Cache-Control", "no-cache");
                    return new WebResourceResponse(mime(file), "UTF-8", 200, "OK", headers, input);
                } catch (Exception ignored) {
                    return notFound();
                }
            }

            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (HOST.equalsIgnoreCase(uri.getHost())) return false;
                openOutside(uri);
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    boolean json = false, pdf = false;
                    String[] accepts = params.getAcceptTypes();
                    if (accepts != null) for (String a : accepts) {
                        if (a == null) continue;
                        if (a.contains("json")) json = true;
                        if (a.contains("pdf")) pdf = true;
                    }
                    if (!json && !pdf && params.isCaptureEnabled() && startCamera()) return true;
                    Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                    pick.addCategory(Intent.CATEGORY_OPENABLE);
                    pick.setType(json ? "application/json" : pdf ? "application/pdf" : "image/*");
                    if (json) pick.putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "application/json", "application/octet-stream", "text/plain" });
                    startActivityForResult(Intent.createChooser(pick, json ? "Restore Supervisor backup" : pdf ? "Choose the plan PDF" : "Choose the plan picture"), REQ_FILE);
                    return true;
                } catch (Exception e) {
                    fileCallback = null;
                    callback.onReceiveValue(null);
                    toast("Unable to open the file picker.");
                    return false;
                }
            }
        });
        webView.loadUrl(HOME);
    }

    private static String mime(String p) {
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".json") || p.endsWith(".webmanifest")) return "application/json";
        return "application/octet-stream";
    }

    private static WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }

    private void openOutside(Uri uri) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); }
        catch (ActivityNotFoundException e) { toast("No app available to open this link."); }
    }

    /** Photo of a plan sheet with the camera. The picture stays in the app's own cache. */
    private boolean startCamera() {
        Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
        try {
            File dir = new File(getCacheDir(), "captures");
            if (!dir.isDirectory() && !dir.mkdirs()) return false;
            File f = new File(dir, "plan_" + System.currentTimeMillis() + ".jpg");
            capturedPhotoUri = FileProvider.getUriForFile(this, getPackageName() + ".files", f);
            camera.putExtra(MediaStore.EXTRA_OUTPUT, capturedPhotoUri);
            camera.setClipData(ClipData.newRawUri("", capturedPhotoUri));
            camera.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            startActivityForResult(camera, REQ_FILE);
            return true;
        } catch (Exception e) {
            capturedPhotoUri = null;
            return false;
        }
    }

    @Override protected void onActivityResult(int code, int resultCode, Intent data) {
        super.onActivityResult(code, resultCode, data);
        if (driveBackup != null && driveBackup.result(code, resultCode, data)) return;
        if (code == REQ_FILE && fileCallback != null) {
            Uri[] selected = null;
            if (resultCode == RESULT_OK) {
                Uri uri = data != null ? data.getData() : null;
                if (uri == null) uri = capturedPhotoUri;
                if (uri != null) selected = new Uri[] { uri };
            }
            fileCallback.onReceiveValue(selected);
            fileCallback = null;
            capturedPhotoUri = null;
        } else if (code == REQ_SAVE) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null && exportBytes != null) {
                try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                    if (out == null) throw new IllegalStateException("No file access");
                    out.write(exportBytes);
                    toast("Saved.");
                } catch (Exception e) {
                    toast("Unable to save: " + e.getMessage());
                }
            }
            exportBytes = null;
        }
    }

    private void toast(String msg) { runOnUiThread(() -> Toast.makeText(this, msg, Toast.LENGTH_LONG).show()); }

    private final class NativeBridge {
        /** Save a finished file where the person picks (Downloads, Drive, a folder). */
        @JavascriptInterface public void saveBase64File(String name, String mime, String base64) {
            try {
                final byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                runOnUiThread(() -> {
                    exportBytes = bytes;
                    Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    save.addCategory(Intent.CATEGORY_OPENABLE);
                    save.setType(mime == null ? "application/octet-stream" : mime);
                    save.putExtra(Intent.EXTRA_TITLE, name == null ? "Redline" : name);
                    try { startActivityForResult(save, REQ_SAVE); }
                    catch (Exception e) { exportBytes = null; toast("Unable to open the save screen."); }
                });
            } catch (Exception e) {
                toast("Export failed: " + e.getMessage());
            }
        }

        /** Share a finished redline straight to text, email, Drive or any app. */
        @JavascriptInterface public void shareBase64File(String name, String mime, String base64) {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                File dir = new File(getCacheDir(), "shared");
                if (!dir.isDirectory() && !dir.mkdirs()) throw new IllegalStateException("No room to share");
                String safe = (name == null ? "Redline" : name).replaceAll("[^A-Za-z0-9._ -]", "_");
                File f = new File(dir, safe);
                try (FileOutputStream out = new FileOutputStream(f)) { out.write(bytes); }
                Uri uri = FileProvider.getUriForFile(SupervisorActivity.this, getPackageName() + ".files", f);
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mime == null ? "application/octet-stream" : mime);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.putExtra(Intent.EXTRA_SUBJECT, safe);
                send.setClipData(ClipData.newRawUri("", uri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                runOnUiThread(() -> {
                    try { startActivity(Intent.createChooser(send, "Send redline")); }
                    catch (Exception e) { toast("No app to share with."); }
                });
            } catch (Exception e) {
                toast("Share failed: " + e.getMessage());
            }
        }

        @JavascriptInterface public void openUserManualLink(String url) {
            try {
                Uri u = Uri.parse(url);
                if ("https".equalsIgnoreCase(u.getScheme())) runOnUiThread(() -> openOutside(u));
            } catch (Exception ignored) { }
        }

        /** Keeps Android's edge Back swipe away from the menu tab. */
        @JavascriptInterface public void setTabArea(String side, float top, float height) {
            runOnUiThread(() -> {
                if (webView == null || Build.VERSION.SDK_INT < 29) return;
                float d = getResources().getDisplayMetrics().density;
                int w = webView.getWidth(), t = Math.max(0, (int) ((top - 24) * d)), h = (int) ((height + 48) * d), strip = (int) (56 * d);
                android.graphics.Rect r = "left".equals(side) ? new android.graphics.Rect(0, t, strip, t + h) : new android.graphics.Rect(w - strip, t, w, t + h);
                webView.setSystemGestureExclusionRects(java.util.Collections.singletonList(r));
            });
        }
    }

    @Override public void onBackPressed() {
        if (webView == null) { super.onBackPressed(); return; }
        webView.evaluateJavascript("(function(){ return !!(window.borelabHandleBack && window.borelabHandleBack()); })();", handled -> {
            if ("true".equals(handled)) return;
            SupervisorActivity.super.onBackPressed();
        });
    }

    @Override protected void onDestroy() {
        if (webView != null) { webView.destroy(); webView = null; }
        super.onDestroy();
    }
}
