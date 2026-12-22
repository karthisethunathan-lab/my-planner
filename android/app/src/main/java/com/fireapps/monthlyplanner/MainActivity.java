package com.fireapps.monthlyplanner;

import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(HabitWidgetPlugin.class);
        registerPlugin(SystemBarColorPlugin.class);
        registerPlugin(InstallReferrerPlugin.class);
        super.onCreate(savedInstanceState);
        rememberLaunchView(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        rememberLaunchView(intent);
    }

    /** A widget button ("+ Add" on Daily Tasks) asks for a screen; the app reads it once. */
    private void rememberLaunchView(Intent intent) {
        if (intent == null) return;
        String view = intent.getStringExtra(TaskWidgetProvider.EXTRA_OPEN_VIEW);
        if (view == null || view.isEmpty()) return;
        getSharedPreferences(HabitWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE).edit().putString("launch_view", view).apply();
        intent.removeExtra(TaskWidgetProvider.EXTRA_OPEN_VIEW);
    }
}
