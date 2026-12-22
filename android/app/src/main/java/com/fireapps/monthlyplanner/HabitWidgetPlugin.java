package com.fireapps.monthlyplanner;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;

@CapacitorPlugin(name = "HabitWidget")
public class HabitWidgetPlugin extends Plugin {

    @PluginMethod
    public void updateWidgetData(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Context is null");
            return;
        }

        try {
            JSArray goals = call.getArray("goals");
            JSObject progress = call.getObject("progress");
            String uid = call.getString("uid", "");
            String idToken = call.getString("idToken", "");
            String refreshToken = call.getString("refreshToken", "");
            String apiKey = call.getString("apiKey", "");
            String projectId = call.getString("projectId", "");
            Boolean darkMode = call.getBoolean("darkMode");

            SharedPreferences prefs = context.getSharedPreferences(HabitWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE);
            SharedPreferences.Editor editor = prefs.edit();

            if (!uid.isEmpty()) {
                editor.putString("uid", uid);
            }
            if (!idToken.isEmpty()) {
                editor.putString("id_token", idToken);
            }
            if (!refreshToken.isEmpty()) {
                editor.putString("refresh_token", refreshToken);
            }
            if (!apiKey.isEmpty()) {
                editor.putString("api_key", apiKey);
            }
            if (!projectId.isEmpty()) {
                editor.putString("project_id", projectId);
            }

            if (goals != null) {
                editor.putString("goals_json", goals.toString());
            }
            if (progress != null) {
                editor.putString("progress_json", progress.toString());
            }
            if (darkMode != null) {
                editor.putBoolean("dark_mode", darkMode);
            }
            editor.apply();

            // Refresh all widgets
            AppWidgetManager appWidgetManager = AppWidgetManager.getInstance(context);
            ComponentName thisWidget = new ComponentName(context, HabitWidgetProvider.class);
            int[] appWidgetIds = appWidgetManager.getAppWidgetIds(thisWidget);

            appWidgetManager.notifyAppWidgetViewDataChanged(appWidgetIds, R.id.widget_habit_list);
            for (int widgetId : appWidgetIds) {
                HabitWidgetProvider.updateAppWidget(context, appWidgetManager, widgetId);
            }

            JSObject ret = new JSObject();
            ret.put("success", true);
            ret.put("widgetCount", appWidgetIds.length);
            call.resolve(ret);
        } catch (Exception e) {
            e.printStackTrace();
            call.reject("Failed to update widget data: " + e.getMessage());
        }
    }

    /** Today's Daily Tasks for the Daily Tasks widget, and whether the user has Premium. */
    @PluginMethod
    public void updateTaskWidget(PluginCall call) {
        Context context = getContext();
        if (context == null) { call.reject("Context is null"); return; }
        try {
            JSArray tasks = call.getArray("tasks");
            Boolean premium = call.getBoolean("isPremium", false);
            Boolean darkMode = call.getBoolean("darkMode");
            SharedPreferences.Editor editor = context.getSharedPreferences(HabitWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE).edit();
            editor.putString("tasks_json", tasks != null ? tasks.toString() : "[]");
            editor.putBoolean("tasks_premium", premium != null && premium);
            if (darkMode != null) editor.putBoolean("dark_mode", darkMode);
            editor.apply();
            TaskWidgetProvider.refreshAll(context);
            call.resolve();
        } catch (Exception e) {
            call.reject("Failed to update the task widget: " + e.getMessage());
        }
    }

    /** Task ticks made on the widget since the app last asked; cleared once read. */
    @PluginMethod
    public void getPendingTaskToggles(PluginCall call) {
        Context context = getContext();
        if (context == null) { call.reject("Context is null"); return; }
        try {
            SharedPreferences prefs = context.getSharedPreferences(HabitWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE);
            JSONArray array = new JSONArray(prefs.getString("pending_task_toggles", "[]"));
            prefs.edit().putString("pending_task_toggles", "[]").apply();
            JSArray out = new JSArray();
            for (int i = 0; i < array.length(); i++) out.put(array.getJSONObject(i));
            JSObject ret = new JSObject();
            ret.put("toggles", out);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to read task toggles: " + e.getMessage());
        }
    }

    /** Which screen a widget button asked to open ("dailyTasks"), once; empty if none. */
    @PluginMethod
    public void consumeLaunchView(PluginCall call) {
        Context context = getContext();
        if (context == null) { call.reject("Context is null"); return; }
        SharedPreferences prefs = context.getSharedPreferences(HabitWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE);
        String view = prefs.getString("launch_view", "");
        prefs.edit().remove("launch_view").apply();
        JSObject ret = new JSObject();
        ret.put("view", view);
        call.resolve(ret);
    }

    @PluginMethod
    public void getPendingToggles(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Context is null");
            return;
        }

        try {
            SharedPreferences prefs = context.getSharedPreferences(HabitWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE);
            String pendingStr = prefs.getString("pending_sync_toggles", "[]");

            // Clear pending toggles after reading
            prefs.edit().putString("pending_sync_toggles", "[]").apply();

            JSONArray array = new JSONArray(pendingStr);
            JSArray jsArray = new JSArray();
            for (int i = 0; i < array.length(); i++) {
                jsArray.put(array.getJSONObject(i));
            }

            JSObject ret = new JSObject();
            ret.put("toggles", jsArray);
            call.resolve(ret);
        } catch (Exception e) {
            e.printStackTrace();
            call.reject("Failed to read pending toggles: " + e.getMessage());
        }
    }
}
