package com.garuda.billing;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;

@CapacitorPlugin(name = "PdfOpener")
public class PdfOpenerPlugin extends Plugin {
    @PluginMethod
    public void openPdf(PluginCall call) {
        String uriStr = call.getString("uri");
        if (uriStr == null || uriStr.isEmpty()) {
            call.reject("Missing uri");
            return;
        }
        try {
            Uri parsed = Uri.parse(uriStr);
            Context ctx = getContext();
            Uri contentUri;
            if ("file".equalsIgnoreCase(parsed.getScheme())) {
                File file = new File(parsed.getPath());
                if (!file.exists()) {
                    call.reject("PDF file not found");
                    return;
                }
                contentUri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", file);
            } else {
                contentUri = parsed;
            }
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(contentUri, "application/pdf");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (ActivityNotFoundException e) {
            JSObject ret = new JSObject();
            ret.put("opened", false);
            ret.put("noViewer", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to open PDF: " + e.getMessage(), e);
        }
    }
}
