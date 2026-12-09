package com.fireapps.monthlyplanner;

import android.graphics.Color;
import android.view.View;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Colours the strips behind the status bar and navigation bar.
 *
 * On Android 15+ the app is laid out edge-to-edge and Capacitor pads the WebView's
 * parent view by the system bar sizes, so those strips show the parent's background.
 * Setting that background (instead of the deprecated Window.setStatusBarColor) keeps
 * the bars a solid colour that follows the app theme.
 */
@CapacitorPlugin(name = "SystemBarColor")
public class SystemBarColorPlugin extends Plugin {

    @PluginMethod
    public void setColor(PluginCall call) {
        String colorString = call.getString("color");
        if (colorString == null) {
            call.reject("color is required");
            return;
        }
        final int color;
        try {
            color = Color.parseColor(colorString);
        } catch (IllegalArgumentException e) {
            call.reject("Invalid color: " + colorString);
            return;
        }

        getActivity().runOnUiThread(() -> {
            View webView = getBridge().getWebView();
            if (webView != null && webView.getParent() instanceof View) {
                ((View) webView.getParent()).setBackgroundColor(color);
            }
            getActivity().getWindow().getDecorView().setBackgroundColor(color);
            call.resolve();
        });
    }
}
