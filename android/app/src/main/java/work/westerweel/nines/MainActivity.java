package work.westerweel.nines;

import android.net.Uri;
import android.os.Bundle;
import android.provider.DocumentsContract;
import android.util.Base64;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.BridgeActivity;
import java.io.OutputStream;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The game in Capacitor's WebView. The back button does what the game's own back does
 * (src/game/back.ts): it closes the terminal, a battle, a screen, the menu or a dialogue. With
 * nothing open, the app goes to the background like any Android app's first screen; the game
 * saves on the way (Capacitor's pause, the app state below, visibilitychange: src/game/autosave.ts).
 *
 * "Export progress" (src/game/ui/TransferOverlay.ts) downloads a data: URL; a WebView saves no
 * downloads by itself, so the download listener below hands the file to Android's own "save as"
 * screen (the Storage Access Framework). The player picks the place; the app needs no permission
 * and never sees any other file.
 */
public class MainActivity extends BridgeActivity {

    /** true when the page closed something; anything else (no game yet, an error) is false */
    private static final String BACK = "typeof window.ninesBack === 'function' && window.ninesBack() === true";

    /** The only downloads the game makes: a progress file, as base64 in a data: URL. */
    private static final String EXPORT_PREFIX = "data:application/x-nines;base64,";
    /** A progress file is a few kilobytes; anything far larger is not one of ours. */
    private static final int EXPORT_MAX = 1024 * 1024;
    private static final Pattern EXPORT_NAME = Pattern.compile("filename=\"?(nines-[0-9-]{1,16}\\.nines)\"?");

    private ActivityResultLauncher<String> saveAs;
    private byte[] pendingExport;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView web = bridge == null ? null : bridge.getWebView();
                if (web == null) {
                    moveTaskToBack(true);
                    return;
                }
                web.evaluateJavascript(BACK, handled -> {
                    if (!"true".equals(handled)) moveTaskToBack(true);
                });
            }
        });

        // The game saves at once when it leaves the screen (src/game/autosave.ts). Capacitor already sends
        // `pause` on the document on every onPause (its Cordova shim); this adds its own app state, sent
        // the way its App plugin names it, without adding the plugin: active on resume, inactive once
        // the app is stopped. App holds one listener: if @capacitor/app is ever added, this replaces
        // the plugin's (set while it loads in super.onCreate), so drop this then.
        if (bridge != null) {
            bridge.getApp().setStatusChangeListener(active -> {
                if (bridge != null) bridge.triggerWindowJSEvent("appStateChange", active ? "{\"isActive\":true}" : "{\"isActive\":false}");
            });
        }

        saveAs = registerForActivityResult(new ActivityResultContracts.CreateDocument("application/octet-stream"), this::writeExport);
        WebView web = bridge == null ? null : bridge.getWebView();
        if (web != null) {
            web.setDownloadListener((url, userAgent, contentDisposition, mimeType, length) -> {
                if (url == null || !url.startsWith(EXPORT_PREFIX) || url.length() > EXPORT_MAX) return;
                byte[] data;
                try {
                    data = Base64.decode(url.substring(EXPORT_PREFIX.length()), Base64.DEFAULT);
                } catch (IllegalArgumentException e) {
                    return;
                }
                String name = "nines-progress.nines";
                if (contentDisposition != null) {
                    Matcher m = EXPORT_NAME.matcher(contentDisposition);
                    if (m.find()) name = m.group(1);
                }
                if (pendingExport != null) return; // one save-as screen at a time
                pendingExport = data;
                saveAs.launch(name);
            });
        }
    }

    /** Android's "save as" screen answered: write the file there, or nothing when cancelled. */
    private void writeExport(Uri uri) {
        byte[] data = pendingExport;
        pendingExport = null;
        if (uri == null) return;
        if (data == null) {
            // the app was stopped while the save-as screen was open: remove the empty file it made
            try {
                DocumentsContract.deleteDocument(getContentResolver(), uri);
            } catch (Exception ignored) {
                // best effort
            }
            Toast.makeText(this, R.string.export_failed, Toast.LENGTH_LONG).show();
            return;
        }
        try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
            if (out == null) throw new java.io.IOException("no stream");
            out.write(data);
            Toast.makeText(this, R.string.export_saved, Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            Toast.makeText(this, R.string.export_failed, Toast.LENGTH_LONG).show();
        }
    }
}
