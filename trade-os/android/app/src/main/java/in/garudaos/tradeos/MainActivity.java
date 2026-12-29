package in.garudaos.tradeos;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int MAX_FILE_BYTES = 18 * 1024 * 1024;
    private static final int MAX_HTTP_RESPONSE_BYTES = 2 * 1024 * 1024;
    private static final long STALE_CAM_FILE_MS = 60L * 60L * 1000L;
    private static final int BG_COLOR = Color.parseColor("#0F141B");
    private static final Set<String> ALLOWED_HTTP_HOSTS = new HashSet<>(Arrays.asList(
        "garuda-tradeos-ai-proxy.garudaos.workers.dev",
        "garudaos.in",
        "generativelanguage.googleapis.com",
        "api.groq.com",
        "openrouter.ai",
        "api.openai.com"
    ));

    private Uri pendingCameraUri = null;
    private File pendingCameraFile = null;
    private String pendingCameraCallbackId = null;
    private String pendingPickerCallbackId = null;

    private ActivityResultLauncher<String> cameraPermLauncher;
    private ActivityResultLauncher<Intent> cameraCaptureLauncher;
    private ActivityResultLauncher<Intent> documentPickerLauncher;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        registerNativeLaunchers();
        applySafeSystemBarInsets();
        attachGarudaBridge();
        registerHardwareBackCascade();
    }

    private void applySafeSystemBarInsets() {
        Window window = getWindow();
        window.setStatusBarColor(BG_COLOR);
        window.setNavigationBarColor(BG_COLOR);

        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }

        View content = findViewById(android.R.id.content);
        if (content != null) {
            content.setBackgroundColor(BG_COLOR);
            ViewCompat.setOnApplyWindowInsetsListener(content, (v, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                        | WindowInsetsCompat.Type.displayCutout()
                        | WindowInsetsCompat.Type.ime()
                );
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(content);
        }
    }

    private void registerNativeLaunchers() {
        cameraPermLauncher = registerForActivityResult(
            new ActivityResultContracts.RequestPermission(),
            granted -> {
                if (granted) {
                    launchCameraIntent();
                } else {
                    deliverCameraError("Camera permission denied. Settings se Camera allow karein.");
                }
            }
        );

        cameraCaptureLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                File capturedFile = pendingCameraFile;
                Uri capturedUri = pendingCameraUri;
                String cbId = pendingCameraCallbackId;
                pendingCameraCallbackId = null;
                pendingCameraUri = null;
                pendingCameraFile = null;

                if (result.getResultCode() == Activity.RESULT_OK && capturedUri != null) {
                    String fileName = capturedFile != null ? capturedFile.getName() : "camera_photo.jpg";
                    List<Uri> uris = new ArrayList<>();
                    uris.add(capturedUri);
                    deliverUrisToJs(cbId, uris, fileName, "image/jpeg", capturedFile);
                } else {
                    deleteFileQuietly(capturedFile);
                    deliverNativeCancelForCallback(cbId);
                }
            }
        );

        documentPickerLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                String cbId = pendingPickerCallbackId;
                pendingPickerCallbackId = null;
                if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
                    Intent data = result.getData();
                    List<Uri> uris = new ArrayList<>();
                    ClipData clip = data.getClipData();
                    if (clip != null && clip.getItemCount() > 0) {
                        for (int i = 0; i < clip.getItemCount(); i++) {
                            Uri u = clip.getItemAt(i).getUri();
                            if (u != null) uris.add(u);
                        }
                    } else if (data.getData() != null) {
                        uris.add(data.getData());
                    }
                    if (uris.isEmpty()) {
                        deliverNativeCancelForCallback(cbId);
                    } else {
                        deliverUrisToJs(cbId, uris, null, null, null);
                    }
                } else {
                    deliverNativeCancelForCallback(cbId);
                }
            }
        );
    }

    private void attachGarudaBridge() {
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.addJavascriptInterface(new GarudaNativeInterface(), "GarudaNative");
        }
    }

    private void registerHardwareBackCascade() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().post(() ->
                        getBridge().getWebView().evaluateJavascript(
                            "if (window.__garudaHandleBack) { window.__garudaHandleBack(); } else { window.history.back(); }",
                            null
                        )
                    );
                } else {
                    finish();
                }
            }
        });
    }

    private void launchCameraIntent() {
        try {
            File camDir = new File(getCacheDir(), "garuda_cam");
            if (!camDir.exists()) camDir.mkdirs();
            cleanupStaleCameraFiles(camDir);
            deleteFileQuietly(pendingCameraFile);
            pendingCameraFile = new File(camDir, "garuda_" + System.currentTimeMillis() + ".jpg");
            pendingCameraUri = FileProvider.getUriForFile(
                this,
                getPackageName() + ".fileprovider",
                pendingCameraFile
            );
            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, pendingCameraUri);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            cameraCaptureLauncher.launch(intent);
        } catch (Exception e) {
            deleteFileQuietly(pendingCameraFile);
            pendingCameraFile = null;
            pendingCameraUri = null;
            deliverCameraError("Camera launch nahi ho paya: " + e.getMessage());
        }
    }

    private void cleanupStaleCameraFiles(File camDir) {
        try {
            File[] files = camDir.listFiles();
            if (files == null) return;
            long cutoff = System.currentTimeMillis() - STALE_CAM_FILE_MS;
            for (File f : files) {
                if (f != null && f.isFile() && f.lastModified() < cutoff) {
                    f.delete();
                }
            }
        } catch (Exception ignored) {}
    }

    private void deleteFileQuietly(File file) {
        try {
            if (file != null && file.exists()) {
                file.delete();
            }
        } catch (Exception ignored) {}
    }

    private void launchDocumentPickerIntent(String mimeSpec, boolean allowMultiple) {
        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, allowMultiple);

            if (mimeSpec != null && !mimeSpec.trim().isEmpty()) {
                String[] parts = mimeSpec.split(",");
                List<String> mimes = new ArrayList<>();
                for (String p : parts) {
                    String s = p.trim();
                    if (!s.isEmpty() && s.contains("/")) {
                        mimes.add(s);
                    }
                }
                if (!mimes.isEmpty()) {
                    intent.putExtra(Intent.EXTRA_MIME_TYPES, mimes.toArray(new String[0]));
                }
            }
            documentPickerLauncher.launch(intent);
        } catch (Exception e) {
            deliverPickerError("File picker open nahi ho paya: " + e.getMessage());
        }
    }

    private void deliverUrisToJs(String cbId, List<Uri> uris, String forcedName, String forcedMime, File tempFileToDelete) {
        new Thread(() -> {
            JSONArray arr = new JSONArray();
            try {
                for (Uri uri : uris) {
                    String mime = forcedMime;
                    if (mime == null || mime.trim().isEmpty()) {
                        mime = getContentResolver().getType(uri);
                    }
                    String name = forcedName != null ? forcedName : queryDisplayName(uri);
                    if (name == null || name.trim().isEmpty()) {
                        name = "file_" + System.currentTimeMillis();
                    }
                    if (mime == null || mime.trim().isEmpty()) {
                        String lower = name.toLowerCase(Locale.US);
                        if (lower.endsWith(".pdf")) mime = "application/pdf";
                        else if (lower.endsWith(".png")) mime = "image/png";
                        else if (lower.endsWith(".webp")) mime = "image/webp";
                        else if (lower.endsWith(".json")) mime = "application/json";
                        else mime = "image/jpeg";
                    }

                    byte[] bytes = readBytesLimited(uri, MAX_FILE_BYTES);
                    if (bytes == null) {
                        deliverNativeErrorForCallback(cbId, "File size 18 MB limit se badi hai ya read nahi hui.");
                        return;
                    }
                    JSONObject obj = new JSONObject();
                    obj.put("name", name);
                    obj.put("mimeType", mime);
                    obj.put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP));
                    arr.put(obj);
                }
                JSONObject payload = new JSONObject();
                payload.put("ok", true);
                payload.put("callbackId", cbId == null ? "" : cbId);
                payload.put("files", arr);
                dispatchToJs(payload.toString());
            } catch (Exception e) {
                deliverNativeErrorForCallback(cbId, "File read error: " + e.getMessage());
            } finally {
                deleteFileQuietly(tempFileToDelete);
            }
        }).start();
    }

    private byte[] readBytesLimited(Uri uri, int maxBytes) throws Exception {
        try (InputStream is = getContentResolver().openInputStream(uri)) {
            if (is == null) return null;
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int total = 0;
            int read;
            while ((read = is.read(buf)) != -1) {
                total += read;
                if (total > maxBytes) return null;
                bos.write(buf, 0, read);
            }
            return bos.toByteArray();
        }
    }

    private String queryDisplayName(Uri uri) {
        try (Cursor cursor = getContentResolver().query(uri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) return cursor.getString(idx);
            }
        } catch (Exception ignored) {}
        return null;
    }

    private void deliverNativeCancelForCallback(String cbId) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("ok", false);
            payload.put("cancelled", true);
            payload.put("callbackId", cbId == null ? "" : cbId);
            dispatchToJs(payload.toString());
        } catch (Exception ignored) {}
    }

    private void deliverCameraError(String msg) {
        String cbId = pendingCameraCallbackId;
        pendingCameraCallbackId = null;
        deliverNativeErrorForCallback(cbId, msg);
    }

    private void deliverPickerError(String msg) {
        String cbId = pendingPickerCallbackId;
        pendingPickerCallbackId = null;
        deliverNativeErrorForCallback(cbId, msg);
    }

    private void deliverNativeErrorForCallback(String cbId, String msg) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("ok", false);
            payload.put("cancelled", false);
            payload.put("callbackId", cbId == null ? "" : cbId);
            payload.put("error", msg == null ? "Unknown error" : msg);
            dispatchToJs(payload.toString());
        } catch (Exception ignored) {}
    }

    private static boolean isAllowedHttpHost(String rawHost) {
        if (rawHost == null) return false;
        String host = rawHost.trim().toLowerCase(Locale.US);
        while (host.endsWith(".")) {
            host = host.substring(0, host.length() - 1);
        }
        if (host.isEmpty()) return false;
        if (ALLOWED_HTTP_HOSTS.contains(host)) return true;
        return host.endsWith(".garudaos.in");
    }

    private void dispatchToJs(String jsonPayload) {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        String safeJs = "if (window.__garudaOnNativeMediaResult) { window.__garudaOnNativeMediaResult(" + jsonPayload + "); }";
        runOnUiThread(() -> getBridge().getWebView().evaluateJavascript(safeJs, null));
    }

    public class GarudaNativeInterface {
        @JavascriptInterface
        public void openCamera(String callbackId) {
            runOnUiThread(() -> {
                if (pendingCameraCallbackId != null && !pendingCameraCallbackId.equals(callbackId)) {
                    deliverNativeCancelForCallback(pendingCameraCallbackId);
                }
                pendingCameraCallbackId = callbackId;
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA)
                    == PackageManager.PERMISSION_GRANTED) {
                    launchCameraIntent();
                } else {
                    cameraPermLauncher.launch(Manifest.permission.CAMERA);
                }
            });
        }

        @JavascriptInterface
        public void openFilePicker(String callbackId, String mimeSpec, boolean allowMultiple) {
            runOnUiThread(() -> {
                if (pendingPickerCallbackId != null && !pendingPickerCallbackId.equals(callbackId)) {
                    deliverNativeCancelForCallback(pendingPickerCallbackId);
                }
                pendingPickerCallbackId = callbackId;
                launchDocumentPickerIntent(mimeSpec, allowMultiple);
            });
        }

        @JavascriptInterface
        public void exitApp() {
            runOnUiThread(() -> finish());
        }

        /**
         * Native Android HTTP bridge (bypasses WebView CORS restrictions for allowlisted HTTPS API hosts).
         * Delivers result to window.__garudaOnNativeHttpResult({ callbackId, ok, status, body, error }).
         */
        @JavascriptInterface
        public void httpRequest(String callbackId, String method, String urlStr, String headersJson, String bodyStr) {
            new Thread(() -> {
                HttpURLConnection conn = null;
                JSONObject resObj = new JSONObject();
                try {
                    resObj.put("callbackId", callbackId == null ? "" : callbackId);
                    URL url = new URL(urlStr);
                    if (!"https".equalsIgnoreCase(url.getProtocol())) {
                        throw new IllegalArgumentException("Only https URLs allowed");
                    }
                    if (!isAllowedHttpHost(url.getHost())) {
                        throw new SecurityException("Host not allowlisted: " + url.getHost());
                    }
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setRequestMethod(method == null ? "GET" : method.toUpperCase(Locale.US));
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(60000);
                    conn.setUseCaches(false);
                    if (headersJson != null && !headersJson.trim().isEmpty()) {
                        JSONObject hdrs = new JSONObject(headersJson);
                        Iterator<String> keys = hdrs.keys();
                        while (keys.hasNext()) {
                            String k = keys.next();
                            conn.setRequestProperty(k, hdrs.optString(k, ""));
                        }
                    }
                    if (bodyStr != null && !bodyStr.isEmpty() && ("POST".equalsIgnoreCase(conn.getRequestMethod()) || "PUT".equalsIgnoreCase(conn.getRequestMethod()))) {
                        conn.setDoOutput(true);
                        byte[] outBytes = bodyStr.getBytes(StandardCharsets.UTF_8);
                        try (OutputStream os = conn.getOutputStream()) {
                            os.write(outBytes);
                            os.flush();
                        }
                    }
                    int status = conn.getResponseCode();
                    InputStream is = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                    String respBody = "";
                    if (is != null) {
                        try (InputStream stream = is) {
                            ByteArrayOutputStream bos = new ByteArrayOutputStream();
                            byte[] buf = new byte[8192];
                            int total = 0;
                            int n;
                            while ((n = stream.read(buf)) != -1) {
                                total += n;
                                if (total > MAX_HTTP_RESPONSE_BYTES) {
                                    throw new IllegalStateException("Response exceeds 2 MB limit");
                                }
                                bos.write(buf, 0, n);
                            }
                            respBody = new String(bos.toByteArray(), StandardCharsets.UTF_8);
                        }
                    }
                    resObj.put("ok", true);
                    resObj.put("status", status);
                    resObj.put("body", respBody);
                } catch (Exception e) {
                    try {
                        resObj.put("ok", false);
                        resObj.put("status", 0);
                        resObj.put("error", e.getClass().getSimpleName() + ": " + String.valueOf(e.getMessage()));
                    } catch (Exception ignored) {}
                } finally {
                    if (conn != null) conn.disconnect();
                }
                final String payload = resObj.toString();
                if (getBridge() != null && getBridge().getWebView() != null) {
                    runOnUiThread(() ->
                        getBridge().getWebView().evaluateJavascript(
                            "if (window.__garudaOnNativeHttpResult) { window.__garudaOnNativeHttpResult(" + payload + "); }",
                            null
                        )
                    );
                }
            }).start();
        }
    }
}
