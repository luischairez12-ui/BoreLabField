package com.borelab.supervisor;

import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import org.json.JSONObject;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Keeps one backup file up to date in a place the user picks once, normally Google Drive.
 *
 * The user taps "Connect Google Drive", Android's file picker opens, they choose Drive and a
 * folder, and the app creates BoreLabs-Supervisor-backup.json there. The app keeps permission to that one
 * file and rewrites it automatically from then on. The Drive app uploads it. No Google account
 * setup or API keys are needed, and the app can only touch that single file.
 */
final class DriveBackupBridge {
    static final int REQUEST = 29841;
    private final Activity activity;
    private final WebView webView;
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    DriveBackupBridge(Activity activity, WebView webView) { this.activity = activity; this.webView = webView; }

    private android.content.SharedPreferences prefs() { return activity.getSharedPreferences("borelabs-supervisor-drive-backup-v1", 0); }
    private Uri target() { String u = prefs().getString("uri", ""); return u.isEmpty() ? null : Uri.parse(u); }

    private void callback(String fn, JSONObject payload) {
        String js = "window.BoreLabBackupNative && window.BoreLabBackupNative." + fn + "(" + JSONObject.quote(payload.toString()) + ")";
        activity.runOnUiThread(() -> webView.evaluateJavascript(js, null));
    }

    @JavascriptInterface public boolean isConnected() { return target() != null; }

    @JavascriptInterface public String locationName() {
        Uri u = target();
        if (u == null) return "";
        try (Cursor c = activity.getContentResolver().query(u, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            String auth = u.getAuthority() == null ? "" : u.getAuthority();
            String where = auth.contains("google.android.apps.docs") ? "Google Drive" : "your chosen folder";
            if (c != null && c.moveToFirst()) return c.getString(0) + " in " + where;
            return "Backup file in " + where;
        } catch (Exception e) {
            return "Backup file (open the app's Settings to reconnect if backups fail)";
        }
    }

    @JavascriptInterface public void connect() {
        activity.runOnUiThread(() -> {
            try {
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("application/json");
                i.putExtra(Intent.EXTRA_TITLE, "BoreLabs-Supervisor-backup.json");
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                activity.startActivityForResult(i, REQUEST);
            } catch (Exception e) {
                JSONObject j = new JSONObject();
                try { j.put("ok", false); j.put("error", "Could not open the file picker."); } catch (Exception ignored) { }
                callback("onConnected", j);
            }
        });
    }

    boolean result(int code, int resultCode, Intent data) {
        if (code != REQUEST) return false;
        JSONObject j = new JSONObject();
        try {
            if (resultCode == Activity.RESULT_OK && data != null && data.getData() != null) {
                Uri u = data.getData();
                try {
                    activity.getContentResolver().takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                } catch (SecurityException ignored) {
                    // Some providers do not offer lasting access. Backups then need a reconnect after a restart.
                }
                prefs().edit().putString("uri", u.toString()).apply();
                j.put("ok", true);
                j.put("name", locationName());
            } else {
                j.put("ok", false);
                j.put("error", "No backup location was picked.");
            }
        } catch (Exception ignored) { }
        callback("onConnected", j);
        return true;
    }

    /** Overwrites the backup file. Runs off the UI thread and reports back through onWritten. */
    @JavascriptInterface public void write(String body) {
        final Uri u = target();
        io.execute(() -> {
            JSONObject j = new JSONObject();
            try {
                if (u == null) throw new IllegalStateException("Google Drive is not connected yet.");
                byte[] bytes = (body == null ? "" : body).getBytes(StandardCharsets.UTF_8);
                try (OutputStream out = activity.getContentResolver().openOutputStream(u, "wt")) {
                    if (out == null) throw new IllegalStateException("The backup file could not be opened.");
                    out.write(bytes);
                    out.flush();
                }
                j.put("ok", true);
                j.put("bytes", bytes.length);
            } catch (Exception e) {
                try { j.put("ok", false); j.put("error", e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage()); } catch (Exception ignored) { }
            }
            callback("onWritten", j);
        });
    }

    @JavascriptInterface public void disconnect() {
        Uri u = target();
        if (u != null) {
            try { activity.getContentResolver().releasePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION); } catch (Exception ignored) { }
        }
        prefs().edit().remove("uri").apply();
    }
}
