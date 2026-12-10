package com.fireapps.monthlyplanner;

import android.os.RemoteException;

import com.android.installreferrer.api.InstallReferrerClient;
import com.android.installreferrer.api.InstallReferrerStateListener;
import com.android.installreferrer.api.ReferrerDetails;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Reads the Google Play install referrer: the "referrer" text from the Play Store link the
 * app was installed from (for example utm_content=AB12CD from a WhatsApp invite).
 * Resolves with { referrer: "" } when there is none or Play Store cannot be reached.
 */
@CapacitorPlugin(name = "InstallReferrer")
public class InstallReferrerPlugin extends Plugin {

    @PluginMethod
    public void getReferrer(final PluginCall call) {
        final InstallReferrerClient client;
        try {
            client = InstallReferrerClient.newBuilder(getContext()).build();
        } catch (Exception e) {
            resolveEmpty(call, "unavailable");
            return;
        }
        try {
            client.startConnection(new InstallReferrerStateListener() {
                private boolean done = false;

                @Override
                public void onInstallReferrerSetupFinished(int responseCode) {
                    if (done) return;
                    done = true;
                    JSObject result = new JSObject();
                    if (responseCode == InstallReferrerClient.InstallReferrerResponse.OK) {
                        try {
                            ReferrerDetails details = client.getInstallReferrer();
                            String referrer = details.getInstallReferrer();
                            result.put("referrer", referrer == null ? "" : referrer);
                            result.put("clickTime", details.getReferrerClickTimestampSeconds());
                            result.put("installTime", details.getInstallBeginTimestampSeconds());
                        } catch (RemoteException e) {
                            result.put("referrer", "");
                            result.put("status", "error");
                        }
                    } else {
                        result.put("referrer", "");
                        result.put("status", "code_" + responseCode);
                    }
                    try { client.endConnection(); } catch (Exception ignored) { }
                    call.resolve(result);
                }

                @Override
                public void onInstallReferrerServiceDisconnected() {
                    if (done) return;
                    done = true;
                    resolveEmpty(call, "disconnected");
                }
            });
        } catch (Exception e) {
            resolveEmpty(call, "error");
        }
    }

    private void resolveEmpty(PluginCall call, String status) {
        JSObject result = new JSObject();
        result.put("referrer", "");
        result.put("status", status);
        call.resolve(result);
    }
}
